import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';

import { logOperationalEvent, sanitizeOperationalMessage } from '../common/logging/operational';
import { createSignedHeaders, NESTJS_SERVICE_ID } from '../common/service-auth/hmac';
import { PrismaService } from '../prisma/prisma.service';
import type { DispatchableWorkflowType } from './workflow-definitions';
import { DownstreamCompletionService } from './downstream-completion.service';

interface ClaimedWorkflow {
  id: string;
  lead_id: string;
  workflow_type: DispatchableWorkflowType;
  attempt_count: number;
}

interface StaleWorkflow {
  id: string;
  lead_id: string;
  workflow_type: DispatchableWorkflowType;
  attempt_count: number;
}

@Injectable()
export class WorkflowDispatcherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowDispatcherService.name);
  private readonly intervalName = 'workflow-dispatcher';

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(SchedulerRegistry) private readonly scheduler: SchedulerRegistry,
    @Inject(DownstreamCompletionService)
    private readonly downstreamCompletion: DownstreamCompletionService,
  ) {}

  onModuleInit(): void {
    if (this.config.get<string>('NODE_ENV') === 'test') return;

    const intervalMs = this.config.getOrThrow<number>('WORKFLOW_DISPATCH_INTERVAL_MS');
    this.scheduler.addInterval(
      this.intervalName,
      setInterval(() => {
        void this.reconcileOnce().catch((error: unknown) => {
          logOperationalEvent(this.logger, 'scheduler_database_failure', {
            requestId: 'scheduler',
            errorMessage: sanitizeOperationalMessage(error),
          });
        });
      }, intervalMs),
    );
  }

  onModuleDestroy(): void {
    if (this.scheduler.doesExist('interval', this.intervalName)) {
      clearInterval(this.scheduler.getInterval(this.intervalName));
      this.scheduler.deleteInterval(this.intervalName);
    }
  }

  async reconcileOnce(): Promise<void> {
    await this.reconcileStaleRunning();
    const workflows = await this.claimPendingWorkflows();
    for (const workflow of workflows) await this.dispatchOne(workflow);
  }

  async claimPendingWorkflows(): Promise<ClaimedWorkflow[]> {
    const batchSize = this.config.getOrThrow<number>('WORKFLOW_DISPATCH_BATCH_SIZE');
    const maxAttempts = this.config.getOrThrow<number>('WORKFLOW_MAX_ATTEMPTS');
    const now = new Date();

    const claimed = await this.prisma.$transaction(async (transaction) => {
      const workflows = await transaction.$queryRaw<ClaimedWorkflow[]>`
        SELECT id, lead_id, workflow_type, attempt_count
        FROM workflow_runs
        WHERE workflow_type IN (
          'LEAD_QUALIFICATION'::workflow_type,
            'CRM_SYNC'::workflow_type,
            'FOLLOW_UP_GENERATION'::workflow_type,
            'SALES_NOTIFICATION'::workflow_type
          )
          AND status = 'PENDING'::workflow_status
          AND attempt_count < ${maxAttempts}
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      `;

      for (const workflow of workflows) {
        await transaction.workflowRun.update({
          where: { id: workflow.id },
          data: {
            status: 'RUNNING',
            attemptCount: workflow.attempt_count + 1,
            startedAt: now,
            completedAt: null,
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAt: now,
          },
        });
        await transaction.lead.update({
          where: { id: workflow.lead_id },
          data: {
            processingStatus:
              workflow.workflow_type === 'LEAD_QUALIFICATION'
                ? 'PROCESSING'
                : 'DOWNSTREAM_PROCESSING',
            updatedAt: now,
          },
        });
      }

      return workflows.map((workflow) => ({
        ...workflow,
        attempt_count: workflow.attempt_count + 1,
      }));
    });

    for (const workflow of claimed) {
      logOperationalEvent(this.logger, 'workflow_claimed', {
        requestId: 'scheduler',
        workflowRunId: workflow.id,
        leadId: workflow.lead_id,
        workflowType: workflow.workflow_type,
        attemptNumber: workflow.attempt_count,
        status: 'RUNNING',
        stateTransition: 'PENDING->RUNNING',
      });
    }
    return claimed;
  }

  private async dispatchOne(workflow: ClaimedWorkflow): Promise<void> {
    const body = Buffer.from(
      JSON.stringify({
        leadId: workflow.lead_id,
        workflowRunId: workflow.id,
        attemptNumber: workflow.attempt_count,
      }),
      'utf8',
    );
    const urlConfigKey = {
      LEAD_QUALIFICATION: 'N8N_QUALIFICATION_WEBHOOK_URL',
      CRM_SYNC: 'N8N_CRM_SYNC_WEBHOOK_URL',
      FOLLOW_UP_GENERATION: 'N8N_FOLLOW_UP_WEBHOOK_URL',
      SALES_NOTIFICATION: 'N8N_SALES_NOTIFICATION_WEBHOOK_URL',
    }[workflow.workflow_type];
    const url = this.config.getOrThrow<string>(urlConfigKey);
    const parsed = new URL(url);
    const path = parsed.pathname;
    if (parsed.search || parsed.hash) {
      await this.failDispatch(workflow, 'Signed n8n webhook URLs cannot contain query parameters.');
      return;
    }

    const secret = this.config.getOrThrow<string>('NESTJS_TO_N8N_SIGNING_SECRET');
    const headers = createSignedHeaders('POST', path, body, secret, NESTJS_SERVICE_ID);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...headers,
        },
        body,
        signal: AbortSignal.timeout(this.config.getOrThrow<number>('WORKFLOW_DISPATCH_TIMEOUT_MS')),
      });

      let responseBody: { accepted?: boolean } = {};
      try {
        responseBody = (await response.json()) as { accepted?: boolean };
      } catch {
        responseBody = {};
      }

      if (response.status !== 202 || responseBody.accepted !== true) {
        await this.failDispatch(workflow, `n8n trigger returned HTTP ${response.status}.`);
        return;
      }
      logOperationalEvent(this.logger, 'workflow_dispatch_accepted', {
        requestId: headers['X-Request-Id'],
        workflowRunId: workflow.id,
        leadId: workflow.lead_id,
        workflowType: workflow.workflow_type,
        attemptNumber: workflow.attempt_count,
        status: 'RUNNING',
      });
    } catch (error: unknown) {
      await this.recordAmbiguousDispatch(workflow, sanitizeOperationalMessage(error));
    }
  }

  private async failDispatch(workflow: ClaimedWorkflow, message: string): Promise<void> {
    const now = new Date();
    const sanitized = sanitizeOperationalMessage(message);
    await this.prisma.$transaction(async (transaction) => {
      const current = await transaction.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true, leadId: true },
      });
      if (
        !current ||
        current.status !== 'RUNNING' ||
        current.attemptCount !== workflow.attempt_count
      ) {
        return;
      }
      await transaction.workflowRun.update({
        where: { id: workflow.id },
        data: {
          status: 'FAILED',
          completedAt: now,
          lastErrorCode: 'WORKFLOW_DISPATCH_FAILED',
          lastErrorMessage: sanitized,
          updatedAt: now,
        },
      });
      if (workflow.workflow_type === 'LEAD_QUALIFICATION') {
        await transaction.lead.update({
          where: { id: current.leadId },
          data: { processingStatus: 'FAILED', updatedAt: now },
        });
      } else {
        await this.downstreamCompletion.evaluateInTransaction(transaction, current.leadId, now);
      }
    });
    logOperationalEvent(this.logger, 'workflow_dispatch_definitive_failure', {
      requestId: 'scheduler',
      workflowRunId: workflow.id,
      leadId: workflow.lead_id,
      workflowType: workflow.workflow_type,
      attemptNumber: workflow.attempt_count,
      status: 'FAILED',
      stateTransition: 'RUNNING->FAILED',
      errorCode: 'WORKFLOW_DISPATCH_FAILED',
      errorMessage: sanitized,
    });
  }

  private async recordAmbiguousDispatch(workflow: ClaimedWorkflow, message: string): Promise<void> {
    const sanitized = sanitizeOperationalMessage(message);
    await this.prisma.workflowRun.updateMany({
      where: {
        id: workflow.id,
        status: 'RUNNING',
        attemptCount: workflow.attempt_count,
      },
      data: {
        lastErrorCode: 'NETWORK_TIMEOUT',
        lastErrorMessage: sanitized,
      },
    });
    logOperationalEvent(this.logger, 'workflow_dispatch_ambiguous', {
      requestId: 'scheduler',
      workflowRunId: workflow.id,
      leadId: workflow.lead_id,
      workflowType: workflow.workflow_type,
      attemptNumber: workflow.attempt_count,
      status: 'RUNNING',
      errorCode: 'NETWORK_TIMEOUT',
      errorMessage: sanitized,
    });
  }

  async reconcileStaleRunning(): Promise<void> {
    const timeoutMs = this.config.getOrThrow<number>('WORKFLOW_TIMEOUT_MS');
    const staleBefore = new Date(Date.now() - timeoutMs);
    const now = new Date();

    const stale = await this.prisma.$transaction(async (transaction) => {
      const workflows = await transaction.$queryRaw<StaleWorkflow[]>`
        SELECT id, lead_id, workflow_type, attempt_count
        FROM workflow_runs
        WHERE workflow_type IN (
          'LEAD_QUALIFICATION'::workflow_type,
            'CRM_SYNC'::workflow_type,
            'FOLLOW_UP_GENERATION'::workflow_type,
            'SALES_NOTIFICATION'::workflow_type
          )
          AND status = 'RUNNING'::workflow_status
          AND started_at IS NOT NULL
          AND started_at <= ${staleBefore}
        FOR UPDATE SKIP LOCKED
      `;

      for (const workflow of workflows) {
        await transaction.workflowRun.update({
          where: { id: workflow.id },
          data: {
            status: 'FAILED',
            completedAt: now,
            lastErrorCode: 'WORKFLOW_STALE',
            lastErrorMessage: 'Workflow exceeded the configured execution timeout.',
            updatedAt: now,
          },
        });
        if (workflow.workflow_type === 'LEAD_QUALIFICATION') {
          await transaction.lead.update({
            where: { id: workflow.lead_id },
            data: { processingStatus: 'FAILED', updatedAt: now },
          });
        } else {
          await this.downstreamCompletion.evaluateInTransaction(transaction, workflow.lead_id, now);
        }
      }
      return workflows;
    });

    for (const workflow of stale) {
      logOperationalEvent(this.logger, 'workflow_stale', {
        requestId: 'scheduler',
        workflowRunId: workflow.id,
        leadId: workflow.lead_id,
        workflowType: workflow.workflow_type,
        attemptNumber: workflow.attempt_count,
        status: 'FAILED',
        stateTransition: 'RUNNING->FAILED',
        errorCode: 'WORKFLOW_STALE',
      });
    }
  }
}

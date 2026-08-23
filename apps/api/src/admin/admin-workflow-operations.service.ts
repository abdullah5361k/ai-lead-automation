import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

import { logOperationalEvent, sanitizeOperationalMessage } from '../common/logging/operational';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { DownstreamCompletionService } from '../workflows/downstream-completion.service';
import { getRetryBlockedReason, isRetryEligible } from '../workflows/workflow-retry-policy';

type TransactionClient = Prisma.TransactionClient;

interface LockedWorkflow {
  id: string;
  lead_id: string;
  workflow_type: 'LEAD_QUALIFICATION' | 'CRM_SYNC' | 'FOLLOW_UP_GENERATION' | 'SALES_NOTIFICATION';
  workflow_version: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  idempotency_key: string;
  result_fingerprint: string | null;
  external_execution_id: string | null;
  attempt_count: number;
  last_error_code: string | null;
  last_error_message: string | null;
}

type RetryPolicyInput = {
  workflowType: LockedWorkflow['workflow_type'];
  status: LockedWorkflow['status'];
  attemptCount: number;
  maxAttempts: number;
  resultFingerprint: string | null;
  lastErrorCode: string | null;
};

function conflict(code: string, message: string): never {
  throw new ConflictException({ code, message, details: [] });
}

function retryPolicyInput(workflow: LockedWorkflow, maxAttempts: number): RetryPolicyInput {
  return {
    workflowType: workflow.workflow_type,
    status: workflow.status,
    attemptCount: workflow.attempt_count,
    maxAttempts,
    resultFingerprint: workflow.result_fingerprint,
    lastErrorCode: workflow.last_error_code,
  };
}

@Injectable()
export class AdminWorkflowOperationsService {
  private readonly logger = new Logger(AdminWorkflowOperationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly downstreamCompletion: DownstreamCompletionService,
  ) {}

  async getDetail(workflowRunId: string) {
    const maxAttempts = this.config.getOrThrow<number>('WORKFLOW_MAX_ATTEMPTS');
    const workflow = await this.prisma.workflowRun.findUnique({
      where: { id: workflowRunId },
      select: {
        id: true,
        leadId: true,
        workflowType: true,
        workflowVersion: true,
        status: true,
        attemptCount: true,
        externalExecutionId: true,
        resultFingerprint: true,
        lastErrorCode: true,
        lastErrorMessage: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!workflow) {
      throw new NotFoundException({
        code: 'WORKFLOW_NOT_FOUND',
        message: 'The workflow run was not found.',
        details: [],
      });
    }

    const retryInput = {
      workflowType: workflow.workflowType,
      status: workflow.status,
      attemptCount: workflow.attemptCount,
      maxAttempts,
      resultFingerprint: workflow.resultFingerprint,
      lastErrorCode: workflow.lastErrorCode,
    } satisfies RetryPolicyInput;
    return {
      workflowRunId: workflow.id,
      ...workflow,
      lastErrorMessage: workflow.lastErrorMessage
        ? sanitizeOperationalMessage(workflow.lastErrorMessage)
        : null,
      retryEligible: isRetryEligible(retryInput),
      retryBlockedReason: getRetryBlockedReason(retryInput),
      maxAttempts,
    };
  }

  async retry(workflowRunId: string, requestId?: string) {
    const maxAttempts = this.config.getOrThrow<number>('WORKFLOW_MAX_ATTEMPTS');
    const now = new Date();

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        throw new NotFoundException({
          code: 'WORKFLOW_NOT_FOUND',
          message: 'The workflow run was not found.',
          details: [],
        });
      }
      if (workflow.status === 'SUCCEEDED') {
        conflict('WORKFLOW_ALREADY_COMPLETED', 'The workflow already completed successfully.');
      }
      if (workflow.attempt_count >= maxAttempts) {
        conflict('WORKFLOW_ATTEMPT_LIMIT_REACHED', 'The workflow attempt limit has been reached.');
      }
      if (workflow.status !== 'FAILED') {
        conflict('CONFLICT', 'Only failed workflows can be retried.');
      }
      if (workflow.result_fingerprint !== null) {
        logOperationalEvent(this.logger, 'manual_retry_rejected', {
          requestId,
          workflowRunId: workflow.id,
          workflowType: workflow.workflow_type,
          attemptNumber: workflow.attempt_count,
          errorCode: workflow.last_error_code,
          reason: 'FAILED_WORKFLOW_HAS_RESULT_FINGERPRINT',
        });
        conflict('CONFLICT', 'The failed workflow has an accepted result and is unsafe to retry.');
      }

      const retryInput = retryPolicyInput(workflow, maxAttempts);
      if (!isRetryEligible(retryInput)) {
        const blockedReason = getRetryBlockedReason(retryInput);
        logOperationalEvent(this.logger, 'manual_retry_rejected', {
          requestId,
          workflowRunId: workflow.id,
          workflowType: workflow.workflow_type,
          attemptNumber: workflow.attempt_count,
          errorCode: workflow.last_error_code,
          reason: blockedReason,
        });
        conflict('CONFLICT', 'This workflow failure is not eligible for manual retry.');
      }

      const lead = await this.lockLead(transaction, workflow.lead_id);
      if (!lead) {
        throw new NotFoundException({
          code: 'LEAD_NOT_FOUND',
          message: 'The lead was not found.',
          details: [],
        });
      }

      await transaction.workflowRun.update({
        where: { id: workflow.id },
        data: {
          status: 'PENDING',
          startedAt: null,
          completedAt: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          externalExecutionId: null,
          updatedAt: now,
        },
      });

      if (workflow.workflow_type === 'LEAD_QUALIFICATION') {
        await transaction.lead.update({
          where: { id: lead.id },
          data: { processingStatus: 'RECEIVED', updatedAt: now },
        });
      } else {
        await this.downstreamCompletion.evaluateAfterRetryInTransaction(
          transaction,
          lead.id,
          workflow.id,
          now,
        );
      }

      logOperationalEvent(this.logger, 'manual_retry_accepted', {
        requestId,
        workflowRunId: workflow.id,
        leadId: workflow.lead_id,
        workflowType: workflow.workflow_type,
        workflowVersion: workflow.workflow_version,
        attemptNumber: workflow.attempt_count,
        previousExternalExecutionId: workflow.external_execution_id,
        status: 'PENDING',
        stateTransition: 'FAILED->PENDING',
        errorCode: workflow.last_error_code,
      });
      return { workflowRunId: workflow.id, status: 'PENDING' as const };
    });
  }

  private async lockWorkflow(
    transaction: TransactionClient,
    workflowRunId: string,
  ): Promise<LockedWorkflow | undefined> {
    const rows = await transaction.$queryRaw<LockedWorkflow[]>`
      SELECT id, lead_id, workflow_type, workflow_version, status, idempotency_key,
             result_fingerprint, external_execution_id, attempt_count,
             last_error_code, last_error_message
      FROM workflow_runs
      WHERE id = ${workflowRunId}::uuid
      FOR UPDATE
    `;
    return rows[0];
  }

  private async lockLead(
    transaction: TransactionClient,
    leadId: string,
  ): Promise<{ id: string } | undefined> {
    const rows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM leads WHERE id = ${leadId}::uuid FOR UPDATE
    `;
    return rows[0];
  }
}

import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { SystemClock } from '../leads/domain/clock';
import { PrismaService } from '../prisma/prisma.service';
import { createCrmFingerprint } from './crm-sync-fingerprint';
import { validateCrmSyncPayload } from '../qualification/dto/workflow-payload-validation';
import type { WorkflowResultDto } from '../qualification/dto/workflow-result.dto';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../workflows/workflow-definitions';
import { DownstreamCompletionService } from '../workflows/downstream-completion.service';

type TransactionClient = Prisma.TransactionClient;

interface LockedWorkflowRun {
  id: string;
  lead_id: string;
  workflow_type: string;
  status: string;
  attempt_count: number;
  result_fingerprint: string | null;
}

export interface CrmCallbackResult {
  accepted: true;
  duplicate: boolean;
}

function fail(status: HttpStatus, code: string, message: string): never {
  throw new HttpException({ code, message, details: [] }, status);
}

@Injectable()
export class CrmSyncService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SystemClock) private readonly clock: SystemClock,
    @Inject(DownstreamCompletionService)
    private readonly downstreamCompletion: DownstreamCompletionService,
  ) {}

  async acceptResult(workflowRunId: string, result: WorkflowResultDto): Promise<CrmCallbackResult> {
    if (result.type !== 'CRM_SYNC_COMPLETED') {
      fail(HttpStatus.BAD_REQUEST, 'INVALID_WORKFLOW_RESULT', 'Unsupported CRM result type.');
    }

    const payload = validateCrmSyncPayload(result.payload);
    const fingerprint = createCrmFingerprint({
      hubspotContactId: payload.hubspotContactId,
      hubspotCompanyId: payload.hubspotCompanyId ?? null,
    });
    const now = this.clock.now();

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        fail(HttpStatus.NOT_FOUND, 'WORKFLOW_NOT_FOUND', 'Workflow run was not found.');
      }
      if (workflow.workflow_type !== 'CRM_SYNC') {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'Result does not match the workflow type.',
        );
      }

      if (workflow.status === 'SUCCEEDED') {
        if (workflow.result_fingerprint === fingerprint) {
          return { accepted: true, duplicate: true };
        }
        fail(
          HttpStatus.CONFLICT,
          'WORKFLOW_ALREADY_COMPLETED',
          'The workflow already completed with a different result.',
        );
      }

      if (workflow.attempt_count !== result.attemptNumber) {
        fail(HttpStatus.CONFLICT, 'STALE_WORKFLOW_ATTEMPT', 'The workflow attempt is stale.');
      }
      if (workflow.status !== 'RUNNING') {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'The workflow is not accepting results.',
        );
      }

      const lead = await transaction.lead.findUnique({
        where: { id: workflow.lead_id },
        select: { id: true, qualificationTier: true, finalScore: true },
      });
      if (!lead) {
        fail(HttpStatus.NOT_FOUND, 'LEAD_NOT_FOUND', 'The lead was not found.');
      }
      if (lead.qualificationTier !== 'HOT' && lead.qualificationTier !== 'QUALIFIED') {
        fail(
          HttpStatus.CONFLICT,
          'INVALID_WORKFLOW_RESULT',
          'The lead is not eligible for CRM synchronization.',
        );
      }

      await transaction.workflowRun.update({
        where: { id: workflow.id },
        data: {
          status: 'SUCCEEDED',
          resultFingerprint: fingerprint,
          externalExecutionId: result.externalExecutionId,
          completedAt: now,
          updatedAt: now,
        },
      });

      await transaction.lead.update({
        where: { id: lead.id },
        data: {
          hubspotContactId: payload.hubspotContactId,
          hubspotCompanyId: payload.hubspotCompanyId ?? null,
          processingStatus: 'DOWNSTREAM_PROCESSING',
          updatedAt: now,
        },
      });

      await transaction.workflowRun.upsert({
        where: {
          idempotencyKey: workflowIdempotencyKey(
            lead.id,
            'FOLLOW_UP_GENERATION',
            WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
          ),
        },
        create: {
          leadId: lead.id,
          workflowType: 'FOLLOW_UP_GENERATION',
          workflowVersion: WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
          status: 'PENDING',
          attemptCount: 0,
          idempotencyKey: workflowIdempotencyKey(
            lead.id,
            'FOLLOW_UP_GENERATION',
            WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
          ),
          createdAt: now,
          updatedAt: now,
        },
        update: {},
      });

      await transaction.workflowRun.upsert({
        where: {
          idempotencyKey: workflowIdempotencyKey(
            lead.id,
            'SALES_NOTIFICATION',
            WORKFLOW_VERSIONS.SALES_NOTIFICATION,
          ),
        },
        create: {
          leadId: lead.id,
          workflowType: 'SALES_NOTIFICATION',
          workflowVersion: WORKFLOW_VERSIONS.SALES_NOTIFICATION,
          status: 'PENDING',
          attemptCount: 0,
          idempotencyKey: workflowIdempotencyKey(
            lead.id,
            'SALES_NOTIFICATION',
            WORKFLOW_VERSIONS.SALES_NOTIFICATION,
          ),
          createdAt: now,
          updatedAt: now,
        },
        update: {},
      });

      await this.downstreamCompletion.evaluateInTransaction(transaction, lead.id, now);

      return { accepted: true, duplicate: false };
    });
  }

  private async lockWorkflow(
    transaction: TransactionClient,
    workflowRunId: string,
  ): Promise<LockedWorkflowRun | undefined> {
    const rows = await transaction.$queryRaw<LockedWorkflowRun[]>`
      SELECT id, lead_id, workflow_type, status, attempt_count, result_fingerprint
      FROM workflow_runs
      WHERE id = ${workflowRunId}::uuid
      FOR UPDATE
    `;
    return rows[0];
  }
}

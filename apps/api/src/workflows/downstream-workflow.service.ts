import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

import { SystemClock } from '../leads/domain/clock';
import { PrismaService } from '../prisma/prisma.service';
import {
  validateFollowUpGeneratedPayload,
  validateSalesNotificationPayload,
} from '../qualification/dto/workflow-payload-validation';
import type { WorkflowFailureDto } from '../qualification/dto/workflow-failure.dto';
import type { WorkflowResultDto } from '../qualification/dto/workflow-result.dto';
import {
  createFollowUpFingerprint,
  createSalesNotificationFingerprint,
} from './downstream-fingerprint';
import { DownstreamCompletionService } from './downstream-completion.service';

type TransactionClient = Prisma.TransactionClient;

interface LockedWorkflowRun {
  id: string;
  lead_id: string;
  workflow_type: string;
  status: string;
  attempt_count: number;
  result_fingerprint: string | null;
  external_execution_id: string | null;
}

interface LockedLead {
  id: string;
  qualification_tier: string;
  final_score: number | null;
}

export interface DownstreamCallbackResult {
  accepted: true;
  duplicate: boolean;
}

function fail(status: HttpStatus, code: string, message: string): never {
  throw new HttpException({ code, message, details: [] }, status);
}

@Injectable()
export class DownstreamWorkflowService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(SystemClock) private readonly clock: SystemClock,
    @Inject(DownstreamCompletionService)
    private readonly downstreamCompletion: DownstreamCompletionService,
  ) {}

  async acceptResult(
    workflowRunId: string,
    result: WorkflowResultDto,
  ): Promise<DownstreamCallbackResult> {
    if (result.type !== 'FOLLOW_UP_GENERATED' && result.type !== 'SALES_NOTIFICATION_COMPLETED') {
      fail(
        HttpStatus.BAD_REQUEST,
        'INVALID_WORKFLOW_RESULT',
        'Unsupported downstream result type.',
      );
    }

    const followUp = result.type === 'FOLLOW_UP_GENERATED';
    const expectedModel = followUp
      ? this.config.getOrThrow<string>('OPENAI_FOLLOW_UP_MODEL')
      : undefined;
    const expectedPrompt = followUp
      ? this.config.getOrThrow<string>('LEAD_FOLLOW_UP_PROMPT_VERSION')
      : undefined;

    if (followUp && (result.aiModel !== expectedModel || result.promptVersion !== expectedPrompt)) {
      fail(
        HttpStatus.BAD_REQUEST,
        'INVALID_WORKFLOW_RESULT',
        'Workflow provenance does not match configuration.',
      );
    }

    const followUpPayload = followUp ? validateFollowUpGeneratedPayload(result.payload) : undefined;
    const salesPayload = followUp ? undefined : validateSalesNotificationPayload(result.payload);
    const fingerprint = followUp
      ? createFollowUpFingerprint(followUpPayload!.subject, followUpPayload!.body)
      : createSalesNotificationFingerprint(salesPayload!.provider, salesPayload!.messageId ?? null);
    const now = this.clock.now();

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        fail(HttpStatus.NOT_FOUND, 'WORKFLOW_NOT_FOUND', 'Workflow run was not found.');
      }

      const expectedType = followUp ? 'FOLLOW_UP_GENERATION' : 'SALES_NOTIFICATION';
      if (workflow.workflow_type !== expectedType) {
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
      if (workflow.status === 'PENDING') {
        fail(HttpStatus.CONFLICT, 'CONFLICT', 'The workflow is pending a new attempt.');
      }
      if (workflow.status !== 'RUNNING') {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'The workflow is not accepting results.',
        );
      }

      const lead = await this.lockLead(transaction, workflow.lead_id);
      if (!lead) {
        fail(HttpStatus.NOT_FOUND, 'LEAD_NOT_FOUND', 'The lead was not found.');
      }
      if (lead.qualification_tier !== 'HOT' && lead.qualification_tier !== 'QUALIFIED') {
        fail(
          HttpStatus.CONFLICT,
          'INVALID_WORKFLOW_RESULT',
          'The lead is not eligible for downstream processing.',
        );
      }

      if (followUp) {
        await transaction.followUpDraft.create({
          data: {
            leadId: lead.id,
            workflowRunId: workflow.id,
            subject: followUpPayload!.subject,
            body: followUpPayload!.body,
            aiModel: result.aiModel!,
            promptVersion: result.promptVersion!,
            createdAt: now,
            updatedAt: now,
          },
        });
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
      await this.downstreamCompletion.evaluateInTransaction(transaction, lead.id, now);

      return { accepted: true, duplicate: false };
    });
  }

  async acceptFailure(
    workflowRunId: string,
    result: WorkflowFailureDto,
  ): Promise<{ accepted: true; duplicate: boolean; status: 'FAILED' }> {
    const allowedCodes = new Set([
      'NETWORK_TIMEOUT',
      'PROVIDER_RATE_LIMIT',
      'PROVIDER_5XX',
      'PROVIDER_AUTH_ERROR',
      'PROVIDER_VALIDATION_ERROR',
      'OPENAI_TIMEOUT',
      'OPENAI_RATE_LIMIT',
      'OPENAI_PROVIDER_ERROR',
      'INVALID_AI_OUTPUT',
      'SLACK_TIMEOUT',
      'SLACK_RATE_LIMIT',
      'SLACK_PROVIDER_ERROR',
      'SLACK_AUTH_ERROR',
      'INTERNAL_API_UNAVAILABLE',
      'INTERNAL_API_AUTH_ERROR',
      'WORKFLOW_DISPATCH_FAILED',
      'WORKFLOW_STALE',
    ]);
    if (!allowedCodes.has(result.errorCode)) {
      fail(HttpStatus.BAD_REQUEST, 'INVALID_WORKFLOW_RESULT', 'Unsupported workflow error code.');
    }

    const now = this.clock.now();
    const message = [...result.message]
      .map((character) => {
        const code = character.charCodeAt(0);
        return code <= 31 || code === 127 ? ' ' : character;
      })
      .join('')
      .trim()
      .slice(0, 500);

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        fail(HttpStatus.NOT_FOUND, 'WORKFLOW_NOT_FOUND', 'Workflow run was not found.');
      }
      if (
        workflow.workflow_type !== 'FOLLOW_UP_GENERATION' &&
        workflow.workflow_type !== 'SALES_NOTIFICATION'
      ) {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'Failure does not match the workflow type.',
        );
      }
      if (result.attemptNumber < workflow.attempt_count) {
        fail(HttpStatus.CONFLICT, 'STALE_WORKFLOW_ATTEMPT', 'The workflow attempt is stale.');
      }
      if (result.attemptNumber > workflow.attempt_count) {
        fail(HttpStatus.BAD_REQUEST, 'INVALID_WORKFLOW_RESULT', 'The workflow attempt is invalid.');
      }
      if (workflow.status === 'SUCCEEDED') {
        fail(
          HttpStatus.CONFLICT,
          'WORKFLOW_ALREADY_COMPLETED',
          'The workflow already completed successfully.',
        );
      }
      if (workflow.status === 'FAILED') {
        if (workflow.external_execution_id === result.externalExecutionId) {
          return { accepted: true, duplicate: true, status: 'FAILED' as const };
        }
        fail(HttpStatus.CONFLICT, 'WORKFLOW_ALREADY_COMPLETED', 'The workflow already failed.');
      }
      if (workflow.status === 'PENDING') {
        fail(HttpStatus.CONFLICT, 'CONFLICT', 'The workflow is pending a new attempt.');
      }
      if (workflow.status !== 'RUNNING') {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'The workflow is not accepting failures.',
        );
      }

      const lead = await this.lockLead(transaction, workflow.lead_id);
      if (!lead) {
        fail(HttpStatus.NOT_FOUND, 'LEAD_NOT_FOUND', 'The lead was not found.');
      }
      await transaction.workflowRun.update({
        where: { id: workflow.id },
        data: {
          status: 'FAILED',
          completedAt: now,
          externalExecutionId: result.externalExecutionId,
          lastErrorCode: result.errorCode,
          lastErrorMessage: message,
          updatedAt: now,
        },
      });
      await this.downstreamCompletion.evaluateInTransaction(transaction, lead.id, now);

      return { accepted: true, duplicate: false, status: 'FAILED' as const };
    });
  }

  private async lockWorkflow(
    transaction: TransactionClient,
    workflowRunId: string,
  ): Promise<LockedWorkflowRun | undefined> {
    const rows = await transaction.$queryRaw<LockedWorkflowRun[]>`
      SELECT id, lead_id, workflow_type, status, attempt_count, result_fingerprint, external_execution_id
      FROM workflow_runs
      WHERE id = ${workflowRunId}::uuid
      FOR UPDATE
    `;
    return rows[0];
  }

  private async lockLead(
    transaction: TransactionClient,
    leadId: string,
  ): Promise<LockedLead | undefined> {
    const rows = await transaction.$queryRaw<LockedLead[]>`
      SELECT id, qualification_tier, final_score
      FROM leads
      WHERE id = ${leadId}::uuid
      FOR UPDATE
    `;
    return rows[0];
  }
}

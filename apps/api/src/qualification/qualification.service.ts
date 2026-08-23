import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import type { WorkflowFailureDto } from './dto/workflow-failure.dto';
import type { WorkflowResultDto } from './dto/workflow-result.dto';
import { validateAiQualificationPayload } from './dto/workflow-payload-validation';
import { SystemClock } from '../leads/domain/clock';
import { PrismaService } from '../prisma/prisma.service';
import { createQualificationFingerprint } from './domain/qualification-fingerprint';
import { QualificationEvaluationService } from './domain/qualification-evaluation.service';
import type { ValidatedAiInterpretation } from './domain/qualification-types';
import { CrmSyncService } from '../crm/crm-sync.service';
import { DownstreamWorkflowService } from '../workflows/downstream-workflow.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../workflows/workflow-definitions';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function sanitizeMessage(value: string): string {
  return [...value]
    .map((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127 ? ' ' : character;
    })
    .join('')
    .slice(0, 500);
}
type TransactionClient = Prisma.TransactionClient;

interface LockedWorkflowRun {
  id: string;
  lead_id: string;
  workflow_type: string;
  status: string;
  attempt_count: number;
  result_fingerprint: string | null;
  external_execution_id: string | null;
  last_error_code: string | null;
}

export interface QualificationCallbackResult {
  accepted: true;
  duplicate: boolean;
}

function fail(status: HttpStatus, code: string, message: string): never {
  throw new HttpException({ code, message, details: [] }, status);
}

@Injectable()
export class QualificationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(SystemClock) private readonly clock: SystemClock,
    @Inject(QualificationEvaluationService)
    private readonly evaluation: QualificationEvaluationService,
    @Inject(CrmSyncService) private readonly crmSync: CrmSyncService,
    @Inject(DownstreamWorkflowService)
    private readonly downstreamWorkflow: DownstreamWorkflowService,
  ) {}

  async acceptResult(
    workflowRunId: string,
    result: WorkflowResultDto,
  ): Promise<QualificationCallbackResult> {
    if (result.type === 'CRM_SYNC_COMPLETED') {
      return this.crmSync.acceptResult(workflowRunId, result);
    }
    if (result.type === 'FOLLOW_UP_GENERATED' || result.type === 'SALES_NOTIFICATION_COMPLETED') {
      return this.downstreamWorkflow.acceptResult(workflowRunId, result);
    }
    if (result.type !== 'AI_QUALIFICATION_COMPLETED') {
      fail(HttpStatus.BAD_REQUEST, 'INVALID_WORKFLOW_RESULT', 'Unsupported workflow result type.');
    }

    if (!result.aiModel || !result.promptVersion) {
      fail(
        HttpStatus.BAD_REQUEST,
        'INVALID_WORKFLOW_RESULT',
        'Workflow provenance is required for qualification results.',
      );
    }
    const aiModel = result.aiModel;
    const promptVersion = result.promptVersion;

    const expectedModel = this.config.getOrThrow<string>('OPENAI_QUALIFICATION_MODEL');
    const expectedPrompt = this.config.getOrThrow<string>('LEAD_QUALIFICATION_PROMPT_VERSION');
    const rulesVersion = this.config.getOrThrow<string>('QUALIFICATION_RULES_VERSION');
    if (aiModel !== expectedModel || promptVersion !== expectedPrompt) {
      fail(
        HttpStatus.BAD_REQUEST,
        'INVALID_WORKFLOW_RESULT',
        'Workflow provenance does not match configuration.',
      );
    }

    const validatedPayload = validateAiQualificationPayload(result.payload);
    const interpretation: ValidatedAiInterpretation = {
      serviceMatch: validatedPayload.serviceMatch,
      buyingIntent: validatedPayload.buyingIntent,
      problemClarity: validatedPayload.problemClarity,
      urgency: validatedPayload.urgency,
      decisionMakerSignal: validatedPayload.decisionMakerSignal,
      requestSummary: validatedPayload.requestSummary,
      explicitBudgetText: validatedPayload.explicitBudgetText ?? null,
      explicitTimelineText: validatedPayload.explicitTimelineText ?? null,
      explicitServiceText: validatedPayload.explicitServiceText ?? null,
      redFlags: [...validatedPayload.redFlags],
      confidence: validatedPayload.confidence,
    };
    const fingerprint = createQualificationFingerprint(interpretation);
    const now = this.clock.now();

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        fail(HttpStatus.NOT_FOUND, 'WORKFLOW_NOT_FOUND', 'Workflow run was not found.');
      }
      if (workflow.workflow_type !== 'LEAD_QUALIFICATION') {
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

      const lead = await transaction.lead.findUnique({ where: { id: workflow.lead_id } });
      if (!lead) {
        fail(HttpStatus.NOT_FOUND, 'LEAD_NOT_FOUND', 'The lead was not found.');
      }

      const potentialDuplicate = await this.hasPotentialDuplicate(transaction, lead);
      const evaluation = this.evaluation.evaluate(lead, interpretation, potentialDuplicate, now);
      const qualification = await transaction.leadQualification.create({
        data: {
          leadId: lead.id,
          serviceMatch: interpretation.serviceMatch,
          buyingIntent: interpretation.buyingIntent,
          problemClarity: interpretation.problemClarity,
          urgency: interpretation.urgency,
          decisionMakerSignal: interpretation.decisionMakerSignal,
          requestSummary: interpretation.requestSummary,
          explicitBudgetText: interpretation.explicitBudgetText,
          explicitTimelineText: interpretation.explicitTimelineText,
          explicitServiceText: interpretation.explicitServiceText,
          aiConfidence: interpretation.confidence,
          serviceFitScore: evaluation.score.serviceFitScore,
          budgetScore: evaluation.score.budgetScore,
          intentScore: evaluation.score.intentScore,
          timelineScore: evaluation.score.timelineScore,
          companyFitScore: evaluation.score.companyFitScore,
          submissionQualityScore: evaluation.score.submissionQualityScore,
          totalScore: evaluation.score.totalScore,
          automatedTier: evaluation.tier,
          aiModel,
          promptVersion,
          qualificationRulesVersion: rulesVersion,
          createdAt: now,
        },
      });

      await transaction.auditLog.create({
        data: {
          leadId: lead.id,
          actorType: 'SYSTEM',
          actorId: null,
          eventType: 'AI_ANALYSIS_COMPLETED',
          metadata: { workflowRunId, attemptNumber: result.attemptNumber, fingerprint },
          createdAt: now,
        },
      });
      await transaction.auditLog.create({
        data: {
          leadId: lead.id,
          actorType: 'SYSTEM',
          actorId: null,
          eventType: 'QUALIFICATION_CALCULATED',
          metadata: {
            qualificationId: qualification.id,
            totalScore: evaluation.score.totalScore,
            automatedTier: evaluation.tier,
          },
          createdAt: now,
        },
      });

      for (const flag of evaluation.flags) {
        const persistedFlag = await transaction.qualificationFlag.create({
          data: {
            leadId: lead.id,
            qualificationId: qualification.id,
            type: flag.type,
            severity: flag.severity,
            description: flag.description,
            resolved: false,
            createdAt: now,
          },
        });
        await transaction.auditLog.create({
          data: {
            leadId: lead.id,
            actorType: 'SYSTEM',
            actorId: null,
            eventType: 'QUALIFICATION_FLAG_CREATED',
            metadata: {
              qualificationId: qualification.id,
              qualificationFlagId: persistedFlag.id,
              type: flag.type,
              severity: flag.severity,
            },
            createdAt: now,
          },
        });
      }

      if (evaluation.tier === 'NEEDS_REVIEW') {
        await transaction.auditLog.create({
          data: {
            leadId: lead.id,
            actorType: 'SYSTEM',
            actorId: null,
            eventType: 'HUMAN_REVIEW_REQUESTED',
            metadata: { qualificationId: qualification.id },
            createdAt: now,
          },
        });
      }

      await transaction.lead.update({
        where: { id: lead.id },
        data: {
          finalScore: evaluation.score.totalScore,
          qualificationTier: evaluation.tier,
          processingStatus: evaluation.processingStatus,
          updatedAt: now,
        },
      });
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

      if (evaluation.tier === 'HOT' || evaluation.tier === 'QUALIFIED') {
        await transaction.workflowRun.create({
          data: {
            leadId: lead.id,
            workflowType: 'CRM_SYNC',
            workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
            status: 'PENDING',
            attemptCount: 0,
            idempotencyKey: workflowIdempotencyKey(lead.id, 'CRM_SYNC', WORKFLOW_VERSIONS.CRM_SYNC),
            createdAt: now,
            updatedAt: now,
          },
        });
      }

      return { accepted: true, duplicate: false };
    });
  }

  async acceptFailure(
    workflowRunId: string,
    result: WorkflowFailureDto,
  ): Promise<{ accepted: true; duplicate: boolean; status: 'FAILED' }> {
    const existingWorkflow = await this.prisma.workflowRun.findUnique({
      where: { id: workflowRunId },
      select: { workflowType: true },
    });
    if (
      existingWorkflow?.workflowType === 'FOLLOW_UP_GENERATION' ||
      existingWorkflow?.workflowType === 'SALES_NOTIFICATION'
    ) {
      return this.downstreamWorkflow.acceptFailure(workflowRunId, result);
    }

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
      'HUBSPOT_TIMEOUT',
      'HUBSPOT_RATE_LIMIT',
      'HUBSPOT_PROVIDER_ERROR',
      'HUBSPOT_AUTH_ERROR',
      'HUBSPOT_VALIDATION_ERROR',
      'INTERNAL_API_UNAVAILABLE',
      'INTERNAL_API_AUTH_ERROR',
      'WORKFLOW_DISPATCH_FAILED',
      'WORKFLOW_STALE',
    ]);
    if (!allowedCodes.has(result.errorCode)) {
      fail(HttpStatus.BAD_REQUEST, 'INVALID_WORKFLOW_RESULT', 'Unsupported workflow error code.');
    }

    const now = this.clock.now();
    const message = sanitizeMessage(result.message).trim();

    return this.prisma.$transaction(async (transaction) => {
      const workflow = await this.lockWorkflow(transaction, workflowRunId);
      if (!workflow) {
        fail(HttpStatus.NOT_FOUND, 'WORKFLOW_NOT_FOUND', 'Workflow run was not found.');
      }
      if (
        workflow.workflow_type !== 'LEAD_QUALIFICATION' &&
        workflow.workflow_type !== 'CRM_SYNC'
      ) {
        fail(
          HttpStatus.BAD_REQUEST,
          'INVALID_WORKFLOW_RESULT',
          'Result does not match the workflow type.',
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

      const lead = await transaction.lead.findUnique({
        where: { id: workflow.lead_id },
        select: { id: true },
      });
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
      await transaction.lead.update({
        where: { id: lead.id },
        data: { processingStatus: 'FAILED', updatedAt: now },
      });

      return { accepted: true, duplicate: false, status: 'FAILED' as const };
    });
  }

  private async lockWorkflow(
    transaction: TransactionClient,
    workflowRunId: string,
  ): Promise<LockedWorkflowRun | undefined> {
    const rows = await transaction.$queryRaw<
      LockedWorkflowRun[]
    >`      SELECT id, lead_id, workflow_type, status, attempt_count, result_fingerprint, external_execution_id, last_error_code
      FROM workflow_runs
      WHERE id = ${workflowRunId}::uuid
      FOR UPDATE
    `;
    return rows[0];
  }

  private async hasPotentialDuplicate(
    transaction: TransactionClient,
    lead: {
      id: string;
      email: string;
      companyDomain: string;
      requestedService: string;
      projectDescriptionHash: string;
      createdAt: Date;
    },
  ): Promise<boolean> {
    const windowStart = new Date(lead.createdAt.getTime() - THIRTY_DAYS_MS);
    const previousLead = await transaction.lead.findFirst({
      where: {
        id: { not: lead.id },
        createdAt: { gte: windowStart, lt: lead.createdAt },
        OR: [
          {
            email: lead.email,
            OR: [
              { requestedService: { not: lead.requestedService as never } },
              { projectDescriptionHash: { not: lead.projectDescriptionHash } },
            ],
          },
          {
            companyDomain: lead.companyDomain,
            requestedService: lead.requestedService as never,
            projectDescriptionHash: lead.projectDescriptionHash,
            email: { not: lead.email },
          },
        ],
      },
      select: { id: true },
    });
    return previousLead !== null;
  }
}

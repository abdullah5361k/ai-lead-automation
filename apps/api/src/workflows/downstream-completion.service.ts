import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, ProcessingStatus } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

type TransactionClient = Prisma.TransactionClient;

const REQUIRED_DOWNSTREAM_TYPES = [
  'CRM_SYNC',
  'FOLLOW_UP_GENERATION',
  'SALES_NOTIFICATION',
] as const;

@Injectable()
export class DownstreamCompletionService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async evaluate(leadId: string, now: Date): Promise<ProcessingStatus> {
    return this.prisma.$transaction((transaction) =>
      this.evaluateInTransaction(transaction, leadId, now),
    );
  }

  async evaluateInTransaction(
    transaction: TransactionClient,
    leadId: string,
    now: Date,
  ): Promise<ProcessingStatus> {
    return this.evaluateWithExcludedWorkflow(transaction, leadId, undefined, now);
  }

  async evaluateAfterRetryInTransaction(
    transaction: TransactionClient,
    leadId: string,
    retriedWorkflowId: string,
    now: Date,
  ): Promise<ProcessingStatus> {
    return this.evaluateWithExcludedWorkflow(transaction, leadId, retriedWorkflowId, now);
  }

  private async evaluateWithExcludedWorkflow(
    transaction: TransactionClient,
    leadId: string,
    excludedWorkflowId: string | undefined,
    now: Date,
  ): Promise<ProcessingStatus> {
    const workflows = await transaction.workflowRun.findMany({
      where: { leadId, workflowType: { in: [...REQUIRED_DOWNSTREAM_TYPES] } },
      select: { id: true, workflowType: true, status: true },
    });
    const status: ProcessingStatus = workflows.some(
      (workflow) => workflow.id !== excludedWorkflowId && workflow.status === 'FAILED',
    )
      ? 'FAILED'
      : REQUIRED_DOWNSTREAM_TYPES.every((type) =>
            workflows.some(
              (workflow) => workflow.workflowType === type && workflow.status === 'SUCCEEDED',
            ),
          )
        ? 'COMPLETED'
        : 'DOWNSTREAM_PROCESSING';

    await transaction.lead.update({
      where: { id: leadId },
      data: { processingStatus: status, updatedAt: now },
    });
    return status;
  }
}

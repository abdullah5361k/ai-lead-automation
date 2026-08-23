import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../workflows/workflow-definitions';
import type { AdminPrincipal } from '../common/auth/admin-principal';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ReviewDecisionDto } from './dto/review-decision.dto';

interface LockedLead {
  id: string;
  qualification_tier: string;
  processing_status: string;
}

function reviewNotAllowed(): ConflictException {
  return new ConflictException({
    code: 'REVIEW_NOT_ALLOWED',
    message: 'This review is no longer available.',
    details: [],
  });
}

function leadNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'LEAD_NOT_FOUND',
    message: 'The lead was not found.',
    details: [],
  });
}

@Injectable()
export class AdminReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async decide(
    leadId: string,
    dto: ReviewDecisionDto,
    reviewer: AdminPrincipal,
  ): Promise<{
    leadId: string;
    qualificationTier: 'HOT' | 'QUALIFIED' | 'LOW_FIT';
    processingStatus: 'DOWNSTREAM_PROCESSING' | 'COMPLETED';
  }> {
    const now = new Date();

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const lockedLeads = await transaction.$queryRaw<LockedLead[]>`
          SELECT id, qualification_tier, processing_status
          FROM leads
          WHERE id = ${leadId}::uuid
          FOR UPDATE
        `;
        const lead = lockedLeads[0];
        if (!lead) throw leadNotFound();

        const qualification = await transaction.leadQualification.findUnique({
          where: { id: dto.qualificationId },
          select: {
            id: true,
            leadId: true,
            automatedTier: true,
            totalScore: true,
          },
        });
        const latestQualification = await transaction.leadQualification.findFirst({
          where: { leadId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, automatedTier: true },
        });

        if (
          !qualification ||
          qualification.leadId !== leadId ||
          !latestQualification ||
          latestQualification.id !== qualification.id ||
          latestQualification.automatedTier !== 'NEEDS_REVIEW' ||
          lead.qualification_tier !== 'NEEDS_REVIEW' ||
          lead.processing_status !== 'WAITING_FOR_REVIEW'
        ) {
          throw reviewNotAllowed();
        }

        const existingReview = await transaction.leadReview.findUnique({
          where: { qualificationId: qualification.id },
          select: { id: true },
        });
        if (existingReview) throw reviewNotAllowed();

        await transaction.leadReview.create({
          data: {
            leadId,
            qualificationId: qualification.id,
            automatedTier: qualification.automatedTier,
            calculatedScore: qualification.totalScore,
            humanDecision: dto.decision,
            reviewerId: reviewer.id,
            reason: dto.reason,
            createdAt: now,
          },
        });

        await transaction.qualificationFlag.updateMany({
          where: {
            qualificationId: qualification.id,
            severity: 'REVIEW_REQUIRED',
            resolved: false,
          },
          data: {
            resolved: true,
            resolvedBy: reviewer.id,
            resolvedAt: now,
          },
        });

        if (dto.decision === 'HOT' || dto.decision === 'QUALIFIED') {
          const idempotencyKey = workflowIdempotencyKey(
            leadId,
            'CRM_SYNC',
            WORKFLOW_VERSIONS.CRM_SYNC,
          );
          const existingCrmWorkflow = await transaction.workflowRun.findUnique({
            where: { idempotencyKey },
            select: { id: true },
          });
          if (!existingCrmWorkflow) {
            await transaction.workflowRun.create({
              data: {
                leadId,
                workflowType: 'CRM_SYNC',
                workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
                status: 'PENDING',
                attemptCount: 0,
                idempotencyKey,
                createdAt: now,
                updatedAt: now,
              },
            });
          }

          await transaction.lead.update({
            where: { id: leadId },
            data: {
              qualificationTier: dto.decision,
              processingStatus: 'DOWNSTREAM_PROCESSING',
              updatedAt: now,
            },
          });

          return {
            leadId,
            qualificationTier: dto.decision,
            processingStatus: 'DOWNSTREAM_PROCESSING',
          };
        }

        await transaction.lead.update({
          where: { id: leadId },
          data: {
            qualificationTier: 'LOW_FIT',
            processingStatus: 'COMPLETED',
            updatedAt: now,
          },
        });

        return {
          leadId,
          qualificationTier: 'LOW_FIT',
          processingStatus: 'COMPLETED',
        };
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw reviewNotAllowed();
      }
      throw error;
    }
  }
}

import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';

function leadNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'LEAD_NOT_FOUND',
    message: 'The lead was not found.',
    details: [],
  });
}

const qualificationSelect = {
  id: true,
  serviceMatch: true,
  buyingIntent: true,
  problemClarity: true,
  urgency: true,
  decisionMakerSignal: true,
  requestSummary: true,
  explicitBudgetText: true,
  explicitTimelineText: true,
  explicitServiceText: true,
  aiConfidence: true,
  serviceFitScore: true,
  budgetScore: true,
  intentScore: true,
  timelineScore: true,
  companyFitScore: true,
  submissionQualityScore: true,
  totalScore: true,
  automatedTier: true,
  aiModel: true,
  promptVersion: true,
  qualificationRulesVersion: true,
  createdAt: true,
  flags: {
    orderBy: { createdAt: 'asc' as const },
    select: {
      id: true,
      type: true,
      severity: true,
      description: true,
      resolved: true,
      resolvedBy: true,
      resolvedAt: true,
      createdAt: true,
    },
  },
} as const;

type QualificationRecord = Prisma.LeadQualificationGetPayload<{
  select: typeof qualificationSelect;
}>;

interface AdminLeadRecord {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  companyName: string;
  companyWebsite: string;
  companyDomain: string;
  industry: string;
  companySize: string;
  requestedService: string;
  budgetRange: string;
  timeline: string;
  projectDescription: string;
  qualificationTier: string;
  processingStatus: string;
  finalScore: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

function serializeQualification(qualification: QualificationRecord | null | undefined) {
  if (!qualification) return null;
  return {
    qualificationId: qualification.id,
    aiInterpretation: {
      serviceMatch: qualification.serviceMatch,
      buyingIntent: qualification.buyingIntent,
      problemClarity: qualification.problemClarity,
      urgency: qualification.urgency,
      decisionMakerSignal: qualification.decisionMakerSignal,
      requestSummary: qualification.requestSummary,
      explicitBudgetText: qualification.explicitBudgetText,
      explicitTimelineText: qualification.explicitTimelineText,
      explicitServiceText: qualification.explicitServiceText,
    },
    confidence: qualification.aiConfidence,
    scoreBreakdown: {
      serviceFitScore: qualification.serviceFitScore,
      budgetScore: qualification.budgetScore,
      intentScore: qualification.intentScore,
      timelineScore: qualification.timelineScore,
      companyFitScore: qualification.companyFitScore,
      submissionQualityScore: qualification.submissionQualityScore,
    },
    totalScore: qualification.totalScore,
    automatedTier: qualification.automatedTier,
    aiModel: qualification.aiModel,
    promptVersion: qualification.promptVersion,
    qualificationRulesVersion: qualification.qualificationRulesVersion,
    createdAt: qualification.createdAt,
    flags: qualification.flags,
  };
}

function serializeLead(lead: AdminLeadRecord) {
  return {
    id: lead.id,
    firstName: lead.firstName,
    lastName: lead.lastName,
    email: lead.email,
    phone: lead.phone,
    companyName: lead.companyName,
    companyWebsite: lead.companyWebsite,
    companyDomain: lead.companyDomain,
    industry: lead.industry,
    companySize: lead.companySize,
    requestedService: lead.requestedService,
    budgetRange: lead.budgetRange,
    timeline: lead.timeline,
    projectDescription: lead.projectDescription,
    qualificationTier: lead.qualificationTier,
    processingStatus: lead.processingStatus,
    finalScore: lead.finalScore,
    createdAt: lead.createdAt,
    updatedAt: lead.updatedAt,
  };
}

@Injectable()
export class AdminReadService {
  constructor(private readonly prisma: PrismaService) {}

  async getReviewQueue() {
    const leads = await this.prisma.lead.findMany({
      where: {
        qualificationTier: 'NEEDS_REVIEW',
        processingStatus: 'WAITING_FOR_REVIEW',
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        companyName: true,
        requestedService: true,
        qualificationTier: true,
        processingStatus: true,
        qualifications: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: {
            id: true,
            totalScore: true,
            aiConfidence: true,
            automatedTier: true,
            reviews: { select: { id: true }, take: 1 },
            flags: {
              orderBy: { createdAt: 'asc' },
              select: { type: true, severity: true, description: true, resolved: true },
            },
          },
        },
      },
    });

    return {
      items: leads.flatMap((lead) => {
        const qualification = lead.qualifications[0];
        if (
          !qualification ||
          qualification.automatedTier !== 'NEEDS_REVIEW' ||
          qualification.reviews.length > 0
        ) {
          return [];
        }

        return [
          {
            leadId: lead.id,
            qualificationId: qualification.id,
            companyName: lead.companyName,
            requestedService: lead.requestedService,
            qualificationTier: lead.qualificationTier,
            processingStatus: lead.processingStatus,
            totalScore: qualification.totalScore,
            aiConfidence: qualification.aiConfidence,
            flags: qualification.flags,
          },
        ];
      }),
    };
  }

  async getReviewDetail(leadId: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        companyName: true,
        companyWebsite: true,
        companyDomain: true,
        industry: true,
        companySize: true,
        requestedService: true,
        budgetRange: true,
        timeline: true,
        projectDescription: true,
        qualificationTier: true,
        processingStatus: true,
        finalScore: true,
        qualifications: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: qualificationSelect,
        },
        reviews: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: {
            id: true,
            qualificationId: true,
            automatedTier: true,
            calculatedScore: true,
            humanDecision: true,
            reviewerId: true,
            reason: true,
            createdAt: true,
          },
        },
      },
    });
    if (!lead) throw leadNotFound();

    return {
      lead: serializeLead(lead),
      qualification: serializeQualification(lead.qualifications[0]),
      latestReview: lead.reviews[0] ?? null,
    };
  }

  async getLeadDetail(leadId: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        companyName: true,
        companyWebsite: true,
        companyDomain: true,
        industry: true,
        companySize: true,
        requestedService: true,
        budgetRange: true,
        timeline: true,
        projectDescription: true,
        qualificationTier: true,
        processingStatus: true,
        finalScore: true,
        createdAt: true,
        updatedAt: true,
        qualifications: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: qualificationSelect,
        },
        reviews: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            qualificationId: true,
            automatedTier: true,
            calculatedScore: true,
            humanDecision: true,
            reviewerId: true,
            reason: true,
            createdAt: true,
          },
        },
        workflowRuns: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
        },
        followUpDrafts: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: {
            id: true,
            workflowRunId: true,
            subject: true,
            body: true,
            aiModel: true,
            promptVersion: true,
            createdAt: true,
          },
        },
        auditLogs: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            actorType: true,
            actorId: true,
            eventType: true,
            metadata: true,
            createdAt: true,
          },
        },
      },
    });
    if (!lead) throw leadNotFound();

    return {
      lead: serializeLead(lead),
      qualifications: lead.qualifications.map(serializeQualification),
      latestReview: lead.reviews[0] ?? null,
      reviews: lead.reviews,
      workflowRuns: lead.workflowRuns,
      latestFollowUpDraft: lead.followUpDrafts[0] ?? null,
      auditHistory: lead.auditLogs,
    };
  }

  async getWorkflowDetail(workflowRunId: string) {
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
    return {
      workflowRunId: workflow.id,
      ...workflow,
    };
  }
}

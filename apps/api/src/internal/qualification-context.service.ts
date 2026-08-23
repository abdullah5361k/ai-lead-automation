import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class QualificationContextService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async get(leadId: string) {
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
        industry: true,
        companySize: true,
        requestedService: true,
        budgetRange: true,
        timeline: true,
        projectDescription: true,
      },
    });

    if (!lead) {
      throw new NotFoundException({
        code: 'LEAD_NOT_FOUND',
        message: 'The lead was not found.',
        details: [],
      });
    }

    return {
      leadId: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      phone: lead.phone,
      companyName: lead.companyName,
      companyWebsite: lead.companyWebsite,
      industry: lead.industry,
      companySize: lead.companySize,
      requestedService: lead.requestedService,
      budgetRange: lead.budgetRange,
      timeline: lead.timeline,
      projectDescription: lead.projectDescription,
    };
  }

  async getCrm(leadId: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        companyName: true,
        companyDomain: true,
        requestedService: true,
        budgetRange: true,
        timeline: true,
        qualificationTier: true,
        finalScore: true,
        qualifications: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { requestSummary: true },
        },
      },
    });

    if (!lead) {
      throw new NotFoundException({
        code: 'LEAD_NOT_FOUND',
        message: 'The lead was not found.',
        details: [],
      });
    }

    if (
      (lead.qualificationTier !== 'HOT' && lead.qualificationTier !== 'QUALIFIED') ||
      lead.finalScore === null ||
      lead.qualifications.length === 0
    ) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'The lead is not eligible for CRM synchronization.',
        details: [],
      });
    }

    return {
      leadId: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      email: lead.email,
      phone: lead.phone,
      companyName: lead.companyName,
      companyDomain: lead.companyDomain,
      requestedService: lead.requestedService,
      budgetRange: lead.budgetRange,
      timeline: lead.timeline,
      qualificationTier: lead.qualificationTier,
      finalScore: lead.finalScore,
      requestSummary: lead.qualifications[0]!.requestSummary,
      leadSource: 'AI Lead Automation Demo',
    };
  }

  async getFollowUp(leadId: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        companyName: true,
        requestedService: true,
        budgetRange: true,
        timeline: true,
        projectDescription: true,
        qualificationTier: true,
        qualifications: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { requestSummary: true },
        },
      },
    });

    if (!lead) {
      throw new NotFoundException({
        code: 'LEAD_NOT_FOUND',
        message: 'The lead was not found.',
        details: [],
      });
    }
    if (
      (lead.qualificationTier !== 'HOT' && lead.qualificationTier !== 'QUALIFIED') ||
      lead.qualifications.length === 0
    ) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'The lead is not eligible for follow-up generation.',
        details: [],
      });
    }

    return {
      leadId: lead.id,
      firstName: lead.firstName,
      lastName: lead.lastName,
      companyName: lead.companyName,
      requestedService: lead.requestedService,
      budgetRange: lead.budgetRange,
      timeline: lead.timeline,
      projectDescription: lead.projectDescription,
      requestSummary: lead.qualifications[0]!.requestSummary,
    };
  }

  async getNotification(leadId: string) {
    const lead = await this.prisma.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        companyName: true,
        requestedService: true,
        finalScore: true,
        qualificationTier: true,
        budgetRange: true,
        timeline: true,
        hubspotContactId: true,
        hubspotCompanyId: true,
        qualifications: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { aiConfidence: true, requestSummary: true },
        },
        workflowRuns: {
          where: { workflowType: 'SALES_NOTIFICATION' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true },
        },
      },
    });

    if (!lead) {
      throw new NotFoundException({
        code: 'LEAD_NOT_FOUND',
        message: 'The lead was not found.',
        details: [],
      });
    }
    if (
      (lead.qualificationTier !== 'HOT' && lead.qualificationTier !== 'QUALIFIED') ||
      lead.finalScore === null ||
      lead.qualifications.length === 0 ||
      lead.workflowRuns.length === 0
    ) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'The lead is not eligible for sales notification.',
        details: [],
      });
    }

    return {
      leadId: lead.id,
      companyName: lead.companyName,
      requestedService: lead.requestedService,
      finalScore: lead.finalScore,
      aiConfidence: lead.qualifications[0]!.aiConfidence,
      budgetRange: lead.budgetRange,
      timeline: lead.timeline,
      requestSummary: lead.qualifications[0]!.requestSummary,
      hubspotContactId: lead.hubspotContactId,
      hubspotCompanyId: lead.hubspotCompanyId,
      internalLeadReference: lead.id,
      workflowRunId: lead.workflowRuns[0]!.id,
      priority: lead.qualificationTier === 'HOT' ? 'HIGH' : 'NORMAL',
    };
  }
}

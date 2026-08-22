import { Inject, Injectable, NotFoundException } from '@nestjs/common';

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
}

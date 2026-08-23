import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import type { CreateLeadDto } from './dto/create-lead.dto';
import { createAdvisoryLockKey } from './domain/advisory-lock';
import { SystemClock } from './domain/clock';
import { normalizeLeadInput } from './domain/lead-normalization';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../workflows/workflow-definitions';
const EXACT_DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface CreateLeadResult {
  id: string;
  accepted: true;
  duplicate: boolean;
}

type TransactionClient = Prisma.TransactionClient;

@Injectable()
export class LeadsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SystemClock) private readonly clock: SystemClock,
  ) {}

  async create(dto: CreateLeadDto): Promise<CreateLeadResult> {
    const normalized = normalizeLeadInput(dto);
    const now = this.clock.now();
    const duplicateSince = new Date(now.getTime() - EXACT_DUPLICATE_WINDOW_MS);

    return this.prisma.$transaction(async (transaction) => {
      await this.acquireDuplicateLock(
        transaction,
        normalized.email,
        dto.requestedService,
        normalized.projectDescriptionHash,
      );

      const existingLead = await transaction.lead.findFirst({
        where: {
          email: normalized.email,
          requestedService: dto.requestedService,
          projectDescriptionHash: normalized.projectDescriptionHash,
          createdAt: { gte: duplicateSince },
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });

      if (existingLead) {
        await transaction.auditLog.create({
          data: {
            leadId: existingLead.id,
            actorType: 'SYSTEM',
            actorId: null,
            eventType: 'EXACT_DUPLICATE_DETECTED',
            metadata: {},
            createdAt: now,
          },
        });

        return { id: existingLead.id, accepted: true, duplicate: true };
      }

      const lead = await transaction.lead.create({
        data: {
          firstName: dto.firstName,
          lastName: dto.lastName,
          email: normalized.email,
          phone: normalized.phone,
          companyName: dto.companyName,
          companyWebsite: dto.companyWebsite,
          companyDomain: normalized.companyDomain,
          industry: dto.industry,
          companySize: dto.companySize,
          requestedService: dto.requestedService,
          budgetRange: dto.budgetRange,
          timeline: dto.timeline,
          projectDescription: dto.projectDescription,
          projectDescriptionHash: normalized.projectDescriptionHash,
          createdAt: now,
          updatedAt: now,
        },
        select: { id: true },
      });

      await transaction.auditLog.create({
        data: {
          leadId: lead.id,
          actorType: 'SYSTEM',
          actorId: null,
          eventType: 'LEAD_CREATED',
          metadata: {},
          createdAt: now,
        },
      });

      await transaction.workflowRun.create({
        data: {
          leadId: lead.id,
          workflowType: 'LEAD_QUALIFICATION',
          workflowVersion: WORKFLOW_VERSIONS.LEAD_QUALIFICATION,
          status: 'PENDING',
          attemptCount: 0,
          idempotencyKey: workflowIdempotencyKey(
            lead.id,
            'LEAD_QUALIFICATION',
            WORKFLOW_VERSIONS.LEAD_QUALIFICATION,
          ),
          createdAt: now,
          updatedAt: now,
        },
      });

      return { id: lead.id, accepted: true, duplicate: false };
    });
  }

  private async acquireDuplicateLock(
    transaction: TransactionClient,
    normalizedEmail: string,
    requestedService: string,
    projectDescriptionHash: string,
  ): Promise<void> {
    const lockKey = createAdvisoryLockKey(
      normalizedEmail,
      requestedService,
      projectDescriptionHash,
    );
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
  }
}

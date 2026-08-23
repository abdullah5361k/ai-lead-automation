import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { captureRawBody } from '../src/common/http/raw-body';
import { createSignedHeaders } from '../src/common/service-auth/hmac';
import { PrismaService } from '../src/prisma/prisma.service';

const description = 'Need an inbound automation system for our sales team.';

function leadPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Sarah',
    lastName: 'Jones',
    email: 'sarah@example.com',
    companyName: 'Example Inc',
    companyWebsite: 'https://www.example.com',
    industry: 'Software',
    companySize: 'FROM_11_TO_50',
    requestedService: 'AI_AUTOMATION',
    budgetRange: 'ABOVE_15000',
    timeline: 'WITHIN_2_WEEKS',
    projectDescription: description,
    ...overrides,
  };
}

function interpretation(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    serviceMatch: 'HIGH',
    buyingIntent: 'HIGH',
    problemClarity: 'HIGH',
    urgency: 'HIGH',
    decisionMakerSignal: 'HIGH',
    requestSummary: 'A clear automation request.',
    explicitBudgetText: null,
    explicitTimelineText: null,
    explicitServiceText: 'automation',
    redFlags: [],
    confidence: 0.9,
    ...overrides,
  };
}

describe('Milestone 2 qualification callback', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let prisma: PrismaService;

  async function createApp() {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nestApp = moduleRef.createNestApplication();
    nestApp.use(json({ limit: '16kb', verify: captureRawBody }));
    nestApp.useGlobalFilters(new ApiExceptionFilter());
    nestApp.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await nestApp.init();
    return nestApp;
  }

  async function createRunningLead(overrides: Record<string, unknown> = {}) {
    const response = await request(app.getHttpServer())
      .post('/api/leads')
      .send(leadPayload(overrides));
    expect(response.status).toBe(HttpStatus.CREATED);
    const workflow = await prisma.workflowRun.findFirstOrThrow({
      where: { leadId: response.body.id },
    });
    await prisma.workflowRun.update({
      where: { id: workflow.id },
      data: { status: 'RUNNING', attemptCount: 1, startedAt: new Date('2030-01-01T00:00:00.000Z') },
    });
    return { leadId: response.body.id as string, workflowId: workflow.id };
  }

  async function callback(workflowId: string, overrides: Record<string, unknown> = {}) {
    const { payload: payloadOverride, ...envelopeOverrides } = overrides;
    const envelope = {
      type: 'AI_QUALIFICATION_COMPLETED',
      externalExecutionId: 'fixture-execution-1',
      attemptNumber: 1,
      aiModel: 'test-qualification-model',
      promptVersion: 'lead-qualification-v1',
      payload: { ...interpretation(), ...(payloadOverride as Record<string, unknown> | undefined) },
      ...envelopeOverrides,
    };
    const body = JSON.stringify(envelope);
    const headers = createSignedHeaders(
      'POST',
      '/internal/workflows/' + workflowId + '/result',
      Buffer.from(body),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    return request(app.getHttpServer())
      .post('/internal/workflows/' + workflowId + '/result')
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
  }

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
  });
  beforeEach(async () => {
    await prisma.leadReview.deleteMany();
    await prisma.followUpDraft.deleteMany();
    await prisma.qualificationFlag.deleteMany();
    await prisma.leadQualification.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.workflowRun.deleteMany();
    await prisma.lead.deleteMany();
  });
  afterAll(async () => {
    await app.close();
  });

  it('rolls back qualification and lead changes when a later transaction write fails', async () => {
    const { leadId } = await createRunningLead();
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.leadQualification.create({
          data: {
            leadId,
            serviceMatch: 'HIGH',
            buyingIntent: 'HIGH',
            problemClarity: 'HIGH',
            urgency: 'HIGH',
            decisionMakerSignal: 'HIGH',
            requestSummary: 'Rollback test',
            explicitBudgetText: null,
            explicitTimelineText: null,
            explicitServiceText: null,
            aiConfidence: 0.9,
            serviceFitScore: 30,
            budgetScore: 25,
            intentScore: 20,
            timelineScore: 10,
            companyFitScore: 10,
            submissionQualityScore: 5,
            totalScore: 100,
            automatedTier: 'HOT',
            aiModel: 'test-qualification-model',
            promptVersion: 'lead-qualification-v1',
            qualificationRulesVersion: 'qualification-rules-v1',
          },
        });
        await transaction.lead.update({ where: { id: leadId }, data: { finalScore: 101 } });
      }),
    ).rejects.toThrow();
    expect(await prisma.leadQualification.count()).toBe(0);
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { finalScore: true } }),
    ).toEqual({ finalScore: null });
  });

  it('accepts a valid result and persists the qualification transaction', async () => {
    const { leadId, workflowId } = await createRunningLead();
    const response = await callback(workflowId);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accepted: true, duplicate: false });
    await expect(prisma.leadQualification.count()).resolves.toBe(1);
    await expect(prisma.qualificationFlag.count()).resolves.toBe(0);
    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { finalScore: true, qualificationTier: true, processingStatus: true },
      }),
    ).resolves.toEqual({
      finalScore: 100,
      qualificationTier: 'HOT',
      processingStatus: 'DOWNSTREAM_PROCESSING',
    });
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflowId },
        select: { status: true, attemptCount: true, resultFingerprint: true },
      }),
    ).resolves.toMatchObject({
      status: 'SUCCEEDED',
      attemptCount: 1,
      resultFingerprint: expect.any(String),
    });
    expect(await prisma.auditLog.count({ where: { eventType: 'AI_ANALYSIS_COMPLETED' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { eventType: 'QUALIFICATION_CALCULATED' } })).toBe(
      1,
    );
  });

  it('returns duplicate true for an equivalent completed callback', async () => {
    const { workflowId } = await createRunningLead();
    await callback(workflowId);
    const duplicate = await callback(workflowId, {
      externalExecutionId: 'different-operational-id',
    });
    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toEqual({ accepted: true, duplicate: true });
    expect(await prisma.leadQualification.count()).toBe(1);
  });

  it('rejects a materially different completed result', async () => {
    const { workflowId } = await createRunningLead();
    await callback(workflowId);
    const conflicting = await callback(workflowId, {
      payload: interpretation({ requestSummary: 'Different business result.' }),
    });
    expect(conflicting.status).toBe(409);
    expect(conflicting.body.error.code).toBe('WORKFLOW_ALREADY_COMPLETED');
    expect(await prisma.leadQualification.count()).toBe(1);
  });

  it('rejects a stale attempt', async () => {
    const { workflowId } = await createRunningLead();
    await prisma.workflowRun.update({ where: { id: workflowId }, data: { attemptCount: 2 } });
    const response = await callback(workflowId);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STALE_WORKFLOW_ATTEMPT');
    expect(await prisma.leadQualification.count()).toBe(0);
  });

  it('rejects unknown callback properties and invalid AI output without persistence', async () => {
    const { workflowId } = await createRunningLead();
    const response = await callback(workflowId, {
      payload: { ...interpretation(), finalScore: 100 },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WORKFLOW_RESULT');
    expect(await prisma.leadQualification.count()).toBe(0);
  });

  it('rejects provider provenance mismatch', async () => {
    const { workflowId } = await createRunningLead();
    const response = await callback(workflowId, {
      aiModel: 'wrong-model',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WORKFLOW_RESULT');
    expect(await prisma.leadQualification.count()).toBe(0);
  });

  it('persists review flags and status for low confidence and verified contradictions', async () => {
    const { leadId, workflowId } = await createRunningLead({ budgetRange: 'FROM_3000_TO_7500' });
    const response = await callback(workflowId, {
      payload: interpretation({
        confidence: 0.69,
        redFlags: ['POSSIBLE_BUDGET_CONFLICT'],
        explicitBudgetText: 'maximum budget is $500',
      }),
    });
    expect(response.status).toBe(200);
    expect(
      await prisma.qualificationFlag.findMany({
        where: { leadId },
        select: { type: true, severity: true },
      }),
    ).toEqual(
      expect.arrayContaining([
        { type: 'LOW_AI_CONFIDENCE', severity: 'REVIEW_REQUIRED' },
        { type: 'CONFLICTING_BUDGET_INFORMATION', severity: 'REVIEW_REQUIRED' },
      ]),
    );
    expect(
      await prisma.lead.findUnique({
        where: { id: leadId },
        select: { qualificationTier: true, processingStatus: true },
      }),
    ).toEqual({ qualificationTier: 'NEEDS_REVIEW', processingStatus: 'WAITING_FOR_REVIEW' });
    expect(await prisma.auditLog.count({ where: { eventType: 'HUMAN_REVIEW_REQUESTED' } })).toBe(1);
  });

  it('detects same-email different-request potential duplicates and the inclusive 30-day boundary', async () => {
    const first = await createRunningLead({ email: 'same@example.com' });
    await callback(first.workflowId);
    const second = await createRunningLead({
      email: 'same@example.com',
      projectDescription: description + ' Different request.',
    });
    const secondLead = await prisma.lead.findUniqueOrThrow({ where: { id: second.leadId } });
    await prisma.lead.update({
      where: { id: first.leadId },
      data: { createdAt: new Date(secondLead.createdAt.getTime() - 30 * 24 * 60 * 60 * 1000) },
    });
    await callback(second.workflowId);
    expect(
      await prisma.qualificationFlag.findFirst({
        where: { leadId: second.leadId, type: 'POTENTIAL_DUPLICATE' },
      }),
    ).toMatchObject({ severity: 'WARNING' });
  });

  it('does not flag a lead more than 30 days before the current lead', async () => {
    const first = await createRunningLead({ email: 'epsilon@example.com' });
    await callback(first.workflowId);
    const second = await createRunningLead({
      email: 'epsilon@example.com',
      projectDescription: description + ' Another request.',
    });
    const secondLead = await prisma.lead.findUniqueOrThrow({ where: { id: second.leadId } });
    await prisma.lead.update({
      where: { id: first.leadId },
      data: { createdAt: new Date(secondLead.createdAt.getTime() - 30 * 24 * 60 * 60 * 1000 - 1) },
    });
    await callback(second.workflowId);
    expect(
      await prisma.qualificationFlag.findFirst({
        where: { leadId: second.leadId, type: 'POTENTIAL_DUPLICATE' },
      }),
    ).toBeNull();
  });

  it('creates potential duplicate warnings only from earlier leads', async () => {
    const first = await createRunningLead({ email: 'first@example.com' });
    await callback(first.workflowId);
    const second = await createRunningLead({ email: 'second@example.com' });
    await callback(second.workflowId);
    expect(
      await prisma.qualificationFlag.findMany({
        where: { leadId: second.leadId },
        select: { type: true, severity: true },
      }),
    ).toContainEqual({ type: 'POTENTIAL_DUPLICATE', severity: 'WARNING' });
    expect(
      await prisma.qualificationFlag.findMany({ where: { leadId: first.leadId } }),
    ).toHaveLength(0);
  });
});

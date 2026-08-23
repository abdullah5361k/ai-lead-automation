import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { captureRawBody } from '../src/common/http/raw-body';
import { createSignedHeaders } from '../src/common/service-auth/hmac';
import { PrismaService } from '../src/prisma/prisma.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../src/workflows/workflow-definitions';

const leadInput = {
  firstName: 'Follow',
  lastName: 'Up',
  email: 'follow-up@example.com',
  companyName: 'Follow Up Inc',
  companyWebsite: 'https://follow-up.example.com',
  industry: 'Software',
  companySize: 'FROM_11_TO_50',
  requestedService: 'AI_AUTOMATION',
  budgetRange: 'ABOVE_15000',
  timeline: 'WITHIN_2_WEEKS',
  projectDescription: 'We need a grounded automated follow-up draft for qualified enquiries.',
};

describe('Milestone 5 follow-up and sales notification', () => {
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

  async function createDownstreamFixture() {
    const response = await request(app.getHttpServer()).post('/api/leads').send(leadInput);
    expect(response.status).toBe(HttpStatus.CREATED);
    const leadId = response.body.id as string;
    await prisma.workflowRun.deleteMany({ where: { leadId } });
    await prisma.leadQualification.create({
      data: {
        leadId,
        serviceMatch: 'HIGH',
        buyingIntent: 'HIGH',
        problemClarity: 'HIGH',
        urgency: 'HIGH',
        decisionMakerSignal: 'HIGH',
        requestSummary: 'A clear qualified automation request.',
        explicitBudgetText: null,
        explicitTimelineText: null,
        explicitServiceText: 'automation',
        aiConfidence: 0.91,
        serviceFitScore: 30,
        budgetScore: 25,
        intentScore: 20,
        timelineScore: 10,
        companyFitScore: 5,
        submissionQualityScore: 5,
        totalScore: 95,
        automatedTier: 'HOT',
        aiModel: 'test-qualification-model',
        promptVersion: 'lead-qualification-v1',
        qualificationRulesVersion: 'qualification-rules-v1',
      },
    });
    await prisma.lead.update({
      where: { id: leadId },
      data: { qualificationTier: 'HOT', finalScore: 95, processingStatus: 'DOWNSTREAM_PROCESSING' },
    });

    const crmId = await prisma.workflowRun.create({
      data: {
        leadId,
        workflowType: 'CRM_SYNC',
        workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
        status: 'SUCCEEDED',
        attemptCount: 1,
        idempotencyKey: workflowIdempotencyKey(leadId, 'CRM_SYNC', WORKFLOW_VERSIONS.CRM_SYNC),
      },
    });
    await prisma.workflowRun.update({
      where: { id: crmId.id },
      data: { resultFingerprint: 'crm-fingerprint', externalExecutionId: 'crm-1' },
    });
    const followUp = await prisma.workflowRun.create({
      data: {
        leadId,
        workflowType: 'FOLLOW_UP_GENERATION',
        workflowVersion: WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
        status: 'RUNNING',
        attemptCount: 1,
        startedAt: new Date(),
        idempotencyKey: workflowIdempotencyKey(
          leadId,
          'FOLLOW_UP_GENERATION',
          WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
        ),
      },
    });
    const sales = await prisma.workflowRun.create({
      data: {
        leadId,
        workflowType: 'SALES_NOTIFICATION',
        workflowVersion: WORKFLOW_VERSIONS.SALES_NOTIFICATION,
        status: 'RUNNING',
        attemptCount: 1,
        startedAt: new Date(),
        idempotencyKey: workflowIdempotencyKey(
          leadId,
          'SALES_NOTIFICATION',
          WORKFLOW_VERSIONS.SALES_NOTIFICATION,
        ),
      },
    });
    return { leadId, followUpId: followUp.id, salesId: sales.id };
  }

  async function postSigned(path: string, payload: Record<string, unknown>) {
    const body = JSON.stringify(payload);
    const headers = createSignedHeaders(
      'POST',
      path,
      Buffer.from(body),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    return request(app.getHttpServer())
      .post(path)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
  }

  it('returns authenticated narrow contexts with NestJS-owned notification priority', async () => {
    const { leadId, followUpId, salesId } = await createDownstreamFixture();
    const get = async (path: string) => {
      const headers = createSignedHeaders(
        'GET',
        path,
        Buffer.alloc(0),
        'test-n8n-to-nestjs-secret',
        'n8n',
      );
      return request(app.getHttpServer())
        .get(path)
        .set(headers as unknown as Record<string, string>);
    };

    const followUp = await get(`/internal/leads/${leadId}/follow-up-context`);
    expect(followUp.status).toBe(HttpStatus.OK);
    expect(followUp.body).toEqual({
      leadId,
      firstName: 'Follow',
      lastName: 'Up',
      companyName: 'Follow Up Inc',
      requestedService: 'AI_AUTOMATION',
      budgetRange: 'ABOVE_15000',
      timeline: 'WITHIN_2_WEEKS',
      projectDescription: leadInput.projectDescription,
      requestSummary: 'A clear qualified automation request.',
    });

    const notification = await get(`/internal/leads/${leadId}/notification-context`);
    expect(notification.status).toBe(HttpStatus.OK);
    expect(notification.body).toMatchObject({
      leadId,
      finalScore: 95,
      priority: 'HIGH',
      workflowRunId: salesId,
      internalLeadReference: leadId,
    });
    expect(followUpId).toEqual(expect.any(String));
  });

  it('persists one follow-up draft and completes only after the sales notification succeeds', async () => {
    const { leadId, followUpId, salesId } = await createDownstreamFixture();
    const first = await postSigned(`/internal/workflows/${followUpId}/result`, {
      type: 'FOLLOW_UP_GENERATED',
      externalExecutionId: 'follow-up-execution-1',
      attemptNumber: 1,
      aiModel: 'test-follow-up-model',
      promptVersion: 'lead-follow-up-v1',
      payload: { subject: 'Re: Your automation enquiry', body: 'Thanks for sharing the details.' },
    });
    expect(first.status).toBe(HttpStatus.OK);
    expect(first.body).toEqual({ accepted: true, duplicate: false });
    expect(await prisma.followUpDraft.count({ where: { workflowRunId: followUpId } })).toBe(1);
    expect(
      await prisma.followUpDraft.findUnique({ where: { workflowRunId: followUpId } }),
    ).toMatchObject({ aiModel: 'test-follow-up-model', promptVersion: 'lead-follow-up-v1' });
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).toEqual({ processingStatus: 'DOWNSTREAM_PROCESSING' });

    const duplicate = await postSigned(`/internal/workflows/${followUpId}/result`, {
      type: 'FOLLOW_UP_GENERATED',
      externalExecutionId: 'follow-up-execution-1',
      attemptNumber: 1,
      aiModel: 'test-follow-up-model',
      promptVersion: 'lead-follow-up-v1',
      payload: {
        subject: ' Re: Your automation enquiry ',
        body: 'Thanks for sharing the details.',
      },
    });
    expect(duplicate.status).toBe(HttpStatus.OK);
    expect(duplicate.body).toEqual({ accepted: true, duplicate: true });
    expect(await prisma.followUpDraft.count({ where: { workflowRunId: followUpId } })).toBe(1);

    const sales = await postSigned(`/internal/workflows/${salesId}/result`, {
      type: 'SALES_NOTIFICATION_COMPLETED',
      externalExecutionId: 'sales-execution-1',
      attemptNumber: 1,
      payload: { provider: 'SLACK', messageId: '1712345678.000001' },
    });
    expect(sales.status).toBe(HttpStatus.OK);
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).toEqual({ processingStatus: 'COMPLETED' });
  });

  it('preserves tier and score when a notification fails and rejects a different failure ID', async () => {
    const { leadId, salesId } = await createDownstreamFixture();
    const failure = {
      externalExecutionId: 'sales-failure-1',
      attemptNumber: 1,
      errorCode: 'SLACK_TIMEOUT',
      message: 'response was lost after send began',
      retryable: false,
    };
    const first = await postSigned(`/internal/workflows/${salesId}/failure`, failure);
    expect(first.status).toBe(HttpStatus.OK);
    expect(first.body).toEqual({ accepted: true, duplicate: false, status: 'FAILED' });
    expect(
      await prisma.lead.findUnique({
        where: { id: leadId },
        select: { processingStatus: true, qualificationTier: true, finalScore: true },
      }),
    ).toEqual({ processingStatus: 'FAILED', qualificationTier: 'HOT', finalScore: 95 });

    const duplicate = await postSigned(`/internal/workflows/${salesId}/failure`, failure);
    expect(duplicate.status).toBe(HttpStatus.OK);
    expect(duplicate.body).toEqual({ accepted: true, duplicate: true, status: 'FAILED' });
    const conflict = await postSigned(`/internal/workflows/${salesId}/failure`, {
      ...failure,
      externalExecutionId: 'sales-failure-2',
    });
    expect(conflict.status).toBe(HttpStatus.CONFLICT);
    expect(conflict.body.error.code).toBe('WORKFLOW_ALREADY_COMPLETED');
  });

  it('serializes concurrent follow-up and sales successes and reaches COMPLETED', async () => {
    const { leadId, followUpId, salesId } = await createDownstreamFixture();
    const [followUp, sales] = await Promise.all([
      postSigned(`/internal/workflows/${followUpId}/result`, {
        type: 'FOLLOW_UP_GENERATED',
        externalExecutionId: 'follow-up-concurrent-1',
        attemptNumber: 1,
        aiModel: 'test-follow-up-model',
        promptVersion: 'lead-follow-up-v1',
        payload: { subject: 'Follow-up', body: 'A grounded draft.' },
      }),
      postSigned(`/internal/workflows/${salesId}/result`, {
        type: 'SALES_NOTIFICATION_COMPLETED',
        externalExecutionId: 'sales-concurrent-1',
        attemptNumber: 1,
        payload: { provider: 'SLACK', messageId: null },
      }),
    ]);
    expect([followUp.status, sales.status].sort()).toEqual([200, 200]);
    expect(
      await prisma.workflowRun.findMany({
        where: { leadId, workflowType: { in: ['FOLLOW_UP_GENERATION', 'SALES_NOTIFICATION'] } },
        select: { status: true },
      }),
    ).toEqual([{ status: 'SUCCEEDED' }, { status: 'SUCCEEDED' }]);
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).toEqual({ processingStatus: 'COMPLETED' });
    expect(await prisma.followUpDraft.count({ where: { leadId } })).toBe(1);
  });

  it('serializes concurrent success and failure callbacks and leaves the lead FAILED', async () => {
    const { leadId, followUpId, salesId } = await createDownstreamFixture();
    const [followUp, sales] = await Promise.all([
      postSigned(`/internal/workflows/${followUpId}/result`, {
        type: 'FOLLOW_UP_GENERATED',
        externalExecutionId: 'follow-up-concurrent-success-1',
        attemptNumber: 1,
        aiModel: 'test-follow-up-model',
        promptVersion: 'lead-follow-up-v1',
        payload: { subject: 'Follow-up', body: 'A grounded draft.' },
      }),
      postSigned(`/internal/workflows/${salesId}/failure`, {
        externalExecutionId: 'sales-concurrent-failure-1',
        attemptNumber: 1,
        errorCode: 'SLACK_PROVIDER_ERROR',
        message: 'provider rejected the message',
        retryable: false,
      }),
    ]);
    expect([followUp.status, sales.status].sort()).toEqual([200, 200]);
    expect(
      await prisma.workflowRun.findMany({
        where: { leadId, workflowType: { in: ['FOLLOW_UP_GENERATION', 'SALES_NOTIFICATION'] } },
        select: { workflowType: true, status: true },
        orderBy: { workflowType: 'asc' },
      }),
    ).toEqual([
      { workflowType: 'FOLLOW_UP_GENERATION', status: 'SUCCEEDED' },
      { workflowType: 'SALES_NOTIFICATION', status: 'FAILED' },
    ]);
    expect(
      await prisma.lead.findUnique({
        where: { id: leadId },
        select: { processingStatus: true, qualificationTier: true, finalScore: true },
      }),
    ).toEqual({ processingStatus: 'FAILED', qualificationTier: 'HOT', finalScore: 95 });
  });

  it('recovers a failed downstream workflow and completes once all required workflows succeed', async () => {
    const { leadId, followUpId, salesId } = await createDownstreamFixture();
    await postSigned(`/internal/workflows/${salesId}/failure`, {
      externalExecutionId: 'sales-recovery-failure-1',
      attemptNumber: 1,
      errorCode: 'SLACK_PROVIDER_ERROR',
      message: 'temporary provider failure',
      retryable: false,
    });
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).toEqual({ processingStatus: 'FAILED' });

    const followUp = await postSigned(`/internal/workflows/${followUpId}/result`, {
      type: 'FOLLOW_UP_GENERATED',
      externalExecutionId: 'follow-up-recovery-1',
      attemptNumber: 1,
      aiModel: 'test-follow-up-model',
      promptVersion: 'lead-follow-up-v1',
      payload: { subject: 'Follow-up', body: 'A grounded draft.' },
    });
    expect(followUp.status).toBe(HttpStatus.OK);

    await prisma.workflowRun.update({
      where: { id: salesId },
      data: {
        status: 'RUNNING',
        attemptCount: 2,
        startedAt: new Date(),
        completedAt: null,
        externalExecutionId: null,
        resultFingerprint: null,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    });
    const recovered = await postSigned(`/internal/workflows/${salesId}/result`, {
      type: 'SALES_NOTIFICATION_COMPLETED',
      externalExecutionId: 'sales-recovery-success-2',
      attemptNumber: 2,
      payload: { provider: 'SLACK', messageId: 'recovered-ts' },
    });
    expect(recovered.status).toBe(HttpStatus.OK);
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).toEqual({ processingStatus: 'COMPLETED' });
  });
});

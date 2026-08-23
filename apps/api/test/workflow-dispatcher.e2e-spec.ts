import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { captureRawBody } from '../src/common/http/raw-body';
import { createSignedHeaders } from '../src/common/service-auth/hmac';
import { PrismaService } from '../src/prisma/prisma.service';
import { WorkflowDispatcherService } from '../src/workflows/workflow-dispatcher.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../src/workflows/workflow-definitions';

describe('Milestone 3 workflow dispatcher', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let prisma: PrismaService;
  let dispatcher: WorkflowDispatcherService;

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
    dispatcher = app.get(WorkflowDispatcherService);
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

  async function createLead(email: string) {
    const response = await request(app.getHttpServer()).post('/api/leads').send({
      firstName: 'Dispatcher',
      lastName: 'Test',
      email,
      companyName: 'Dispatcher Inc',
      companyWebsite: 'https://dispatcher.example.com',
      industry: 'Software',
      companySize: 'FROM_11_TO_50',
      requestedService: 'AI_AUTOMATION',
      budgetRange: 'FROM_7500_TO_15000',
      timeline: 'FROM_2_TO_6_WEEKS',
      projectDescription: 'Need a durable qualification dispatcher for our sales workflow.',
    });
    expect(response.status).toBe(HttpStatus.CREATED);
    return response.body.id as string;
  }

  it('requires HMAC for context and returns only the approved context fields', async () => {
    const leadId = await createLead('dispatcher-context@example.com');
    const path = '/internal/leads/' + leadId + '/qualification-context';
    const headers = createSignedHeaders(
      'GET',
      path,
      Buffer.alloc(0),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    const response = await request(app.getHttpServer())
      .get(path)
      .set(headers as unknown as Record<string, string>);
    expect(response.status).toBe(HttpStatus.OK);
    expect(Object.keys(response.body).sort()).toEqual(
      [
        'budgetRange',
        'companyName',
        'companySize',
        'companyWebsite',
        'email',
        'firstName',
        'industry',
        'lastName',
        'leadId',
        'phone',
        'projectDescription',
        'requestedService',
        'timeline',
      ].sort(),
    );
    await expect(request(app.getHttpServer()).get(path)).resolves.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
    });
  });

  it('accepts and idempotently repeats a signed technical failure callback', async () => {
    const leadId = await createLead('dispatcher-failure@example.com');
    const workflow = (await dispatcher.claimPendingWorkflows())[0]!;
    const path = '/internal/workflows/' + workflow.id + '/failure';
    const bodyObject = {
      externalExecutionId: 'n8n-execution-1',
      attemptNumber: 1,
      errorCode: 'OPENAI_TIMEOUT',
      message: 'temporary timeout',
      retryable: true,
    };
    const body = JSON.stringify(bodyObject);
    const headers = createSignedHeaders(
      'POST',
      path,
      Buffer.from(body),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    const first = await request(app.getHttpServer())
      .post(path)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
    expect(first.status).toBe(HttpStatus.OK);
    expect(first.body).toEqual({ accepted: true, duplicate: false, status: 'FAILED' });
    const second = await request(app.getHttpServer())
      .post(path)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
    expect(second.status).toBe(HttpStatus.OK);
    expect(second.body).toEqual({ accepted: true, duplicate: true, status: 'FAILED' });
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, externalExecutionId: true },
      }),
    ).resolves.toEqual({ status: 'FAILED', externalExecutionId: 'n8n-execution-1' });
    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { processingStatus: true, qualificationTier: true, finalScore: true },
      }),
    ).resolves.toEqual({
      processingStatus: 'FAILED',
      qualificationTier: 'UNASSESSED',
      finalScore: null,
    });
  });

  it('claims one pending run once and moves its lead to PROCESSING', async () => {
    const leadId = await createLead('dispatcher-one@example.com');
    const first = await dispatcher.claimPendingWorkflows();
    const second = await dispatcher.claimPendingWorkflows();

    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ attempt_count: 1 });
    expect(second).toHaveLength(0);
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'PROCESSING' });
    await expect(
      prisma.workflowRun.findFirstOrThrow({
        where: { leadId },
        select: { status: true, attemptCount: true },
      }),
    ).resolves.toEqual({ status: 'RUNNING', attemptCount: 1 });
  });

  it('prevents two concurrent workers from claiming the same row', async () => {
    const leadId = await createLead('dispatcher-concurrent@example.com');
    const claims = await Promise.all([
      dispatcher.claimPendingWorkflows(),
      dispatcher.claimPendingWorkflows(),
    ]);
    expect(claims.flat()).toHaveLength(1);
    await expect(prisma.workflowRun.count({ where: { leadId, status: 'RUNNING' } })).resolves.toBe(
      1,
    );
  });

  it('claims a CRM_SYNC run once while preserving DOWNSTREAM_PROCESSING', async () => {
    const leadId = await createLead('dispatcher-crm@example.com');
    await prisma.workflowRun.deleteMany({ where: { leadId } });
    await prisma.lead.update({
      where: { id: leadId },
      data: { qualificationTier: 'HOT', finalScore: 90, processingStatus: 'DOWNSTREAM_PROCESSING' },
    });
    const idempotencyKey = workflowIdempotencyKey(leadId, 'CRM_SYNC', WORKFLOW_VERSIONS.CRM_SYNC);
    const workflow = await prisma.workflowRun.create({
      data: {
        leadId,
        workflowType: 'CRM_SYNC',
        workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
        status: 'PENDING',
        attemptCount: 0,
        idempotencyKey,
      },
    });

    const claims = await Promise.all([
      dispatcher.claimPendingWorkflows(),
      dispatcher.claimPendingWorkflows(),
    ]);

    expect(claims.flat().filter((claim) => claim.id === workflow.id)).toHaveLength(1);
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true, workflowType: true },
      }),
    ).resolves.toEqual({ status: 'RUNNING', attemptCount: 1, workflowType: 'CRM_SYNC' });
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'DOWNSTREAM_PROCESSING' });
  });

  it('claims follow-up and sales workflows while preserving downstream processing', async () => {
    const leadId = await createLead('dispatcher-follow-up@example.com');
    await prisma.workflowRun.deleteMany({ where: { leadId } });
    await prisma.lead.update({
      where: { id: leadId },
      data: { qualificationTier: 'HOT', finalScore: 90, processingStatus: 'DOWNSTREAM_PROCESSING' },
    });
    const workflow = await prisma.workflowRun.create({
      data: {
        leadId,
        workflowType: 'FOLLOW_UP_GENERATION',
        workflowVersion: WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
        status: 'PENDING',
        attemptCount: 0,
        idempotencyKey: workflowIdempotencyKey(
          leadId,
          'FOLLOW_UP_GENERATION',
          WORKFLOW_VERSIONS.FOLLOW_UP_GENERATION,
        ),
      },
    });

    const claims = await dispatcher.claimPendingWorkflows();
    expect(claims).toEqual([expect.objectContaining({ id: workflow.id, attempt_count: 1 })]);
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true },
      }),
    ).resolves.toEqual({ status: 'RUNNING', attemptCount: 1 });
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'DOWNSTREAM_PROCESSING' });
  });

  it('marks a definitive trigger failure as FAILED and fails the lead', async () => {
    const leadId = await createLead('dispatcher-definitive-failure@example.com');
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('', { status: 503 }));
    await dispatcher.reconcileOnce();
    fetchSpy.mockRestore();
    await expect(
      prisma.workflowRun.findFirstOrThrow({
        where: { leadId },
        select: { status: true, lastErrorCode: true, attemptCount: true },
      }),
    ).resolves.toEqual({
      status: 'FAILED',
      lastErrorCode: 'WORKFLOW_DISPATCH_FAILED',
      attemptCount: 1,
    });
    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { processingStatus: true, qualificationTier: true, finalScore: true },
      }),
    ).resolves.toEqual({
      processingStatus: 'FAILED',
      qualificationTier: 'UNASSESSED',
      finalScore: null,
    });
  });

  it('keeps an ambiguous trigger failure RUNNING until inclusive stale reconciliation', async () => {
    const leadId = await createLead('dispatcher-ambiguous-failure@example.com');
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('socket timeout'));
    await dispatcher.reconcileOnce();
    fetchSpy.mockRestore();
    const workflow = await prisma.workflowRun.findFirstOrThrow({
      where: { leadId },
      select: { id: true, status: true, lastErrorCode: true, attemptCount: true },
    });
    expect(workflow).toMatchObject({
      status: 'RUNNING',
      lastErrorCode: 'NETWORK_TIMEOUT',
      attemptCount: 1,
    });
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'PROCESSING' });
    await prisma.workflowRun.update({
      where: { id: workflow.id },
      data: { startedAt: new Date(Date.now() - 300001) },
    });
    await dispatcher.reconcileStaleRunning();
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, lastErrorCode: true },
      }),
    ).resolves.toEqual({ status: 'FAILED', lastErrorCode: 'WORKFLOW_STALE' });
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'FAILED' });
  });

  it('marks an inclusive stale running boundary failed without changing tier or score', async () => {
    const leadId = await createLead('dispatcher-stale@example.com');
    const workflow = (await dispatcher.claimPendingWorkflows())[0]!;
    const staleAt = new Date(Date.now() - 300000);
    await prisma.workflowRun.update({
      where: { id: workflow.id },
      data: { startedAt: staleAt },
    });

    await dispatcher.reconcileStaleRunning();

    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, lastErrorCode: true, completedAt: true },
      }),
    ).resolves.toMatchObject({
      status: 'FAILED',
      lastErrorCode: 'WORKFLOW_STALE',
      completedAt: expect.any(Date),
    });
    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { processingStatus: true, qualificationTier: true, finalScore: true },
      }),
    ).resolves.toEqual({
      processingStatus: 'FAILED',
      qualificationTier: 'UNASSESSED',
      finalScore: null,
    });
  });
});

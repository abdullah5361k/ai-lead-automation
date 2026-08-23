import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AdminBootstrapService } from '../src/auth/admin-bootstrap.service';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { captureRawBody } from '../src/common/http/raw-body';
import { createSignedHeaders } from '../src/common/service-auth/hmac';
import { PrismaService } from '../src/prisma/prisma.service';
import { WorkflowDispatcherService } from '../src/workflows/workflow-dispatcher.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../src/workflows/workflow-definitions';

const origin = 'http://localhost:3000';
const password = 'correct horse battery staple';

describe('Milestone 7 admin workflow retry', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let prisma: PrismaService;
  let bootstrap: AdminBootstrapService;
  let dispatcher: WorkflowDispatcherService;
  let cookie: string;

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

  async function createFailedWorkflow(
    workflowType:
      | 'LEAD_QUALIFICATION'
      | 'CRM_SYNC'
      | 'FOLLOW_UP_GENERATION'
      | 'SALES_NOTIFICATION' = 'LEAD_QUALIFICATION',
    errorCode = 'OPENAI_TIMEOUT',
  ) {
    const lead = await prisma.lead.create({
      data: {
        firstName: 'Retry',
        lastName: 'Fixture',
        email: workflowType.toLowerCase() + '-' + Date.now() + '@example.test',
        companyName: 'Retry Fixture Inc',
        companyWebsite: 'https://retry.example.test',
        companyDomain: 'retry.example.test',
        industry: 'Software',
        companySize: 'FROM_11_TO_50',
        requestedService: 'AI_AUTOMATION',
        budgetRange: 'FROM_7500_TO_15000',
        timeline: 'FROM_2_TO_6_WEEKS',
        projectDescription: 'A synthetic lead used to verify safe workflow recovery.',
        projectDescriptionHash: String(Date.now()).padEnd(64, '0').slice(0, 64),
        processingStatus: 'FAILED',
      },
    });
    const workflowVersion = WORKFLOW_VERSIONS[workflowType];
    const workflow = await prisma.workflowRun.create({
      data: {
        leadId: lead.id,
        workflowType,
        workflowVersion,
        status: 'FAILED',
        attemptCount: 1,
        idempotencyKey: workflowIdempotencyKey(lead.id, workflowType, workflowVersion),
        externalExecutionId: 'previous-execution',
        lastErrorCode: errorCode,
        lastErrorMessage: 'Sanitized technical failure.',
        completedAt: new Date(),
      },
    });
    return { lead, workflow };
  }

  async function login() {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'retry-admin@example.com', password });
    expect(response.status).toBe(HttpStatus.NO_CONTENT);
    return (response.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
  }

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    bootstrap = app.get(AdminBootstrapService);
    dispatcher = app.get(WorkflowDispatcherService);
  });

  beforeEach(async () => {
    await prisma.leadReview.deleteMany();
    await prisma.qualificationFlag.deleteMany();
    await prisma.adminUser.deleteMany();
    await prisma.followUpDraft.deleteMany();
    await prisma.leadQualification.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.workflowRun.deleteMany();
    await prisma.lead.deleteMany();
    await bootstrap.create('retry-admin@example.com', password);
    cookie = await login();
  });

  afterAll(async () => {
    await app.close();
  });

  it('retries a failed qualification without changing logical identity or attempt count', async () => {
    const { lead, workflow } = await createFailedWorkflow();
    const response = await request(app.getHttpServer())
      .post('/api/admin/workflows/' + workflow.id + '/retry')
      .set('Origin', origin)
      .set('Cookie', cookie);

    expect(response.status).toBe(HttpStatus.ACCEPTED);
    expect(response.body).toEqual({ workflowRunId: workflow.id, status: 'PENDING' });
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: {
          id: true,
          leadId: true,
          workflowType: true,
          workflowVersion: true,
          idempotencyKey: true,
          status: true,
          attemptCount: true,
          externalExecutionId: true,
          resultFingerprint: true,
          lastErrorCode: true,
          lastErrorMessage: true,
          startedAt: true,
          completedAt: true,
        },
      }),
    ).resolves.toMatchObject({
      id: workflow.id,
      leadId: lead.id,
      workflowType: 'LEAD_QUALIFICATION',
      workflowVersion: WORKFLOW_VERSIONS.LEAD_QUALIFICATION,
      idempotencyKey: workflow.idempotencyKey,
      status: 'PENDING',
      attemptCount: 1,
      externalExecutionId: null,
      resultFingerprint: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      startedAt: null,
      completedAt: null,
    });
    await expect(
      prisma.lead.findUnique({ where: { id: lead.id }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'RECEIVED' });
  });

  it('rejects old callbacks in both retry race windows', async () => {
    const { workflow } = await createFailedWorkflow();
    const bodyObject = {
      externalExecutionId: 'old-execution',
      attemptNumber: 1,
      errorCode: 'OPENAI_TIMEOUT',
      message: 'old callback',
      retryable: true,
    };
    const body = JSON.stringify(bodyObject);
    const route = '/internal/workflows/' + workflow.id + '/failure';
    const headers = createSignedHeaders(
      'POST',
      route,
      Buffer.from(body),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    const retryResponse = await request(app.getHttpServer())
      .post('/api/admin/workflows/' + workflow.id + '/retry')
      .set('Origin', origin)
      .set('Cookie', cookie);
    expect(retryResponse.status).toBe(HttpStatus.ACCEPTED);

    const pendingCallback = await request(app.getHttpServer())
      .post(route)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
    expect(pendingCallback.status).toBe(HttpStatus.CONFLICT);
    expect(pendingCallback.body.error.code).toBe('CONFLICT');

    await expect(dispatcher.claimPendingWorkflows()).resolves.toHaveLength(1);
    const claimedCallback = await request(app.getHttpServer())
      .post(route)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body);
    expect(claimedCallback.status).toBe(HttpStatus.CONFLICT);
    expect(claimedCallback.body.error.code).toBe('STALE_WORKFLOW_ATTEMPT');
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true, lastErrorCode: true },
      }),
    ).resolves.toEqual({ status: 'RUNNING', attemptCount: 2, lastErrorCode: null });
  });

  it('serializes concurrent administrator retries to one acceptance and one conflict', async () => {
    const { workflow } = await createFailedWorkflow();
    const responses = await Promise.all(
      [0, 1].map(() =>
        request(app.getHttpServer())
          .post('/api/admin/workflows/' + workflow.id + '/retry')
          .set('Origin', origin)
          .set('Cookie', cookie),
      ),
    );
    expect(responses.map((response) => response.status).sort()).toEqual([202, 409]);
    expect(await prisma.workflowRun.count({ where: { id: workflow.id } })).toBe(1);
    await expect(
      prisma.workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true },
      }),
    ).resolves.toEqual({ status: 'PENDING', attemptCount: 1 });
  });

  it('blocks Slack ambiguous delivery and CRM stale execution', async () => {
    const slack = await createFailedWorkflow('SALES_NOTIFICATION', 'SLACK_TIMEOUT');
    const crm = await createFailedWorkflow('CRM_SYNC', 'WORKFLOW_STALE');
    const [slackResponse, crmResponse] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/admin/workflows/' + slack.workflow.id + '/retry')
        .set('Origin', origin)
        .set('Cookie', cookie),
      request(app.getHttpServer())
        .post('/api/admin/workflows/' + crm.workflow.id + '/retry')
        .set('Origin', origin)
        .set('Cookie', cookie),
    ]);
    expect(slackResponse.status).toBe(HttpStatus.CONFLICT);
    expect(crmResponse.status).toBe(HttpStatus.CONFLICT);
    expect(
      await prisma.workflowRun.findUnique({
        where: { id: slack.workflow.id },
        select: { status: true },
      }),
    ).toEqual({ status: 'FAILED' });
    expect(
      await prisma.workflowRun.findUnique({
        where: { id: crm.workflow.id },
        select: { status: true },
      }),
    ).toEqual({ status: 'FAILED' });
  });
});

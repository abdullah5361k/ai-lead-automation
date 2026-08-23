import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { captureRawBody } from '../src/common/http/raw-body';
import { createSignedHeaders } from '../src/common/service-auth/hmac';
import { PrismaService } from '../src/prisma/prisma.service';
import { WorkflowDispatcherService } from '../src/workflows/workflow-dispatcher.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../src/workflows/workflow-definitions';

describe('Milestone 7 restart durability', () => {
  let app: INestApplication;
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

  async function createFixture(status: 'PENDING' | 'RUNNING', startedAt?: Date) {
    const lead = await prisma.lead.create({
      data: {
        firstName: 'Restart',
        lastName: 'Fixture',
        email:
          'restart-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '@example.test',
        companyName: 'Restart Fixture Inc',
        companyWebsite: 'https://restart.example.test',
        companyDomain: 'restart.example.test',
        industry: 'Software',
        companySize: 'FROM_11_TO_50',
        requestedService: 'AI_AUTOMATION',
        budgetRange: 'FROM_7500_TO_15000',
        timeline: 'FROM_2_TO_6_WEEKS',
        projectDescription: 'Synthetic restart durability fixture.',
        projectDescriptionHash: String(Date.now()).padEnd(64, '0').slice(0, 64),
        processingStatus: status === 'PENDING' ? 'RECEIVED' : 'PROCESSING',
      },
    });
    const workflow = await prisma.workflowRun.create({
      data: {
        leadId: lead.id,
        workflowType: 'LEAD_QUALIFICATION',
        workflowVersion: WORKFLOW_VERSIONS.LEAD_QUALIFICATION,
        status,
        attemptCount: status === 'RUNNING' ? 1 : 0,
        idempotencyKey: workflowIdempotencyKey(
          lead.id,
          'LEAD_QUALIFICATION',
          WORKFLOW_VERSIONS.LEAD_QUALIFICATION,
        ),
        externalExecutionId: status === 'RUNNING' ? 'restart-execution' : null,
        startedAt: status === 'RUNNING' ? (startedAt ?? new Date()) : null,
      },
    });
    return { lead, workflow };
  }

  beforeEach(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    await prisma.leadReview.deleteMany();
    await prisma.followUpDraft.deleteMany();
    await prisma.qualificationFlag.deleteMany();
    await prisma.leadQualification.deleteMany();
    await prisma.auditLog.deleteMany();
    await prisma.workflowRun.deleteMany();
    await prisma.lead.deleteMany();
  });

  afterEach(async () => {
    await app.close();
  });

  it('restarts and claims the same persisted PENDING workflow', async () => {
    const { workflow } = await createFixture('PENDING');
    await app.close();

    app = await createApp();
    const dispatcher = app.get(WorkflowDispatcherService);
    await expect(dispatcher.claimPendingWorkflows()).resolves.toEqual([
      expect.objectContaining({ id: workflow.id, attempt_count: 1 }),
    ]);
    await expect(
      app.get(PrismaService).workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, attemptCount: true },
      }),
    ).resolves.toEqual({ status: 'RUNNING', attemptCount: 1 });
  });

  it('restarts and accepts a callback for the persisted current RUNNING attempt', async () => {
    const { workflow } = await createFixture('RUNNING');
    await app.close();

    app = await createApp();
    const path = '/internal/workflows/' + workflow.id + '/failure';
    const body = JSON.stringify({
      externalExecutionId: 'restart-execution',
      attemptNumber: 1,
      errorCode: 'OPENAI_TIMEOUT',
      message: 'restart callback failure',
      retryable: true,
    });
    const headers = createSignedHeaders(
      'POST',
      path,
      Buffer.from(body),
      'test-n8n-to-nestjs-secret',
      'n8n',
    );
    await request(app.getHttpServer())
      .post(path)
      .set(headers as unknown as Record<string, string>)
      .set('content-type', 'application/json')
      .send(body)
      .expect(HttpStatus.OK)
      .expect({ accepted: true, duplicate: false, status: 'FAILED' });
  });

  it('restarts and reconciles a stale RUNNING workflow durably', async () => {
    const { workflow } = await createFixture('RUNNING', new Date(Date.now() - 300_001));
    await app.close();

    app = await createApp();
    await app.get(WorkflowDispatcherService).reconcileStaleRunning();
    await expect(
      app.get(PrismaService).workflowRun.findUnique({
        where: { id: workflow.id },
        select: { status: true, lastErrorCode: true },
      }),
    ).resolves.toEqual({ status: 'FAILED', lastErrorCode: 'WORKFLOW_STALE' });
  });
});

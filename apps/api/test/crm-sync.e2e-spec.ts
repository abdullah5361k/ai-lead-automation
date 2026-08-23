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

const description = 'Need an inbound automation system for our sales team.';

function leadPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Sarah',
    lastName: 'Jones',
    email: 'sarah-crm@example.com',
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
    requestSummary: 'A clear commercial automation request.',
    explicitBudgetText: null,
    explicitTimelineText: null,
    explicitServiceText: 'automation',
    redFlags: [],
    confidence: 0.9,
    ...overrides,
  };
}

describe('Milestone 4 CRM synchronization', () => {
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

  async function createRunningQualification(overrides: Record<string, unknown> = {}) {
    const response = await request(app.getHttpServer())
      .post('/api/leads')
      .send(leadPayload(overrides));
    expect(response.status).toBe(HttpStatus.CREATED);
    const workflow = await prisma.workflowRun.findFirstOrThrow({
      where: { leadId: response.body.id, workflowType: 'LEAD_QUALIFICATION' },
    });
    await prisma.workflowRun.update({
      where: { id: workflow.id },
      data: { status: 'RUNNING', attemptCount: 1, startedAt: new Date('2030-01-01T00:00:00.000Z') },
    });
    return { leadId: response.body.id as string, workflowId: workflow.id };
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

  async function qualify(workflowId: string, payload = interpretation()) {
    return postSigned('/internal/workflows/' + workflowId + '/result', {
      type: 'AI_QUALIFICATION_COMPLETED',
      externalExecutionId: 'qualification-execution-1',
      attemptNumber: 1,
      aiModel: 'test-qualification-model',
      promptVersion: 'lead-qualification-v1',
      payload,
    });
  }

  async function crmRunFor(leadId: string) {
    return prisma.workflowRun.findFirstOrThrow({
      where: { leadId, workflowType: 'CRM_SYNC' },
    });
  }

  async function completeCrm(workflowId: string, overrides: Record<string, unknown> = {}) {
    return postSigned('/internal/workflows/' + workflowId + '/result', {
      type: 'CRM_SYNC_COMPLETED',
      externalExecutionId: 'crm-execution-1',
      attemptNumber: 1,
      payload: {
        hubspotContactId: 'contact-123',
        hubspotCompanyId: 'company-456',
        ...overrides,
      },
    });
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

  it.each([
    ['HOT', {}, true],
    ['QUALIFIED', { budgetRange: 'UNDER_1000' }, true],
    ['NEEDS_REVIEW', {}, false],
    ['LOW_FIT', { requestedService: 'OTHER' }, false],
  ])('creates CRM only for %s qualification', async (tier, overrides, createsCrm) => {
    const { leadId, workflowId } = await createRunningQualification(overrides);
    const result = await qualify(
      workflowId,
      interpretation(
        tier === 'NEEDS_REVIEW'
          ? { confidence: 0.69 }
          : tier === 'LOW_FIT'
            ? {
                serviceMatch: 'LOW',
                buyingIntent: 'LOW',
                problemClarity: 'LOW',
              }
            : {},
      ),
    );
    expect(result.status).toBe(200);
    expect(
      await prisma.lead.findUnique({ where: { id: leadId }, select: { qualificationTier: true } }),
    ).toEqual({
      qualificationTier: tier,
    });
    expect(await prisma.workflowRun.count({ where: { leadId, workflowType: 'CRM_SYNC' } })).toBe(
      createsCrm ? 1 : 0,
    );
  });

  it('claims CRM while preserving DOWNSTREAM_PROCESSING', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    const claims = await dispatcher.claimPendingWorkflows();
    expect(claims).toEqual([
      expect.objectContaining({ id: crm.id, workflow_type: 'CRM_SYNC', attempt_count: 1 }),
    ]);
    await expect(
      prisma.lead.findUnique({ where: { id: leadId }, select: { processingStatus: true } }),
    ).resolves.toEqual({ processingStatus: 'DOWNSTREAM_PROCESSING' });
  });

  it('persists CRM IDs and creates each downstream workflow exactly once', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    await dispatcher.claimPendingWorkflows();

    const first = await completeCrm(crm.id);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ accepted: true, duplicate: false });

    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { hubspotContactId: true, hubspotCompanyId: true, processingStatus: true },
      }),
    ).resolves.toEqual({
      hubspotContactId: 'contact-123',
      hubspotCompanyId: 'company-456',
      processingStatus: 'DOWNSTREAM_PROCESSING',
    });
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'FOLLOW_UP_GENERATION' } }),
    ).toBe(1);
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'SALES_NOTIFICATION' } }),
    ).toBe(1);

    const duplicate = await completeCrm(crm.id);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toEqual({ accepted: true, duplicate: true });
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'FOLLOW_UP_GENERATION' } }),
    ).toBe(1);
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'SALES_NOTIFICATION' } }),
    ).toBe(1);
  });

  it('rejects a different CRM result after success', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    await dispatcher.claimPendingWorkflows();
    await completeCrm(crm.id);
    const conflict = await completeCrm(crm.id, { hubspotContactId: 'different-contact' });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('WORKFLOW_ALREADY_COMPLETED');
  });

  it('fails CRM without changing tier or score', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    await dispatcher.claimPendingWorkflows();
    const response = await postSigned('/internal/workflows/' + crm.id + '/failure', {
      externalExecutionId: 'crm-failure-1',
      attemptNumber: 1,
      errorCode: 'HUBSPOT_PROVIDER_ERROR',
      message: 'provider unavailable',
      retryable: false,
    });
    expect(response.status).toBe(200);
    await expect(
      prisma.lead.findUnique({
        where: { id: leadId },
        select: { qualificationTier: true, finalScore: true, processingStatus: true },
      }),
    ).resolves.toEqual({ qualificationTier: 'HOT', finalScore: 100, processingStatus: 'FAILED' });
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'FOLLOW_UP_GENERATION' } }),
    ).toBe(0);
    expect(
      await prisma.workflowRun.count({ where: { leadId, workflowType: 'SALES_NOTIFICATION' } }),
    ).toBe(0);
  });

  it('repeats the same CRM failure idempotently and rejects a different execution ID', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    await dispatcher.claimPendingWorkflows();
    const payload = {
      externalExecutionId: 'crm-failure-idempotency-1',
      attemptNumber: 1,
      errorCode: 'HUBSPOT_PROVIDER_ERROR',
      message: 'provider unavailable',
      retryable: false,
    };

    const first = await postSigned('/internal/workflows/' + crm.id + '/failure', payload);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ accepted: true, duplicate: false, status: 'FAILED' });

    const duplicate = await postSigned('/internal/workflows/' + crm.id + '/failure', payload);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body).toEqual({ accepted: true, duplicate: true, status: 'FAILED' });

    const conflict = await postSigned('/internal/workflows/' + crm.id + '/failure', {
      ...payload,
      externalExecutionId: 'crm-failure-idempotency-2',
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('WORKFLOW_ALREADY_COMPLETED');
  });

  it('returns the authenticated narrow CRM context', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const path = `/internal/leads/${leadId}/crm-context`;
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
    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual(
      [
        'budgetRange',
        'companyDomain',
        'companyName',
        'email',
        'finalScore',
        'firstName',
        'lastName',
        'leadId',
        'leadSource',
        'phone',
        'qualificationTier',
        'requestSummary',
        'requestedService',
        'timeline',
      ].sort(),
    );
    expect(response.body.leadSource).toBe('AI Lead Automation Demo');
    expect(response.body.requestSummary).toBe('A clear commercial automation request.');
  });

  it('uses the approved workflow versions and idempotency keys', async () => {
    const { leadId, workflowId } = await createRunningQualification();
    await qualify(workflowId);
    const crm = await crmRunFor(leadId);
    expect(crm).toMatchObject({
      workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
      idempotencyKey: workflowIdempotencyKey(leadId, 'CRM_SYNC', WORKFLOW_VERSIONS.CRM_SYNC),
      status: 'PENDING',
      attemptCount: 0,
    });
  });
});

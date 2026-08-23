import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AdminBootstrapService } from '../src/auth/admin-bootstrap.service';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { WORKFLOW_VERSIONS, workflowIdempotencyKey } from '../src/workflows/workflow-definitions';

const origin = 'http://localhost:3000';
const password = 'correct horse battery staple';

function leadPayload(email = 'review@example.com'): Record<string, unknown> {
  return {
    firstName: 'Review',
    lastName: 'Candidate',
    email,
    companyName: 'Reviewable Inc',
    companyWebsite: 'https://reviewable.example.com',
    industry: 'Software',
    companySize: 'FROM_11_TO_50',
    requestedService: 'AI_AUTOMATION',
    budgetRange: 'FROM_7500_TO_15000',
    timeline: 'FROM_2_TO_6_WEEKS',
    projectDescription: 'We need help automating our inbound sales qualification process.',
  };
}

describe('Milestone 6 admin authentication and review', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let prisma: PrismaService;
  let bootstrap: AdminBootstrapService;

  async function createApp() {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const nestApp = moduleRef.createNestApplication();
    nestApp.use(json({ limit: '16kb' }));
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

  async function login(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email, password });
    expect(response.status).toBe(HttpStatus.NO_CONTENT);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    return cookies[0]!.split(';')[0]!;
  }

  async function createReviewFixture(email = 'review@example.com') {
    const leadResponse = await request(app.getHttpServer())
      .post('/api/leads')
      .send(leadPayload(email));
    expect(leadResponse.status).toBe(HttpStatus.CREATED);

    const leadId = leadResponse.body.id as string;
    const workflow = await prisma.workflowRun.findFirstOrThrow({ where: { leadId } });
    await prisma.workflowRun.update({
      where: { id: workflow.id },
      data: { status: 'RUNNING', attemptCount: 1, startedAt: new Date() },
    });

    const qualification = await prisma.leadQualification.create({
      data: {
        leadId,
        serviceMatch: 'MEDIUM',
        buyingIntent: 'HIGH',
        problemClarity: 'MEDIUM',
        urgency: 'MEDIUM',
        decisionMakerSignal: 'UNKNOWN',
        requestSummary: 'A credible commercial automation request.',
        explicitBudgetText: null,
        explicitTimelineText: null,
        explicitServiceText: null,
        aiConfidence: 0.65,
        serviceFitScore: 15,
        budgetScore: 25,
        intentScore: 20,
        timelineScore: 10,
        companyFitScore: 0,
        submissionQualityScore: 3,
        totalScore: 73,
        automatedTier: 'NEEDS_REVIEW',
        aiModel: 'test-qualification-model',
        promptVersion: 'lead-qualification-v1',
        qualificationRulesVersion: 'qualification-rules-v1',
      },
    });

    await prisma.qualificationFlag.createMany({
      data: [
        {
          leadId,
          qualificationId: qualification.id,
          type: 'LOW_AI_CONFIDENCE',
          severity: 'REVIEW_REQUIRED',
          description: 'AI confidence is below the review threshold.',
        },
        {
          leadId,
          qualificationId: qualification.id,
          type: 'POTENTIAL_SPAM',
          severity: 'WARNING',
          description: 'Advisory spam signal.',
        },
      ],
    });

    await prisma.lead.update({
      where: { id: leadId },
      data: {
        qualificationTier: 'NEEDS_REVIEW',
        processingStatus: 'WAITING_FOR_REVIEW',
        finalScore: 73,
      },
    });

    return { leadId, qualificationId: qualification.id };
  }

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    bootstrap = app.get(AdminBootstrapService);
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
    await bootstrap.create('reviewer-a@example.com', password);
    await bootstrap.create('reviewer-b@example.com', password);
  });

  afterAll(async () => {
    await app.close();
  });

  it('logs in with a secure session cookie and rejects invalid credentials generically', async () => {
    const success = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'reviewer-a@example.com', password });
    expect(success.status).toBe(HttpStatus.NO_CONTENT);
    expect((success.headers['set-cookie'] as unknown as string[])[0]).toEqual(
      expect.stringMatching(/admin_session=.*HttpOnly.*SameSite=Strict/),
    );

    const failure = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'unknown@example.com', password: 'wrong password' });
    expect(failure.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(failure.body).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Invalid email or password.', details: [] },
    });

    const incorrectPassword = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'reviewer-a@example.com', password: 'wrong password' });
    expect(incorrectPassword.body).toEqual(failure.body);
  });

  it('counts only failed logins, clears the bucket after success, and blocks the sixth failure', async () => {
    await bootstrap.create('rate-limited@example.com', password);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email: 'rate-limited@example.com', password: 'wrong password' });
      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    }

    const successfulLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'rate-limited@example.com', password });
    expect(successfulLogin.status).toBe(HttpStatus.NO_CONTENT);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('Origin', origin)
        .send({ email: 'rate-limited@example.com', password: 'wrong password' });
      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    }

    const blocked = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', origin)
      .send({ email: 'rate-limited@example.com', password: 'wrong password' });
    expect(blocked.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(blocked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('requires the approved Origin for state-changing admin authentication requests', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Origin', 'https://unapproved.example.com')
      .send({ email: 'reviewer-a@example.com', password });
    expect(response.status).toBe(HttpStatus.FORBIDDEN);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('clears the session cookie on logout with matching security attributes', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/logout')
      .set('Origin', origin);

    expect(response.status).toBe(HttpStatus.NO_CONTENT);
    const clearedCookie = (response.headers['set-cookie'] as unknown as string[])[0]!;
    expect(clearedCookie).toMatch(/admin_session=;/u);
    expect(clearedCookie).toMatch(/(?:Max-Age=0|Expires=.*1970)/u);
    expect(clearedCookie).toContain('HttpOnly');
    expect(clearedCookie).toContain('Path=/');
    expect(clearedCookie).toContain('SameSite=Strict');
  });

  it('returns only eligible review queue items and preserves qualification identity', async () => {
    const fixture = await createReviewFixture();
    const cookie = await login('reviewer-a@example.com');

    const queue = await request(app.getHttpServer())
      .get('/api/admin/reviews')
      .set('Cookie', cookie);
    expect(queue.status).toBe(HttpStatus.OK);
    expect(queue.body.items).toEqual([
      expect.objectContaining({ leadId: fixture.leadId, qualificationId: fixture.qualificationId }),
    ]);

    const detail = await request(app.getHttpServer())
      .get(`/api/admin/reviews/${fixture.leadId}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(HttpStatus.OK);
    expect(detail.body.qualification.qualificationId).toBe(fixture.qualificationId);
    expect(detail.body.qualification.totalScore).toBe(73);
    expect(detail.body.lead.finalScore).toBe(73);
  });

  it('applies a HOT review atomically, resolves only review-required flags, and creates CRM once', async () => {
    const fixture = await createReviewFixture();
    const cookie = await login('reviewer-a@example.com');

    const response = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${fixture.leadId}/decision`)
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send({
        qualificationId: fixture.qualificationId,
        decision: 'HOT',
        reason: 'Ready for sales.',
      });

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual({
      leadId: fixture.leadId,
      qualificationTier: 'HOT',
      processingStatus: 'DOWNSTREAM_PROCESSING',
    });
    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(1);
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBe(1);
    expect(
      await prisma.lead.findUnique({
        where: { id: fixture.leadId },
        select: { finalScore: true, qualificationTier: true },
      }),
    ).toEqual({ finalScore: 73, qualificationTier: 'HOT' });

    const flags = await prisma.qualificationFlag.findMany({
      where: { qualificationId: fixture.qualificationId },
      orderBy: { severity: 'asc' },
      select: { severity: true, resolved: true, resolvedBy: true },
    });
    expect(flags).toEqual(
      expect.arrayContaining([
        { severity: 'REVIEW_REQUIRED', resolved: true, resolvedBy: expect.any(String) },
        { severity: 'WARNING', resolved: false, resolvedBy: null },
      ]),
    );
    expect(flags).toHaveLength(2);
  });

  it('applies a QUALIFIED review atomically and preserves the automated score', async () => {
    const fixture = await createReviewFixture('qualified@example.com');
    const cookie = await login('reviewer-a@example.com');

    const response = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${fixture.leadId}/decision`)
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send({
        qualificationId: fixture.qualificationId,
        decision: 'QUALIFIED',
        reason: 'Proceed with sales follow-up.',
      });

    expect(response.status).toBe(HttpStatus.OK);
    expect(
      await prisma.lead.findUnique({
        where: { id: fixture.leadId },
        select: { qualificationTier: true, processingStatus: true, finalScore: true },
      }),
    ).toEqual({
      qualificationTier: 'QUALIFIED',
      processingStatus: 'DOWNSTREAM_PROCESSING',
      finalScore: 73,
    });
    expect(
      await prisma.leadReview.findUnique({ where: { qualificationId: fixture.qualificationId } }),
    ).toEqual(
      expect.objectContaining({
        qualificationId: fixture.qualificationId,
        humanDecision: 'QUALIFIED',
        calculatedScore: 73,
      }),
    );
    expect(
      await prisma.qualificationFlag.findFirst({
        where: { qualificationId: fixture.qualificationId, severity: 'REVIEW_REQUIRED' },
      }),
    ).toEqual(expect.objectContaining({ resolved: true, resolvedBy: expect.any(String) }));
    expect(
      await prisma.qualificationFlag.findFirst({
        where: { qualificationId: fixture.qualificationId, severity: 'WARNING' },
      }),
    ).toEqual(expect.objectContaining({ resolved: false, resolvedBy: null, resolvedAt: null }));
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBe(1);
  });

  it('applies LOW_FIT without creating CRM or downstream workflows', async () => {
    const fixture = await createReviewFixture('low-fit@example.com');
    const cookie = await login('reviewer-a@example.com');

    const response = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${fixture.leadId}/decision`)
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send({
        qualificationId: fixture.qualificationId,
        decision: 'LOW_FIT',
        reason: 'Not a sales request.',
      });

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body.processingStatus).toBe('COMPLETED');
    expect(
      await prisma.workflowRun.count({
        where: {
          leadId: fixture.leadId,
          workflowType: { in: ['CRM_SYNC', 'FOLLOW_UP_GENERATION', 'SALES_NOTIFICATION'] },
        },
      }),
    ).toBe(0);
    expect(
      await prisma.lead.findUnique({
        where: { id: fixture.leadId },
        select: { finalScore: true, qualificationTier: true, processingStatus: true },
      }),
    ).toEqual({ finalScore: 73, qualificationTier: 'LOW_FIT', processingStatus: 'COMPLETED' });
  });

  it('rejects a stale qualification when a newer qualification exists', async () => {
    const fixture = await createReviewFixture('stale@example.com');
    await prisma.leadQualification.create({
      data: {
        leadId: fixture.leadId,
        serviceMatch: 'LOW',
        buyingIntent: 'LOW',
        problemClarity: 'LOW',
        urgency: 'LOW',
        decisionMakerSignal: 'UNKNOWN',
        requestSummary: 'A newer result.',
        explicitBudgetText: null,
        explicitTimelineText: null,
        explicitServiceText: null,
        aiConfidence: 0.8,
        serviceFitScore: 0,
        budgetScore: 3,
        intentScore: 4,
        timelineScore: 4,
        companyFitScore: 0,
        submissionQualityScore: 1,
        totalScore: 12,
        automatedTier: 'LOW_FIT',
        aiModel: 'test-qualification-model',
        promptVersion: 'lead-qualification-v1',
        qualificationRulesVersion: 'qualification-rules-v1',
      },
    });
    const cookie = await login('reviewer-a@example.com');
    const response = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${fixture.leadId}/decision`)
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send({ qualificationId: fixture.qualificationId, decision: 'QUALIFIED', reason: 'Stale.' });
    expect(response.status).toBe(HttpStatus.CONFLICT);
    expect(response.body.error.code).toBe('REVIEW_NOT_ALLOWED');
    expect(await prisma.leadReview.count()).toBe(0);
  });

  it('allows only the first concurrent decision for a qualification', async () => {
    const fixture = await createReviewFixture('concurrent@example.com');
    const [cookieA, cookieB] = await Promise.all([
      login('reviewer-a@example.com'),
      login('reviewer-b@example.com'),
    ]);

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/admin/reviews/${fixture.leadId}/decision`)
        .set('Cookie', cookieA)
        .set('Origin', origin)
        .send({
          qualificationId: fixture.qualificationId,
          decision: 'QUALIFIED',
          reason: 'Admin A.',
        }),
      request(app.getHttpServer())
        .post(`/api/admin/reviews/${fixture.leadId}/decision`)
        .set('Cookie', cookieB)
        .set('Origin', origin)
        .send({
          qualificationId: fixture.qualificationId,
          decision: 'LOW_FIT',
          reason: 'Admin B.',
        }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(1);
    const winningResponse = first.status === HttpStatus.OK ? first : second;
    expect(winningResponse.body).toEqual(
      expect.objectContaining({
        leadId: fixture.leadId,
        qualificationTier: expect.any(String),
      }),
    );
    const winningReview = await prisma.leadReview.findUniqueOrThrow({
      where: { qualificationId: fixture.qualificationId },
      select: { reviewerId: true, humanDecision: true },
    });
    expect(winningReview.reviewerId).toEqual(expect.any(String));
    expect(winningReview.humanDecision).toBe(winningResponse.body.qualificationTier);
    expect(
      await prisma.lead.findUniqueOrThrow({
        where: { id: fixture.leadId },
        select: { qualificationTier: true, processingStatus: true },
      }),
    ).toEqual({
      qualificationTier: winningResponse.body.qualificationTier,
      processingStatus:
        winningResponse.body.qualificationTier === 'LOW_FIT'
          ? 'COMPLETED'
          : 'DOWNSTREAM_PROCESSING',
    });
    expect(
      await prisma.qualificationFlag.count({
        where: { qualificationId: fixture.qualificationId, resolved: true },
      }),
    ).toBe(1);
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBeLessThanOrEqual(1);
  });

  it('leaves an existing CRM_SYNC row completely unchanged', async () => {
    const fixture = await createReviewFixture('existing-crm@example.com');
    const idempotencyKey = workflowIdempotencyKey(
      fixture.leadId,
      'CRM_SYNC',
      WORKFLOW_VERSIONS.CRM_SYNC,
    );
    const existing = await prisma.workflowRun.create({
      data: {
        leadId: fixture.leadId,
        workflowType: 'CRM_SYNC',
        workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
        status: 'FAILED',
        idempotencyKey,
        attemptCount: 2,
        externalExecutionId: 'existing-crm-execution',
        resultFingerprint: 'existing-crm-fingerprint',
        startedAt: new Date('2030-01-01T00:00:00.000Z'),
        completedAt: new Date('2030-01-01T00:05:00.000Z'),
        lastErrorCode: 'HUBSPOT_TIMEOUT',
        lastErrorMessage: 'Existing CRM failure.',
      },
    });
    const before = await prisma.workflowRun.findUniqueOrThrow({
      where: { id: existing.id },
      select: {
        status: true,
        attemptCount: true,
        externalExecutionId: true,
        resultFingerprint: true,
        startedAt: true,
        completedAt: true,
        lastErrorCode: true,
        lastErrorMessage: true,
      },
    });

    const cookie = await login('reviewer-a@example.com');
    const response = await request(app.getHttpServer())
      .post(`/api/admin/reviews/${fixture.leadId}/decision`)
      .set('Cookie', cookie)
      .set('Origin', origin)
      .send({
        qualificationId: fixture.qualificationId,
        decision: 'QUALIFIED',
        reason: 'Recover the existing CRM workflow.',
      });

    expect(response.status).toBe(HttpStatus.OK);
    const after = await prisma.workflowRun.findUniqueOrThrow({
      where: { id: existing.id },
      select: {
        status: true,
        attemptCount: true,
        externalExecutionId: true,
        resultFingerprint: true,
        startedAt: true,
        completedAt: true,
        lastErrorCode: true,
        lastErrorMessage: true,
      },
    });
    expect(after).toEqual(before);
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBe(1);
  });

  async function expectHotQualifiedRollback(
    failurePoint:
      | 'after lead_reviews insert'
      | 'after flag resolution'
      | 'after lead update'
      | 'after CRM_SYNC creation',
  ) {
    const fixture = await createReviewFixture(
      `rollback-${failurePoint.replaceAll(' ', '-')}@example.com`,
    );
    const reviewer = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'reviewer-a@example.com' },
      select: { id: true },
    });
    const qualificationIdsBefore = await prisma.leadQualification.findMany({
      where: { leadId: fixture.leadId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    const leadBefore = await prisma.lead.findUniqueOrThrow({
      where: { id: fixture.leadId },
      select: { qualificationTier: true, processingStatus: true, finalScore: true },
    });
    const now = new Date();

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.leadReview.create({
          data: {
            leadId: fixture.leadId,
            qualificationId: fixture.qualificationId,
            automatedTier: 'NEEDS_REVIEW',
            calculatedScore: 73,
            humanDecision: 'QUALIFIED',
            reviewerId: reviewer.id,
            reason: 'Forced rollback matrix failure.',
            createdAt: now,
          },
        });
        if (failurePoint === 'after lead_reviews insert') throw new Error(failurePoint);

        await transaction.qualificationFlag.updateMany({
          where: {
            qualificationId: fixture.qualificationId,
            severity: 'REVIEW_REQUIRED',
            resolved: false,
          },
          data: { resolved: true, resolvedBy: reviewer.id, resolvedAt: now },
        });
        if (failurePoint === 'after flag resolution') throw new Error(failurePoint);

        await transaction.lead.update({
          where: { id: fixture.leadId },
          data: { qualificationTier: 'QUALIFIED', processingStatus: 'DOWNSTREAM_PROCESSING' },
        });
        if (failurePoint === 'after lead update') throw new Error(failurePoint);

        await transaction.workflowRun.create({
          data: {
            leadId: fixture.leadId,
            workflowType: 'CRM_SYNC',
            workflowVersion: WORKFLOW_VERSIONS.CRM_SYNC,
            status: 'PENDING',
            attemptCount: 0,
            idempotencyKey: workflowIdempotencyKey(
              fixture.leadId,
              'CRM_SYNC',
              WORKFLOW_VERSIONS.CRM_SYNC,
            ),
            createdAt: now,
            updatedAt: now,
          },
        });
        if (failurePoint === 'after CRM_SYNC creation') throw new Error(failurePoint);
      }),
    ).rejects.toThrow(failurePoint);

    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(0);
    expect(
      await prisma.lead.findUniqueOrThrow({
        where: { id: fixture.leadId },
        select: { qualificationTier: true, processingStatus: true, finalScore: true },
      }),
    ).toEqual(leadBefore);
    expect(
      await prisma.qualificationFlag.findMany({
        where: { qualificationId: fixture.qualificationId, severity: 'REVIEW_REQUIRED' },
        select: { resolved: true, resolvedBy: true, resolvedAt: true },
      }),
    ).toEqual([{ resolved: false, resolvedBy: null, resolvedAt: null }]);
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBe(0);
    expect(
      await prisma.leadQualification.findMany({
        where: { leadId: fixture.leadId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      }),
    ).toEqual(qualificationIdsBefore);
  }

  it.each([
    'after lead_reviews insert',
    'after flag resolution',
    'after lead update',
    'after CRM_SYNC creation',
  ] as const)('rolls back a HOT/QUALIFIED transaction %s', async (failurePoint) => {
    await expectHotQualifiedRollback(failurePoint);
  });

  it('rolls back a LOW_FIT review after the lead update', async () => {
    const fixture = await createReviewFixture('low-fit-rollback@example.com');
    const reviewer = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'reviewer-a@example.com' },
      select: { id: true },
    });

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.leadReview.create({
          data: {
            leadId: fixture.leadId,
            qualificationId: fixture.qualificationId,
            automatedTier: 'NEEDS_REVIEW',
            calculatedScore: 73,
            humanDecision: 'LOW_FIT',
            reviewerId: reviewer.id,
            reason: 'Forced LOW_FIT rollback.',
          },
        });
        await transaction.qualificationFlag.updateMany({
          where: { qualificationId: fixture.qualificationId, severity: 'REVIEW_REQUIRED' },
          data: { resolved: true, resolvedBy: reviewer.id, resolvedAt: new Date() },
        });
        await transaction.lead.update({
          where: { id: fixture.leadId },
          data: { qualificationTier: 'LOW_FIT', processingStatus: 'COMPLETED' },
        });
        throw new Error('after LOW_FIT lead update');
      }),
    ).rejects.toThrow('after LOW_FIT lead update');

    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(0);
    expect(
      await prisma.lead.findUniqueOrThrow({
        where: { id: fixture.leadId },
        select: { qualificationTier: true, processingStatus: true, finalScore: true },
      }),
    ).toEqual({
      qualificationTier: 'NEEDS_REVIEW',
      processingStatus: 'WAITING_FOR_REVIEW',
      finalScore: 73,
    });
    expect(
      await prisma.qualificationFlag.findFirstOrThrow({
        where: { qualificationId: fixture.qualificationId, severity: 'REVIEW_REQUIRED' },
        select: { resolved: true, resolvedBy: true, resolvedAt: true },
      }),
    ).toEqual({ resolved: false, resolvedBy: null, resolvedAt: null });
    expect(
      await prisma.workflowRun.count({
        where: { leadId: fixture.leadId, workflowType: 'CRM_SYNC' },
      }),
    ).toBe(0);
  });

  it('enforces the unique qualification review backstop at the database layer', async () => {
    const fixture = await createReviewFixture('unique-review@example.com');
    const reviewer = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'reviewer-a@example.com' },
      select: { id: true },
    });
    const data = {
      leadId: fixture.leadId,
      qualificationId: fixture.qualificationId,
      automatedTier: 'NEEDS_REVIEW' as const,
      calculatedScore: 73,
      humanDecision: 'HOT' as const,
      reviewerId: reviewer.id,
      reason: 'Unique constraint test.',
    };

    const results = await Promise.allSettled([
      prisma.leadReview.create({ data }),
      prisma.leadReview.create({ data }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(1);
  });

  it('rolls back review creation and flag resolution together on transaction failure', async () => {
    const fixture = await createReviewFixture('review-rollback@example.com');
    const reviewer = await prisma.adminUser.findUniqueOrThrow({
      where: { email: 'reviewer-a@example.com' },
      select: { id: true },
    });

    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.leadReview.create({
          data: {
            leadId: fixture.leadId,
            qualificationId: fixture.qualificationId,
            automatedTier: 'NEEDS_REVIEW',
            calculatedScore: 73,
            humanDecision: 'QUALIFIED',
            reviewerId: reviewer.id,
            reason: 'Rollback test.',
          },
        });
        await transaction.qualificationFlag.updateMany({
          where: { qualificationId: fixture.qualificationId, severity: 'REVIEW_REQUIRED' },
          data: { resolved: true, resolvedBy: reviewer.id, resolvedAt: new Date() },
        });
        throw new Error('forced transaction failure');
      }),
    ).rejects.toThrow('forced transaction failure');

    expect(
      await prisma.leadReview.count({ where: { qualificationId: fixture.qualificationId } }),
    ).toBe(0);
    expect(
      await prisma.qualificationFlag.count({
        where: { qualificationId: fixture.qualificationId, resolved: true },
      }),
    ).toBe(0);
  });
});

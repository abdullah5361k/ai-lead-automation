import { json } from 'express';
import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/http/api-exception.filter';
import { CreateLeadDto } from '../src/leads/dto/create-lead.dto';
import { LeadsService } from '../src/leads/leads.service';
import type { SystemClock } from '../src/leads/domain/clock';
import { PrismaService } from '../src/prisma/prisma.service';

const description = 'Need an inbound automation system for our sales team.';

function payload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Sarah',
    lastName: 'Jones',
    email: ' Sarah@Example.COM ',
    companyName: 'Example Inc',
    companyWebsite: 'https://www.example.com/path?campaign=test',
    industry: 'Software',
    companySize: 'FROM_11_TO_50',
    requestedService: 'AI_AUTOMATION',
    budgetRange: 'FROM_7500_TO_15000',
    timeline: 'FROM_2_TO_6_WEEKS',
    projectDescription: description,
    ...overrides,
  };
}

describe('POST /api/leads', () => {
  let app: Awaited<ReturnType<typeof createApp>>;
  let prisma: PrismaService;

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

  it('accepts a valid request with the public 201 response only', async () => {
    const response = await request(app.getHttpServer()).post('/api/leads').send(payload());

    expect(response.status).toBe(HttpStatus.CREATED);
    expect(response.body).toEqual({ id: expect.any(String), accepted: true, duplicate: false });
    expect(Object.keys(response.body)).toEqual(['id', 'accepted', 'duplicate']);

    const lead = await prisma.lead.findUnique({ where: { id: response.body.id } });
    expect(lead).toMatchObject({
      email: 'sarah@example.com',
      companyDomain: 'example.com',
      projectDescription: description,
      processingStatus: 'RECEIVED',
      qualificationTier: 'UNASSESSED',
    });
  });

  it('returns 200 for an exact duplicate and records only the duplicate audit', async () => {
    const first = await request(app.getHttpServer()).post('/api/leads').send(payload());
    const second = await request(app.getHttpServer()).post('/api/leads').send(payload());

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ id: first.body.id, accepted: true, duplicate: true });
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.workflowRun.count()).toBe(1);
    expect(await prisma.auditLog.count()).toBe(2);
    expect(
      await prisma.auditLog.findMany({
        orderBy: { createdAt: 'asc' },
        select: { eventType: true, actorType: true, actorId: true },
      }),
    ).toEqual([
      { eventType: 'LEAD_CREATED', actorType: 'SYSTEM', actorId: null },
      { eventType: 'EXACT_DUPLICATE_DETECTED', actorType: 'SYSTEM', actorId: null },
    ]);
  });

  it('serializes two genuinely concurrent equivalent submissions', async () => {
    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/leads')
        .send(payload({ email: 'CONCURRENT@example.com' })),
      request(app.getHttpServer())
        .post('/api/leads')
        .send(payload({ email: ' concurrent@example.com ' })),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect(first.body.id).toBe(second.body.id);
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.workflowRun.count()).toBe(1);
  });

  it('honors the inclusive 24-hour boundary with a controllable clock', async () => {
    const fixedNow = new Date('2030-01-02T00:00:00.000Z');
    const service = new LeadsService(prisma, { now: () => fixedNow } as SystemClock);
    const dto = Object.assign(new CreateLeadDto(), payload({ email: 'boundary@example.com' }));

    const first = await service.create(dto);
    await prisma.lead.update({
      where: { id: first.id },
      data: { createdAt: new Date(fixedNow.getTime() - 24 * 60 * 60 * 1000) },
    });
    const second = await service.create(dto);

    expect(second).toEqual({ id: first.id, accepted: true, duplicate: true });
  });

  it('does not treat a different request as an exact duplicate', async () => {
    const first = await request(app.getHttpServer()).post('/api/leads').send(payload());
    const second = await request(app.getHttpServer())
      .post('/api/leads')
      .send(payload({ projectDescription: `${description} Different requirement.` }));

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await prisma.lead.count()).toBe(2);
  });

  it('rejects invalid fields, enums, missing fields, and unknown properties', async () => {
    const invalid = await request(app.getHttpServer())
      .post('/api/leads')
      .send(
        payload({
          email: 'not-an-email',
          requestedService: 'INVALID',
          projectDescription: 'too short',
          unknownField: true,
        }),
      );

    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(app.getHttpServer()).post('/api/leads').send({});
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces project-description bounds, optional phone, and the 16 KB JSON limit', async () => {
    const short = await request(app.getHttpServer())
      .post('/api/leads')
      .send(payload({ projectDescription: 'short' }));
    expect(short.status).toBe(400);

    const long = await request(app.getHttpServer())
      .post('/api/leads')
      .send(payload({ projectDescription: 'x'.repeat(5001) }));
    expect(long.status).toBe(400);

    const withoutPhone = await request(app.getHttpServer()).post('/api/leads').send(payload());
    expect(withoutPhone.status).toBe(201);

    const oversized = await request(app.getHttpServer())
      .post('/api/leads')
      .send({ ...payload(), extra: 'x'.repeat(17000) });
    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request body exceeds the allowed size.',
        details: [],
      },
    });
  });

  it('keeps database writes atomic when a transaction fails', async () => {
    await expect(
      prisma.$transaction(async (transaction) => {
        await transaction.lead.create({
          data: {
            firstName: 'Rollback',
            lastName: 'Test',
            email: 'rollback@example.com',
            companyName: 'Rollback Inc',
            companyWebsite: 'example.com',
            companyDomain: 'example.com',
            industry: 'Software',
            companySize: 'SOLO',
            requestedService: 'OTHER',
            budgetRange: 'NOT_SURE',
            timeline: 'FLEXIBLE',
            projectDescription: description,
            projectDescriptionHash: 'rollback-hash',
          },
        });
        throw new Error('forced transaction failure');
      }),
    ).rejects.toThrow('forced transaction failure');

    expect(await prisma.lead.count()).toBe(0);
  });

  it('enforces workflow idempotency and the final-score CHECK constraint', async () => {
    const response = await request(app.getHttpServer()).post('/api/leads').send(payload());
    const run = await prisma.workflowRun.findFirstOrThrow({ where: { leadId: response.body.id } });

    expect(run).toMatchObject({
      workflowType: 'LEAD_QUALIFICATION',
      workflowVersion: 'lead-qualification-v1',
      status: 'PENDING',
      attemptCount: 0,
      idempotencyKey: `lead:${response.body.id}:LEAD_QUALIFICATION:lead-qualification-v1`,
    });

    await expect(
      prisma.workflowRun.create({
        data: {
          leadId: response.body.id,
          workflowType: 'LEAD_QUALIFICATION',
          workflowVersion: 'lead-qualification-v1',
          status: 'PENDING',
          idempotencyKey: run.idempotencyKey,
        },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.lead.update({ where: { id: response.body.id }, data: { finalScore: 101 } }),
    ).rejects.toThrow();
  });

  it('uses the isolated test database and exposes no workflow or processing state', async () => {
    expect(process.env.TEST_DATABASE_URL).toBeTruthy();
    expect(process.env.TEST_DATABASE_URL).toBe(process.env.DATABASE_URL);

    const response = await request(app.getHttpServer()).post('/api/leads').send(payload());
    expect(response.body).not.toHaveProperty('processingStatus');
    expect(response.body).not.toHaveProperty('qualificationTier');
    expect(response.body).not.toHaveProperty('workflowRunId');
  });
});

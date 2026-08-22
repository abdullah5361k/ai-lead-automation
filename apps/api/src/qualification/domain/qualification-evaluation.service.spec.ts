import type { Lead } from '@prisma/client';
import { CompanyFitService } from './company-fit.service';
import { ContradictionService } from './contradiction.service';
import {
  determineQualificationTier,
  QualificationEvaluationService,
} from './qualification-evaluation.service';
import { QualificationScoringService } from './qualification-scoring.service';
import type { ValidatedAiInterpretation } from './qualification-types';

const lead = (overrides: Partial<Lead> = {}): Lead =>
  ({
    id: 'lead',
    firstName: 'A',
    lastName: 'B',
    email: 'person@example.com',
    phone: null,
    companyName: 'Example',
    companyWebsite: 'https://example.com',
    companyDomain: 'example.com',
    industry: 'Software',
    companySize: 'FROM_11_TO_50',
    requestedService: 'AI_AUTOMATION',
    budgetRange: 'ABOVE_15000',
    timeline: 'WITHIN_2_WEEKS',
    projectDescription: 'Automate inbound sales workflows',
    projectDescriptionHash: 'hash',
    qualificationTier: 'UNASSESSED',
    processingStatus: 'RECEIVED',
    finalScore: null,
    hubspotContactId: null,
    hubspotCompanyId: null,
    createdAt: new Date('2030-01-01T00:00:00.000Z'),
    updatedAt: new Date(),
    ...overrides,
  }) as Lead;
const input = (overrides: Partial<ValidatedAiInterpretation> = {}): ValidatedAiInterpretation => ({
  serviceMatch: 'HIGH',
  buyingIntent: 'HIGH',
  problemClarity: 'HIGH',
  urgency: 'HIGH',
  decisionMakerSignal: 'HIGH',
  requestSummary: 'Clear automation need',
  explicitBudgetText: null,
  explicitTimelineText: null,
  explicitServiceText: 'automation',
  redFlags: [],
  confidence: 0.9,
  ...overrides,
});

describe('QualificationEvaluationService', () => {
  const service = new QualificationEvaluationService(
    new CompanyFitService(),
    new ContradictionService(),
    new QualificationScoringService(),
  );
  const now = new Date('2030-01-01T00:00:00.000Z');

  it('applies every score threshold boundary', () => {
    expect(determineQualificationTier(44, false, false, false)).toBe('LOW_FIT');
    expect(determineQualificationTier(45, false, false, false)).toBe('NEEDS_REVIEW');
    expect(determineQualificationTier(64, false, false, false)).toBe('NEEDS_REVIEW');
    expect(determineQualificationTier(65, false, false, false)).toBe('QUALIFIED');
    expect(determineQualificationTier(79, false, false, false)).toBe('QUALIFIED');
    expect(determineQualificationTier(80, false, false, false)).toBe('HOT');
    expect(determineQualificationTier(100, true, false, false)).toBe('NEEDS_REVIEW');
  });

  it('forces review for confidence below 0.70 even at score 100', () => {
    const result = service.evaluate(lead(), input({ confidence: 0.69 }), false, now);
    expect(result.score.totalScore).toBe(100);
    expect(result.tier).toBe('NEEDS_REVIEW');
    expect(result.processingStatus).toBe('WAITING_FOR_REVIEW');
    expect(result.flags).toContainEqual(
      expect.objectContaining({ type: 'LOW_AI_CONFIDENCE', severity: 'REVIEW_REQUIRED' }),
    );
  });

  it('allows confidence exactly 0.70 to use normal thresholds', () => {
    expect(service.evaluate(lead(), input({ confidence: 0.7 }), false, now).tier).toBe('HOT');
  });

  it('gives review-required contradictions precedence over score', () => {
    const result = service.evaluate(
      lead(),
      input({
        redFlags: ['POSSIBLE_BUDGET_CONFLICT'],
        explicitBudgetText: 'maximum budget is $500',
      }),
      false,
      now,
    );
    expect(result.tier).toBe('NEEDS_REVIEW');
    expect(result.flags).toContainEqual(
      expect.objectContaining({ type: 'CONFLICTING_BUDGET_INFORMATION' }),
    );
  });

  it('applies confirmed non-sales and spam rules', () => {
    const nonSales = service.evaluate(
      lead({ requestedService: 'OTHER' }),
      input({ serviceMatch: 'LOW', buyingIntent: 'LOW', redFlags: ['POSSIBLE_NON_SALES_REQUEST'] }),
      false,
      now,
    );
    expect(nonSales.tier).toBe('LOW_FIT');
    expect(nonSales.flags).toContainEqual(
      expect.objectContaining({ type: 'NON_SALES_REQUEST', severity: 'WARNING' }),
    );

    const spam = service.evaluate(
      lead({ requestedService: 'OTHER' }),
      input({
        serviceMatch: 'LOW',
        buyingIntent: 'LOW',
        problemClarity: 'LOW',
        redFlags: ['POSSIBLE_SPAM'],
      }),
      false,
      now,
    );
    expect(spam.tier).toBe('LOW_FIT');
    expect(spam.flags).toContainEqual(
      expect.objectContaining({ type: 'POTENTIAL_SPAM', severity: 'WARNING' }),
    );
  });

  it('keeps ambiguous non-sales at review', () => {
    const result = service.evaluate(
      lead(),
      input({
        serviceMatch: 'HIGH',
        buyingIntent: 'LOW',
        redFlags: ['POSSIBLE_NON_SALES_REQUEST'],
      }),
      false,
      now,
    );
    expect(result.tier).toBe('NEEDS_REVIEW');
    expect(result.flags).toContainEqual(
      expect.objectContaining({ type: 'NON_SALES_REQUEST', severity: 'REVIEW_REQUIRED' }),
    );
  });
});

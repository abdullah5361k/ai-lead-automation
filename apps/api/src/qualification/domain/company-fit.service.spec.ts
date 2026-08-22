import type { Lead } from '@prisma/client';
import { CompanyFitService, PERSONAL_EMAIL_DOMAINS } from './company-fit.service';
import type { ValidatedAiInterpretation } from './qualification-types';

const baseInterpretation: ValidatedAiInterpretation = {
  serviceMatch: 'HIGH',
  buyingIntent: 'HIGH',
  problemClarity: 'HIGH',
  urgency: 'HIGH',
  decisionMakerSignal: 'HIGH',
  requestSummary: 'Business request',
  explicitBudgetText: null,
  explicitTimelineText: null,
  explicitServiceText: 'automation',
  redFlags: [],
  confidence: 0.9,
};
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
    companySize: 'SOLO',
    requestedService: 'AI_AUTOMATION',
    budgetRange: 'NOT_SURE',
    timeline: 'FLEXIBLE',
    projectDescription: 'Business request',
    projectDescriptionHash: 'hash',
    qualificationTier: 'UNASSESSED',
    processingStatus: 'RECEIVED',
    finalScore: null,
    hubspotContactId: null,
    hubspotCompanyId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }) as Lead;

describe('CompanyFitService', () => {
  const service = new CompanyFitService();
  const context = {
    confirmedNonSales: false,
    confirmedSpam: false,
    unclearBusinessContext: false,
    unsupportedService: false,
  };

  it('keeps the personal-domain list centralized', () => {
    expect(PERSONAL_EMAIL_DOMAINS.has('gmail.com')).toBe(true);
    expect(PERSONAL_EMAIL_DOMAINS.has('example.com')).toBe(false);
  });

  it.each([
    ['matching business domain', 'person@example.com', false, 10],
    ['credible nonmatching business domain', 'person@startup.io', false, 8],
    ['recognized personal domain', 'person@gmail.com', false, 5],
    ['uncertain context', 'person@example.com', true, 2],
  ])('%s', (_name, email, unclear, expected) => {
    expect(
      service.calculate(lead({ email }), baseInterpretation, {
        ...context,
        unclearBusinessContext: unclear,
      }),
    ).toBe(expected);
  });

  it('returns zero for confirmed non-sales, spam, or unsupported work', () => {
    expect(
      service.calculate(lead(), baseInterpretation, { ...context, confirmedNonSales: true }),
    ).toBe(0);
    expect(service.calculate(lead(), baseInterpretation, { ...context, confirmedSpam: true })).toBe(
      0,
    );
    expect(
      service.calculate(lead(), baseInterpretation, { ...context, unsupportedService: true }),
    ).toBe(0);
  });

  it('gives limited low-service context two points and ignores company size', () => {
    const low = { ...baseInterpretation, serviceMatch: 'LOW' as const };
    expect(service.calculate(lead({ companySize: 'SOLO' }), low, context)).toBe(2);
    expect(service.calculate(lead({ companySize: 'ABOVE_1000' }), low, context)).toBe(2);
  });
});

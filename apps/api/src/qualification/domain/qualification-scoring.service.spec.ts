import { QualificationScoringService } from './qualification-scoring.service';
import type { ValidatedAiInterpretation } from './qualification-types';

const interpretation = (
  overrides: Partial<ValidatedAiInterpretation> = {},
): ValidatedAiInterpretation => ({
  serviceMatch: 'HIGH',
  buyingIntent: 'HIGH',
  problemClarity: 'HIGH',
  urgency: 'HIGH',
  decisionMakerSignal: 'HIGH',
  requestSummary: 'Clear request',
  explicitBudgetText: null,
  explicitTimelineText: null,
  explicitServiceText: null,
  redFlags: [],
  confidence: 0.9,
  ...overrides,
});

describe('QualificationScoringService', () => {
  const service = new QualificationScoringService();

  it('calculates the 100-point maximum', () => {
    expect(service.calculate(interpretation(), 'ABOVE_15000', 'WITHIN_2_WEEKS', 10)).toEqual({
      serviceFitScore: 30,
      budgetScore: 25,
      intentScore: 20,
      timelineScore: 10,
      companyFitScore: 10,
      submissionQualityScore: 5,
      totalScore: 100,
    });
  });

  it('uses every discrete score mapping', () => {
    expect(
      service.calculate(
        interpretation({
          serviceMatch: 'MEDIUM',
          buyingIntent: 'MEDIUM',
          problemClarity: 'MEDIUM',
        }),
        'NOT_SURE',
        'FLEXIBLE',
        8,
      ),
    ).toMatchObject({
      serviceFitScore: 15,
      budgetScore: 10,
      intentScore: 12,
      timelineScore: 4,
      companyFitScore: 8,
      submissionQualityScore: 3,
      totalScore: 52,
    });
    expect(
      service.calculate(
        interpretation({ serviceMatch: 'LOW', buyingIntent: 'LOW', problemClarity: 'LOW' }),
        'UNDER_1000',
        'FROM_1_TO_3_MONTHS',
        0,
      ),
    ).toMatchObject({
      serviceFitScore: 0,
      budgetScore: 3,
      intentScore: 4,
      timelineScore: 7,
      companyFitScore: 0,
      submissionQualityScore: 1,
      totalScore: 15,
    });
  });

  it('does not award points for urgency or decision-maker signal', () => {
    const high = service.calculate(
      interpretation({ urgency: 'HIGH', decisionMakerSignal: 'HIGH' }),
      'NOT_SURE',
      'FLEXIBLE',
      0,
    );
    const low = service.calculate(
      interpretation({ urgency: 'LOW', decisionMakerSignal: 'UNKNOWN' }),
      'NOT_SURE',
      'FLEXIBLE',
      0,
    );
    expect(high.totalScore).toBe(low.totalScore);
  });
});

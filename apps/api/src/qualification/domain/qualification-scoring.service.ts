import { Injectable } from '@nestjs/common';
import type { BudgetRange, Timeline } from '@prisma/client';
import type { ScoreBreakdown, ValidatedAiInterpretation } from './qualification-types';

const SERVICE_SCORES = { HIGH: 30, MEDIUM: 15, LOW: 0 } as const;
const BUDGET_SCORES = {
  ABOVE_15000: 25,
  FROM_7500_TO_15000: 25,
  FROM_3000_TO_7500: 20,
  FROM_1000_TO_3000: 10,
  UNDER_1000: 3,
  NOT_SURE: 10,
} as const;
const INTENT_SCORES = { HIGH: 20, MEDIUM: 12, LOW: 4 } as const;
const TIMELINE_SCORES = {
  WITHIN_2_WEEKS: 10,
  FROM_2_TO_6_WEEKS: 10,
  FROM_1_TO_3_MONTHS: 7,
  FLEXIBLE: 4,
} as const;
const QUALITY_SCORES = { HIGH: 5, MEDIUM: 3, LOW: 1 } as const;

@Injectable()
export class QualificationScoringService {
  calculate(
    interpretation: ValidatedAiInterpretation,
    budgetRange: BudgetRange,
    timeline: Timeline,
    companyFitScore: number,
  ): ScoreBreakdown {
    const breakdown: ScoreBreakdown = {
      serviceFitScore: SERVICE_SCORES[interpretation.serviceMatch],
      budgetScore: BUDGET_SCORES[budgetRange],
      intentScore: INTENT_SCORES[interpretation.buyingIntent],
      timelineScore: TIMELINE_SCORES[timeline],
      companyFitScore,
      submissionQualityScore: QUALITY_SCORES[interpretation.problemClarity],
      totalScore: 0,
    };

    breakdown.totalScore =
      breakdown.serviceFitScore +
      breakdown.budgetScore +
      breakdown.intentScore +
      breakdown.timelineScore +
      breakdown.companyFitScore +
      breakdown.submissionQualityScore;

    if (breakdown.totalScore < 0 || breakdown.totalScore > 100) {
      throw new Error('Deterministic qualification score is outside 0-100.');
    }

    return breakdown;
  }
}

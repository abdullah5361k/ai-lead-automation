import type {
  DecisionMakerSignal,
  QualificationFlagSeverity,
  QualificationFlagType,
  SignalLevel,
} from '@prisma/client';

export const ADVISORY_RED_FLAGS = [
  'POSSIBLE_BUDGET_CONFLICT',
  'POSSIBLE_TIMELINE_CONFLICT',
  'POSSIBLE_SERVICE_MISMATCH',
  'UNCLEAR_BUSINESS_CONTEXT',
  'POSSIBLE_NON_SALES_REQUEST',
  'POSSIBLE_SPAM',
] as const;

export type AdvisoryRedFlag = (typeof ADVISORY_RED_FLAGS)[number];

export interface ValidatedAiInterpretation {
  serviceMatch: SignalLevel;
  buyingIntent: SignalLevel;
  problemClarity: SignalLevel;
  urgency: SignalLevel;
  decisionMakerSignal: DecisionMakerSignal;
  requestSummary: string;
  explicitBudgetText: string | null;
  explicitTimelineText: string | null;
  explicitServiceText: string | null;
  redFlags: AdvisoryRedFlag[];
  confidence: number;
}

export interface ScoreBreakdown {
  serviceFitScore: number;
  budgetScore: number;
  intentScore: number;
  timelineScore: number;
  companyFitScore: number;
  submissionQualityScore: number;
  totalScore: number;
}

export interface AuthoritativeFlag {
  type: QualificationFlagType;
  severity: QualificationFlagSeverity;
  description: string;
}

import { Inject, Injectable } from '@nestjs/common';
import {
  ProcessingStatus,
  QualificationFlagSeverity,
  QualificationFlagType,
  QualificationTier,
} from '@prisma/client';
import type { Lead } from '@prisma/client';

import { CompanyFitService } from './company-fit.service';
import { ContradictionService } from './contradiction.service';
import { QualificationScoringService } from './qualification-scoring.service';
import type {
  AuthoritativeFlag,
  ScoreBreakdown,
  ValidatedAiInterpretation,
} from './qualification-types';

export interface QualificationEvaluation {
  score: ScoreBreakdown;
  tier: QualificationTier;
  processingStatus: ProcessingStatus;
  flags: AuthoritativeFlag[];
}

function includesFlag(interpretation: ValidatedAiInterpretation, flag: string): boolean {
  return interpretation.redFlags.includes(flag as (typeof interpretation.redFlags)[number]);
}

export function determineQualificationTier(
  totalScore: number,
  reviewRequired: boolean,
  confirmedNonSales: boolean,
  confirmedSpam: boolean,
): QualificationTier {
  if (reviewRequired) return QualificationTier.NEEDS_REVIEW;
  if (confirmedNonSales || confirmedSpam) return QualificationTier.LOW_FIT;
  if (totalScore >= 80) return QualificationTier.HOT;
  if (totalScore >= 65) return QualificationTier.QUALIFIED;
  if (totalScore >= 45) return QualificationTier.NEEDS_REVIEW;
  return QualificationTier.LOW_FIT;
}

@Injectable()
export class QualificationEvaluationService {
  constructor(
    @Inject(CompanyFitService) private readonly companyFit: CompanyFitService,
    @Inject(ContradictionService) private readonly contradictions: ContradictionService,
    @Inject(QualificationScoringService) private readonly scoring: QualificationScoringService,
  ) {}

  evaluate(
    lead: Lead,
    interpretation: ValidatedAiInterpretation,
    potentialDuplicate: boolean,
    now: Date,
  ): QualificationEvaluation {
    const serviceClassification = this.contradictions.classifyService(
      interpretation.explicitServiceText,
      lead.projectDescription,
    );
    const confirmedNonSales =
      includesFlag(interpretation, 'POSSIBLE_NON_SALES_REQUEST') &&
      interpretation.serviceMatch === 'LOW' &&
      interpretation.buyingIntent === 'LOW' &&
      interpretation.confidence >= 0.7;
    const confirmedSpam =
      includesFlag(interpretation, 'POSSIBLE_SPAM') &&
      interpretation.serviceMatch === 'LOW' &&
      interpretation.buyingIntent === 'LOW' &&
      interpretation.problemClarity === 'LOW' &&
      interpretation.confidence >= 0.7;

    const flags: AuthoritativeFlag[] = [];
    const addFlag = (
      type: QualificationFlagType,
      severity: QualificationFlagSeverity,
      description: string,
    ): void => {
      flags.push({ type, severity, description });
    };

    if (
      includesFlag(interpretation, 'POSSIBLE_BUDGET_CONFLICT') &&
      this.contradictions.isBudgetContradiction(lead.budgetRange, interpretation.explicitBudgetText)
    ) {
      addFlag(
        QualificationFlagType.CONFLICTING_BUDGET_INFORMATION,
        QualificationFlagSeverity.REVIEW_REQUIRED,
        'The explicit budget conflicts with the submitted budget range.',
      );
    }

    if (
      includesFlag(interpretation, 'POSSIBLE_TIMELINE_CONFLICT') &&
      this.contradictions.isTimelineContradiction(
        lead.timeline,
        interpretation.explicitTimelineText,
        now,
      )
    ) {
      addFlag(
        QualificationFlagType.CONFLICTING_TIMELINE_INFORMATION,
        QualificationFlagSeverity.REVIEW_REQUIRED,
        'The explicit timeline materially conflicts with the submitted timeline.',
      );
    }

    if (
      includesFlag(interpretation, 'POSSIBLE_SERVICE_MISMATCH') &&
      (serviceClassification.unsupported ||
        (serviceClassification.category !== undefined &&
          serviceClassification.category !== lead.requestedService))
    ) {
      addFlag(
        QualificationFlagType.SERVICE_SELECTION_MISMATCH,
        QualificationFlagSeverity.REVIEW_REQUIRED,
        'The described service conflicts with the selected requested service.',
      );
    }

    const unclearBusinessContext =
      includesFlag(interpretation, 'UNCLEAR_BUSINESS_CONTEXT') &&
      (interpretation.serviceMatch === 'LOW' ||
        serviceClassification.ambiguous ||
        serviceClassification.category === undefined);
    if (unclearBusinessContext) {
      addFlag(
        QualificationFlagType.UNCLEAR_BUSINESS_CONTEXT,
        QualificationFlagSeverity.REVIEW_REQUIRED,
        'The business context cannot be determined safely from the submission.',
      );
    }

    if (includesFlag(interpretation, 'POSSIBLE_NON_SALES_REQUEST')) {
      addFlag(
        QualificationFlagType.NON_SALES_REQUEST,
        confirmedNonSales
          ? QualificationFlagSeverity.WARNING
          : QualificationFlagSeverity.REVIEW_REQUIRED,
        confirmedNonSales
          ? 'The submission is a confirmed non-sales request.'
          : 'The submission may be a non-sales request but cannot be confirmed automatically.',
      );
    }

    if (includesFlag(interpretation, 'POSSIBLE_SPAM')) {
      addFlag(
        QualificationFlagType.POTENTIAL_SPAM,
        QualificationFlagSeverity.WARNING,
        confirmedSpam
          ? 'The submission is confirmed semantic spam.'
          : 'The submission contains an advisory spam signal that is not independently decisive.',
      );
    }

    if (interpretation.confidence < 0.7) {
      addFlag(
        QualificationFlagType.LOW_AI_CONFIDENCE,
        QualificationFlagSeverity.REVIEW_REQUIRED,
        'AI qualification confidence is below 0.70.',
      );
    }

    if (potentialDuplicate) {
      addFlag(
        QualificationFlagType.POTENTIAL_DUPLICATE,
        QualificationFlagSeverity.WARNING,
        'A recent lead matches the approved potential-duplicate criteria.',
      );
    }

    const companyFitScore = this.companyFit.calculate(lead, interpretation, {
      confirmedNonSales,
      confirmedSpam,
      unclearBusinessContext,
      unsupportedService: serviceClassification.unsupported,
    });
    const score = this.scoring.calculate(
      interpretation,
      lead.budgetRange,
      lead.timeline,
      companyFitScore,
    );
    const reviewRequired = flags.some(
      (flag) => flag.severity === QualificationFlagSeverity.REVIEW_REQUIRED,
    );

    const tier = determineQualificationTier(
      score.totalScore,
      reviewRequired,
      confirmedNonSales,
      confirmedSpam,
    );

    const processingStatus =
      tier === QualificationTier.NEEDS_REVIEW
        ? ProcessingStatus.WAITING_FOR_REVIEW
        : tier === QualificationTier.LOW_FIT
          ? ProcessingStatus.COMPLETED
          : ProcessingStatus.DOWNSTREAM_PROCESSING;

    return { score, tier, processingStatus, flags };
  }
}

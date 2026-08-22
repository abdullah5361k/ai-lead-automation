import { createHash } from 'node:crypto';
import type { ValidatedAiInterpretation } from './qualification-types';

function canonicalize(value: unknown): unknown {
  if (typeof value === 'string') return value.trim().replace(/\r\n/g, '\n');
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

export function canonicalQualificationResult(interpretation: ValidatedAiInterpretation): string {
  return JSON.stringify(
    canonicalize({
      serviceMatch: interpretation.serviceMatch,
      buyingIntent: interpretation.buyingIntent,
      problemClarity: interpretation.problemClarity,
      urgency: interpretation.urgency,
      decisionMakerSignal: interpretation.decisionMakerSignal,
      requestSummary: interpretation.requestSummary,
      explicitBudgetText: interpretation.explicitBudgetText,
      explicitTimelineText: interpretation.explicitTimelineText,
      explicitServiceText: interpretation.explicitServiceText,
      confidence: interpretation.confidence,
      redFlags: [...interpretation.redFlags].sort(),
    }),
  );
}

export function createQualificationFingerprint(interpretation: ValidatedAiInterpretation): string {
  return createHash('sha256')
    .update(canonicalQualificationResult(interpretation), 'utf8')
    .digest('hex');
}

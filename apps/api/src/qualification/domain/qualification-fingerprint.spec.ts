import {
  createQualificationFingerprint,
  canonicalQualificationResult,
} from './qualification-fingerprint';
import type { ValidatedAiInterpretation } from './qualification-types';

const interpretation = (
  overrides: Partial<ValidatedAiInterpretation> = {},
): ValidatedAiInterpretation => ({
  serviceMatch: 'HIGH',
  buyingIntent: 'MEDIUM',
  problemClarity: 'LOW',
  urgency: 'HIGH',
  decisionMakerSignal: 'UNKNOWN',
  requestSummary: '  A request\r\n',
  explicitBudgetText: null,
  explicitTimelineText: ' within 2 weeks ',
  explicitServiceText: null,
  redFlags: ['POSSIBLE_SPAM', 'POSSIBLE_BUDGET_CONFLICT'],
  confidence: 0.7,
  ...overrides,
});

describe('qualification result fingerprint', () => {
  it('is deterministic and ignores red-flag order and operational metadata', () => {
    const first = interpretation();
    const second = interpretation({
      redFlags: ['POSSIBLE_BUDGET_CONFLICT', 'POSSIBLE_SPAM'],
      requestSummary: 'A request',
    });
    expect(createQualificationFingerprint(first)).toBe(createQualificationFingerprint(second));
  });

  it('preserves null and excludes provider/operational fields', () => {
    const canonical = canonicalQualificationResult(interpretation());
    expect(canonical).toContain('"explicitBudgetText":null');
    expect(canonical).not.toContain('aiModel');
    expect(canonical).not.toContain('promptVersion');
    expect(canonical).not.toContain('externalExecutionId');
  });
});

import {
  getRetryBlockedReason,
  isRetryEligible,
  isRetryableFailure,
} from './workflow-retry-policy';

const base = {
  status: 'FAILED' as const,
  attemptCount: 1,
  maxAttempts: 3,
  resultFingerprint: null,
};

describe('workflow retry policy', () => {
  it('allows qualification and follow-up technical failures including exhausted AI output', () => {
    expect(isRetryableFailure('LEAD_QUALIFICATION', 'INVALID_AI_OUTPUT')).toBe(true);
    expect(isRetryableFailure('FOLLOW_UP_GENERATION', 'INVALID_AI_OUTPUT')).toBe(true);
    expect(isRetryableFailure('LEAD_QUALIFICATION', 'PROVIDER_AUTH_ERROR')).toBe(false);
    expect(isRetryableFailure('FOLLOW_UP_GENERATION', 'PROVIDER_VALIDATION_ERROR')).toBe(false);
  });

  it('blocks CRM stale execution and permits terminal HubSpot failures', () => {
    expect(isRetryableFailure('CRM_SYNC', 'HUBSPOT_PROVIDER_ERROR')).toBe(true);
    expect(
      getRetryBlockedReason({ ...base, workflowType: 'CRM_SYNC', lastErrorCode: 'WORKFLOW_STALE' }),
    ).toBe('STALE_EXTERNAL_EXECUTION');
  });

  it('allows only the approved Slack retry failures', () => {
    expect(isRetryableFailure('SALES_NOTIFICATION', 'SLACK_RATE_LIMIT')).toBe(true);
    expect(isRetryableFailure('SALES_NOTIFICATION', 'WORKFLOW_DISPATCH_FAILED')).toBe(true);
    expect(
      getRetryBlockedReason({
        ...base,
        workflowType: 'SALES_NOTIFICATION',
        lastErrorCode: 'SLACK_TIMEOUT',
      }),
    ).toBe('AMBIGUOUS_DELIVERY');
    expect(isRetryableFailure('SALES_NOTIFICATION', 'SLACK_AUTH_ERROR')).toBe(false);
  });

  it('blocks completed, in-flight, exhausted, and fingerprinted workflows', () => {
    expect(
      getRetryBlockedReason({
        ...base,
        workflowType: 'LEAD_QUALIFICATION',
        status: 'SUCCEEDED',
        lastErrorCode: null,
      }),
    ).toBe('WORKFLOW_NOT_FAILED');
    expect(
      getRetryBlockedReason({
        ...base,
        workflowType: 'LEAD_QUALIFICATION',
        status: 'PENDING',
        lastErrorCode: null,
      }),
    ).toBe('WORKFLOW_NOT_FAILED');
    expect(
      getRetryBlockedReason({
        ...base,
        workflowType: 'LEAD_QUALIFICATION',
        attemptCount: 3,
        lastErrorCode: 'OPENAI_TIMEOUT',
      }),
    ).toBe('ATTEMPT_LIMIT_REACHED');
    expect(
      getRetryBlockedReason({
        ...base,
        workflowType: 'LEAD_QUALIFICATION',
        resultFingerprint: 'accepted-result',
        lastErrorCode: 'OPENAI_TIMEOUT',
      }),
    ).toBe('NON_RETRYABLE_FAILURE');
  });

  it('returns eligible only for a failed retryable run with no accepted result', () => {
    expect(
      isRetryEligible({
        ...base,
        workflowType: 'LEAD_QUALIFICATION',
        lastErrorCode: 'OPENAI_TIMEOUT',
      }),
    ).toBe(true);
  });
});

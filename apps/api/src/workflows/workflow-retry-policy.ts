import type { WorkflowStatus, WorkflowType } from '@prisma/client';

export type RetryBlockedReason =
  | 'ATTEMPT_LIMIT_REACHED'
  | 'WORKFLOW_NOT_FAILED'
  | 'NON_RETRYABLE_FAILURE'
  | 'AMBIGUOUS_DELIVERY'
  | 'STALE_EXTERNAL_EXECUTION';

const QUALIFICATION_RETRYABLE_CODES = new Set([
  'WORKFLOW_DISPATCH_FAILED',
  'WORKFLOW_STALE',
  'NETWORK_TIMEOUT',
  'PROVIDER_RATE_LIMIT',
  'PROVIDER_5XX',
  'OPENAI_TIMEOUT',
  'OPENAI_RATE_LIMIT',
  'OPENAI_PROVIDER_ERROR',
  'INTERNAL_API_UNAVAILABLE',
  'INVALID_AI_OUTPUT',
]);

const CRM_RETRYABLE_CODES = new Set([
  'WORKFLOW_DISPATCH_FAILED',
  'HUBSPOT_TIMEOUT',
  'HUBSPOT_RATE_LIMIT',
  'HUBSPOT_PROVIDER_ERROR',
  'INTERNAL_API_UNAVAILABLE',
]);

const FOLLOW_UP_RETRYABLE_CODES = new Set([
  'WORKFLOW_DISPATCH_FAILED',
  'WORKFLOW_STALE',
  'NETWORK_TIMEOUT',
  'PROVIDER_RATE_LIMIT',
  'PROVIDER_5XX',
  'OPENAI_TIMEOUT',
  'OPENAI_RATE_LIMIT',
  'OPENAI_PROVIDER_ERROR',
  'INTERNAL_API_UNAVAILABLE',
  'INVALID_AI_OUTPUT',
]);

const SALES_RETRYABLE_CODES = new Set(['WORKFLOW_DISPATCH_FAILED', 'SLACK_RATE_LIMIT']);

export function isRetryableFailure(workflowType: WorkflowType, errorCode: string | null): boolean {
  if (!errorCode) return false;
  if (workflowType === 'LEAD_QUALIFICATION') return QUALIFICATION_RETRYABLE_CODES.has(errorCode);
  if (workflowType === 'CRM_SYNC') return CRM_RETRYABLE_CODES.has(errorCode);
  if (workflowType === 'FOLLOW_UP_GENERATION') return FOLLOW_UP_RETRYABLE_CODES.has(errorCode);
  return SALES_RETRYABLE_CODES.has(errorCode);
}

export function getRetryBlockedReason(input: {
  workflowType: WorkflowType;
  status: WorkflowStatus;
  attemptCount: number;
  maxAttempts: number;
  resultFingerprint: string | null;
  lastErrorCode: string | null;
}): RetryBlockedReason | null {
  if (input.status !== 'FAILED') return 'WORKFLOW_NOT_FAILED';
  if (input.attemptCount >= input.maxAttempts) return 'ATTEMPT_LIMIT_REACHED';
  if (input.resultFingerprint !== null) return 'NON_RETRYABLE_FAILURE';
  if (isRetryableFailure(input.workflowType, input.lastErrorCode)) return null;
  if (input.workflowType === 'CRM_SYNC' && input.lastErrorCode === 'WORKFLOW_STALE') {
    return 'STALE_EXTERNAL_EXECUTION';
  }
  if (
    input.workflowType === 'SALES_NOTIFICATION' &&
    ['SLACK_TIMEOUT', 'SLACK_PROVIDER_ERROR', 'WORKFLOW_STALE', 'NETWORK_TIMEOUT'].includes(
      input.lastErrorCode ?? '',
    )
  ) {
    return 'AMBIGUOUS_DELIVERY';
  }
  return 'NON_RETRYABLE_FAILURE';
}

export function isRetryEligible(input: Parameters<typeof getRetryBlockedReason>[0]): boolean {
  return getRetryBlockedReason(input) === null;
}

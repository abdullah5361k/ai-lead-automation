export const MAX_SLACK_PROVIDER_ATTEMPTS = 4;
export const SLACK_TIMEOUT_MS = 10000;

export function classifySlackResponse({ status, ok, ts, error }) {
  if (ok === true && typeof ts === 'string' && ts.length > 0) {
    return { kind: 'success', messageId: ts };
  }
  if (status === 429 || error === 'ratelimited' || error === 'rate_limited') {
    return { kind: 'retryable-rate-limit' };
  }
  if (
    [400, 401, 403].includes(status) ||
    [
      'invalid_auth',
      'not_authed',
      'missing_scope',
      'channel_not_found',
      'invalid_arguments',
      'no_permission',
      'restricted_action',
    ].includes(error)
  ) {
    return { kind: 'failure', errorCode: 'SLACK_AUTH_ERROR' };
  }
  return { kind: 'ambiguous', errorCode: 'SLACK_TIMEOUT' };
}

export function canRetrySlackRateLimit(attemptNumber) {
  return attemptNumber < MAX_SLACK_PROVIDER_ATTEMPTS;
}

export function boundedRetryAfterSeconds(value) {
  const parsed = Number(value);
  return Math.min(Number.isFinite(parsed) && parsed >= 0 ? parsed : 1, 120);
}

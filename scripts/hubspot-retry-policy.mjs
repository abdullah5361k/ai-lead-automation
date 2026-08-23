export const HUBSPOT_MAX_TRANSPORT_ATTEMPTS = 4;
export const HUBSPOT_RETRY_DELAYS_MS = [0, 5000, 30000, 120000];
export const HUBSPOT_TIMEOUT_MS = 15000;
export const HUBSPOT_RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export function classifyHubspotStatus(status) {
  if (status === 429) return { retryable: true, errorCode: 'HUBSPOT_RATE_LIMIT' };
  if (status === 408) return { retryable: true, errorCode: 'HUBSPOT_TIMEOUT' };
  if ([500, 502, 503, 504].includes(status)) {
    return { retryable: true, errorCode: 'HUBSPOT_PROVIDER_ERROR' };
  }
  if ([401, 403].includes(status)) return { retryable: false, errorCode: 'HUBSPOT_AUTH_ERROR' };
  if (status === 400) return { retryable: false, errorCode: 'HUBSPOT_VALIDATION_ERROR' };
  return { retryable: false, errorCode: 'HUBSPOT_PROVIDER_ERROR' };
}

export function classifyHubspotTransport(message) {
  return /timeout|reset|network|socket|connection/i.test(String(message))
    ? { retryable: true, errorCode: 'HUBSPOT_TIMEOUT' }
    : { retryable: false, errorCode: 'HUBSPOT_PROVIDER_ERROR' };
}

export function boundedRetryDelayMs(attemptNumber, retryAfterSeconds) {
  const fallback = HUBSPOT_RETRY_DELAYS_MS[Math.min(Math.max(attemptNumber - 1, 0), 3)];
  const retryAfter = Number(retryAfterSeconds);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) {
    return Math.min(retryAfter * 1000, 120000);
  }
  return fallback;
}

export function canRetryTransport(attemptNumber) {
  return attemptNumber < HUBSPOT_MAX_TRANSPORT_ATTEMPTS;
}

export function canRetryCreateAfterIdentitySearch(recordFound, attemptNumber) {
  return recordFound || canRetryTransport(attemptNumber);
}

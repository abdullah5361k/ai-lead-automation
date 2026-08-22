export const RETRYABLE_PROVIDER_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
export const MAX_PROVIDER_TRANSPORT_ATTEMPTS = 4;

export function classifyProviderFailure({
  status = 0,
  message = '',
  retryAfterSeconds = null,
  fallbackDelayMs,
}) {
  const transientMessage =
    /timeout|timed out|connection reset|ECONNRESET|temporary network|network failure|socket hang up/i.test(
      message,
    );
  const statusFromMessage = message.match(/(?:status code|HTTP)\s*(?:is\s*)?(\d{3})/i);
  const effectiveStatus = status || Number(statusFromMessage?.[1] || 0);
  const retryable = RETRYABLE_PROVIDER_STATUS_CODES.has(effectiveStatus) || transientMessage;
  const retryDelayMs =
    retryAfterSeconds !== null && Number.isFinite(retryAfterSeconds)
      ? Math.min(Math.max(0, retryAfterSeconds * 1000), fallbackDelayMs)
      : fallbackDelayMs;
  let errorCode = 'OPENAI_PROVIDER_ERROR';
  if (effectiveStatus === 400) errorCode = 'PROVIDER_VALIDATION_ERROR';
  else if (effectiveStatus === 401 || effectiveStatus === 403) errorCode = 'PROVIDER_AUTH_ERROR';
  else if (effectiveStatus === 429) errorCode = 'OPENAI_RATE_LIMIT';
  else if (effectiveStatus === 408 || transientMessage) errorCode = 'OPENAI_TIMEOUT';
  return { errorCode, retryable, retryDelayMs };
}

export function nextTransportAttempt(attempt, retryable) {
  if (!retryable || attempt >= MAX_PROVIDER_TRANSPORT_ATTEMPTS) return null;
  return attempt + 1;
}

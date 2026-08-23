import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_SLACK_PROVIDER_ATTEMPTS,
  SLACK_TIMEOUT_MS,
  boundedRetryAfterSeconds,
  canRetrySlackRateLimit,
  classifySlackResponse,
} from './slack-retry-policy.mjs';

test('Slack success uses the string ts as messageId', () => {
  assert.deepEqual(classifySlackResponse({ status: 200, ok: true, ts: '1712345678.000001' }), {
    kind: 'success',
    messageId: '1712345678.000001',
  });
});

test('only explicit rate limits are retryable and never exceed four attempts', () => {
  assert.equal(MAX_SLACK_PROVIDER_ATTEMPTS, 4);
  assert.equal(SLACK_TIMEOUT_MS, 10000);
  assert.deepEqual(classifySlackResponse({ status: 429 }), { kind: 'retryable-rate-limit' });
  assert.equal(canRetrySlackRateLimit(1), true);
  assert.equal(canRetrySlackRateLimit(4), false);
  assert.equal(boundedRetryAfterSeconds(999), 120);
});

test('auth errors do not retry', () => {
  assert.deepEqual(classifySlackResponse({ status: 401, error: 'invalid_auth' }), {
    kind: 'failure',
    errorCode: 'SLACK_AUTH_ERROR',
  });
});

test('provider failures after a send are ambiguous and do not retry', () => {
  assert.deepEqual(classifySlackResponse({ status: 503 }), {
    kind: 'ambiguous',
    errorCode: 'SLACK_TIMEOUT',
  });
});

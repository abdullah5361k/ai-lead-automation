import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HUBSPOT_MAX_TRANSPORT_ATTEMPTS,
  HUBSPOT_TIMEOUT_MS,
  boundedRetryDelayMs,
  canRetryCreateAfterIdentitySearch,
  canRetryTransport,
  classifyHubspotStatus,
  classifyHubspotTransport,
} from './hubspot-retry-policy.mjs';

test('uses the bounded HubSpot transport policy', () => {
  assert.equal(HUBSPOT_MAX_TRANSPORT_ATTEMPTS, 4);
  assert.equal(HUBSPOT_TIMEOUT_MS, 15000);
  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(classifyHubspotStatus(status).retryable, true);
  }
  for (const status of [400, 401, 403]) {
    assert.equal(classifyHubspotStatus(status).retryable, false);
  }
});

test('maps provider and transport errors to canonical HubSpot codes', () => {
  assert.deepEqual(classifyHubspotStatus(429), {
    retryable: true,
    errorCode: 'HUBSPOT_RATE_LIMIT',
  });
  assert.deepEqual(classifyHubspotStatus(401), {
    retryable: false,
    errorCode: 'HUBSPOT_AUTH_ERROR',
  });
  assert.deepEqual(classifyHubspotTransport('connection reset by peer'), {
    retryable: true,
    errorCode: 'HUBSPOT_TIMEOUT',
  });
});

test('caps retry-after and fallback delays', () => {
  assert.equal(boundedRetryDelayMs(2, 3), 3000);
  assert.equal(boundedRetryDelayMs(4, 9999), 120000);
  assert.equal(boundedRetryDelayMs(3, 'invalid'), 30000);
});

test('never permits a fifth transport attempt and requires search between ambiguous creates', () => {
  assert.equal(canRetryTransport(3), true);
  assert.equal(canRetryTransport(4), false);
  assert.equal(canRetryCreateAfterIdentitySearch(true, 4), true);
  assert.equal(canRetryCreateAfterIdentitySearch(false, 4), false);
});

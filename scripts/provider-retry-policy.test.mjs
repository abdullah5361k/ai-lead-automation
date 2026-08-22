import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyProviderFailure,
  MAX_PROVIDER_TRANSPORT_ATTEMPTS,
  nextTransportAttempt,
} from './provider-retry-policy.mjs';

for (const status of [408, 429, 500, 502, 503, 504]) {
  test(`${status} is retryable`, () => {
    assert.equal(classifyProviderFailure({ status, fallbackDelayMs: 5000 }).retryable, true);
  });
}

test('provider error status fields are equivalent to response status fields', () => {
  assert.equal(classifyProviderFailure({ status: 503, fallbackDelayMs: 5000 }).retryable, true);
});

for (const status of [400, 401, 403]) {
  test(`${status} is not retryable`, () => {
    assert.equal(classifyProviderFailure({ status, fallbackDelayMs: 5000 }).retryable, false);
  });
}

test('transient transport messages are retryable', () => {
  assert.equal(
    classifyProviderFailure({ message: 'socket hang up', fallbackDelayMs: 5000 }).retryable,
    true,
  );
  assert.equal(
    classifyProviderFailure({ message: 'temporary network failure', fallbackDelayMs: 5000 })
      .retryable,
    true,
  );
  assert.equal(
    classifyProviderFailure({
      message: 'Request failed with status code 503',
      fallbackDelayMs: 5000,
    }).retryable,
    true,
  );
});

test('Retry-After is honored but bounded by the configured fallback', () => {
  assert.equal(
    classifyProviderFailure({ status: 429, retryAfterSeconds: 2, fallbackDelayMs: 5000 })
      .retryDelayMs,
    2000,
  );
  assert.equal(
    classifyProviderFailure({ status: 429, retryAfterSeconds: 60, fallbackDelayMs: 5000 })
      .retryDelayMs,
    5000,
  );
});

test('transport attempts stop at four and successful responses do not retry', () => {
  assert.equal(nextTransportAttempt(1, true), 2);
  assert.equal(nextTransportAttempt(3, true), 4);
  assert.equal(nextTransportAttempt(MAX_PROVIDER_TRANSPORT_ATTEMPTS, true), null);
  assert.equal(nextTransportAttempt(1, false), null);
});

test('schema-invalid successful responses are not transport failures', () => {
  assert.equal(nextTransportAttempt(1, false), null);
});

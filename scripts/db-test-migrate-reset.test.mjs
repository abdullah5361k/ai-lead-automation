import assert from 'node:assert/strict';
import test from 'node:test';
import { validateTestDatabaseTarget } from './db-test-target.mjs';

const developmentUrl =
  'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_dev';
const testUrl = 'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_test';

test('accepts only the isolated test database', () => {
  assert.equal(
    validateTestDatabaseTarget({ testDatabaseUrl: testUrl, developmentDatabaseUrl: developmentUrl })
      .databaseName,
    'ai_lead_automation_test',
  );
});

test('rejects a missing test database URL', () => {
  assert.throws(
    () =>
      validateTestDatabaseTarget({
        testDatabaseUrl: undefined,
        developmentDatabaseUrl: developmentUrl,
      }),
    /TEST_DATABASE_URL is required/,
  );
});

test('rejects equal database URLs', () => {
  assert.throws(
    () =>
      validateTestDatabaseTarget({
        testDatabaseUrl: developmentUrl,
        developmentDatabaseUrl: developmentUrl,
      }),
    /same database/,
  );
});

test('rejects the development database even when the URLs differ', () => {
  assert.throws(
    () =>
      validateTestDatabaseTarget({
        testDatabaseUrl: `${developmentUrl}?schema=other`,
        developmentDatabaseUrl: testUrl,
      }),
    /must not target ai_lead_automation_dev/,
  );
});

test('rejects malformed database URLs', () => {
  assert.throws(
    () =>
      validateTestDatabaseTarget({
        testDatabaseUrl: 'not-a-database-url',
        developmentDatabaseUrl: developmentUrl,
      }),
    /valid PostgreSQL URL/,
  );
});

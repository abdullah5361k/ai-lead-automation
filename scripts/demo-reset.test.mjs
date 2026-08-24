import assert from 'node:assert/strict';
import test from 'node:test';

import { DEMO_DATABASE, assertDemoDatabaseTarget, replaceDatabaseName } from './demo-reset.mjs';

const normal = 'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_dev';

test('derives the explicitly approved demo database name', () => {
  assert.equal(
    replaceDatabaseName(normal, DEMO_DATABASE),
    'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_demo',
  );
});

test('accepts only the disposable demo target on the same local server', () => {
  const result = assertDemoDatabaseTarget(
    normal,
    'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_demo',
  );
  assert.equal(result.demo.databaseName, DEMO_DATABASE);
});

test('rejects protected, normal, malformed, and unspecified targets', () => {
  assert.throws(
    () => assertDemoDatabaseTarget(normal, normal),
    /must target ai_lead_automation_demo|must differ/u,
  );
  assert.throws(
    () =>
      assertDemoDatabaseTarget(
        normal,
        'postgresql://lead_automation:password@localhost:55432/ai_lead_automation_test',
      ),
    /must target ai_lead_automation_demo/u,
  );
  assert.throws(
    () => assertDemoDatabaseTarget(normal, 'not-a-database-url'),
    /valid PostgreSQL URL/u,
  );
  assert.throws(
    () =>
      assertDemoDatabaseTarget(
        normal,
        'postgresql://lead_automation:password@other-host:55432/ai_lead_automation_demo',
      ),
    /same local PostgreSQL server/u,
  );
});

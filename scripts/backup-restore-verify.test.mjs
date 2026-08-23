import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACKUP_RESTORE_DATABASE,
  BACKUP_SOURCE_DATABASE,
  assertDisposableTarget,
  parseDatabaseUrl,
  replaceDatabaseName,
} from './backup-restore-verify.mjs';

test('backup targets are explicit disposable databases', () => {
  const normal = 'postgresql://user:password@localhost:55432/ai_lead_automation_dev?schema=public';
  assert.equal(parseDatabaseUrl('DATABASE_URL', normal).databaseName, 'ai_lead_automation_dev');
  assert.equal(
    new URL(replaceDatabaseName(normal, BACKUP_SOURCE_DATABASE)).pathname,
    '/' + BACKUP_SOURCE_DATABASE,
  );
  assert.throws(
    () => assertDisposableTarget('BACKUP_SOURCE_DATABASE_URL', normal, BACKUP_SOURCE_DATABASE),
    /must target ai_lead_automation_backup_source/,
  );
  assert.throws(
    () =>
      assertDisposableTarget(
        'BACKUP_RESTORE_DATABASE_URL',
        'postgresql://user:password@localhost:55432/ai_lead_automation_test',
        'ai_lead_automation_test',
      ),
    /protected normal database/,
  );
});

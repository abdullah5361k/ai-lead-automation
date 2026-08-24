import { closeSync, existsSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BACKUP_SOURCE_DATABASE = 'ai_lead_automation_backup_source';
export const BACKUP_RESTORE_DATABASE = 'ai_lead_automation_backup_restore';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function parseDatabaseUrl(name, value) {
  if (!value) throw new Error(name + ' is required.');
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(name + ' must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error(name + ' must be a valid PostgreSQL URL.');
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//u, ''));
  if (!databaseName) throw new Error(name + ' must include a database name.');
  return { parsed, databaseName };
}

export function databaseIdentity(target) {
  return [
    target.parsed.protocol,
    target.parsed.hostname.toLowerCase(),
    target.parsed.port || '5432',
    target.databaseName,
  ].join('|');
}

export function replaceDatabaseName(value, databaseName) {
  const parsed = parseDatabaseUrl('DATABASE_URL', value).parsed;
  parsed.pathname = '/' + encodeURIComponent(databaseName);
  return parsed.toString();
}

export function assertDisposableTarget(name, value, expectedDatabaseName) {
  const target = parseDatabaseUrl(name, value);
  if (target.databaseName !== expectedDatabaseName) {
    throw new Error(name + ' must target ' + expectedDatabaseName + '.');
  }
  if (['ai_lead_automation_dev', 'ai_lead_automation_test'].includes(target.databaseName)) {
    throw new Error(name + ' cannot target a protected normal database.');
  }
  return target;
}

export function assertDistinctBackupTargets(normalValue, sourceValue, restoreValue) {
  const normal = parseDatabaseUrl('DATABASE_URL', normalValue);
  const source = parseDatabaseUrl('BACKUP_SOURCE_DATABASE_URL', sourceValue);
  const restore = parseDatabaseUrl('BACKUP_RESTORE_DATABASE_URL', restoreValue);
  if (
    databaseIdentity(source) === databaseIdentity(normal) ||
    databaseIdentity(restore) === databaseIdentity(normal)
  ) {
    throw new Error('Backup verification targets must not equal DATABASE_URL.');
  }
  if (databaseIdentity(source) === databaseIdentity(restore)) {
    throw new Error('Backup source and restore targets must differ.');
  }
  return { normal, source, restore };
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(command + ' failed with status ' + (result.status ?? 'unknown') + '.');
  }
}

function databaseCredentials(value, label) {
  const target = parseDatabaseUrl(label, value);
  return {
    target,
    username: decodeURIComponent(target.parsed.username),
    password: decodeURIComponent(target.parsed.password),
  };
}

function runPsql(databaseUrl, databaseName, args, options = {}) {
  const credentials = databaseCredentials(databaseUrl, 'DATABASE_URL');
  run(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      '-e',
      'PGPASSWORD=' + credentials.password,
      'postgres',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      credentials.username,
      '-d',
      databaseName,
      ...args,
    ],
    options,
  );
}

function createDatabase(databaseUrl, databaseName) {
  runPsql(databaseUrl, 'postgres', [
    '-c',
    'DROP DATABASE IF EXISTS "' + databaseName + '" WITH (FORCE)',
  ]);
  runPsql(databaseUrl, 'postgres', ['-c', 'CREATE DATABASE "' + databaseName + '"']);
}

function dropDatabase(databaseUrl, databaseName) {
  runPsql(databaseUrl, 'postgres', [
    '-c',
    'DROP DATABASE IF EXISTS "' + databaseName + '" WITH (FORCE)',
  ]);
}

function seedSyntheticState(databaseUrl, databaseName) {
  const sql = [
    "INSERT INTO admin_users (id, email, password_hash, role, is_active, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000001', 'backup-admin@example.test', 'synthetic-argon2id-hash', 'ADMIN', true, now(), now());",
    "INSERT INTO leads (id, first_name, last_name, email, company_name, company_website, company_domain, industry, company_size, requested_service, budget_range, timeline, project_description, project_description_hash, qualification_tier, processing_status, final_score, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000002', 'Backup', 'Fixture', 'backup@example.test', 'Backup Fixture Inc', 'https://backup.example.test', 'backup.example.test', 'Software', 'FROM_11_TO_50', 'AI_AUTOMATION', 'FROM_7500_TO_15000', 'FROM_2_TO_6_WEEKS', 'Synthetic backup verification request.', repeat('a', 64), 'HOT', 'COMPLETED', 90, now(), now());",
    "INSERT INTO lead_qualifications (id, lead_id, service_match, buying_intent, problem_clarity, urgency, decision_maker_signal, request_summary, ai_confidence, service_fit_score, budget_score, intent_score, timeline_score, company_fit_score, submission_quality_score, total_score, automated_tier, ai_model, prompt_version, qualification_rules_version, created_at) VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 'HIGH', 'HIGH', 'HIGH', 'MEDIUM', 'HIGH', 'Synthetic qualification', 0.95, 30, 25, 20, 10, 0, 5, 90, 'HOT', 'synthetic-model', 'synthetic-prompt', 'synthetic-rules', now());",
    "INSERT INTO qualification_flags (id, lead_id, qualification_id, type, severity, description, resolved, created_at) VALUES ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'POTENTIAL_DUPLICATE', 'WARNING', 'Synthetic warning.', false, now());",
    "INSERT INTO workflow_runs (id, lead_id, workflow_type, workflow_version, status, idempotency_key, result_fingerprint, attempt_count, completed_at, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000002', 'LEAD_QUALIFICATION', 'lead-qualification-v1', 'SUCCEEDED', 'backup:qualification', repeat('b', 64), 1, now(), now(), now()), ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002', 'CRM_SYNC', 'crm-sync-v1', 'SUCCEEDED', 'backup:crm', repeat('c', 64), 1, now(), now(), now()), ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000002', 'FOLLOW_UP_GENERATION', 'follow-up-generation-v1', 'SUCCEEDED', 'backup:follow-up', repeat('d', 64), 1, now(), now(), now()), ('00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000002', 'SALES_NOTIFICATION', 'sales-notification-v1', 'SUCCEEDED', 'backup:sales', repeat('e', 64), 1, now(), now(), now());",
    "INSERT INTO follow_up_drafts (id, lead_id, workflow_run_id, subject, body, ai_model, prompt_version, created_at, updated_at) VALUES ('00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000007', 'Synthetic follow-up', 'Synthetic draft body.', 'synthetic-follow-up-model', 'synthetic-follow-up-v1', now(), now());",
    "INSERT INTO lead_reviews (id, lead_id, qualification_id, automated_tier, calculated_score, human_decision, reviewer_id, reason, created_at) VALUES ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'HOT', 90, 'HOT', '00000000-0000-4000-8000-000000000001', 'Synthetic review.', now());",
    "INSERT INTO audit_logs (id, lead_id, actor_type, actor_id, event_type, metadata, created_at) VALUES ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-000000000002', 'SYSTEM', null, 'LEAD_CREATED', '{\"synthetic\":true}', now());",
  ].join('\n');
  runPsql(databaseUrl, databaseName, ['-c', sql]);
}

function verifyRestoredState(databaseUrl, databaseName) {
  const credentials = databaseCredentials(databaseUrl, 'BACKUP_RESTORE_DATABASE_URL');
  const sql =
    "SELECT (SELECT count(*) FROM leads) = 1 AND (SELECT count(*) FROM lead_qualifications) = 1 AND (SELECT count(*) FROM qualification_flags) = 1 AND (SELECT count(*) FROM workflow_runs) = 4 AND (SELECT count(*) FROM follow_up_drafts) = 1 AND (SELECT count(*) FROM admin_users) = 1 AND (SELECT count(*) FROM lead_reviews) = 1 AND (SELECT count(*) FROM audit_logs) = 1 AND (SELECT count(*) FROM _prisma_migrations) >= 4 AND (SELECT count(*) FROM pg_constraint WHERE conrelid = 'workflow_runs'::regclass AND contype IN ('p', 'u', 'f')) >= 2 AND (SELECT count(*) FROM pg_constraint WHERE conrelid = 'leads'::regclass AND contype = 'c') >= 1 AND (SELECT count(*) FROM pg_indexes WHERE tablename = 'workflow_runs' AND indexname LIKE '%idempotency_key%') >= 1 AND (SELECT count(*) FROM pg_indexes WHERE tablename = 'follow_up_drafts' AND indexname LIKE '%workflow_run_id%') >= 1;";
  const result = spawnSync(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      '-e',
      'PGPASSWORD=' + credentials.password,
      'postgres',
      'psql',
      '-t',
      '-A',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      credentials.username,
      '-d',
      databaseName,
      '-c',
      sql,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0 || result.stdout.trim() !== 't') {
    throw new Error(
      'Restored backup state or constraints did not match the synthetic verification set.',
    );
  }
}

export async function verifyBackupRestore() {
  const sourceUrl = replaceDatabaseName(process.env.DATABASE_URL, BACKUP_SOURCE_DATABASE);
  const restoreUrl = replaceDatabaseName(process.env.DATABASE_URL, BACKUP_RESTORE_DATABASE);
  assertDisposableTarget('BACKUP_SOURCE_DATABASE_URL', sourceUrl, BACKUP_SOURCE_DATABASE);
  assertDisposableTarget('BACKUP_RESTORE_DATABASE_URL', restoreUrl, BACKUP_RESTORE_DATABASE);
  assertDistinctBackupTargets(process.env.DATABASE_URL, sourceUrl, restoreUrl);

  const artifact = path.join('/tmp', 'ai-lead-automation-' + process.pid + '.dump');
  let artifactFd;
  try {
    createDatabase(process.env.DATABASE_URL, BACKUP_SOURCE_DATABASE);
    run('pnpm', ['--filter', '@ai-lead-automation/api', 'prisma:migrate:deploy'], {
      env: { ...process.env, DATABASE_URL: sourceUrl },
    });
    seedSyntheticState(process.env.DATABASE_URL, BACKUP_SOURCE_DATABASE);

    artifactFd = openSync(artifact, 'w');
    const sourceCredentials = databaseCredentials(sourceUrl, 'BACKUP_SOURCE_DATABASE_URL');
    run(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        '-e',
        'PGPASSWORD=' + sourceCredentials.password,
        'postgres',
        'pg_dump',
        '--format=custom',
        '--no-owner',
        '--no-privileges',
        '-U',
        sourceCredentials.username,
        '-d',
        BACKUP_SOURCE_DATABASE,
      ],
      { stdio: ['ignore', artifactFd, 'inherit'] },
    );
    createDatabase(process.env.DATABASE_URL, BACKUP_RESTORE_DATABASE);
    const dumpFd = openSync(artifact, 'r');
    const restoreCredentials = databaseCredentials(restoreUrl, 'BACKUP_RESTORE_DATABASE_URL');
    run(
      'docker',
      [
        'compose',
        'exec',
        '-T',
        '-e',
        'PGPASSWORD=' + restoreCredentials.password,
        'postgres',
        'pg_restore',
        '--no-owner',
        '--no-privileges',
        '-U',
        restoreCredentials.username,
        '-d',
        BACKUP_RESTORE_DATABASE,
      ],
      { stdio: [dumpFd, 'inherit', 'inherit'] },
    );
    closeSync(dumpFd);
    verifyRestoredState(restoreUrl, BACKUP_RESTORE_DATABASE);
    console.log('Isolated PostgreSQL backup/restore verification passed.');
  } finally {
    if (artifactFd !== undefined) closeSync(artifactFd);
    if (existsSync(artifact)) unlinkSync(artifact);
    try {
      dropDatabase(process.env.DATABASE_URL, BACKUP_RESTORE_DATABASE);
    } catch {}
    try {
      dropDatabase(process.env.DATABASE_URL, BACKUP_SOURCE_DATABASE);
    } catch {}
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const loadEnvFile = (filePath) => {
    try {
      for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/u)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u);
        if (!match || process.env[match[1]] !== undefined) continue;
        let value = match[2];
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        process.env[match[1]] = value;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  };
  loadEnvFile(path.join(root, '.env'));
  loadEnvFile(path.join(root, 'apps/api/.env'));
  verifyBackupRestore().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Backup/restore verification failed.');
    process.exitCode = 1;
  });
}

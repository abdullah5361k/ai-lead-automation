import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEMO_DATABASE = 'ai_lead_automation_demo';
const PROTECTED_DATABASES = new Set(['ai_lead_automation_dev', 'ai_lead_automation_test']);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFile(filePath) {
  try {
    const contents = readFileSync(filePath, 'utf8');
    for (const line of contents.split(/\r?\n/u)) {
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
}

loadEnvFile(path.join(root, '.env'));
loadEnvFile(path.join(root, 'apps/api/.env'));

export function parseDatabaseUrl(name, value) {
  if (!value) throw new Error(`${name} is required.`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error(`${name} must be a valid PostgreSQL URL.`);
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//u, ''));
  if (!databaseName) throw new Error(`${name} must include a database name.`);
  return { parsed, databaseName };
}

export function replaceDatabaseName(value, databaseName) {
  const parsed = parseDatabaseUrl('DATABASE_URL', value).parsed;
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

function serverIdentity(target) {
  return [
    target.parsed.protocol,
    target.parsed.hostname.toLowerCase(),
    target.parsed.port || '5432',
    target.parsed.username,
  ].join('|');
}

export function assertDemoDatabaseTarget(normalValue, demoValue) {
  const normal = parseDatabaseUrl('DATABASE_URL', normalValue);
  const demo = parseDatabaseUrl('DEMO_DATABASE_URL', demoValue);
  if (demo.databaseName !== DEMO_DATABASE) {
    throw new Error(`DEMO_DATABASE_URL must target ${DEMO_DATABASE}.`);
  }
  if (PROTECTED_DATABASES.has(demo.databaseName)) {
    throw new Error('The demo command cannot target a protected normal database.');
  }
  if (normal.databaseName === demo.databaseName) {
    throw new Error('The demo database must differ from DATABASE_URL.');
  }
  if (PROTECTED_DATABASES.has(normal.databaseName)) {
    // Development/test are allowed as the connection used to create the disposable database.
    // They are never mutated by the demo reset itself.
  }
  if (serverIdentity(normal) !== serverIdentity(demo)) {
    throw new Error('DEMO_DATABASE_URL must use the same local PostgreSQL server and user.');
  }
  return { normal, demo };
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} failed with status ${result.status ?? 'unknown'}.`);
  }
}

function credentials(value, name) {
  const target = parseDatabaseUrl(name, value);
  return {
    target,
    username: decodeURIComponent(target.parsed.username),
    password: decodeURIComponent(target.parsed.password),
  };
}

function runPsql(connectionUrl, databaseName, args) {
  const { username, password } = credentials(connectionUrl, 'DATABASE_URL');
  run('docker', [
    'compose',
    'exec',
    '-T',
    '-e',
    `PGPASSWORD=${password}`,
    'postgres',
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    username,
    '-d',
    databaseName,
    ...args,
  ]);
}

function quote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function idempotencyKey(leadId, type, version) {
  return `lead:${leadId}:${type}:${version}`;
}

const leads = [
  [
    '00000000-0000-4000-8000-000000000101',
    'Demo',
    'Hot',
    'demo-hot@demo-hot.example.test',
    'Demo Hot Systems',
    'demo-hot.example.test',
    'demo-hot',
    'AI_AUTOMATION',
    'ABOVE_15000',
    'WITHIN_2_WEEKS',
    '[demo-hot] Build an inbound automation system for our sales team.',
  ],
  [
    '00000000-0000-4000-8000-000000000102',
    'Demo',
    'Qualified',
    'demo-qualified@demo-qualified.example.test',
    'Demo Qualified Systems',
    'demo-qualified.example.test',
    'demo-qualified',
    'AI_AUTOMATION',
    'FROM_3000_TO_7500',
    'FROM_1_TO_3_MONTHS',
    '[demo-qualified] Improve our internal automation workflow and reporting.',
  ],
  [
    '00000000-0000-4000-8000-000000000103',
    'Demo',
    'Review',
    'demo-needs-review@demo-review.example.test',
    'Demo Review Systems',
    'demo-review.example.test',
    'demo-needs-review',
    'AI_AUTOMATION',
    'FROM_3000_TO_7500',
    'FROM_2_TO_6_WEEKS',
    '[demo-needs-review] We need help understanding and improving an unclear business process.',
  ],
  [
    '00000000-0000-4000-8000-000000000104',
    'Demo',
    'Low Fit',
    'demo-low-fit@demo-low-fit.example.test',
    'Demo Low Fit',
    'demo-low-fit.example.test',
    'demo-low-fit',
    'OTHER',
    'UNDER_1000',
    'FLEXIBLE',
    '[demo-low-fit] This is a student assignment and not a commercial project.',
  ],
  [
    '00000000-0000-4000-8000-000000000105',
    'Demo',
    'Duplicate',
    'demo-duplicate@demo-duplicate.example.test',
    'Demo Duplicate',
    'demo-duplicate.example.test',
    'demo-duplicate',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'FROM_2_TO_6_WEEKS',
    '[demo-duplicate] Automate our inbound sales qualification workflow for a product team.',
  ],
  [
    '00000000-0000-4000-8000-000000000106',
    'Demo',
    'Potential Base',
    'base@demo-potential.example.test',
    'Demo Potential Duplicate',
    'demo-potential.example.test',
    'demo-potential-duplicate',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'FROM_2_TO_6_WEEKS',
    '[demo-potential-duplicate] Automate our inbound sales qualification workflow for a product team.',
  ],
  [
    '00000000-0000-4000-8000-000000000107',
    'Demo',
    'Potential',
    'other@demo-potential.example.test',
    'Demo Potential Duplicate',
    'demo-potential.example.test',
    'demo-potential-duplicate',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'FROM_2_TO_6_WEEKS',
    '[demo-potential-duplicate] Automate our inbound sales qualification workflow for a product team.',
  ],
  [
    '00000000-0000-4000-8000-000000000108',
    'Demo',
    'Retry',
    'demo-retryable@demo-retry.example.test',
    'Demo Retry Systems',
    'demo-retry.example.test',
    'demo-retryable-failure',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'WITHIN_2_WEEKS',
    '[demo-retryable-failure] Recover a failed qualification dispatch safely.',
  ],
  [
    '00000000-0000-4000-8000-000000000109',
    'Demo',
    'Slack',
    'demo-slack@demo-slack.example.test',
    'Demo Slack Systems',
    'demo-slack.example.test',
    'demo-slack-ambiguous',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'WITHIN_2_WEEKS',
    '[demo-slack-ambiguous] Notify sales about an approved automation request.',
  ],
  [
    '00000000-0000-4000-8000-000000000110',
    'Demo',
    'CRM',
    'demo-crm@demo-crm.example.test',
    'Demo CRM Systems',
    'demo-crm.example.test',
    'demo-crm-stale',
    'AI_AUTOMATION',
    'FROM_7500_TO_15000',
    'WITHIN_2_WEEKS',
    '[demo-crm-stale] Synchronize this approved automation request safely.',
  ],
];

const qualificationIds = {
  slack: '00000000-0000-4000-8000-000000000401',
  crm: '00000000-0000-4000-8000-000000000402',
};

const workflowIds = {
  retry: '00000000-0000-4000-8000-000000000501',
  slackQualification: '00000000-0000-4000-8000-000000000502',
  slackCrm: '00000000-0000-4000-8000-000000000503',
  slackFollowUp: '00000000-0000-4000-8000-000000000504',
  slackNotification: '00000000-0000-4000-8000-000000000505',
  crmQualification: '00000000-0000-4000-8000-000000000506',
  crmSync: '00000000-0000-4000-8000-000000000507',
};

function leadRows() {
  return leads.map(
    (
      [
        id,
        firstName,
        lastName,
        email,
        companyName,
        domain,
        marker,
        service,
        budget,
        timeline,
        description,
      ],
      index,
    ) => {
      const hash =
        index === 5 || index === 6
          ? 'f'.repeat(64)
          : String(index + 1)
              .repeat(64)
              .slice(0, 64);
      const isDownstreamFailureScenario =
        marker === 'demo-slack-ambiguous' || marker === 'demo-crm-stale';
      const tier = isDownstreamFailureScenario ? 'HOT' : 'UNASSESSED';
      const status =
        marker === 'demo-retryable-failure' ||
        marker === 'demo-slack-ambiguous' ||
        marker === 'demo-crm-stale'
          ? 'FAILED'
          : 'RECEIVED';
      const score = isDownstreamFailureScenario ? '95' : 'NULL';
      const hubspot =
        marker === 'demo-slack-ambiguous'
          ? `${quote('contact-demo-slack')}, ${quote('company-demo-slack')}`
          : 'NULL, NULL';
      return `(${quote(id)}, ${quote(firstName)}, ${quote(lastName)}, ${quote(email)}, NULL, ${quote(companyName)}, ${quote(`https://${domain}`)}, ${quote(domain)}, ${quote('Software')}, ${quote('FROM_11_TO_50')}, ${quote(service)}, ${quote(budget)}, ${quote(timeline)}, ${quote(description)}, ${quote(hash)}, ${quote(tier)}, ${quote(status)}, ${score}, ${hubspot}, now(), now())`;
    },
  );
}

function workflowRow(id, leadId, type, version, status, attemptCount, options = {}) {
  const resultFingerprint = options.resultFingerprint ? quote(options.resultFingerprint) : 'NULL';
  const externalExecutionId = options.externalExecutionId
    ? quote(options.externalExecutionId)
    : 'NULL';
  const lastErrorCode = options.lastErrorCode ? quote(options.lastErrorCode) : 'NULL';
  const lastErrorMessage = options.lastErrorMessage ? quote(options.lastErrorMessage) : 'NULL';
  const completedAt = status === 'SUCCEEDED' || status === 'FAILED' ? 'now()' : 'NULL';
  const startedAt = attemptCount > 0 ? 'now()' : 'NULL';
  return `(${quote(id)}, ${quote(leadId)}, ${quote(type)}, ${quote(version)}, ${quote(status)}, ${quote(idempotencyKey(leadId, type, version))}, ${resultFingerprint}, ${externalExecutionId}, ${attemptCount}, ${startedAt}, ${completedAt}, ${lastErrorCode}, ${lastErrorMessage}, now(), now())`;
}

function qualificationRow(id, leadId) {
  return `(${quote(id)}, ${quote(leadId)}, 'HIGH', 'HIGH', 'HIGH', 'HIGH', 'HIGH', ${quote('Synthetic approved automation request.')}, NULL, NULL, ${quote('AI automation')}, 0.95, 30, 25, 20, 10, 5, 5, 95, 'HOT', ${quote('test-qualification-model')}, ${quote('lead-qualification-v1')}, ${quote('qualification-rules-v1')}, now())`;
}

function buildSeedSql() {
  const rows = leads.map(([id]) => id);
  const workflows = [
    ...leads
      .slice(0, 7)
      .map(([leadId], index) =>
        workflowRow(
          `00000000-0000-4000-8000-000000000${601 + index}`,
          leadId,
          'LEAD_QUALIFICATION',
          'lead-qualification-v1',
          'PENDING',
          0,
        ),
      ),
    workflowRow(
      workflowIds.retry,
      rows[7],
      'LEAD_QUALIFICATION',
      'lead-qualification-v1',
      'FAILED',
      1,
      {
        externalExecutionId: 'demo-retry-execution',
        lastErrorCode: 'WORKFLOW_DISPATCH_FAILED',
        lastErrorMessage: 'Synthetic definitive dispatch failure.',
      },
    ),
    workflowRow(
      workflowIds.slackQualification,
      rows[8],
      'LEAD_QUALIFICATION',
      'lead-qualification-v1',
      'SUCCEEDED',
      1,
      { resultFingerprint: 'q'.repeat(64) },
    ),
    workflowRow(workflowIds.slackCrm, rows[8], 'CRM_SYNC', 'crm-sync-v1', 'SUCCEEDED', 1, {
      resultFingerprint: 'c'.repeat(64),
    }),
    workflowRow(
      workflowIds.slackFollowUp,
      rows[8],
      'FOLLOW_UP_GENERATION',
      'follow-up-generation-v1',
      'SUCCEEDED',
      1,
      { resultFingerprint: 'f'.repeat(64) },
    ),
    workflowRow(
      workflowIds.slackNotification,
      rows[8],
      'SALES_NOTIFICATION',
      'sales-notification-v1',
      'FAILED',
      1,
      {
        externalExecutionId: 'demo-slack-execution',
        lastErrorCode: 'SLACK_TIMEOUT',
        lastErrorMessage: 'Synthetic ambiguous Slack delivery.',
      },
    ),
    workflowRow(
      workflowIds.crmQualification,
      rows[9],
      'LEAD_QUALIFICATION',
      'lead-qualification-v1',
      'SUCCEEDED',
      1,
      { resultFingerprint: 'q'.repeat(64) },
    ),
    workflowRow(workflowIds.crmSync, rows[9], 'CRM_SYNC', 'crm-sync-v1', 'FAILED', 1, {
      externalExecutionId: 'demo-crm-execution',
      lastErrorCode: 'WORKFLOW_STALE',
      lastErrorMessage: 'Synthetic unresolved external CRM execution.',
    }),
  ];
  const qualifications = [
    qualificationRow(qualificationIds.slack, rows[8]),
    qualificationRow(qualificationIds.crm, rows[9]),
  ];
  const draft = `(${quote('00000000-0000-4000-8000-000000000801')}, ${quote(rows[8])}, ${quote(workflowIds.slackFollowUp)}, ${quote('Synthetic follow-up draft')}, ${quote('Synthetic draft for the controlled demo.')}, ${quote('test-follow-up-model')}, ${quote('lead-follow-up-v1')}, now(), now())`;
  const auditRows = leads.map(
    ([id]) =>
      `(${quote(`00000000-0000-4000-8000-${String(900 + Number.parseInt(id.slice(-3), 10)).padStart(12, '0')}`)}, ${quote(id)}, 'SYSTEM', NULL, 'LEAD_CREATED', '{"synthetic":true}', now())`,
  );
  return [
    `INSERT INTO leads (id, first_name, last_name, email, phone, company_name, company_website, company_domain, industry, company_size, requested_service, budget_range, timeline, project_description, project_description_hash, qualification_tier, processing_status, final_score, hubspot_contact_id, hubspot_company_id, created_at, updated_at) VALUES\n${leadRows().join(',\n')};`,
    `INSERT INTO workflow_runs (id, lead_id, workflow_type, workflow_version, status, idempotency_key, result_fingerprint, external_execution_id, attempt_count, started_at, completed_at, last_error_code, last_error_message, created_at, updated_at) VALUES\n${workflows.join(',\n')};`,
    `INSERT INTO lead_qualifications (id, lead_id, service_match, buying_intent, problem_clarity, urgency, decision_maker_signal, request_summary, explicit_budget_text, explicit_timeline_text, explicit_service_text, ai_confidence, service_fit_score, budget_score, intent_score, timeline_score, company_fit_score, submission_quality_score, total_score, automated_tier, ai_model, prompt_version, qualification_rules_version, created_at) VALUES\n${qualifications.join(',\n')};`,
    `INSERT INTO follow_up_drafts (id, lead_id, workflow_run_id, subject, body, ai_model, prompt_version, created_at, updated_at) VALUES ${draft};`,
    `INSERT INTO audit_logs (id, lead_id, actor_type, actor_id, event_type, metadata, created_at) VALUES\n${auditRows.join(',\n')};`,
  ].join('\n');
}

export function resetDemoDatabase({ normalUrl, demoUrl }) {
  const { normal, demo } = assertDemoDatabaseTarget(normalUrl, demoUrl);
  runPsql(normalUrl, 'postgres', [
    `-c`,
    `DROP DATABASE IF EXISTS "${demo.databaseName}" WITH (FORCE)`,
  ]);
  runPsql(normalUrl, 'postgres', ['-c', `CREATE DATABASE "${demo.databaseName}"`]);
  const migrateResult = spawnSync(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    ['--filter', '@ai-lead-automation/api', 'prisma:migrate:deploy'],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: demo.parsed.toString(), NODE_ENV: 'development' },
      stdio: 'inherit',
    },
  );
  if (migrateResult.error) throw migrateResult.error;
  if (migrateResult.status !== 0) throw new Error('Demo database migrations failed.');
  runPsql(demo.parsed.toString(), demo.databaseName, ['-c', buildSeedSql()]);
  return { normalDatabase: normal.databaseName, demoDatabase: demo.databaseName };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const normalUrl = process.env.DATABASE_URL;
    const demoUrl = process.env.DEMO_DATABASE_URL ?? replaceDatabaseName(normalUrl, DEMO_DATABASE);
    resetDemoDatabase({ normalUrl, demoUrl });
    console.log(`Reset synthetic demo database ${DEMO_DATABASE}.`);
    console.log('Bootstrap an operator-supplied admin with: pnpm admin:bootstrap');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Demo reset failed.');
    process.exitCode = 1;
  }
}

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const required = [
  'DATABASE_URL',
  'ADMIN_JWT_SECRET',
  'ALLOWED_ORIGIN',
  'NESTJS_TO_N8N_SIGNING_SECRET',
  'N8N_TO_NESTJS_SIGNING_SECRET',
  'OPENAI_QUALIFICATION_MODEL',
  'LEAD_QUALIFICATION_PROMPT_VERSION',
  'OPENAI_FOLLOW_UP_MODEL',
  'LEAD_FOLLOW_UP_PROMPT_VERSION',
  'QUALIFICATION_RULES_VERSION',
  'N8N_QUALIFICATION_WEBHOOK_URL',
  'N8N_CRM_SYNC_WEBHOOK_URL',
  'N8N_FOLLOW_UP_WEBHOOK_URL',
  'N8N_SALES_NOTIFICATION_WEBHOOK_URL',
];

const workflowFiles = [
  'automation/n8n/lead-qualification-v1.json',
  'automation/n8n/crm-sync-v1.json',
  'automation/n8n/follow-up-generation-v1.json',
  'automation/n8n/sales-notification-v1.json',
  'automation/prompts/lead-qualification-v1.md',
  'automation/prompts/lead-follow-up-v1.md',
];

const workflowContracts = [
  ['N8N_QUALIFICATION_WEBHOOK_URL', 'lead-qualification-v1', 'lead-qualification-v1.json'],
  ['N8N_CRM_SYNC_WEBHOOK_URL', 'crm-sync-v1', 'crm-sync-v1.json'],
  ['N8N_FOLLOW_UP_WEBHOOK_URL', 'follow-up-generation-v1', 'follow-up-generation-v1.json'],
  ['N8N_SALES_NOTIFICATION_WEBHOOK_URL', 'sales-notification-v1', 'sales-notification-v1.json'],
];

export function validateEnvironment(environment = process.env) {
  const errors = [];
  for (const name of required) {
    if (!environment[name]) errors.push(name + ' is required.');
  }
  if (environment.DATABASE_URL) {
    try {
      const databaseUrl = new URL(environment.DATABASE_URL);
      if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol))
        errors.push('DATABASE_URL must be PostgreSQL.');
    } catch {
      errors.push('DATABASE_URL must be a valid PostgreSQL URL.');
    }
  }
  if (
    environment.ADMIN_JWT_SECRET &&
    Buffer.byteLength(environment.ADMIN_JWT_SECRET, 'utf8') < 32
  ) {
    errors.push('ADMIN_JWT_SECRET must contain at least 32 UTF-8 bytes.');
  }
  for (const name of ['NESTJS_TO_N8N_SIGNING_SECRET', 'N8N_TO_NESTJS_SIGNING_SECRET']) {
    if (environment[name] && environment[name].length < 16)
      errors.push(name + ' must contain at least 16 characters.');
  }
  if (environment.ALLOWED_ORIGIN) {
    try {
      const origin = new URL(environment.ALLOWED_ORIGIN);
      if (!['http:', 'https:'].includes(origin.protocol))
        errors.push('ALLOWED_ORIGIN must use HTTP or HTTPS.');
    } catch {
      errors.push('ALLOWED_ORIGIN must be a valid URL.');
    }
  }
  for (const name of required.filter((value) => value.includes('WEBHOOK_URL'))) {
    if (!environment[name]) continue;
    try {
      const url = new URL(environment[name]);
      if (!['http:', 'https:'].includes(url.protocol))
        errors.push(name + ' must use HTTP or HTTPS.');
    } catch {
      errors.push(name + ' must be a valid URL.');
    }
  }
  for (const name of [
    'WORKFLOW_DISPATCH_INTERVAL_MS',
    'WORKFLOW_DISPATCH_BATCH_SIZE',
    'WORKFLOW_DISPATCH_TIMEOUT_MS',
    'WORKFLOW_TIMEOUT_MS',
    'WORKFLOW_MAX_ATTEMPTS',
  ]) {
    if (
      environment[name] !== undefined &&
      (!Number.isInteger(Number(environment[name])) || Number(environment[name]) <= 0)
    ) {
      errors.push(name + ' must be a positive integer.');
    }
  }
  if (environment.NODE_ENV === 'production') {
    const productionDefaults = {
      PUBLIC_LEAD_RATE_LIMIT_MAX: 5,
      PUBLIC_LEAD_RATE_LIMIT_WINDOW_MS: 600000,
      PUBLIC_API_RATE_LIMIT_MAX: 60,
      PUBLIC_API_RATE_LIMIT_WINDOW_MS: 60000,
    };
    for (const [name, expected] of Object.entries(productionDefaults)) {
      if (environment[name] !== undefined && Number(environment[name]) !== expected) {
        errors.push(`${name} must retain the approved production value.`);
      }
    }
  }
  for (const [urlName, expectedPath, fileName] of workflowContracts) {
    if (!environment[urlName]) continue;
    try {
      const url = new URL(environment[urlName]);
      if (url.pathname !== `/webhook/${expectedPath}`) {
        errors.push(`${urlName} must use /webhook/${expectedPath}.`);
      }
    } catch {
      // The URL format error is reported by the required URL validation above.
    }
    const workflowPath = path.join(root, 'automation/n8n', fileName);
    try {
      const workflow = JSON.parse(readFileSync(workflowPath, 'utf8'));
      if (workflow.name !== expectedPath) {
        errors.push(`${fileName} must declare workflow version ${expectedPath}.`);
      }
    } catch {
      errors.push(`${fileName} must be valid JSON.`);
    }
  }
  const promptContracts = [
    ['LEAD_QUALIFICATION_PROMPT_VERSION', 'lead-qualification-v1.md'],
    ['LEAD_FOLLOW_UP_PROMPT_VERSION', 'lead-follow-up-v1.md'],
  ];
  for (const [versionName, fileName] of promptContracts) {
    if (!environment[versionName]) continue;
    const promptPath = path.join(root, 'automation/prompts', fileName);
    if (!existsSync(promptPath)) errors.push(`${fileName} is missing.`);
    if (environment[versionName] !== fileName.replace(/\.md$/u, '')) {
      errors.push(`${versionName} must match ${fileName.replace(/\.md$/u, '')}.`);
    }
  }
  for (const relativePath of workflowFiles) {
    if (!existsSync(path.join(root, relativePath))) errors.push(relativePath + ' is missing.');
  }
  return errors;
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
  const errors = validateEnvironment();
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    console.log('Release configuration check passed without printing secret values.');
  }
}

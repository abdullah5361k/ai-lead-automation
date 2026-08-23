import { existsSync } from 'node:fs';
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
  for (const relativePath of workflowFiles) {
    if (!existsSync(path.join(root, relativePath))) errors.push(relativePath + ' is missing.');
  }
  return errors;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const errors = validateEnvironment();
  if (errors.length > 0) {
    for (const error of errors) console.error(error);
    process.exitCode = 1;
  } else {
    console.log('Release configuration check passed without printing secret values.');
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';

import { validateEnvironment } from './release-check.mjs';

const valid = {
  DATABASE_URL: 'postgresql://user:password@localhost:5432/db',
  ADMIN_JWT_SECRET: 'a'.repeat(32),
  ALLOWED_ORIGIN: 'https://app.example.com',
  NESTJS_TO_N8N_SIGNING_SECRET: 'a'.repeat(16),
  N8N_TO_NESTJS_SIGNING_SECRET: 'b'.repeat(16),
  OPENAI_QUALIFICATION_MODEL: 'qualification-model',
  LEAD_QUALIFICATION_PROMPT_VERSION: 'lead-qualification-v1',
  OPENAI_FOLLOW_UP_MODEL: 'follow-up-model',
  LEAD_FOLLOW_UP_PROMPT_VERSION: 'lead-follow-up-v1',
  QUALIFICATION_RULES_VERSION: 'qualification-rules-v1',
  N8N_QUALIFICATION_WEBHOOK_URL: 'https://n8n.example.com/qualification',
  N8N_CRM_SYNC_WEBHOOK_URL: 'https://n8n.example.com/crm',
  N8N_FOLLOW_UP_WEBHOOK_URL: 'https://n8n.example.com/follow-up',
  N8N_SALES_NOTIFICATION_WEBHOOK_URL: 'https://n8n.example.com/sales',
};

test('release check validates presence and format without requiring provider-owned secrets', () => {
  assert.deepEqual(validateEnvironment(valid), []);
});

test('release check reports missing values without exposing any value', () => {
  const errors = validateEnvironment({ ...valid, ADMIN_JWT_SECRET: undefined });
  assert.ok(errors.some((error) => error.includes('ADMIN_JWT_SECRET')));
  assert.ok(errors.every((error) => !error.includes('aaaa')));
});

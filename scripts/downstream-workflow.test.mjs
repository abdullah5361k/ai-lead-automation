import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readWorkflow(name) {
  return JSON.parse(fs.readFileSync(new URL(`../automation/n8n/${name}`, import.meta.url), 'utf8'));
}

function allText(workflow) {
  return JSON.stringify(workflow);
}

test('follow-up workflow is source-controlled, strict, bounded, and provider-only', () => {
  const workflow = readWorkflow('follow-up-generation-v1.json');
  const text = allText(workflow);
  assert.match(text, /lead-follow-up-v1\.md/);
  assert.match(text, /additionalProperties/);
  assert.match(text, /subject/);
  assert.match(text, /body/);
  assert.match(text, /Attempt 4 of 4/);
  assert.match(text, /Schema Attempt 2 of 2/);
  assert.doesNotMatch(text, /retryOnFail/);
  assert.doesNotMatch(text, /SLACK_BOT_TOKEN/);
});

test('sales workflow uses Slack chat.postMessage and no AI provider', () => {
  const workflow = readWorkflow('sales-notification-v1.json');
  const text = allText(workflow);
  assert.match(text, /SLACK_API_BASE_URL}}\/chat\.postMessage/);
  assert.match(text, /SLACK_SALES_CHANNEL_ID/);
  assert.match(text, /priority/);
  assert.match(text, /provider:'SLACK'/);
  assert.match(text, /Attempt 4 of 4/);
  assert.doesNotMatch(text, /OPENAI_API_KEY/);
  assert.doesNotMatch(text, /retryOnFail/);
});

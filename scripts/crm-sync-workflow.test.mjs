import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = JSON.parse(
  fs.readFileSync(new URL('../automation/n8n/crm-sync-v1.json', import.meta.url), 'utf8'),
);
const nodes = workflow.nodes;
const httpNodes = nodes.filter((node) => node.type === 'n8n-nodes-base.httpRequest');

test('CRM workflow uses explicit bounded retry flow control', () => {
  assert.ok(nodes.some((node) => node.type === 'n8n-nodes-base.wait'));
  assert.ok(nodes.some((node) => node.name === 'Contact Search Wait Before Attempt 2'));
  assert.ok(nodes.some((node) => node.name === 'Contact Search Wait Before Attempt 3'));
  assert.ok(nodes.some((node) => node.name === 'Contact Search Wait Before Attempt 4'));

  for (const node of nodes) {
    assert.equal(node.parameters.retryOnFail, undefined, `${node.name} must not use native retry`);
    assert.equal(node.parameters.maxTries, undefined, `${node.name} must not use native retry`);
    assert.equal(
      node.parameters.waitBetweenTries,
      undefined,
      `${node.name} must not use native retry`,
    );
  }

  for (const node of nodes.filter((candidate) => candidate.type === 'n8n-nodes-base.wait')) {
    assert.equal(node.typeVersion, 1.1);
    assert.equal(node.parameters.amount, '={{$json.retryDelaySeconds}}');
    assert.equal(node.parameters.unit, 'seconds');
  }

  const classifierCode = nodes
    .filter((node) => node.name.includes('Classify Failure'))
    .map((node) => node.parameters.jsCode)
    .join('\n');
  for (const variable of [
    'HUBSPOT_RETRY_DELAY_2_MS',
    'HUBSPOT_RETRY_DELAY_3_MS',
    'HUBSPOT_RETRY_DELAY_4_MS',
  ]) {
    assert.match(classifierCode, new RegExp(variable));
  }
  assert.match(classifierCode, /Math\.min\(retryAfterSeconds \* 1000, 120000\)/);
  assert.match(classifierCode, /\[408, 429, 500, 502, 503, 504\]/);
  assert.match(classifierCode, /retryable = .*< 4/);
});

test('every HubSpot provider request has the approved timeout and no fifth attempt', () => {
  for (const node of httpNodes.filter((candidate) =>
    String(candidate.parameters.url).includes('HUBSPOT_API_BASE_URL'),
  )) {
    assert.equal(node.parameters.options.timeout, 15000, node.name);
  }

  for (const prefix of [
    'Search Contact by Normalized Email Attempt',
    'Update Approved Contact Properties Attempt',
    'Create Approved Contact Attempt',
    'Search Company by Exact Domain Attempt',
    'Update Company Name and Domain Attempt',
    'Create Company Name and Domain Attempt',
    'Check Contact Company Association Attempt',
    'Associate Contact to Company Attempt',
  ]) {
    const attempts = nodes.filter((node) => node.name.startsWith(prefix));
    assert.equal(attempts.length, 4, prefix);
    assert.equal(
      attempts.some((node) => node.name.endsWith('Attempt 5')),
      false,
      prefix,
    );
  }
});

test('create and association paths contain explicit identity/state recovery branches', () => {
  for (const name of [
    'Recheck Contact Identity After Create 1',
    'Recheck Contact Identity After Create 2',
    'Recheck Contact Identity After Create 3',
    'Recheck Company Identity After Create 1',
    'Recheck Company Identity After Create 2',
    'Recheck Company Identity After Create 3',
  ]) {
    assert.ok(
      nodes.some((node) => node.name === name),
      name,
    );
  }
  for (const name of [
    'Check Contact Company Association Attempt 1',
    'Check Contact Company Association Attempt 2',
    'Check Contact Company Association Attempt 3',
    'Check Contact Company Association Attempt 4',
  ]) {
    assert.ok(
      nodes.some((node) => node.name === name),
      name,
    );
  }
  assert.ok(
    nodes.some(
      (node) =>
        node.name === 'Check Contact Company Association Attempt 1' &&
        node.parameters.url ===
          '={{$env.HUBSPOT_API_BASE_URL}}/crm/objects/2026-03/contact/{{$json.contactId}}/associations/company',
    ),
  );
});

test('HubSpot nodes use the verified 2026-03 methods and paths', () => {
  const first = (name) => nodes.find((node) => node.name === name);
  const expected = [
    [
      'Search Contact by Normalized Email Attempt 1',
      'POST',
      '/crm/objects/2026-03/contacts/search',
    ],
    ['Create Approved Contact Attempt 1', 'POST', '/crm/objects/2026-03/contacts'],
    ['Update Approved Contact Properties Attempt 1', 'PATCH', '/crm/objects/2026-03/contacts/'],
    ['Search Company by Exact Domain Attempt 1', 'POST', '/crm/objects/2026-03/companies/search'],
    ['Create Company Name and Domain Attempt 1', 'POST', '/crm/objects/2026-03/companies'],
    ['Update Company Name and Domain Attempt 1', 'PATCH', '/crm/objects/2026-03/companies/'],
    [
      'Check Contact Company Association Attempt 1',
      'GET',
      '/crm/objects/2026-03/contact/{{$json.contactId}}/associations/company',
    ],
    [
      'Associate Contact to Company Attempt 1',
      'PUT',
      '/crm/objects/2026-03/contact/{{$json.contactId}}/associations/default/company/{{$json.companyId}}',
    ],
  ];

  for (const [name, method, suffix] of expected) {
    const node = first(name);
    assert.ok(node, name);
    assert.equal(node.parameters.method, method, name);
    if (name.includes('Update Approved Contact')) {
      assert.match(String(node.parameters.url), /contactPath/);
      assert.match(
        first('Prepare Contact Update or Create').parameters.jsCode,
        /\/crm\/objects\/2026-03\/contacts\//,
      );
    } else if (name.includes('Update Company')) {
      assert.match(String(node.parameters.url), /companyPath/);
      assert.match(
        first('Prepare Company Update or Create').parameters.jsCode,
        /\/crm\/objects\/2026-03\/companies\//,
      );
    } else {
      assert.equal(String(node.parameters.url).split('HUBSPOT_API_BASE_URL}}')[1], suffix, name);
    }
  }
});

import http from 'node:http';

const port = Number(process.env.CONTROLLED_HUBSPOT_PORT ?? 4011);
const failCompanyOnce = process.env.CONTROLLED_HUBSPOT_FAIL_COMPANY_ONCE === '1';

const contactsByEmail = new Map();
const companiesByDomain = new Map();
const associations = new Set();
const requestCounts = new Map();
let nextContactId = 1;
let nextCompanyId = 1;
let companyFailureUsed = false;

function parseFailureSequence() {
  const configured = process.env.CONTROLLED_HUBSPOT_FAILURES ?? '';
  return new Map(
    configured
      .split(';')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const [operation, statuses] = entry.split(':', 2);
        return [
          operation,
          (statuses ?? '')
            .split(',')
            .map((status) => Number(status.trim()))
            .filter((status) => Number.isInteger(status) && status > 0),
        ];
      }),
  );
}

const failureSequences = parseFailureSequence();

function operationFailure(operation) {
  requestCounts.set(operation, (requestCounts.get(operation) ?? 0) + 1);
  const sequence = failureSequences.get(operation);
  const status = sequence?.shift();
  return status && status !== 200 ? status : null;
}

function json(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

async function body(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function recordResponse(id, properties) {
  return {
    id,
    properties,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function requireToken(request) {
  const authorization = request.headers.authorization;
  return authorization === `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN ?? 'controlled-test-token'}`;
}

const server = http.createServer(async (request, response) => {
  if (!requireToken(request)) {
    json(response, 401, { category: 'AUTHENTICATION_ERROR', message: 'Invalid token.' });
    return;
  }

  try {
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    const parsed = await body(request);

    if (url.pathname === '/state' && request.method === 'GET') {
      json(response, 200, {
        contacts: [...contactsByEmail.values()],
        companies: [...companiesByDomain.values()],
        associations: [...associations],
        requestCounts: Object.fromEntries(requestCounts),
        companyFailureUsed,
      });
      return;
    }

    if (url.pathname === '/crm/objects/2026-03/contacts/search' && request.method === 'POST') {
      const failure = operationFailure('contact-search');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled contact search ${failure} failure.`,
        });
        return;
      }
      const filter = parsed.filterGroups?.[0]?.filters?.[0];
      const email = String(filter?.value ?? '')
        .trim()
        .toLowerCase();
      const contact = contactsByEmail.get(email);
      json(response, 200, { total: contact ? 1 : 0, results: contact ? [contact] : [] });
      return;
    }

    if (url.pathname === '/crm/objects/2026-03/contacts' && request.method === 'POST') {
      const failure = operationFailure('contact-create');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled contact create ${failure} failure.`,
        });
        return;
      }
      const properties = parsed.properties ?? {};
      const email = String(properties.email ?? '')
        .trim()
        .toLowerCase();
      if (!email || contactsByEmail.has(email)) {
        json(response, 409, { category: 'CONFLICT', message: 'Contact already exists.' });
        return;
      }
      const contact = recordResponse(`contact-${nextContactId++}`, properties);
      contactsByEmail.set(email, contact);
      json(response, 201, contact);
      return;
    }

    const contactMatch = url.pathname.match(/^\/crm\/objects\/2026-03\/contacts\/([^/]+)$/);
    if (contactMatch && request.method === 'PATCH') {
      const failure = operationFailure('contact-update');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled contact update ${failure} failure.`,
        });
        return;
      }
      const id = contactMatch[1];
      const contact = [...contactsByEmail.values()].find((candidate) => candidate.id === id);
      if (!contact) {
        json(response, 404, { category: 'NOT_FOUND', message: 'Contact not found.' });
        return;
      }
      contact.properties = { ...contact.properties, ...(parsed.properties ?? {}) };
      contact.updatedAt = new Date().toISOString();
      json(response, 200, contact);
      return;
    }

    if (url.pathname === '/crm/objects/2026-03/companies/search' && request.method === 'POST') {
      const failure = operationFailure('company-search');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled company search ${failure} failure.`,
        });
        return;
      }
      const filter = parsed.filterGroups?.[0]?.filters?.[0];
      const domain = String(filter?.value ?? '')
        .trim()
        .toLowerCase();
      const company = companiesByDomain.get(domain);
      json(response, 200, { total: company ? 1 : 0, results: company ? [company] : [] });
      return;
    }

    if (url.pathname === '/crm/objects/2026-03/companies' && request.method === 'POST') {
      const failure = operationFailure('company-create');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled company create ${failure} failure.`,
        });
        return;
      }
      if (failCompanyOnce && !companyFailureUsed) {
        companyFailureUsed = true;
        json(response, 503, { category: 'TEMPORARY_ERROR', message: 'Controlled company outage.' });
        return;
      }
      const properties = parsed.properties ?? {};
      const domain = String(properties.domain ?? '')
        .trim()
        .toLowerCase();
      if (!domain || companiesByDomain.has(domain)) {
        json(response, 409, { category: 'CONFLICT', message: 'Company already exists.' });
        return;
      }
      const company = recordResponse(`company-${nextCompanyId++}`, properties);
      companiesByDomain.set(domain, company);
      json(response, 201, company);
      return;
    }

    const companyMatch = url.pathname.match(/^\/crm\/objects\/2026-03\/companies\/([^/]+)$/);
    if (companyMatch && request.method === 'PATCH') {
      const failure = operationFailure('company-update');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled company update ${failure} failure.`,
        });
        return;
      }
      const id = companyMatch[1];
      const company = [...companiesByDomain.values()].find((candidate) => candidate.id === id);
      if (!company) {
        json(response, 404, { category: 'NOT_FOUND', message: 'Company not found.' });
        return;
      }
      company.properties = { ...company.properties, ...(parsed.properties ?? {}) };
      company.updatedAt = new Date().toISOString();
      json(response, 200, company);
      return;
    }

    const associationMatch = url.pathname.match(
      /^\/crm\/objects\/2026-03\/contact\/([^/]+)\/associations\/default\/company\/([^/]+)$/,
    );
    if (associationMatch && request.method === 'PUT') {
      const failure = operationFailure('association-write');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled association write ${failure} failure.`,
        });
        return;
      }
      const key = `${associationMatch[1]}:${associationMatch[2]}`;
      associations.add(key);
      json(response, 200, { from: { id: associationMatch[1] }, to: { id: associationMatch[2] } });
      return;
    }

    const associationReadMatch = url.pathname.match(
      /^\/crm\/objects\/2026-03\/contact\/([^/]+)\/associations\/company$/,
    );
    if (associationReadMatch && request.method === 'GET') {
      const failure = operationFailure('association-check');
      if (failure) {
        json(response, failure, {
          category: 'TEMPORARY_ERROR',
          message: `Controlled association check ${failure} failure.`,
        });
        return;
      }
      const contactId = associationReadMatch[1];
      json(response, 200, {
        results: [...associations]
          .filter((key) => key.startsWith(`${contactId}:`))
          .map((key) => ({ id: key.slice(contactId.length + 1) })),
      });
      return;
    }

    json(response, 404, { category: 'NOT_FOUND', message: 'Controlled endpoint not found.' });
  } catch (error) {
    json(response, 400, { category: 'VALIDATION_ERROR', message: String(error) });
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Controlled HubSpot provider listening on ${port}`);
});

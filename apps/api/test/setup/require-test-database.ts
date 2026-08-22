const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const developmentDatabaseUrl = process.env.DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required for integration tests.');
}

function parseTarget(
  name: string,
  value: string,
): { protocol: string; host: string; port: string; databaseName: string } {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
    throw new Error(`${name} must be a valid PostgreSQL URL.`);
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!databaseName) throw new Error(`${name} must include a database name.`);
  return {
    protocol: parsed.protocol,
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    databaseName,
  };
}

const testTarget = parseTarget('TEST_DATABASE_URL', testDatabaseUrl);
const developmentTarget = developmentDatabaseUrl
  ? parseTarget('DATABASE_URL', developmentDatabaseUrl)
  : undefined;

if (
  developmentTarget &&
  [testTarget.protocol, testTarget.host, testTarget.port, testTarget.databaseName].join('|') ===
    [
      developmentTarget.protocol,
      developmentTarget.host,
      developmentTarget.port,
      developmentTarget.databaseName,
    ].join('|')
) {
  throw new Error('TEST_DATABASE_URL must not equal DATABASE_URL in integration tests.');
}

if (testTarget.databaseName === 'ai_lead_automation_dev') {
  throw new Error('TEST_DATABASE_URL must not target ai_lead_automation_dev.');
}

if (testTarget.databaseName !== 'ai_lead_automation_test') {
  throw new Error('TEST_DATABASE_URL must target ai_lead_automation_test.');
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl;

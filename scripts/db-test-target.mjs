const TEST_DATABASE_NAME = 'ai_lead_automation_test';
const DEVELOPMENT_DATABASE_NAME = 'ai_lead_automation_dev';

function parseDatabaseUrl(name, value) {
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
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!databaseName) throw new Error(`${name} must include a database name.`);
  return { parsed, databaseName };
}

function databaseIdentity(target) {
  return [
    target.parsed.protocol,
    target.parsed.hostname.toLowerCase(),
    target.parsed.port || '5432',
    target.databaseName,
  ].join('|');
}

export function validateTestDatabaseTarget({ testDatabaseUrl, developmentDatabaseUrl }) {
  const testTarget = parseDatabaseUrl('TEST_DATABASE_URL', testDatabaseUrl);
  const developmentTarget = parseDatabaseUrl('DATABASE_URL', developmentDatabaseUrl);
  if (databaseIdentity(testTarget) === databaseIdentity(developmentTarget)) {
    throw new Error('TEST_DATABASE_URL must not target the same database as DATABASE_URL.');
  }
  if (testTarget.databaseName === DEVELOPMENT_DATABASE_NAME) {
    throw new Error(`TEST_DATABASE_URL must not target ${DEVELOPMENT_DATABASE_NAME}.`);
  }
  if (testTarget.databaseName !== TEST_DATABASE_NAME) {
    throw new Error(`TEST_DATABASE_URL must target ${TEST_DATABASE_NAME}.`);
  }
  return testTarget;
}

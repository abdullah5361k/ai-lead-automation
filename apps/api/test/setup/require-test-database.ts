const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const developmentDatabaseUrl = process.env.DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL is required for integration tests.');
}

if (developmentDatabaseUrl && testDatabaseUrl === developmentDatabaseUrl) {
  throw new Error('TEST_DATABASE_URL must not equal DATABASE_URL in integration tests.');
}

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testDatabaseUrl;

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validateTestDatabaseTarget } from './db-test-target.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apiDirectory = path.join(root, 'apps', 'api');
const checkOnly = process.argv.includes('--check-only');
const skipEnvFiles = process.argv.includes('--no-env-file');

function loadEnvFile(filePath) {
  try {
    const contents = readFileSync(filePath, 'utf8');
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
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

if (!skipEnvFiles) {
  loadEnvFile(path.join(root, '.env'));
  loadEnvFile(path.join(apiDirectory, '.env.test'));
}

try {
  const target = validateTestDatabaseTarget({
    testDatabaseUrl: process.env.TEST_DATABASE_URL,
    developmentDatabaseUrl: process.env.DATABASE_URL,
  });
  console.log(`Verified isolated test database target: ${target.databaseName}`);
  if (!checkOnly) {
    const result = spawnSync(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      ['exec', 'prisma', 'migrate', 'reset', '--force', '--schema', 'prisma/schema.prisma'],
      {
        cwd: apiDirectory,
        env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
        stdio: 'inherit',
      },
    );
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(
    `Refusing test migration operation: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}

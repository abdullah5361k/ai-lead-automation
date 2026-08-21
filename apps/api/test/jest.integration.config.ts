import type { Config } from 'jest';

const config: Config = {
  rootDir: '..',
  displayName: 'api-integration',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  testRegex: 'test/.*\\.e2e-spec\\.ts$',
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/test/setup/require-test-database.ts'],
  maxWorkers: 1,
};

export default config;

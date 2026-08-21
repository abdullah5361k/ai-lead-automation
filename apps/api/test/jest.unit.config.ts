import type { Config } from 'jest';

const config: Config = {
  rootDir: '..',
  displayName: 'api-unit',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }],
  },
  testRegex: 'src/.*\\.spec\\.ts$',
  testEnvironment: 'node',
  collectCoverageFrom: ['src/**/*.ts'],
};

export default config;

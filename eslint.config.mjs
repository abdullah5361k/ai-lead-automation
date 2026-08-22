import eslint from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import { FlatCompat } from '@eslint/eslintrc';
import prettier from 'eslint-config-prettier';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import typescript from 'typescript-eslint';

const rootDirectory = path.dirname(fileURLToPath(import.meta.url));
const compat = new FlatCompat({
  baseDirectory: rootDirectory,
  recommendedConfig: eslint.configs.recommended,
});

export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/.next/**', '**/coverage/**', '**/*.d.ts'],
  },
  {
    plugins: {
      '@next/next': nextPlugin,
    },
  },
  eslint.configs.recommended,
  ...typescript.configs.recommended,
  ...compat
    .extends('next/core-web-vitals')
    .map((config) => ({ ...config, files: ['apps/web/**/*.{js,jsx,ts,tsx}'] })),
  prettier,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
];

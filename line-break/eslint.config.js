import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts', 'test/**/*.ts', 'e2e/**/*.ts', 'netlify/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  // The theme switch is a byte-for-byte copy of platform/src/theme/hw-theme.js (test/theme.test.ts pins it): not linted.
  { ignores: ['src/lib/hw-theme.js', 'dist/**', 'coverage/**', 'node_modules/**', 'playwright-report/**', 'test-results/**'] },
);

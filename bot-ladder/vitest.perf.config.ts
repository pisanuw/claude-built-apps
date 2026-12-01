// AC-8's timing test: run by `npm run perf` and in CI, outside the coverage run.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/perf/**/*.perf.ts'],
    testTimeout: 120_000,
  },
});

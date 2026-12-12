import { defineConfig } from 'vitest/config';

// The growth guards (AC-33, AC-51; S3-3): they time the engine, so they run
// by themselves, outside coverage (`npm run perf`, and its own CI step).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/perf/**/*.perf.ts'],
    testTimeout: 300_000,
  },
});

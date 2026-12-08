import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // The image tests need Docker and the hub's image: npm run test:image (vitest.image.config.ts).
    exclude: ['test/image/**'],
    testTimeout: 60_000,
    // The runner's tests measure wall time against the hub's rules (a play's backstop, a tick's bound): one file at a
    // time, so they do not share the CPU with each other.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      // The worker thread's entry runs in a thread of its own, which v8's coverage of the test process does not see.
      exclude: ['src/thread.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      // main.ts only mounts the app; the UI is tested under jsdom in test/.
      // improve.worker.ts only wires the runner (src/worker/runner.ts, tested in Node) to a real Worker; Playwright runs it.
      exclude: ['src/main.ts', 'src/worker/improve.worker.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});

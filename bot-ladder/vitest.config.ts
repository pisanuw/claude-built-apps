import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      // main.ts only mounts the app; the UI is tested under jsdom in test/. The worker's entry and the
      // browser loader of the interpreter run only in a browser: the Playwright walkthrough runs them, and the
      // code they call (run-match.ts, quickjs-factory.ts) is tested here with the Node loader.
      exclude: ['src/main.ts', 'src/worker/match.worker.ts', 'src/worker/quickjs-browser.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});

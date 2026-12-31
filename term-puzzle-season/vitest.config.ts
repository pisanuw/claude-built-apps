import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // Review R5.1-4: TPS_CLOCK_AT=<ISO time> runs the suite with the clock moved there (test/clock-shift.ts).
    setupFiles: process.env.TPS_CLOCK_AT ? ['test/clock-shift.ts'] : [],
    // No Supabase env in tests, whatever the shell or a local .env holds (the template's line, with its auth.ts, TR-tps-3).
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      // main.ts only mounts the app; the UI is tested under jsdom in test/.
      exclude: ['src/main.ts'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
});

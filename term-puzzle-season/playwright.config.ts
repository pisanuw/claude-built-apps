import { defineConfig, devices } from '@playwright/test';

// One build with the production values of deploy/target.yml, served by `vite preview`: auth.hintwise.org is answered
// in the test process, sign-in by stubs (it cannot finish off hintwise.org) and the Data API by test/pglite-rest.ts,
// a real Postgres holding supabase/migrations/*.sql, each request as the person its token names (AC-17).
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const LIVE_ENV = `VITE_SUPABASE_URL=https://auth.hintwise.org VITE_SUPABASE_ANON_KEY=${ANON_KEY}`;
// A port of its own, for a run beside another session's: TPS_E2E_PORT.
const PORT = Number(process.env.TPS_E2E_PORT ?? 4211);

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // One worker: the steps share one Postgres stand-in per file and each makes its own people and groups.
  workers: 1,
  use: { actionTimeout: 20_000, ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` },
  webServer: {
    // The deploy's analytics script is added as the Deploy workflow adds it (scripts/site-analytics.mjs), so the
    // beacon test of AC-39 (e2e/m3.spec.ts) sees what the live page sends.
    command: `env ${LIVE_ENV} npx vite build --outDir dist-live && node ../scripts/site-analytics.mjs dist-live term-puzzle-season && npx vite preview --outDir dist-live --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});

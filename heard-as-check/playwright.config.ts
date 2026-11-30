import { defineConfig } from '@playwright/test';

// Two builds:
// - the walkthrough runs against `vite preview` built without Supabase values,
//   so the page is in preview mode and reaches no network;
// - AC-6's request recording (e2e/hosts.spec.ts) runs against a build with
//   the production values of deploy/target.yml, every request recorded and the
//   outside ones answered by stubs.
const LIVE_ENV = [
  'VITE_SUPABASE_URL=https://auth.hintwise.org',
  `VITE_SUPABASE_ANON_KEY=${process.env.HAC_ANON_KEY ?? 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE'}`,
  'VITE_CHECK_URL=https://backend-hub-wk2e.onrender.com/heard-as-check',
].join(' ');

// Ports of their own for a run beside another session's (knowledge/README.md, 2026-11-20): HAC_PREVIEW_PORT and HAC_LIVE_PORT.
const PREVIEW = Number(process.env.HAC_PREVIEW_PORT ?? 4173);
const LIVE = Number(process.env.HAC_LIVE_PORT ?? 4174);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  // A click or fill that cannot act fails with its reason rather than running the test out of time.
  use: { actionTimeout: 20_000 },
  projects: [
    { name: 'preview', testIgnore: /(^|[\\/])(hosts|check|person|flow|states|polish)\.spec\.ts$/, use: { baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'live-build', testMatch: /(^|[\\/])(hosts|check|person|flow|states|polish)\.spec\.ts$/, use: { baseURL: `http://localhost:${LIVE}` } },
  ],
  webServer: [
    {
      // vite build alone: the typecheck is its own gate, and a mirror of this folder typechecks with tsconfig.mirror.json.
      command: `npx vite build && npx vite preview --port ${PREVIEW} --strictPort`,
      url: `http://localhost:${PREVIEW}`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `env ${LIVE_ENV} npx vite build --outDir dist-live && npx vite preview --outDir dist-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});

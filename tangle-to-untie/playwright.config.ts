import { defineConfig } from '@playwright/test';

// Two builds (knowledge 2026-12-24, Share-a-Deck's pattern):
// - "preview": `vite preview` built without Supabase env, so the page has no sign-in and uses no network (milestones
//   1 to 3, and AC-47's walkthrough);
// - "live-build": a build with the production values of deploy/target.yml, whose every request to auth.hintwise.org is
//   answered by the stand-in over migration 0001 (e2e/stand-in.ts): sign-in cannot finish on localhost, so it is
//   mocked (milestone 4).
// E2E_PORT picks the preview's port (4173 by default) and the live build takes the next one, so a run beside another
// session's on the same machine tests its own servers (D-17).
const port = Number(process.env.E2E_PORT ?? 4173);
const live = port + 1;
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
// milestone 4's steps and milestone 5's on the deployed build (AC-44's Lighthouse and AC-45's scan signed in)
const LIVE_SPECS = /(^|[\\/])m(4|5-live)\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // the Lighthouse step (e2e/m5-live.spec.ts) sets its own, longer limit
  projects: [
    { name: 'preview', testIgnore: LIVE_SPECS, use: { baseURL: `http://localhost:${port}` } },
    { name: 'live-build', testMatch: LIVE_SPECS, use: { baseURL: `http://localhost:${live}` } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Built without Supabase env, whatever the shell or a local .env holds.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: `npx vite build --outDir dist-live && npx vite preview --outDir dist-live --port ${live} --strictPort`,
      url: `http://localhost:${live}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON_KEY },
    },
  ],
});

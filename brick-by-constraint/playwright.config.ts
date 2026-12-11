import { defineConfig, devices } from '@playwright/test';

// Two builds:
// - "preview": `vite preview` built without the Supabase values, so the page
//   shows no sign-in and reaches no network (AC-11 to AC-13, AC-15, AC-16);
// - "live-build": a build with the production values of deploy/target.yml,
//   every request recorded and auth.hintwise.org answered by stubs (AC-14's
//   sign-in, mocked: it cannot finish off hintwise.org).
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const LIVE_ENV = `VITE_SUPABASE_URL=https://auth.hintwise.org VITE_SUPABASE_ANON_KEY=${ANON_KEY}`;

// Ports of their own, for a run beside another session's: BBC_PREVIEW_PORT and BBC_LIVE_PORT.
const PREVIEW = Number(process.env.BBC_PREVIEW_PORT ?? 4191);
const LIVE = Number(process.env.BBC_LIVE_PORT ?? 4192);
const LIVE_SPECS = /(^|[\\/])signin\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { actionTimeout: 20_000, ...devices['Desktop Chrome'] },
  projects: [
    { name: 'preview', testIgnore: LIVE_SPECS, use: { baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'live-build', testMatch: LIVE_SPECS, use: { baseURL: `http://localhost:${LIVE}` } },
  ],
  webServer: [
    {
      command: `npx vite build && npx vite preview --port ${PREVIEW} --strictPort`,
      url: `http://localhost:${PREVIEW}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `env ${LIVE_ENV} npx vite build --outDir dist-live && npx vite preview --outDir dist-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});

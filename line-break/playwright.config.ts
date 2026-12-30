import { defineConfig, devices } from '@playwright/test';

// Two builds:
// - the preview: `vite preview` built without Supabase env, so nothing reaches the network but the page's own origin
//   (the sign-in buttons are drawn with a client that signs nobody in: src/lib/preview.ts);
// - from milestone 3, the live build: built with deploy/target.yml's public values, with auth.hintwise.org answered
//   by stubs and a stand-in of the Data API over PGlite holding 0001 (e2e/stubs.ts): sign-in cannot finish off
//   hintwise.org, so it is mocked, as the template does.
// Ports 4191 and 4192 are this app's own; LB_PREVIEW_PORT and LB_LIVE_PORT move them for a run beside another
// session's.
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const PREVIEW = Number(process.env.LB_PREVIEW_PORT ?? 4191);
const LIVE = Number(process.env.LB_LIVE_PORT ?? 4192);
const LIVE_SPECS = /(^|[\\/])m[367]-live\.spec\.ts$/;
const phone = { ...devices['Desktop Chrome'], viewport: { width: 375, height: 667 }, hasTouch: true };
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  projects: [
    { name: 'phone', testIgnore: LIVE_SPECS, use: { ...phone, baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'desktop', testIgnore: LIVE_SPECS, use: { ...desktop, baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'live-phone', testMatch: LIVE_SPECS, use: { ...phone, baseURL: `http://localhost:${LIVE}` } },
    { name: 'live-desktop', testMatch: LIVE_SPECS, use: { ...desktop, baseURL: `http://localhost:${LIVE}` } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${PREVIEW} --strictPort`,
      url: `http://localhost:${PREVIEW}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      // Built without Supabase env, whatever the shell or a local .env holds.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: `npx vite build --outDir dist-live && npx vite preview --outDir dist-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON_KEY },
    },
  ],
});

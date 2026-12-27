import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Two builds, each on a port of its own (for a run beside another session's), never a server another run left:
// - "preview" (WCW_PORT, default 4207): built without the Supabase values, so the page shows no sign-in and makes no
//   request of its own (AC-16);
// - "live-build" (WCW_LIVE_PORT, default 4208): built with deploy/target.yml's public values, every request to
//   auth.hintwise.org answered by the steps themselves (e2e/live.ts): sign-in cannot finish off hintwise.org (AC-10).
const PORT = Number(process.env.WCW_PORT ?? 4207);
const LIVE = Number(process.env.WCW_LIVE_PORT ?? 4208);
const supabase = JSON.parse(fs.readFileSync('../platform/supabase.json', 'utf8')) as { url: string; anonKey: string };
const LIVE_SPECS = /(^|[\\/])m5-live\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { ...devices['Desktop Chrome'], actionTimeout: 10_000 },
  projects: [
    { name: 'preview', testIgnore: LIVE_SPECS, use: { baseURL: `http://localhost:${PORT}` } },
    { name: 'live-build', testMatch: LIVE_SPECS, use: { baseURL: `http://localhost:${LIVE}` } },
  ],
  webServer: [
    {
      command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Built without Supabase env, whatever the shell or a local .env holds.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: `npx vite build --outDir dist-e2e-live --emptyOutDir && npx vite preview --outDir dist-e2e-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: supabase.url, VITE_SUPABASE_ANON_KEY: supabase.anonKey },
    },
  ],
});

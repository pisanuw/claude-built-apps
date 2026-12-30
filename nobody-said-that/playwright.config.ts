import { defineConfig } from '@playwright/test';

// Two builds, each served by `vite preview` on a port of its own (E2E_PORT, 4391 by default, and the next one), and
// never a server another run left behind: two runs on one port would test each other's build. Several sessions on one
// machine therefore do not share a server (knowledge/README.md, 2026-12-24).
// - "preview" (milestones 1 to 5 signed out): built without Supabase env, so the sign-in buttons are drawn over a
//   client that signs nobody in (src/lib/preview.ts) and nothing reaches the network.
// - "stand-in" (the signed-in steps, e2e/m5-account.spec.ts and e2e/m6-account.spec.ts): built with the production values of
//   deploy/target.yml, so the real sign-in library runs; every request to auth.hintwise.org is answered in the test
//   process (e2e/stand-in.ts), the Data API by test/pglite-rest.ts, a real Postgres holding migration 0001. Chromium
//   resolves the live hosts to a closed port, so a request the stand-in misses fails here instead of reaching them.
//   The same server's command also builds `dist-flipped`, the same build with D-77's switch flipped
//   (e2e/flipped.vite.config.ts), which e2e/m6-flipped.spec.ts serves in place of the page's files.
const PORT = Number(process.env.E2E_PORT ?? 4391);
const LIVE_PORT = PORT + 1;
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const CLOSED = ['auth.hintwise.org', 'nobody-said-that.hintwise.org', 'challenges.cloudflare.com'].map((h) => `MAP ${h} 127.0.0.1:9`).join(', ');
const STAND_IN = /m[56]-account\.spec\.ts$|m6-flipped\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  projects: [
    { name: 'preview', testIgnore: STAND_IN, use: { baseURL: `http://localhost:${PORT}` } },
    { name: 'stand-in', testMatch: STAND_IN, use: { baseURL: `http://localhost:${LIVE_PORT}`, launchOptions: { args: [`--host-resolver-rules=${CLOSED}`] } } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Built without Supabase env, whatever the shell or a local .env holds.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: `npx vite build --outDir dist-stand-in --emptyOutDir && npx vite build -c e2e/flipped.vite.config.ts && npx vite preview --outDir dist-stand-in --port ${LIVE_PORT} --strictPort`,
      url: `http://localhost:${LIVE_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON_KEY },
    },
  ],
});

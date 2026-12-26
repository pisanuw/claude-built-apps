import { defineConfig } from '@playwright/test';

// Two builds, each served by `vite preview` on a port of its own (SAD_PORT, 4317 by default, and the next one), and
// never a server another run left behind: two runs on one port would test each other's build.
// - "preview" (milestones 1 to 4): built without Supabase env, so the app uses its preview sign-in client and nothing
//   reaches the network.
// - "stand-in" (milestones 5a, 5b and 6's signed-in steps: e2e/m5.spec.ts, e2e/m5b.spec.ts, e2e/m6-live.spec.ts): built with the production values of deploy/target.yml; every request to
//   auth.hintwise.org is answered in the test process (e2e/stand-in.ts): the Data API by test/pglite-rest.ts, a real
//   Postgres holding migration 0001, each request as the person its token names, and sign-in by stubs (it cannot
//   finish off hintwise.org). Chromium resolves the live hosts to a closed port, so a request the stand-in misses fails
//   here instead of reaching them (knowledge/README.md, 15 and 17 December 2026).
const PORT = Number(process.env.SAD_PORT ?? 4317);
const LIVE_PORT = PORT + 1;
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const CLOSED = ['auth.hintwise.org', 'share-a-deck.hintwise.org', 'challenges.cloudflare.com', 'api.anthropic.com'].map((h) => `MAP ${h} 127.0.0.1:9`).join(', ');

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  projects: [
    { name: 'preview', testIgnore: /(m5b?|m6-live)\.spec\.ts/, use: { baseURL: `http://localhost:${PORT}` } },
    { name: 'stand-in', testMatch: /(m5b?|m6-live)\.spec\.ts/, use: { baseURL: `http://localhost:${LIVE_PORT}`, launchOptions: { args: [`--host-resolver-rules=${CLOSED}`] } } },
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
      command: `npx vite build --outDir dist-stand-in && npx vite preview --outDir dist-stand-in --port ${LIVE_PORT} --strictPort`,
      url: `http://localhost:${LIVE_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON_KEY },
    },
  ],
});

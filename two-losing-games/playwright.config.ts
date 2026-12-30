import { defineConfig } from '@playwright/test';

// Two builds, each served by `vite preview` on a port of its own, and never a server another run left behind: two
// runs on one port would test each other's build (knowledge/README.md, 2026-11-20).
// - "preview" (TLG_PORT, 4293): built without the Supabase values, so the page shows no sign-in and reaches no
//   network (milestones 1 to 3, and the signed-out page of milestone 4);
// - "live-build" (TLG_LIVE_PORT, 4294): built with the production URL, so the real sign-in library runs; every
//   request to auth.hintwise.org is answered in the test, its Data API by test/pglite-rest.ts (a real Postgres with
//   migration 0001), and sign-in by e2e/stubs.ts (it cannot finish off hintwise.org).
const PORT = Number(process.env.TLG_PORT ?? 4293);
const LIVE = Number(process.env.TLG_LIVE_PORT ?? 4294);
const LIVE_SPECS = /(^|[\\/])(m4|m5-live|m6-live|m6-lighthouse)\.spec\.ts$/;
const LIVE_DIR = 'node_modules/.tlg-live';

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  projects: [
    { name: 'preview', testIgnore: LIVE_SPECS, use: { baseURL: `http://localhost:${PORT}` } },
    // Every host but localhost fails to resolve, so a request the stand-in missed fails here and reaches no real host.
    {
      name: 'live-build',
      testMatch: LIVE_SPECS,
      use: { baseURL: `http://localhost:${LIVE}`, launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'] } },
    },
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
      command: `npx vite build --outDir ${LIVE_DIR} --emptyOutDir && npx vite preview --outDir ${LIVE_DIR} --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon-key-for-tests' },
    },
  ],
});

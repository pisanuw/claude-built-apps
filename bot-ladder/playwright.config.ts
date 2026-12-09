import { defineConfig, devices } from '@playwright/test';

// Two builds:
// - "preview": `vite preview` built without the Supabase values, so the page
//   shows no sign-in and reaches no network (the walkthrough: AC-9, AC-11 to
//   AC-13, AC-17, AC-20, AC-29);
// - "live-build": a build with the production values of deploy/target.yml,
//   every request recorded and the outside ones answered by stubs (AC-24's
//   sign-in, mocked, AC-28's hosts, and AC-34's two people, the Data API
//   answered by a real Postgres in PGlite, test/pglite-rest.ts).
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const LIVE_ENV = `VITE_SUPABASE_URL=https://auth.hintwise.org VITE_SUPABASE_ANON_KEY=${ANON_KEY}`;

// Ports of their own for a run beside another session's: BL_PREVIEW_PORT and BL_LIVE_PORT.
const PREVIEW = Number(process.env.BL_PREVIEW_PORT ?? 4183);
const LIVE = Number(process.env.BL_LIVE_PORT ?? 4184);
const LIVE_SPECS = /(^|[\\/])(hosts|signin|accounts|ladders|polish)\.spec\.ts$/;
/** The steps AC-92 runs in all three engines. */
const RECURSION = /deep recursion/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { actionTimeout: 20_000, ...devices['Desktop Chrome'] },
  projects: [
    { name: 'preview', testIgnore: LIVE_SPECS, use: { baseURL: `http://localhost:${PREVIEW}` } },
    // AC-92: the recursion step in Firefox and WebKit too, whose workers have stacks of their own (rules.json maxStackBytes).
    { name: 'firefox', testMatch: /walkthrough\.spec\.ts$/, grep: RECURSION, use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'webkit', testMatch: /walkthrough\.spec\.ts$/, grep: RECURSION, use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PREVIEW}` } },
    // R7.F4-1: WebKit is the engine whose focus() alone leaves the editor below a phone's screen, so the step runs there too.
    { name: 'webkit-samples', testMatch: /samples\.spec\.ts$/, grep: /R7\.F4-1/, use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PREVIEW}` } },
    { name: 'live-build', testMatch: LIVE_SPECS, use: { baseURL: `http://localhost:${LIVE}` } },
  ],
  webServer: [
    {
      // The policy file too (AC-16): e2e/m6b.spec.ts applies dist/_headers as Netlify does.
      command: `npx vite build && node --experimental-strip-types scripts/csp.ts dist && npx vite preview --port ${PREVIEW} --strictPort`,
      url: `http://localhost:${PREVIEW}`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      // Its policy file too: e2e/polish.spec.ts puts it on every page of its steps (R6b.1-5 (6)).
      command: `env ${LIVE_ENV} npx vite build --outDir dist-live && node --experimental-strip-types scripts/csp.ts dist-live && npx vite preview --outDir dist-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});

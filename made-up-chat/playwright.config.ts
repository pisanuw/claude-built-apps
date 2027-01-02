import { defineConfig, devices } from '@playwright/test';

// The walkthrough runs against the built app, served with the headers of the built `_headers` applied
// (scripts/serve.mjs), as Netlify serves it (AC-25): `vite preview` does not apply them. Port 4263 is this app's own,
// so a parallel run of another app's walkthrough cannot answer for it (PW_PORT moves it for a local run). A computer
// runs every spec but phone.spec.ts, which runs on a touch-first phone at 375 px.
const PORT = Number(process.env.PW_PORT ?? 4263);
// Milestone 3: a second build, with free replies switched on (VITE_FREE_REPLIES=on, built into dist-free), served on the
// next port for free.spec.ts; every other spec runs the build without it, as the app ships (AC-26).
const FREE_PORT = PORT + 1;

// No test may reach a live host: every request to api.anthropic.com is answered by a route handler in the test, and
// Chromium resolves the live hosts to a closed local port, so a request that slips past the handlers fails here
// instead of reaching the host (shared knowledge, 2026-12-15 and 2026-12-17).
const LIVE_HOSTS = ['api.anthropic.com', 'auth.hintwise.org', 'made-up-chat.hintwise.org', 'challenges.cloudflare.com', '*.challenges.cloudflare.com'];
const launchOptions = { args: [`--host-resolver-rules=${LIVE_HOSTS.map((h) => `MAP ${h} 127.0.0.1:9`).join(', ')}`] };

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://localhost:${PORT}`, launchOptions },
  projects: [
    { name: 'desktop', testIgnore: /(phone|free|lighthouse)\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, launchOptions } },
    {
      name: 'free',
      testMatch: /free\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${FREE_PORT}`, viewport: { width: 1280, height: 900 }, launchOptions },
    },
    // AC-31 measures the page's speed, so it runs alone, after every other project has finished: under load its median
    // fell below 90 in Manager's and Reviewer's runs (acceptance/m4.md, observation 3; D-60).
    { name: 'lighthouse', testMatch: /lighthouse\.spec\.ts$/, dependencies: ['desktop', 'free', 'phone'], use: { ...devices['Desktop Chrome'], launchOptions } },
    {
      name: 'phone',
      testMatch: /phone\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions },
    },
  ],
  webServer: [
    {
      command: `npm run build && node scripts/serve.mjs dist ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // The free build's own VITE_FREE_REPLIES only: the rest of the environment is as for the build above.
      command: `npx vite build --outDir dist-free && node scripts/serve.mjs dist-free ${FREE_PORT}`,
      url: `http://localhost:${FREE_PORT}`,
      env: { VITE_FREE_REPLIES: 'on' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});

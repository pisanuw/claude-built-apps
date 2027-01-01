import { defineConfig, devices } from '@playwright/test';

// The walkthrough runs against `vite preview` of the built app. Port 4263 is this app's own, so a parallel run of
// another app's walkthrough cannot answer for it. A computer runs every spec but phone.spec.ts, which runs on a
// touch-first phone at 375 px.
const PORT = 4263;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'desktop', testIgnore: /phone\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    {
      name: 'phone',
      testMatch: /phone\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

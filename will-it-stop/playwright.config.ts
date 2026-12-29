import { defineConfig } from '@playwright/test';

// The walkthrough runs against `vite preview`, built with a fake Data API address that e2e/fixtures.ts answers in
// each browser context (the crowd counts, AC-27 to AC-29), so nothing reaches the network. A port of its own
// (WIS_PORT, 4391 by default), and never a server another run left behind: two runs on one port would test each
// other's build.
const PORT = Number(process.env.WIS_PORT ?? 4391);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    // The fake address and key, whatever the shell or a local .env holds (kept equal to CROWD_URL and CROWD_KEY).
    env: { VITE_SUPABASE_URL: 'http://crowd.wis.test', VITE_SUPABASE_ANON_KEY: 'e2e-anon-key' },
  },
});

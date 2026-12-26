import { defineConfig } from '@playwright/test';

// The walkthrough runs against `vite preview` built without Supabase env, so nothing reaches the network. A port of
// its own (WIS_PORT, 4391 by default), and never a server another run left behind: two runs on one port would test
// each other's build.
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
    // Built without Supabase env, whatever the shell or a local .env holds.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
  },
});

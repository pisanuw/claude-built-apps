import { defineConfig, devices } from '@playwright/test';

// The walkthrough runs against `vite preview` built without Supabase env, so nothing reaches the network (the page
// makes no request of its own in milestone 1; AC-16 checks that). A port of its own, for a run beside another
// session's (WCW_PORT), and never a server another run left behind.
const PORT = Number(process.env.WCW_PORT ?? 4207);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}`, actionTimeout: 10_000 },
  webServer: {
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    // Built without Supabase env, whatever the shell or a local .env holds.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
  },
});

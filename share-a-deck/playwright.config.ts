import { defineConfig } from '@playwright/test';

// The runs use `vite preview` built without Supabase env, so the app uses its preview sign-in client and nothing
// reaches the network. A port of its own (SAD_PORT, 4317 by default), and never a server another run left behind:
// two runs on one port would test each other's build.
const PORT = Number(process.env.SAD_PORT ?? 4317);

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

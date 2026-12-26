import { defineConfig } from '@playwright/test';

// The walkthrough runs against `vite preview` of the built app. The game needs
// no environment variable and makes no request beyond its own files.
// A port of its own, not the default one other sessions use, and never a server left running.
const PORT = Number(process.env.SNG_E2E_PORT ?? 4317);

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});

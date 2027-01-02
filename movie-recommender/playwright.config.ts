import { defineConfig } from '@playwright/test';

// The walkthrough runs against `vite preview` of a build made with the production values of deploy/target.yml
// (auth.hintwise.org and the public anon key), on a port of its own (MR_E2E_PORT, 4387 by default; another session's
// walkthrough must not answer). Every request to auth.hintwise.org, to /api/* and to image.tmdb.org is answered in
// the test process by e2e/stand-in.ts: the Data API by a real Postgres (PGlite) holding migration 0001, the function
// by its own handler with made-up TMDB answers. Chromium resolves the live hosts to a closed port, so a request the
// stand-in misses fails here instead of reaching them (knowledge/README.md, 15 and 17 December 2026).
// MR_CHROMIUM points at another Chromium build when the one this Playwright expects is not installed (a cloud
// session has an older build preinstalled: knowledge/README.md, 27 December 2026).
const PORT = Number(process.env.MR_E2E_PORT ?? 4387);
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const CLOSED = ['auth.hintwise.org', 'movie-recommender.hintwise.org', 'challenges.cloudflare.com', 'image.tmdb.org', 'api.themoviedb.org', 'api.anthropic.com']
  .map((h) => `MAP ${h} 127.0.0.1:9`)
  .join(', ');

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 2,
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: { args: [`--host-resolver-rules=${CLOSED}`], ...(process.env.MR_CHROMIUM ? { executablePath: process.env.MR_CHROMIUM } : {}) },
  },
  webServer: {
    command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: ANON_KEY },
  },
});

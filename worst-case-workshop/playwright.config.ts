import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Three builds, each on a port of its own (for a run beside another session's), never a server another run left:
// - "preview" (WCW_PORT, default 4207): built without the Supabase values, so the page shows no sign-in and makes no
//   request of its own (AC-16);
// - "live-build" (WCW_LIVE_PORT, default 4208): built with deploy/target.yml's public values, every request to
//   auth.hintwise.org answered by the steps themselves (e2e/live.ts): sign-in cannot finish off hintwise.org (AC-10);
// - "deploy-build" (WCW_DEPLOY_PORT, default 4209): the live build with what the Deploy workflow adds, the footer
//   (scripts/site-footer.mjs) and the analytics script (scripts/site-analytics.mjs), for Lighthouse, layout shift and
//   the beacons (AC-38, AC-40). Those scripts are in the monorepo only, so the app's mirror (pisan-labs), whose CI runs
//   this folder alone, has the first two projects (knowledge, 2026-12-18; e2e/monorepo.ts).
const PORT = Number(process.env.WCW_PORT ?? 4207);
const LIVE = Number(process.env.WCW_LIVE_PORT ?? 4208);
const DEPLOY = Number(process.env.WCW_DEPLOY_PORT ?? 4209);
// The public values the deploy builds with, read from deploy/target.yml (test/site.test.ts holds them to
// platform/supabase.json in the monorepo), so a lone copy of the folder has them too (D-51, D-62).
const target = fs.readFileSync('deploy/target.yml', 'utf8');
const value = (key: string) => target.match(new RegExp(`^ {2}${key}: (\\S+)$`, 'm'))![1];
const LIVE_ENV = { VITE_SUPABASE_URL: value('VITE_SUPABASE_URL'), VITE_SUPABASE_ANON_KEY: value('VITE_SUPABASE_ANON_KEY') };
const MONOREPO = ['../scripts/site-footer.mjs', '../scripts/site-analytics.mjs', '../platform/src/analytics/hw-events.js'].every((f) => fs.existsSync(f));
const LIVE_SPECS = /(^|[\\/])m[56]-live\.spec\.ts$/;
const DEPLOY_SPECS = /(^|[\\/])m6-deploy\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { ...devices['Desktop Chrome'], actionTimeout: 10_000 },
  projects: [
    { name: 'preview', testIgnore: [LIVE_SPECS, DEPLOY_SPECS], use: { baseURL: `http://localhost:${PORT}` } },
    { name: 'live-build', testMatch: LIVE_SPECS, use: { baseURL: `http://localhost:${LIVE}` } },
    ...(MONOREPO ? [{ name: 'deploy-build', testMatch: DEPLOY_SPECS, use: { baseURL: `http://localhost:${DEPLOY}` } }] : []),
  ],
  webServer: [
    {
      command: `npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Built without Supabase env, whatever the shell or a local .env holds.
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: `npx vite build --outDir dist-e2e-live --emptyOutDir && npx vite preview --outDir dist-e2e-live --port ${LIVE} --strictPort`,
      url: `http://localhost:${LIVE}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: LIVE_ENV,
    },
    ...(MONOREPO
      ? [
          {
            command:
              `npx vite build --outDir dist-e2e-deploy --emptyOutDir && node ../scripts/site-footer.mjs dist-e2e-deploy worst-case-workshop && ` +
              `node ../scripts/site-analytics.mjs dist-e2e-deploy worst-case-workshop && npx vite preview --outDir dist-e2e-deploy --port ${DEPLOY} --strictPort`,
            url: `http://localhost:${DEPLOY}`,
            reuseExistingServer: false,
            timeout: 120_000,
            env: LIVE_ENV,
          },
        ]
      : []),
  ],
});

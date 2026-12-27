/**
 * Steps that use the deploy's own files from the monorepo (scripts/site-footer.mjs, scripts/site-analytics.mjs,
 * platform/src/analytics/hw-events.js) run only where those files are: in claude-built-apps, not in the app's
 * mirror, whose CI runs this folder alone (knowledge, 2026-12-18). playwright.config.ts uses the same rule for its
 * "deploy-build" project, and test/site.test.ts for the files it compares with the monorepo's.
 */
import fs from 'node:fs';

export const MONOREPO = ['../scripts/site-footer.mjs', '../scripts/site-analytics.mjs', '../platform/src/analytics/hw-events.js'].every((f) => fs.existsSync(f));

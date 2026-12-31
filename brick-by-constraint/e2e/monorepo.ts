/**
 * Steps that use the deploy's own files from the monorepo (scripts/site-footer.mjs, scripts/site-analytics.mjs,
 * platform/src/analytics/hw-events.js) run only where those files are: in claude-built-apps, not in the app's
 * mirror, whose CI runs this folder alone (L-1, D-110). The same rule as `MONOREPO` in test/site.test.ts.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../../', import.meta.url);
const FILES = ['scripts/site-footer.mjs', 'scripts/site-analytics.mjs', 'platform/src/analytics/hw-events.js'];

export const MONOREPO = FILES.every((f) => fs.existsSync(fileURLToPath(new URL(f, ROOT))));
export const NOT_IN_MIRROR = "needs the deploy's files in the monorepo (scripts/, platform/); runs in claude-built-apps";

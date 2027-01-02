// Bundles the server code into self-contained files the deploy runner hands to Netlify: netlify/functions/api.mjs
// (src/server/netlify.ts), the routes at /api/*, and netlify/functions/purge.mjs (src/server/purge-netlify.ts), the
// daily scheduled purge. The public Supabase URL and anon key (the same VITE_* values as the
// page) are baked in; the TMDB read token is read from the environment at run time only, so it is in no built file
// (AC-17; test/build.test.ts builds with a sentinel value and searches dist/, the bundle and the output).
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(root, process.env.MR_FUNCTIONS_DIR ?? 'netlify/functions');
mkdirSync(dir, { recursive: true });
const common = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  legalComments: 'none',
  logLevel: 'warning',
  define: {
    __SUPABASE_URL__: JSON.stringify(process.env.VITE_SUPABASE_URL ?? ''),
    __SUPABASE_ANON_KEY__: JSON.stringify(process.env.VITE_SUPABASE_ANON_KEY ?? ''),
  },
};
await build({ ...common, entryPoints: [resolve(root, 'src/server/netlify.ts')], outfile: resolve(dir, 'api.mjs') });
console.log(`Built ${resolve(dir, 'api.mjs')}`);
// The daily purge (AC-36): Netlify reads the schedule from the function file's own `config` export.
await build({
  ...common,
  entryPoints: [resolve(root, 'src/server/purge-netlify.ts')],
  outfile: resolve(dir, 'purge.mjs'),
  footer: { js: 'export const config = { schedule: "@daily" };' },
});
console.log(`Built ${resolve(dir, 'purge.mjs')}`);

// Bundles the server code into one self-contained file the deploy runner hands to Netlify: netlify/functions/api.mjs
// (src/server/netlify.ts), the routes at /api/*. The public Supabase URL and anon key (the same VITE_* values as the
// page) are baked in; the TMDB read token is read from the environment at run time only, so it is in no built file
// (AC-17; test/build.test.ts builds with a sentinel value and searches dist/, the bundle and the output).
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.env.MR_FUNCTIONS_DIR ?? 'netlify/functions', 'api.mjs');
mkdirSync(dirname(out), { recursive: true });
await build({
  entryPoints: [resolve(root, 'src/server/netlify.ts')],
  outfile: out,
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
});
console.log(`Built ${out}`);

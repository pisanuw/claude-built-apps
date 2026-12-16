// Writes the two plain server files the deploy hands to Netlify (deploy/target.yml `functionsDir: netlify/functions`):
// - purge.mjs: the daily Scheduled Function of milestone 3 (SPEC AC-37). It calls the database's purge_expired() with
//   the public anon key, which this build bakes in from VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (the same values
//   the page carries), as delivery-canary's scripts/build-function.mjs does. It holds no secret: purge_expired takes no
//   argument, returns counts only and acts only on groups whose retention has passed.
// - api.mjs: GET /api/health (S2-3), which the deploy runner checks after a deploy of a site with functions.
// Run by `npm run build` after `vite build`. The files are generated, so netlify/functions/ is not committed.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Netlify's schedule for the purge: once a day. */
export const SCHEDULE = '@daily';
export const SCHEMA = 'app_term_puzzle_season';

/** The source of purge.mjs for a Supabase URL and anon key. */
export function purgeSource(url, anonKey) {
  return `// Term Puzzle Season's daily retention clean-up (written by scripts/build-function.mjs; SPEC AC-37).
// It calls purge_expired() with the public anon key: no argument, counts only, due groups only.
const SUPABASE_URL = ${JSON.stringify(url)};
const ANON_KEY = ${JSON.stringify(anonKey)};

export async function purge(fetchImpl = fetch) {
  const res = await fetchImpl(SUPABASE_URL + '/rest/v1/rpc/purge_expired', {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: 'Bearer ' + ANON_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Content-Profile': ${JSON.stringify(SCHEMA)},
    },
    body: '{}',
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

export default async function handler() {
  const result = await purge();
  console.log('purge_expired', JSON.stringify(result));
  return new Response(JSON.stringify(result.body), {
    status: result.status === 200 ? 200 : 502,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export const config = { schedule: ${JSON.stringify(SCHEDULE)} };
`;
}

/** The source of api.mjs: /api/health only (the runner routes /api/* to it). */
export function apiSource() {
  return `// Term Puzzle Season's /api/* (written by scripts/build-function.mjs; S2-3): the health check, nothing else.
const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

export const handler = async (event) => {
  const path = String((event && event.path) || '').replace(/^\\/\\.netlify\\/functions\\/api/, '').replace(/^\\/api/, '');
  if ((path === '/health' || path === '/health/') && (event.httpMethod === 'GET' || event.httpMethod === 'HEAD')) {
    return { statusCode: 200, headers: HEADERS, body: event.httpMethod === 'HEAD' ? '' : JSON.stringify({ status: 'ok', app: 'term-puzzle-season' }) };
  }
  return { statusCode: 404, headers: HEADERS, body: JSON.stringify({ status: 'not_found' }) };
};
`;
}

/** Writes both files under `<root>/netlify/functions`. */
export function writeFunctions(root, env = process.env) {
  const dir = resolve(root, 'netlify', 'functions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'purge.mjs'), purgeSource(env.VITE_SUPABASE_URL ?? '', env.VITE_SUPABASE_ANON_KEY ?? ''));
  writeFileSync(resolve(dir, 'api.mjs'), apiSource());
  return dir;
}

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Built ${writeFunctions(resolve(here, '..'))}`);
}

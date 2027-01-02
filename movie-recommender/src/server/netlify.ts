/**
 * Netlify Function `api` (deploy/target.yml `netlify.functionsDir: netlify/functions`), bundled by
 * scripts/build-function.mjs into netlify/functions/api.mjs. The deploy runner rewrites `/api/*` here and asks
 * `/api/health` after each deploy. The logic is src/server/api.ts; this file only turns Netlify's event into a
 * request and reads the environment: TMDB_READ_TOKEN at each request (never logged), and the public Supabase URL and
 * anon key (the same VITE_* values as the page, baked in at build time, or set on the site).
 */
import { handle, membershipVia, type HealthMemo } from './api';

declare const __SUPABASE_URL__: string;
declare const __SUPABASE_ANON_KEY__: string;

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  rawQuery?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
}

const memo: HealthMemo = {};

export function envValues(env: Record<string, string | undefined>, baked: { url: string; key: string }) {
  return { url: env.VITE_SUPABASE_URL || baked.url, key: env.VITE_SUPABASE_ANON_KEY || baked.key };
}

export const handler = async (event: NetlifyEvent) => {
  let path = event.path ?? '/';
  let query = event.rawQuery;
  if (event.rawUrl) {
    try {
      const u = new URL(event.rawUrl);
      path = u.pathname;
      query = u.search.slice(1);
    } catch {
      // keep event.path
    }
  }
  // the body of a POST (/api/search), as text; Netlify may hand it over in base64
  const body = typeof event.body === 'string' ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body) : undefined;
  const baked = { url: typeof __SUPABASE_URL__ === 'string' ? __SUPABASE_URL__ : '', key: typeof __SUPABASE_ANON_KEY__ === 'string' ? __SUPABASE_ANON_KEY__ : '' };
  const { url, key } = envValues(process.env, baked);
  const res = await handle(
    { method: event.httpMethod ?? 'GET', path, query, headers: event.headers, body },
    { token: () => process.env.TMDB_READ_TOKEN, tmdbFetch: fetch, membership: membershipVia(url, key, fetch), now: () => Date.now(), health: memo },
  );
  return { statusCode: res.status, headers: res.headers, body: res.body };
};

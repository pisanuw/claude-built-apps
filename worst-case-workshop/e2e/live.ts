/**
 * auth.hintwise.org for the live build's steps (milestone 5): the sign-in service answered by stubs (a stored
 * session; sign-in cannot finish off hintwise.org), and the Data API answered by test/pglite-rest.ts, the stand-in
 * over migration 0001 in PGlite, so row level security, the grants, the trigger and the functions decide as on the
 * live service. brick-by-constraint's e2e/stubs.ts is the pattern.
 */
import type { Page, Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';

export interface StubUser {
  id: string;
  email: string;
}

export const ANN: StubUser = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
export const BOB: StubUser = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
export const ADMIN: StubUser = { id: '00000000-0000-4000-8000-0000000000ad', email: 'admin@example.com' };

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH' };

const userJson = (u: StubUser) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' });

function jwt(u: StubUser, exp: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', exp, email: u.email })}.c2ln`;
}

/** `u`'s session as supabase-js stores it under `sb-auth-auth-token`. */
export function sessionJson(u: StubUser): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: jwt(u, exp), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user: userJson(u) });
}

/** Stores `u`'s session before the page loads (the client's key for auth.hintwise.org). */
export async function signInAs(page: Page, u: StubUser): Promise<void> {
  const session = sessionJson(u);
  await page.addInitScript((s) => {
    if (!sessionStorage.getItem('wcw-test-signed-in')) {
      sessionStorage.setItem('wcw-test-signed-in', '1');
      localStorage.setItem('sb-auth-auth-token', s);
    }
  }, session);
}

/** The person a bearer token names (the stubs' tokens are not signed). */
function personOf(authorization: string | null): StubUser | null {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  if (!m) return null;
  try {
    const sub = (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub;
    return [ANN, BOB, ADMIN].find((u) => u.id === sub) ?? null;
  } catch {
    return null;
  }
}

/**
 * Answers auth.hintwise.org for `page`: the user of the token, sign-out, the platform's profile call, and the app's
 * Data API from `rest`. Returns the paths asked, as "METHOD path", in order.
 */
export async function serveAuth(page: Page, rest: PgRest): Promise<string[]> {
  const asked: string[] = [];
  await page.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    asked.push(`${req.method()} ${u.pathname}`);
    const headers = await req.allHeaders();
    if (u.pathname.startsWith('/auth/v1/user')) {
      const who = personOf(headers.authorization ?? null);
      return who ? route.fulfill({ json: userJson(who), headers: CORS }) : route.fulfill({ status: 401, json: { message: 'no' }, headers: CORS });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname === '/rest/v1/rpc/ensure_profile') return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname.startsWith('/rest/v1/')) {
      const r = await rest.handle({ method: req.method(), url: req.url(), headers, body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
    }
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  return asked;
}

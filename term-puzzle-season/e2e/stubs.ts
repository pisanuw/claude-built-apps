/**
 * auth.hintwise.org as the page uses it, in the Playwright process: the Data API answered by test/pglite-rest.ts (a
 * real Postgres holding the app's migrations), and sign-in by stubs, because it cannot finish off hintwise.org.
 * Adapted from brick-by-constraint's e2e/stubs.ts: any number of people, each a stored session of an unsigned token.
 */
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { PgRest } from '../test/pglite-rest';

export interface Person {
  id: string;
  email: string;
  name: string;
}

let n = 0;
/** A new person, with an id that no other run of the file uses. */
export function person(name: string): Person {
  n += 1;
  const id = `00000000-0000-4000-8000-${(0xe2e000 + n).toString(16).padStart(12, '0')}`;
  return { id, email: `${name.toLowerCase()}@example.com`, name };
}

function userOf(p: Person) {
  return { id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' }, user_metadata: { full_name: p.name }, created_at: '2026-12-01T00:00:00Z' };
}

function jwt(exp: number, p: Person): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, role: 'authenticated', aud: 'authenticated', exp, email: p.email })}.c2ln`;
}

/** The client's stored session for `p`, as text. */
export function sessionText(p: Person): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: jwt(exp, p), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh', user: userOf(p) });
}

/** The client's storage key for auth.hintwise.org. */
export const SESSION_KEY = 'sb-auth-auth-token';

/** Signs `p` in on a loaded page by putting the session in storage and reloading (never addInitScript: knowledge 2026-12-12). */
export async function signInByStorage(page: Page, p: Person): Promise<void> {
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(p)] as const);
  await page.reload();
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH' };

function personFromToken(authorization: string | undefined, people: Person[]): Person | undefined {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return people.find((p) => p.id === sub);
  } catch {
    return undefined;
  }
}

export interface Serve {
  /** Who the next Google round trip signs in. */
  next: Person | null;
  /** A hook to hold or count Data API requests: return a promise to hold the request until it settles. */
  hold?: (path: string, method: string) => Promise<void> | void;
}

/**
 * Answers auth.hintwise.org for one browser context: the Data API from `rest`; `/auth/v1/authorize` sends the
 * browser back to its `redirect_to` with `?code=fake`, as Google's sign-in ends, and the PKCE exchange answers a
 * session for `serve.next`; the user is the token's person; sign-out answers nothing.
 */
export async function serveAuth(context: BrowserContext, rest: PgRest, people: Person[], serve: Serve): Promise<void> {
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname.startsWith('/rest/v1/')) {
      await serve.hold?.(u.pathname, req.method());
      const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body }).catch(() => undefined);
    }
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` } });
    if (u.pathname === '/auth/v1/token' && serve.next) return route.fulfill({ json: JSON.parse(sessionText(serve.next)), headers: CORS });
    if (u.pathname.startsWith('/auth/v1/user')) {
      const p = personFromToken((await req.headerValue('authorization')) ?? undefined, people);
      return p ? route.fulfill({ json: userOf(p), headers: CORS }) : route.fulfill({ status: 401, json: { message: 'no user' }, headers: CORS });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

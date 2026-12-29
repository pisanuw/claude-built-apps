/**
 * auth.hintwise.org for the live-build steps (e2e/m4.spec.ts), from Brick by Constraint's e2e/stubs.ts: the Data API
 * is answered by test/pglite-rest.ts (a real Postgres with migration 0001, each request as the person its bearer
 * token names), and sign-in by stubs, since it cannot finish off hintwise.org:
 * - a stored session (put in storage with `page.evaluate` after a first load, so a reload does not sign in again);
 * - the emailed code: sign-in-link answers `sent` with a code, then `verified` with a token hash for the address
 *   typed, and `/auth/v1/verify` turns that hash into the person's session, as the template's panel expects;
 * - Google's round trip: `/auth/v1/authorize` sends the browser back to its `redirect_to` with `?code=fake`, and the
 *   PKCE exchange (`/auth/v1/token`) answers the session of `google`'s person.
 * Every request is recorded, so a step can check what the page asked (a signed-out visit asks nothing, AC-28).
 */
import type { Page, Route } from '@playwright/test';
import type { PgRest } from '../test/pglite-rest';

export interface StubUser {
  id: string;
  email: string;
  aud: string;
  role: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  created_at: string;
}

export const ANN: StubUser = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'ann@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: { provider: 'email' },
  user_metadata: { full_name: 'Ann Example' },
  created_at: '2026-12-01T00:00:00Z',
};
export const BOB: StubUser = { ...ANN, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', user_metadata: { full_name: 'Bob Example' } };
const PEOPLE = [ANN, BOB];

/** The client's storage key for auth.hintwise.org (supabase-js: `sb-<first label of the host>-auth-token`). */
export const SESSION_KEY = 'sb-auth-auth-token';

function jwt(exp: number, user: StubUser): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, email: user.email })}.c2ln`;
}

/** A session for `user`, as the auth service answers it. */
export function session(user: StubUser) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: jwt(exp, user), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${user.id}`, user };
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH, OPTIONS' };

/** The person a bearer token names (the stubs' tokens are unsigned), or null. */
export function personOf(authorization: string | null | undefined): StubUser | null {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return PEOPLE.find((p) => p.id === sub) ?? null;
  } catch {
    return null;
  }
}

export interface Served {
  /** Every request to auth.hintwise.org, as "METHOD path". */
  seen: string[];
  /** Who Google's round trip signs in. */
  google: StubUser;
  /** Data API answers to break: a path ("/rest/v1/patterns") and method, answered 500. */
  broken: Set<string>;
  /** Data API calls to hold ("METHOD path") until `release()` lets them go, in order. */
  holding: Set<string>;
  release(): void;
  /** How many calls are held now. */
  held(): number;
}

/** Answers auth.hintwise.org (and an empty Turnstile script) for `page`. */
export async function serve(page: Page, rest: PgRest, google: StubUser = ANN): Promise<Served> {
  const waiting: (() => void)[] = [];
  const served: Served = {
    seen: [],
    google,
    broken: new Set(),
    holding: new Set(),
    release: () => {
      for (const go of waiting.splice(0)) go();
    },
    held: () => waiting.length,
  };
  /** The address the last code was asked for: the code signs that person in. */
  let asked: StubUser | null = null;
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await page.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    served.seen.push(`${req.method()} ${u.pathname}`);
    if (served.holding.has(`${req.method()} ${u.pathname}`)) await new Promise<void>((go) => waiting.push(go));
    if (served.broken.has(`${req.method()} ${u.pathname}`)) return route.fulfill({ status: 500, headers: CORS, json: { code: 'PGRST000', message: 'down' } });
    if (u.pathname.startsWith('/rest/v1/')) {
      const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
    }
    if (u.pathname === '/functions/v1/sign-in-link') {
      const body = JSON.parse(req.postData() ?? '{}') as { action?: string; email?: string; code?: string };
      if (body.action === 'verify') {
        if (body.code !== '123456' || !asked) return route.fulfill({ headers: CORS, json: { status: 'wrong', left: 4 } });
        return route.fulfill({ headers: CORS, json: { status: 'verified', tokenHash: `hash-${asked.id}` } });
      }
      asked = PEOPLE.find((p) => p.email === body.email) ?? null;
      return route.fulfill({ headers: CORS, json: { status: 'sent', withCode: true } });
    }
    if (u.pathname === '/auth/v1/verify') {
      const body = JSON.parse(req.postData() ?? '{}') as { token_hash?: string };
      const who = PEOPLE.find((p) => `hash-${p.id}` === body.token_hash);
      if (!who) return route.fulfill({ status: 403, headers: CORS, json: { code: 'otp_expired', message: 'expired' } });
      await rest.addUser(who.id, who.email);
      return route.fulfill({ headers: CORS, json: session(who) });
    }
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` } });
    if (u.pathname === '/auth/v1/token') {
      await rest.addUser(served.google.id, served.google.email);
      return route.fulfill({ headers: CORS, json: session(served.google) });
    }
    if (u.pathname.startsWith('/auth/v1/user')) {
      const who = personOf(await req.headerValue('authorization'));
      return who ? route.fulfill({ headers: CORS, json: who }) : route.fulfill({ status: 401, headers: CORS, json: { message: 'no session' } });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 404, headers: CORS, json: { message: `not stubbed: ${u.pathname}` } });
  });
  return served;
}

/** Puts `user`'s session in storage after a first load and loads the page again (a returning, signed-in visit). */
export async function signedIn(page: Page, rest: PgRest, user: StubUser, path = '/'): Promise<void> {
  await rest.addUser(user.id, user.email);
  await page.goto(path);
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, JSON.stringify(session(user))] as const);
  await page.reload();
}

/** Signs in through the panel with the emailed code, as a person does on the page. */
export async function signInByCode(page: Page, email: string): Promise<void> {
  const bar = page.locator('.signin-slot');
  await bar.getByRole('button', { name: 'Email code', exact: true }).click();
  await bar.getByRole('textbox', { name: 'Email for a sign-in code', exact: true }).fill(email);
  await bar.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
  await bar.getByRole('textbox', { name: 'Sign-in code', exact: true }).fill('123456');
  await bar.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('.signin-slot .hw-signin-person').waitFor();
}

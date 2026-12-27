/**
 * auth.hintwise.org as the stand-in build uses it, answered in the Playwright process (adapted from share-a-deck's
 * e2e/stand-in.ts): the Data API by test/pglite-rest.ts (a real Postgres holding migration 0001, each request as the
 * person its token names), and sign-in by stubs, because it cannot finish off hintwise.org (BUILD_ROUTINE.md):
 * - Google: `/auth/v1/authorize` sends the browser back to its `redirect_to` with `?code=fake`, as Google's sign-in
 *   ends, and the PKCE exchange answers a session for `w.next` (knowledge/README.md, 2026-12-12);
 * - the emailed code: the sign-in-link function answers "sent" and then "verified", and `/auth/v1/verify` answers a
 *   session for `w.next`;
 * - a session put in storage after a first load, for a person already signed in (never with addInitScript, which
 *   would sign them in again at every reload).
 * Every request to the host is recorded with its body, and answered (never forwarded). A test can answer a request
 * itself first (`w.override`), or hold it.
 */
import type { BrowserContext, Page, Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';

export interface Person {
  id: string;
  email: string;
  name: string;
}

let n = 0;
/** A new person, with an id that no other step of the run uses. */
export function person(name: string): Person {
  n += 1;
  const id = `00000000-0000-4000-8000-${(0x5a1d00 + n + Math.floor(Math.random() * 0xfff) * 0x1000).toString(16).padStart(12, '0')}`;
  return { id, email: `${name.toLowerCase()}@example.com`, name };
}

function userOf(p: Person) {
  return { id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: { full_name: p.name }, created_at: '2026-12-01T00:00:00Z' };
}

function jwt(exp: number, p: Person): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: p.id, role: 'authenticated', aud: 'authenticated', exp, email: p.email })}.c2ln`;
}

/** The client's stored session for `p`, as text. */
export function sessionText(p: Person): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: jwt(exp, p), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${p.id}`, user: userOf(p) });
}

/** supabase-js's storage key for https://auth.hintwise.org. */
export const SESSION_KEY = 'sb-auth-auth-token';

/**
 * Signs `p` in on a loaded page by putting the session in storage and reloading. It waits for the sign-in panel first:
 * a session stored while the page is still loading the sign-in module would sign `p` in on that load too, so the
 * page would load twice with a session.
 */
export async function signInByStorage(page: Page, p: Person): Promise<void> {
  await page.locator('#signin .hw-signin-google').waitFor({ state: 'attached' });
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(p)] as const);
  await page.reload();
}

/** Stores `p`'s session on a loaded page without reloading, once the page has drawn its signed-out panel. */
export async function storeSession(page: Page, p: Person): Promise<void> {
  await page.locator('#signin .hw-signin-google').waitFor({ state: 'attached' });
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(p)] as const);
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH, PUT' };

function personFromToken(authorization: string | undefined, people: Person[]): Person | undefined {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return people.find((p) => p.id === sub);
  } catch {
    return undefined;
  }
}

/** One recorded request: method, whole URL and body. */
export interface Seen {
  method: string;
  url: string;
  path: string;
  body: string;
}

export interface World {
  rest: PgRest;
  people: Person[];
  /** Who the next Google round trip or emailed code signs in. */
  next: Person | null;
  /** Every request to auth.hintwise.org. */
  seen: Seen[];
  /** Answers a request before the stand-in does, when it returns true (or a promise of true). */
  override: ((route: Route, path: string) => boolean | Promise<boolean>) | null;
  /** Adds a person to auth.users (and a name in platform.profiles). */
  add(p: Person): Promise<Person>;
  admin(p: Person): Promise<void>;
  /** "POST /rest/v1/rpc/<fn>" calls so far. */
  calls(fn: string): number;
  /** A person's `solves` rows, as the database holds them. */
  solves(p: Person): Promise<{ case_id: string; lines: number; tries: number }[]>;
}

export async function world(): Promise<World> {
  const rest = await PgRest.start();
  const w: World = {
    rest,
    people: [],
    next: null,
    seen: [],
    override: null,
    async add(p) {
      w.people.push(p);
      await rest.addUser(p.id, p.email);
      await rest.su('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict do nothing', [p.id, p.email, p.name]);
      return p;
    },
    async admin(p) {
      await rest.su('insert into platform.admins (user_id) values ($1) on conflict do nothing', [p.id]);
    },
    calls: (fn) => w.seen.filter((s) => s.method === 'POST' && s.path === `/rest/v1/rpc/${fn}`).length,
    solves: (p) => rest.su(`select case_id, lines, tries from app_nobody_said_that.solves where user_id = $1 order by case_id`, [p.id]),
  };
  return w;
}

/** Answers auth.hintwise.org (and the Turnstile script) for one browser context from `w`. */
export async function serve(context: BrowserContext, w: World): Promise<void> {
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() !== 'OPTIONS') w.seen.push({ method: req.method(), url: req.url(), path: u.pathname, body: req.postData() ?? '' });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (w.override && (await w.override(route, u.pathname))) return;
    if (u.pathname.startsWith('/rest/v1/')) {
      const r = await w.rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body }).catch(() => undefined);
    }
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` } });
    if ((u.pathname === '/auth/v1/token' || u.pathname === '/auth/v1/verify') && w.next) return route.fulfill({ json: JSON.parse(sessionText(w.next)), headers: CORS });
    if (u.pathname.startsWith('/auth/v1/user')) {
      const p = personFromToken((await req.headerValue('authorization')) ?? undefined, w.people);
      return p ? route.fulfill({ json: userOf(p), headers: CORS }) : route.fulfill({ status: 401, json: { message: 'no user' }, headers: CORS });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname === '/functions/v1/sign-in-link') {
      const body = JSON.parse(req.postData() ?? '{}') as { action?: string };
      return route.fulfill({ json: body.action === 'verify' ? { status: 'verified', tokenHash: 'stand-in-hash' } : { status: 'sent', withCode: true }, headers: CORS });
    }
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

/** Signs `p` in on the open page with the emailed code, as a person does in the panel. */
export async function signInByCode(page: Page, w: World, p: Person): Promise<void> {
  w.next = p;
  const slot = page.locator('#signin');
  await slot.getByRole('button', { name: 'Email code', exact: true }).click();
  await slot.getByRole('textbox', { name: 'Email for a sign-in code', exact: true }).fill(p.email);
  await slot.getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
  await slot.getByRole('textbox', { name: 'Sign-in code', exact: true }).fill('123456');
  await slot.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('.hw-signin-user').filter({ hasText: `Signed in as ${p.email}` }).waitFor({ state: 'attached' });
}

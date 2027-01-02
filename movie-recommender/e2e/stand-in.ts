/**
 * auth.hintwise.org, /api/* and image.tmdb.org as the walkthrough's build uses them, answered in the Playwright process
 * (share-a-deck's e2e/stand-in.ts is the pattern):
 * - the Data API by test/pglite-rest.ts (every migration in PGlite, each request as the person its token names);
 * - sign-in by stubs: a session put in storage after the first load (knowledge/README.md, 12 December 2026), `/user`
 *   from the token, `logout` with 204, and the emailed code's request answered "sent";
 * - `/api/*` by the function's own handler (src/server/api.ts) with made-up TMDB answers (test/fake-tmdb.ts) and the
 *   real membership check;
 * - posters by one small made-up picture.
 * Every request is answered here, never forwarded (knowledge/README.md, 17 December 2026); `hosts` records each host.
 */
import type { BrowserContext, Page, Route } from '@playwright/test';
import { PgRest, tokenFor } from '../test/pglite-rest';
import { fakeTmdb, GOOD_TOKEN, type FakeTmdb } from '../test/fake-tmdb';
import { handle, membershipVia, type HealthMemo } from '../src/server/api';

export interface Person {
  id: string;
  email: string;
  name: string;
}

let n = 0;
export function person(name: string, admin = false): Person & { admin: boolean } {
  n += 1;
  const id = `00000000-0000-4000-8000-${(0xa00000 + n * 0x1000 + Math.floor(Math.random() * 0xfff)).toString(16).padStart(12, '0')}`;
  return { id, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`, name, admin };
}

const userOf = (p: Person) => ({ id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: { full_name: p.name }, created_at: '2026-12-01T00:00:00Z' });

export function sessionText(p: Person): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return JSON.stringify({ access_token: tokenFor(p.id, p.email, exp), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${p.id}`, user: userOf(p) });
}

/** supabase-js's storage key for https://auth.hintwise.org. */
export const SESSION_KEY = 'sb-auth-auth-token';

/** Signs `p` in on a loaded page: the session in storage, then a reload. */
export async function signIn(page: Page, p: Person): Promise<void> {
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(p)] as const);
  await page.reload();
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH, PUT' };
const POSTER = '<svg xmlns="http://www.w3.org/2000/svg" width="342" height="513"><rect width="342" height="513" fill="#8a8170"/></svg>';

export interface World {
  rest: PgRest;
  tmdb: FakeTmdb;
  people: Person[];
  /** Every request any page made, as its origin. */
  hosts: Set<string>;
  add(p: Person & { admin?: boolean }): Promise<Person>;
}

export async function world(): Promise<World> {
  const rest = await PgRest.start();
  const w: World = {
    rest,
    tmdb: fakeTmdb(200),
    people: [],
    hosts: new Set(),
    async add(p) {
      w.people.push(p);
      await rest.addUser(p.id, { email: p.email, name: p.name });
      if (p.admin) await rest.makeAdmin(p.id);
      return p;
    },
  };
  return w;
}

export async function serve(context: BrowserContext, w: World): Promise<void> {
  const memo: HealthMemo = {};
  const db = w.rest.fetch();
  context.on('request', (r) => w.hosts.add(new URL(r.url()).origin));
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://image.tmdb.org/**', (r) => r.fulfill({ status: 200, body: POSTER, contentType: 'image/svg+xml' }));
  await context.route(/^http:\/\/localhost:\d+\/api\//, async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    const r = await handle({ method: req.method(), path: u.pathname, query: u.search.slice(1), headers: await req.allHeaders(), body: req.postData() ?? undefined }, { token: () => GOOD_TOKEN, tmdbFetch: w.tmdb.fetch, membership: membershipVia('https://auth.hintwise.org', 'anon', db), now: () => Date.now(), health: memo });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname.startsWith('/rest/v1/')) {
      const r = await w.rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body }).catch(() => undefined);
    }
    if (u.pathname.startsWith('/auth/v1/user')) {
      const auth = (await req.headerValue('authorization')) ?? '';
      let sub: string | undefined;
      try {
        sub = JSON.parse(Buffer.from(auth.split('.')[1] ?? '', 'base64url').toString('utf8')).sub;
      } catch {
        sub = undefined;
      }
      const p = w.people.find((x) => x.id === sub);
      return p ? route.fulfill({ json: userOf(p), headers: CORS }) : route.fulfill({ status: 401, json: { message: 'no user' }, headers: CORS });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname === '/functions/v1/sign-in-link') return route.fulfill({ json: { status: 'sent', withCode: true }, headers: CORS });
    return route.fulfill({ status: 404, json: { message: 'not in the stand-in' }, headers: CORS });
  });
}

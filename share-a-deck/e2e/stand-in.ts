/**
 * auth.hintwise.org as the stand-in build uses it, answered in the Playwright process (adapted from
 * term-puzzle-season's e2e/stubs.ts): the Data API by test/pglite-rest.ts (a real Postgres holding migration 0001,
 * each request as the person its token names), and sign-in by stubs, because it cannot finish off hintwise.org:
 * - Google: `/auth/v1/authorize` sends the browser back to its `redirect_to` with `?code=fake`, as Google's sign-in
 *   ends, and the PKCE exchange answers a session for `serve.next`;
 * - the emailed code: the sign-in-link function answers "sent" and then "verified", and `/auth/v1/verify` answers a
 *   session for `serve.next`;
 * - a session put in storage, for a person already signed in at load.
 * Every other request to the host is answered too (never forwarded: knowledge/README.md, 17 December 2026).
 */
import type { BrowserContext, Page, Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { FIXTURE_DECKS, FIXTURE_HIDDEN, FIXTURE_OWNER, FIXTURE_REPORTERS } from '../src/core/fixtures';

export interface Person {
  id: string;
  email: string;
  name: string;
}

let n = 0;
/** A new person, with an id that no other step of the run uses. */
export function person(name: string): Person {
  n += 1;
  const id = `00000000-0000-4000-8000-${(0xe25000 + n + Math.floor(Math.random() * 0xfff) * 0x1000).toString(16).padStart(12, '0')}`;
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

/** Signs `p` in on a loaded page by putting the session in storage and reloading. */
export async function signInByStorage(page: Page, p: Person): Promise<void> {
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, sessionText(p)] as const);
  await page.reload();
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH, PUT' };

function personFromToken(authorization: string | undefined, people: Person[]): Person | undefined {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return people.find((p) => p.id === sub);
  } catch {
    return undefined;
  }
}

export interface World {
  rest: PgRest;
  people: Person[];
  /** Who the next Google round trip or emailed code signs in. */
  next: Person | null;
  /** Every request to auth.hintwise.org, as "METHOD path". */
  seen: string[];
  /** Adds a person to auth.users; with `adult`, also a `people` row confirmed as an adult. */
  add(p: Person, adult?: boolean): Promise<Person>;
  /** Inserts a deck owned by `p` (as the owner would, through the guard) and returns its id. */
  deck(p: Person, title: string, cards: { t: string; h?: string }[], extra?: { topic?: string; source?: string }): Promise<string>;
  /** Shares deck `id` with `share_deck` as its owner would, and returns the code. */
  share(p: Person, id: string): Promise<string>;
  /**
   * The two fixture decks of section 4 (src/core/fixtures.ts), owned by the fake person of the Playwright runs, who is
   * returned: the shared `ember777cake`, and `zebra2345gem`, hidden by three reports through `report_deck` (D-126).
   */
  fixtures(): Promise<Person>;
}

export async function world(): Promise<World> {
  const rest = await PgRest.start();
  const w: World = {
    rest,
    people: [],
    next: null,
    seen: [],
    async add(p, adult = false) {
      w.people.push(p);
      await rest.addUser(p.id, p.email);
      if (adult) await rest.su(`insert into app_share_a_deck.people (user_id, adult_confirmed_at) values ($1, now()) on conflict (user_id) do update set adult_confirmed_at = now()`, [p.id]);
      return p;
    },
    async deck(p, title, cards, extra = {}) {
      const rows = await rest.su<{ id: string }>(`insert into app_share_a_deck.decks (user_id, title, topic, cards, source) values ($1, $2, $3, $4, $5) returning id`, [p.id, title, extra.topic ?? null, JSON.stringify(cards), extra.source ?? 'typed']);
      return rows[0].id;
    },
    async share(p, id) {
      const r = await rest.db.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: p.id, role: 'authenticated' })]);
        return (await tx.query<{ r: { share_code: string } }>('select app_share_a_deck.share_deck($1) as r', [id])).rows[0].r;
      });
      return r.share_code;
    },
    async fixtures() {
      const owner: Person = { id: FIXTURE_OWNER, email: 'fixtures@example.com', name: 'Fixtures' };
      await w.add(owner, true);
      for (const f of FIXTURE_DECKS) {
        const id = await w.deck(owner, f.title, f.cards, { topic: f.topic || undefined });
        await rest.su(`update app_share_a_deck.decks set share_code = $2, shared_at = now() where id = $1`, [id, f.code]);
      }
      for (const r of FIXTURE_REPORTERS) await rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', null)`, [FIXTURE_HIDDEN, r]);
      return owner;
    },
  };
  return w;
}

/** Answers auth.hintwise.org (and the Turnstile script) for one browser context from `w`. */
export async function serve(context: BrowserContext, w: World): Promise<void> {
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    w.seen.push(`${req.method()} ${u.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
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
    if (u.pathname === '/functions/v1/llm-gateway') return route.fulfill({ status: 403, json: { error: 'app' }, headers: CORS });
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

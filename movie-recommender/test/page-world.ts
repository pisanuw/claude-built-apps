/**
 * The page under jsdom, as in the app: one shared supabase-js client (the real library) whose requests to the auth
 * host are answered here: the Data API by test/pglite-rest.ts (every migration, each request as the person its token
 * names), `/auth/v1/user` from the token, `/auth/v1/logout` with 204. `/api/titles` is the function's own handler
 * (src/server/api.ts) with made-up TMDB answers (test/fake-tmdb.ts) and the real membership check. Each world has an
 * auth host of its own, so the library's storage key and broadcast channel are its own.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { makeBackend } from '../src/app/backend';
import { authSource } from '../src/app/auth-source';
import { App } from '../src/ui/app';
import type { KeyStore } from '../src/core/invite';
import { mountSignIn } from '../src/lib/auth';
import { handle, membershipVia, type HealthMemo } from '../src/server/api';
import { fakeTmdb, GOOD_TOKEN, type FakeTmdb } from './fake-tmdb';
import { PgRest, tokenFor } from './pglite-rest';
import { S } from './db';

let worlds = 0;
/** Every world made since the last closeWorlds(), so each test's databases are closed after it (a PGlite holds memory). */
const open: World[] = [];

/** Stops every page and closes every database made since the last call (afterEach in the page tests). */
export async function closeWorlds(): Promise<void> {
  for (const w of open.splice(0)) {
    w.app.stop();
    // let answers in flight settle before their database goes
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    await w.rest.db.close().catch(() => undefined);
  }
}
export const ANON = 'anon-key-for-tests';

export interface PersonInfo {
  id: string;
  email: string;
  name: string;
}

export function userOf(p: PersonInfo) {
  return { id: p.id, email: p.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: { full_name: p.name }, created_at: '2026-12-01T00:00:00Z' };
}

export function sessionOf(p: PersonInfo) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: tokenFor(p.id, p.email, exp), refresh_token: `refresh-${p.id}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, user: userOf(p) };
}

export interface World {
  rest: PgRest;
  tmdb: FakeTmdb;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: SupabaseClient<any, any, any>;
  app: App;
  root: HTMLElement;
  storageKey: string;
  people: PersonInfo[];
  /** Every request to `/api/titles`, `/api/details` and `/api/search`, with the person its token named and its body. */
  apiCalls: { path: string; who: string | null; method: string; body?: string }[];
  /** Every request to the Data API, with its body (AC-45: what an import sends). */
  dbCalls: { url: string; body?: string }[];
  /** Every file the page saved ("Download my data"). */
  downloads: { name: string; text: string }[];
  /** When set, each TMDB request of the function's calls ends when the signal it returns aborts (a slow TMDB, R3.2-3). */
  requestLimit?: () => AbortSignal;
  /** A second page of the same browser (a reload, or a new tab): a new App over the same client and storage. */
  newPage(): App;
  /** Signs `p` in through the shared client (the library's SIGNED_IN event). */
  signIn(p: PersonInfo): Promise<void>;
  signOut(): Promise<void>;
  /** Puts `p`'s session in storage as another tab would, without an event reaching this page yet. */
  storeSession(p: PersonInfo): void;
  add(p: PersonInfo, admin?: boolean): Promise<PersonInfo>;
  marksOf(id: string): Promise<Record<string, unknown>[]>;
  text(): string;
}

/** Waits for a condition: a bounded number of looks, each after the event loop turns once (never a clock). */
export async function until(cond: () => boolean | Promise<boolean>, what = 'the condition'): Promise<void> {
  for (let look = 0; look < 20000; look++) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`never: ${what}`);
}

export async function makeWorld(opts: { titles?: number; rest?: PgRest; storage?: KeyStore | null; now?: () => number } = {}): Promise<World> {
  worlds += 1;
  const host = `https://auth${worlds}.example.test`;
  const rest = opts.rest ?? (await PgRest.start());
  const tmdb = fakeTmdb(opts.titles ?? 200);
  const people: PersonInfo[] = [];
  const apiCalls: World['apiCalls'] = [];
  const dbCalls: World['dbCalls'] = [];
  const downloads: { name: string; text: string }[] = [];
  const dbFetch = rest.fetch();
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const u = new URL(url);
    if (u.pathname.startsWith('/rest/v1/')) {
      dbCalls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      return dbFetch(input, init);
    }
    if (u.pathname === '/auth/v1/user') {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      const sub = JSON.parse(Buffer.from(auth.split('.')[1] ?? 'e30', 'base64url').toString('utf8')).sub as string | undefined;
      const p = people.find((x) => x.id === sub);
      return p ? Response.json(userOf(p)) : Response.json({ message: 'no user' }, { status: 401 });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return new Response(null, { status: 204 });
    if (u.pathname === '/auth/v1/token') return Response.json({ message: 'no refresh here' }, { status: 400 });
    return Response.json({ message: 'not here' }, { status: 404 });
  }) as typeof fetch;
  const client = createClient(host, ANON, { db: { schema: S }, auth: { flowType: 'pkce', autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: fetchImpl } });
  const storageKey = (client.auth as unknown as { storageKey: string }).storageKey;
  const memo: HealthMemo = {};
  const apiFetch = async (path: string, init: RequestInit) => {
    const authz = new Headers(init.headers).get('authorization') ?? undefined;
    const sub = authz ? (JSON.parse(Buffer.from(authz.split('.')[1] ?? 'e30', 'base64url').toString('utf8')).sub as string) : null;
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : undefined;
    apiCalls.push({ path, who: sub, method, body });
    const r = await handle({ method, path, headers: { authorization: authz }, body }, { token: () => GOOD_TOKEN, tmdbFetch: tmdb.fetch, membership: membershipVia(host, ANON, dbFetch), now: () => Date.now(), health: memo, requestLimit: w.requestLimit });
    return new Response(r.body, { status: r.status, headers: r.headers });
  };
  const backend = makeBackend(client, apiFetch);
  const page = () => {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const app = new App({ root, backend, auth: authSource(client), storage: opts.storage === undefined ? window.localStorage : opts.storage, win: window, now: opts.now ?? (() => Date.now()), copy: async () => undefined, download: (name, text) => void downloads.push({ name, text }), mountSignIn: (slot) => void mountSignIn(slot, { client, profileClient: false, completeFromUrl: false }) });
    return { root, app };
  };
  const first = page();
  const w: World = {
    rest, tmdb, client, app: first.app, root: first.root, storageKey, people, apiCalls, dbCalls, downloads,
    newPage() {
      w.app.stop();
      const next = page();
      w.app = next.app;
      w.root = next.root;
      return next.app;
    },
    async signIn(p) {
      const { error } = await client.auth.setSession({ access_token: sessionOf(p).access_token, refresh_token: sessionOf(p).refresh_token });
      if (error) throw error;
    },
    async signOut() {
      await client.auth.signOut({ scope: 'local' });
    },
    storeSession(p) {
      window.localStorage.setItem(storageKey, JSON.stringify(sessionOf(p)));
    },
    async add(p, admin = false) {
      people.push(p);
      await rest.addUser(p.id, { email: p.email, name: p.name });
      if (admin) await rest.makeAdmin(p.id);
      return p;
    },
    marksOf: (id) => rest.su(`select media, tmdb_id, seen, rating, skipped from ${S}.marks where user_id = $1 order by media, tmdb_id`, [id]),
    text: () => w.root.textContent ?? '',
  };
  if (!opts.rest) open.push(w);
  return w;
}

export const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('no element to click');
  (el as HTMLElement).click();
};

/** The button whose text is exactly `name` (within `root`); a button showing its key (AC-31) is named by its label. */
export function button(root: ParentNode, name: string): HTMLButtonElement | null {
  return [...root.querySelectorAll('button')].find((b) => (b.querySelector('.label')?.textContent ?? b.textContent ?? '').trim() === name) ?? null;
}

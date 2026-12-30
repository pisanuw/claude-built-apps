// @vitest-environment jsdom
/**
 * R5.1-1: a change of person over the page's one sign-in client, as in the live build. src/account-boot.ts's own
 * hooks, with one supabase-js client whose session follows sign-in and sign-out (setSession, signOut), the Data API
 * answered by test/pglite-rest.ts over migration 0001, so row level security and `user_id default auth.uid()` decide
 * whose account a request writes to. The page tests' fakes give each person a data object bound to that person, and
 * so could not see a request made for A that went out with B's token.
 */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { accountHooks } from '../src/account-boot';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { mountApp, type AccountHooks, type App, type Person } from '../src/ui/app';
import { SAVED_KEY } from '../src/ui/saved-store';
import type { Store } from '../src/ui/storage';
import { PgRest, SCHEMA, subjectOf, tokenFor } from './pglite-rest';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const URL_ = 'https://auth.hintwise.org';
const A = '00000000-0000-4000-8000-0000000000aa';
const B = '00000000-0000-4000-8000-0000000000bb';

class MemoryStore implements Store {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

/** auth.hintwise.org: the user of a token, sign-out, and the Data API; any request can be held after it is sent. */
function serve(rest: PgRest) {
  const base = rest.fetch();
  const holds: { method: string; path: string; reached: () => void; wait: Promise<void> }[] = [];
  const sent: string[] = [];
  let answered = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    const who = subjectOf(new Headers(init?.headers).get('authorization') ?? undefined);
    if (url.pathname.startsWith('/auth/v1/user')) {
      if (!who) return new Response(JSON.stringify({ message: 'no' }), { status: 401, headers: { 'content-type': 'application/json' } });
      const user = { id: who, email: `${who.slice(-2)}@example.com`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
      return new Response(JSON.stringify(user), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname.startsWith('/auth/v1/logout')) return new Response(null, { status: 204 });
    sent.push(`${method} ${url.pathname} as ${who === A ? 'A' : who === B ? 'B' : who}`);
    const i = holds.findIndex((h) => h.method === method && h.path === url.pathname);
    if (i >= 0) {
      const [h] = holds.splice(i, 1);
      h.reached();
      await h.wait;
    }
    const r = await base(input, init);
    answered += 1;
    return r;
  }) as typeof fetch;
  return {
    fetchImpl,
    sent,
    /** How many requests have been answered so far. */
    answered: () => answered,
    /** The next request to `path` is answered only after the returned release (it has been sent already). */
    hold(method: string, path: string) {
      let release!: () => void;
      let reached!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      const at = new Promise<void>((r) => (reached = r));
      holds.push({ method, path, reached, wait });
      return { release, reached: at };
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}
const main = () => document.getElementById('main')!;
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name);
const rowCards = () => [...main().querySelectorAll('.saved-row .saved-cards')].map((r) => r.textContent!.split(' ').map(Number));
const status = () => main().querySelector('#saved-status')?.textContent ?? null;
const COPY = "Copy this browser's saved arrangements to my account";

let rest: PgRest;
let app: App | null = null;
let shared: AppClient;
let clients = 0;
/** How many waits between two session checks the page's calls have made (waitForSession, 20 a call that gives up). */
let pauses = 0;
const TRIES = 20;
/** Until the calls have given up `n` times more than at `from` (each gives up after TRIES checks of the session). */
const gaveUp = (from: number, n = 1) => until(() => pauses >= from + n * TRIES);
const rowsOf = async (who: string) =>
  (await rest.db.query<{ cards: number[] }>(`select cards from ${SCHEMA}.arrangements where user_id = $1 order by created_at`, [who])).rows.map((r) => r.cards);

beforeEach(async () => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  rest = await PgRest.start();
  await rest.addUser(A, 'aa@example.com');
  await rest.addUser(B, 'bb@example.com');
}, 30_000);
afterEach(async () => {
  app?.destroy();
  app = null;
  await rest.db.close();
});

function start(store: Store, wrap: (h: AccountHooks) => AccountHooks = (h) => h) {
  const s = serve(rest);
  // The page's one client, as src/lib/supabase.ts makes it, with the stand-in's fetch.
  shared = createClient(URL_, 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, detectSessionInUrl: false, autoRefreshToken: false, storageKey: `sb-test-${++clients}` },
    global: { fetch: s.fetchImpl },
  }) as unknown as AppClient;
  // The wait between two checks of the session takes no wall time: each counts, so a step can wait until a call has
  // used up its checks and given up (R5.2-2).
  const pause = async () => {
    pauses += 1;
    await settle();
  };
  const hooks = wrap({ ...accountHooks(shared, { url: URL_, anonKey: 'anon-key' }, s.fetchImpl, pause), mountSignIn: () => undefined });
  document.body.innerHTML = bodyHtml;
  app = mountApp(main(), { store, random: () => 0, columns: () => 10, clipboard: null, confirm: () => true, download: () => undefined });
  app.connect(hooks);
  return s;
}
const signIn = (who: string) => shared.auth.setSession({ access_token: tokenFor(who), refresh_token: 'refresh' });
const signOut = () => shared.auth.signOut({ scope: 'local' });

describe('R5.1-1 a change of person over the page\'s one supabase-js client', () => {
  it('a copy whose "already saved" answer comes back after A signs out and B signs in sends nothing more, and B\'s account stays empty', async () => {
    await new Promise((r) => setTimeout(r, 0));
    // A's account already holds the organ pipe; this browser holds it and the reversed cards (newest).
    const seed = createClient(URL_, 'anon-key', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(A) });
    expect((await seed.from('arrangements').insert({ cards: organPipe(20) })).error).toBeNull();
    const store = new MemoryStore();
    store.setItem(
      SAVED_KEY,
      JSON.stringify([
        { cards: reversedCards(), saved_at: '2026-12-21T10:00:00.000Z' },
        { cards: organPipe(20), saved_at: '2026-12-20T10:00:00.000Z' },
      ]),
    );
    const s = start(store);
    // A's list stays loading, so the copy sends both; the first add (the organ pipe, oldest first) is answered late.
    const list = s.hold('GET', '/rest/v1/arrangements');
    const add = s.hold('POST', '/rest/v1/arrangements');
    await signIn(A);
    await until(() => button(COPY) !== undefined && !main().querySelector<HTMLElement>('.saved-copy-box')!.hidden);
    button(COPY)!.click();
    await add.reached;
    expect(s.sent.filter((x) => x.startsWith('POST /rest/v1/arrangements'))).toEqual(['POST /rest/v1/arrangements as A']);
    // A signs out and B signs in on the same client while that answer is on its way.
    await signOut();
    await signIn(B);
    for (let i = 0; i < 5; i++) await settle();
    const answered = s.answered();
    add.release();
    list.release();
    // The held answer reaches the page; then as many turns of the event loop as a call that went on would need to
    // check the session TRIES times and give up, with no wall time in them (R5.2-2, D-58).
    await until(() => s.answered() > answered);
    for (let i = 0; i < 4 * TRIES; i++) await settle();
    // Nothing more went out for A's copy, with B's token or any other.
    expect(s.sent.filter((x) => x.startsWith('POST /rest/v1/arrangements'))).toEqual(['POST /rest/v1/arrangements as A']);
    expect(await rowsOf(B)).toEqual([]);
    expect(await rowsOf(A)).toEqual([organPipe(20)]);
    // B's view: B's empty list, no message from A's copy; this browser's saves stay.
    await until(() => main().querySelector('.saved-empty') !== null);
    expect(rowCards()).toEqual([]);
    expect(status()).toBe('');
    expect(JSON.parse(store.getItem(SAVED_KEY)!)).toHaveLength(2);
  }, 20_000);

  it('Save, Delete and "Delete all my data" pressed for A after B\'s session reached the client, but before the page heard of B, send nothing and touch no one\'s rows', async () => {
    const seed = (who: string) => createClient(URL_, 'anon-key', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(who) });
    expect((await seed(A).from('arrangements').insert({ cards: organPipe(20) })).error).toBeNull();
    expect((await seed(B).from('arrangements').insert({ cards: reversedCards() })).error).toBeNull();
    const store = new MemoryStore();
    const browserSave = [2, 1, ...sortedCards().slice(2)];
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: browserSave, saved_at: '2026-12-21T10:00:00.000Z' }]));
    // The page hears of each person only when the test lets it, as when another tab signs in first.
    let deliver: ((p: Person | null) => void) | null = null;
    const pending: (Person | null)[] = [];
    let gated = false;
    const s = start(store, (h) => ({
      ...h,
      onPerson: (cb) =>
        h.onPerson((p) => {
          if (gated) pending.push(p);
          else cb(p);
          deliver = cb;
        }),
    }));
    await signIn(A);
    await until(() => rowCards().length === 1);
    await until(() => s.sent.includes('POST /rest/v1/rpc/touch_visit as A'));
    gated = true;
    await signOut();
    await signIn(B);
    const writes = () => s.sent.filter((x) => /^(POST|DELETE) \/rest\/v1\/(arrangements|visits)/.test(x));
    // The page still shows A. Save is pressed for A.
    button('Sorted')!.click();
    button('Save')!.click();
    await until(() => status() !== '', 4000);
    expect(status()).toBe('That did not save. Try again.');
    // Delete on A's row.
    const before = pauses;
    [...main().querySelectorAll<HTMLButtonElement>('.saved-row button')].find((b) => b.textContent === 'Delete')!.click();
    // The row's Delete checks the session TRIES times, finds B, and gives up without a request (R5.2-2).
    await gaveUp(before);
    // The same sentence as the Save's, said again: the region is emptied first (R5.2-3), so its return is this answer.
    await until(() => status() === '');
    await until(() => status() === 'That did not save. Try again.');
    expect(rowCards()).toEqual([organPipe(20)]);
    // "Delete all my data".
    button('Delete all my data')!.click();
    await until(() => status() === 'Could not delete your saved data. Nothing in this browser was removed. Try again.', 4000);
    expect(writes()).toEqual([]);
    expect(await rowsOf(A)).toEqual([organPipe(20)]);
    expect(await rowsOf(B)).toEqual([reversedCards()]);
    expect(JSON.parse(store.getItem(SAVED_KEY)!)).toHaveLength(1);
    // Then the page hears of B, and B's own save is B's.
    gated = false;
    for (const p of pending) deliver!(p);
    await until(() => s.sent.includes('POST /rest/v1/rpc/touch_visit as B'));
    await until(() => rowCards().length === 1 && rowCards()[0].join() === reversedCards().join());
    button('Save')!.click();
    await until(() => status() === 'Saved.');
    expect(await rowsOf(B)).toEqual([reversedCards(), sortedCards()]);
    expect(await rowsOf(A)).toEqual([organPipe(20)]);
  }, 20_000);
});

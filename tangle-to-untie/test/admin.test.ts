// @vitest-environment jsdom
/**
 * AC-42, the admin page, over one real supabase-js client answered by the stand-in over migration 0001 (test/hub.ts):
 * an admin sees the people who signed in, newest first; anyone else signed in reads "This page is for HintWise
 * admins."; signed out, the sign-in buttons; empty, loading and error states; a change of person clears the list.
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { solvesApi } from '../src/lib/solves';
import { ADMIN_CHECKING, ADMIN_EMPTY, ADMIN_FAILED, ADMIN_LOADING, ADMIN_ONLY, mountAdmin, NOT_SET_UP, SIGN_IN_FIRST, type AdminPage } from '../src/ui/admin';
import { ADA, ANN, ANON_KEY, BOB, Hub, sessionFor, STORAGE_KEY, URL_, type Person } from './hub';

let hub: Hub;
let client: AppClient;
let root: HTMLElement;
let page: AdminPage;
let store: Map<string, string>;
let hold = false;
let held: (() => void)[] = [];
/** No connection: every request fails as fetch does offline (R4.1-2). */
let offline = false;

const status = () => root.querySelector('.admin-status')?.textContent;
const rows = () => [...root.querySelectorAll('.admin-table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));

async function open(who: Person | null, opts: Parameters<typeof mountAdmin>[1] = {}) {
  if (who) store.set(STORAGE_KEY, JSON.stringify(sessionFor(who)));
  const base = hub.fetch();
  client = createClient(URL_, ANON_KEY, {
    ...CLIENT_OPTIONS,
    global: {
      fetch: async (input, init) => {
        if (hold && String(input).includes('admin_people')) await new Promise<void>((r) => held.push(r));
        if (offline) throw new TypeError('Failed to fetch');
        return base(input, init);
      },
    },
    auth: {
      ...CLIENT_OPTIONS.auth,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }) as unknown as AppClient;
  root = document.createElement('div');
  document.body.replaceChildren(root);
  page = mountAdmin(root, { client, configured: true, signIn: { completeFromUrl: false, storage: null }, ...opts });
  await vi.waitFor(() => expect(status()).not.toBe(''));
  if (!hold) await page.settled();
}

beforeEach(async () => {
  hub = await Hub.start();
  store = new Map();
  hold = false;
  held = [];
  offline = false;
  await hub.rest.makeAdmin(ADA.id);
}, 60_000);
afterEach(() => {
  vi.useRealTimers();
});

describe('AC-42 the admin page', () => {
  it('signed out: the sign-in buttons, and nothing is asked of the database', async () => {
    await open(null);
    expect(status()).toBe(SIGN_IN_FIRST);
    expect([...root.querySelectorAll('.signin-slot > button')].map((b) => b.textContent?.trim())).toEqual(['Sign in with Google', 'Email code']);
    expect(hub.rest.log).toEqual([]);
  });

  it('a person who is not an admin reads that the page is for admins', async () => {
    await open(ANN);
    expect(status()).toBe(ADMIN_ONLY);
    expect(root.querySelector('.admin-table')).toBeNull();
  });

  it('an admin sees the people who signed in, newest first, with email, name, first and last seen, solves and fewest moves', async () => {
    const q = (sql: string, args: unknown[]) => hub.rest.db.query(sql, args);
    await q(`insert into app_tangle_to_untie.visits (user_id, first_seen, last_seen) values ($1, '2026-12-01T10:00:00Z', '2026-12-20T10:00:00Z'), ($2, '2026-12-02T10:00:00Z', '2026-12-27T10:00:00Z')`, [ANN.id, BOB.id]);
    await q(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints) values ($1, 'goeritz', 'a', 20, 12, 0), ($1, 'goeritz', 'b', 18, 12, 1), ($1, 'warmup', 'c', 5, 6, 0)`, [ANN.id]);
    await open(ADA);
    const people = rows();
    // Ada's own visit is recorded by her page load, alongside the list's request: she may or may not be in this answer
    const others = people.filter((r) => r[0] !== ADA.email);
    expect(others.map((r) => r[0])).toEqual([BOB.email, ANN.email]);
    expect(others[1]).toEqual([ANN.email, ANN.name, expect.stringMatching(/2026/), expect.stringMatching(/2026/), '2', '18']);
    expect(others[0].slice(4)).toEqual(['0', '']);
    expect([...root.querySelectorAll('.admin-table th')].map((t) => t.textContent)).toEqual(['Email', 'Name', 'First seen', 'Last seen', 'Solves', 'Fewest moves']);
    expect(root.querySelector('td')?.dataset.label).toBe('Email');
  });

  it('loading, empty and error states, with Try again', async () => {
    hold = true;
    await open(ADA);
    expect(status()).toBe(ADMIN_LOADING);
    hold = false;
    for (const r of held.splice(0)) r();
    await page.settled();
    expect(status()).not.toBe(ADMIN_LOADING);

    const api = solvesApi(client);
    let fail = true;
    const stub = { ...api, adminPeople: vi.fn(async () => (fail ? Promise.reject(new Error('down')) : [])) };
    await open(ADA, { api: stub });
    expect(status()).toBe(ADMIN_FAILED);
    fail = false;
    (root.querySelector('[data-admin="retry"]') as HTMLButtonElement).click();
    await page.settled();
    expect(status()).toBe(ADMIN_EMPTY);
    expect((root.querySelector('[data-admin="retry"]') as HTMLButtonElement).hidden).toBe(true);
  });

  it('R4.1-2: the connection lost with the token past its hour, the list says it failed and offers Try again', async () => {
    hub.rest.down = /admin_people/;
    await open(ADA);
    expect(status()).toBe(ADMIN_FAILED);
    hub.rest.down = null;
    // an hour later, offline: the library cannot renew the session, keeps it and sends no event
    const s = JSON.parse(store.get(STORAGE_KEY) as string) as { expires_at: number };
    store.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
    offline = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const retry = root.querySelector('[data-admin="retry"]') as HTMLButtonElement;
    retry.click();
    expect(retry.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(31_000); // the library's backoff, on the test's clock
    await page.settled();
    expect(status()).toBe(ADMIN_FAILED);
    expect(retry.hidden).toBe(false);
    expect(root.querySelector('.admin-table')).toBeNull();
  });

  it('M4-D1: loaded offline with a session past its hour, the page says the list failed and offers Try again, not "Sign in"', async () => {
    const s = sessionFor(ADA);
    store.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
    offline = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    hold = false;
    const opening = open(null); // nothing new stored: the session already there is Ada's, past its hour
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(31_000); // the library's backoff, on the test's clock
    await opening;
    await page.settled();
    expect(status()).toBe(ADMIN_FAILED);
    const retry = root.querySelector('[data-admin="retry"]') as HTMLButtonElement;
    expect(retry.hidden).toBe(false);
    expect(store.has(STORAGE_KEY)).toBe(true); // the library kept the session
    // back online, after the library's minute of cool-down: Try again renews the session, and the list comes
    offline = false;
    await vi.advanceTimersByTimeAsync(61_000);
    retry.click();
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0));
    expect(retry.hidden).toBe(true);
  });

  /** M4-D1's state: the page loaded offline with Ada's session past its hour, so it shows the failure and Try again. */
  async function stuckOffline(): Promise<HTMLButtonElement> {
    const s = sessionFor(ADA);
    store.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
    offline = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const opening = open(null);
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(31_000);
    await opening;
    await page.settled();
    expect(status()).toBe(ADMIN_FAILED);
    return root.querySelector('[data-admin="retry"]') as HTMLButtonElement;
  }

  it('R4.2-2: "Try again" in M4-D1\'s state says it is checking while the library retries, then the failure with Try again focused', async () => {
    const retry = await stuckOffline();
    await vi.advanceTimersByTimeAsync(61_000); // past the library's cool-down, so the press makes it try again
    retry.focus();
    retry.click();
    const statusEl = root.querySelector('.admin-status') as HTMLElement;
    for (const wait of [0, 1_000, 4_000, 5_000]) {
      await vi.advanceTimersByTimeAsync(wait);
      expect(status()).toBe(ADMIN_CHECKING); // never blank while the library retries
      expect(retry.hidden).toBe(true);
      expect(document.activeElement).toBe(statusEl); // the focus waits on the line that speaks, not on the page
    }
    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(31_000);
    await page.settled();
    expect(status()).toBe(ADMIN_FAILED);
    expect(retry.hidden).toBe(false);
    expect(document.activeElement).toBe(retry);
  });

  it('R4.2-2, another form: "Try again" once the connection is back says it is checking, then lists the people', async () => {
    const retry = await stuckOffline();
    offline = false;
    await vi.advanceTimersByTimeAsync(61_000);
    retry.click();
    expect(status()).toBe(ADMIN_CHECKING);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0));
    expect(status()).not.toBe(ADMIN_CHECKING);
  });

  it('R4.2-2, the nearest case: an ordinary signed-out load never says it is checking', async () => {
    const seen: string[] = [];
    const watch = new MutationObserver(() => seen.push(status() ?? ''));
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    await open(null);
    watch.disconnect();
    expect(status()).toBe(SIGN_IN_FIRST);
    expect(seen).not.toContain(ADMIN_CHECKING);
  });

  it('R5.1-1: an admin whose list failed signs out: the page asks to sign in and never says it is checking', async () => {
    hub.rest.down = /admin_people/;
    await open(ADA);
    expect(status()).toBe(ADMIN_FAILED);
    const seen: string[] = [];
    const watch = new MutationObserver(() => seen.push(status() ?? ''));
    watch.observe(root, { subtree: true, childList: true, characterData: true });
    await client.auth.signOut({ scope: 'local' });
    await vi.waitFor(() => expect(status()).toBe(SIGN_IN_FIRST));
    await page.settled();
    watch.disconnect();
    expect(seen).not.toContain(ADMIN_CHECKING);
    expect(status()).toBe(SIGN_IN_FIRST);
  });

  it('M4-D1, the nearest case: signed out with no session stored, the page still asks to sign in', async () => {
    offline = true;
    await open(null);
    expect(status()).toBe(SIGN_IN_FIRST);
    expect((root.querySelector('[data-admin="retry"]') as HTMLButtonElement).hidden).toBe(true);
  });

  it('a change of person clears the list: the next person sees only what is theirs to see', async () => {
    await hub.rest.db.query(`insert into app_tangle_to_untie.visits (user_id) values ($1)`, [BOB.id]);
    await open(ADA);
    expect(rows().length).toBeGreaterThan(0);
    await client.auth.verifyOtp({ token_hash: hub.linkFor(ANN), type: 'email' });
    await vi.waitFor(() => expect(status()).toBe(ADMIN_ONLY));
    expect(root.querySelector('.admin-table')).toBeNull();
    await client.auth.signOut({ scope: 'local' });
    await vi.waitFor(() => expect(status()).toBe(SIGN_IN_FIRST));
  });

  it('without the Supabase values the page says sign-in is not set up', () => {
    root = document.createElement('div');
    mountAdmin(root, { configured: false });
    expect(root.querySelector('.admin-status')?.textContent).toBe(NOT_SET_UP);
    expect(root.querySelector('.signin-slot')).toBeNull();
  });
});

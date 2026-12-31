// @vitest-environment jsdom
/**
 * Milestone 4 on the page under jsdom: AC-38 (sign-in in the header, record_visit), AC-40 (keeping a solve, My
 * solves), AC-41 (export, delete all), AC-43 (analytics), and the change of person (roles/builder/ROLE.md). The page
 * runs over one real supabase-js client, as it does live, answered by the stand-in over migration 0001 (test/hub.ts):
 * row level security and the unique key decide what is saved (knowledge, 2026-12-27 (3)).
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apply, litMoves, START, WAY, type Diagram } from '../src/engine/engine';
import {
  DELETE_FAILED,
  DELETED,
  EXPORT_FAILED,
  EXPORT_FILE,
  LOAD_FAILED,
  mountAccount,
  NO_SOLVES,
  NO_WARM_LINK,
  SAVE,
  SAVE_FAILED,
  SAVED,
  SIGN_IN_TO_KEEP,
  TOO_LONG_TO_SAVE,
  type Account,
} from '../src/ui/account';
import { mount, type App, type Track } from '../src/ui/app';
import { KEY, WARM_KEY } from '../src/ui/store';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { ANN, ANON_KEY, BOB, Hub, sessionFor, STORAGE_KEY, URL_, type Person } from './hub';

const TOKENS = WAY.split('-');
const almost = TOKENS.slice(0, -1).join('-'); // one untwist (u0, lit) from the circle

let hub: Hub;
let client: AppClient;
let root: HTMLElement;
let app: App;
let acct: Account;
let authStore: Map<string, string>;
/** Requests whose "METHOD path" matches are held until released. */
let hold: RegExp | null = null;
let held: (() => void)[] = [];
/** No connection: every request fails as fetch does offline (R4.1-2). */
let offline = false;
let downloads: { name: string; text: string }[] = [];
let events: [string, Record<string, number> | undefined][] = [];

const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const button = (text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const keep = () => $('.win-keep').textContent ?? '';
const solvesRows = () => hub.rest.rows<{ user_id: string; replay: string; hints: number }>('solves');
const inserts = () => hub.rest.log.filter((e) => e.method === 'POST' && e.path === '/rest/v1/solves');
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
async function settle() {
  for (let i = 0; i < 4; i++) {
    await flush();
    if (!hold) await acct.settled(); // a held request answers only when the test releases it
  }
}

function makeClient(): AppClient {
  const base = hub.fetch();
  const gated: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
    if (hold?.test(`${init?.method ?? 'GET'} ${url.pathname}`)) await new Promise<void>((r) => held.push(r));
    if (offline) throw new TypeError('Failed to fetch');
    return base(input, init);
  };
  const storage = {
    getItem: (k: string) => authStore.get(k) ?? null,
    setItem: (k: string, v: string) => void authStore.set(k, v),
    removeItem: (k: string) => void authStore.delete(k),
  };
  return createClient(URL_, ANON_KEY, {
    ...CLIENT_OPTIONS,
    global: { fetch: gated },
    auth: { ...CLIENT_OPTIONS.auth, storage, autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as AppClient;
}

/** A page load: the kept game, a session already stored for `who` (or none), the page and its signed-in layer. */
async function load(who: Person | null, kept: string | null = null, puzzle = 'goeritz') {
  if (kept !== null) localStorage.setItem(puzzle === 'warmup' ? WARM_KEY : KEY, JSON.stringify({ puzzle, replay: kept, hints: 0, turn: 0 }));
  if (who) authStore.set(STORAGE_KEY, JSON.stringify(sessionFor(who)));
  client = makeClient();
  root = document.createElement('div');
  document.body.replaceChildren(root);
  const track: Track = (name, counts) => void events.push([name, counts]);
  app = mount(root, { clipboard: null, reducedMotion: true, storage: localStorage, signIn: true, track });
  acct = mountAccount(app, root, { client, signIn: { completeFromUrl: false, storage: null }, download: (name, text) => void downloads.push({ name, text }) });
  await vi.waitFor(() => expect(acct.person()).toBe(who?.id ?? null));
  await settle();
}

/** Signs `who` in within the page, as the emailed code or link does (verifyOtp sends SIGNED_IN to the page). */
async function signInAs(who: Person) {
  const { error } = await client.auth.verifyOtp({ token_hash: hub.linkFor(who), type: 'email' });
  expect(error).toBeNull();
  await vi.waitFor(() => expect(acct.person()).toBe(who.id));
  await settle();
}
async function signOut() {
  button('Sign out')?.click();
  await vi.waitFor(() => expect(acct.person()).toBeNull());
  await settle();
}
async function finish() {
  (root.querySelector('.move[data-token="u0"]') as HTMLButtonElement).click();
  expect($('.count').textContent).toBe('0');
  await settle();
}
async function openMySolves() {
  root.querySelector<HTMLButtonElement>('.hw-signin-person')?.click();
  button('My solves')?.click();
  await settle();
}

beforeEach(async () => {
  hub = await Hub.start();
  authStore = new Map();
  localStorage.clear();
  history.replaceState(null, '', '/');
  hold = null;
  held = [];
  offline = false;
  downloads = [];
  events = [];
}, 60_000);
afterEach(() => {
  vi.useRealTimers();
  acct?.unmount();
  for (const r of held) r();
});

describe('AC-38 sign-in, optional', () => {
  it('the header has the template\'s two buttons; playing to the end never asks for sign-in or reaches the database', async () => {
    await load(null, almost);
    const bar = $('.top-links .signin-slot');
    expect([...bar.querySelectorAll(':scope > button')].map((b) => b.textContent?.trim())).toEqual(['Sign in with Google', 'Email code']);
    expect(bar.querySelectorAll('.hw-signin-google-logo > span').length).toBe(2);
    await finish();
    expect($('.win').hidden).toBe(false);
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
    expect(bar.querySelector<HTMLElement>('.hw-signin-panel')?.hidden).toBe(true);
    expect(hub.rest.log).toEqual([]);
  });

  it('signed in: the person\'s panel has My solves and Delete my account', async () => {
    await load(ANN);
    root.querySelector<HTMLButtonElement>('.hw-signin-person')?.click();
    const panel = $('.hw-signin-panel');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain(`Signed in as ${ANN.email}`);
    expect(button('My solves')).toBeTruthy();
    expect(panel.querySelector('.hw-account-delete summary')?.textContent).toBe('Delete my account');
  });

  it('record_visit() runs on a page load while signed in and on each sign-in, once a person: not again for a repeated SIGNED_IN', async () => {
    await load(ANN);
    expect(hub.visits(ANN)).toBe(1);
    // the library sends SIGNED_IN again when the tab is shown: the same person, nothing recorded
    await client.auth.setSession(sessionFor(ANN));
    await settle();
    expect(hub.visits(ANN)).toBe(1);
    await signOut();
    await signInAs(ANN); // a sign-in in the page (the emailed code or link)
    expect(hub.visits(ANN)).toBe(2);
    await signInAs(BOB); // another person's link, accepted
    expect(hub.visits(BOB)).toBe(1);
    expect(hub.visits(ANN)).toBe(2);
    acct.unmount();
    await load(BOB); // a page load while signed in (Google's return is one)
    expect(hub.visits(BOB)).toBe(2);
  });

  it('signed out, a page load records nothing', async () => {
    await load(null);
    expect(hub.rest.log.filter((e) => e.path.endsWith('record_visit'))).toEqual([]);
  });
});

describe('AC-40 keeping a solve', () => {
  it('signed in, the move that finishes saves the solve once; doing it again counts as saved', async () => {
    await load(ANN, almost);
    expect(inserts()).toHaveLength(0); // the page load saved nothing
    await finish();
    expect(keep()).toBe(SAVED);
    expect(await solvesRows()).toEqual([expect.objectContaining({ user_id: ANN.id, replay: WAY, hints: 0 })]);
    expect(inserts()).toHaveLength(1);
    button('Undo')?.click();
    await settle();
    await finish(); // the same line again: the page already knows it is saved
    expect(inserts()).toHaveLength(1);
    expect(keep()).toBe(SAVED);
  });

  it('after a page load a finished line is never saved on its own: "Save to my solves" saves it, and a refused repeat counts as saved', async () => {
    await load(ANN, WAY);
    expect($('.win').hidden).toBe(false);
    expect(button(SAVE)).toBeTruthy();
    expect(inserts()).toHaveLength(0);
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED);
    expect(document.activeElement?.className).toBe('keep-text');
    expect(await solvesRows()).toHaveLength(1);
    acct.unmount();
    await load(ANN); // a reload: the kept line is the same, the page does not know it is saved
    expect(button(SAVE)).toBeTruthy();
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED); // 23505: already saved
    expect(await solvesRows()).toHaveLength(1);
  });

  it('a line finished while signed out is offered, not saved, after a sign-in in the page', async () => {
    await load(null, almost);
    await finish();
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
    await signInAs(ANN);
    expect(button(SAVE)).toBeTruthy();
    expect(inserts()).toHaveLength(0);
  });

  it('the warm-up\'s solve is kept too', async () => {
    history.replaceState(null, '', '/#w');
    await load(ANN, WAY.split('-').slice(13, 17).join('-'), 'warmup');
    (root.querySelector('.move[data-token="u0"]') as HTMLButtonElement).click();
    await settle();
    expect(keep()).toBe(SAVED);
    expect(await solvesRows()).toEqual([expect.objectContaining({ replay: TOKENS.slice(13).join('-') })]);
    expect((await hub.rest.rows<{ puzzle: string }>('solves'))[0].puzzle).toBe('warmup');
  });

  it('a line of more than 600 moves is not saved, and the panel says so', async () => {
    // 300 twists each undone by its untwist, then the 18-move way: 618 moves
    let d: Diagram = START;
    const pad: string[] = [];
    for (let i = 0; i < 300; i++) {
      const t = apply(d, 't0.0');
      if (!t.ok) throw t.error;
      const u = litMoves(t.diagram).find((m) => m.kind === 'R1-') as { token: string };
      pad.push('t0.0', u.token);
      const back = apply(t.diagram, u.token);
      if (!back.ok) throw back.error;
      d = back.diagram;
    }
    await load(ANN, [...pad, ...TOKENS.slice(0, -1)].join('-'));
    await finish();
    expect(keep()).toBe(TOO_LONG_TO_SAVE);
    expect(button(SAVE)).toBeUndefined();
    expect(inserts()).toHaveLength(0);
  }, 30_000);

  it('a failed save says so and keeps the game; "Save to my solves" tries again', async () => {
    await load(ANN, almost);
    hub.rest.down = /^POST \/rest\/v1\/solves$/;
    await finish();
    expect(keep()).toContain(SAVE_FAILED);
    expect($('.count').textContent).toBe('0');
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe(WAY);
    hub.rest.down = null;
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED);
    expect(await solvesRows()).toHaveLength(1);
  });

  it('the panel\'s place is empty while the line is not finished, in a replay, and in a build without sign-in', async () => {
    await load(ANN, almost);
    expect(keep()).toBe('');
    const plain = document.createElement('div');
    mount(plain, { clipboard: null, reducedMotion: true, storage: null });
    expect(plain.querySelector('.signin-slot')).toBeNull();
    expect(plain.querySelector('.win-keep')?.textContent).toBe('');
  });
});

describe('AC-40 My solves', () => {
  it('lists date, puzzle, moves, peak, hints and a replay link, newest first; empty, loading and error states', async () => {
    await load(ANN);
    await openMySolves();
    expect($('.my-solves').hidden).toBe(false);
    expect(document.activeElement?.id).toBe('solves-title');
    expect($('.solves-status').textContent).toBe(NO_SOLVES);
    expect(button('Delete all my solves')?.hidden).toBe(true);
    await hub.rest.db.query(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints, created_at) values
      ($1, 'goeritz', $2, 18, 12, 2, '2026-12-27T10:00:00Z'), ($1, 'warmup', 's9-p9-ud-p5-u0', 5, 6, 0, '2026-12-28T10:00:00Z')`, [ANN.id, WAY]);
    button('Close')?.click();
    hold = /^GET \/rest\/v1\/solves$/;
    await openMySolves();
    expect($('.solves-status').textContent).toBe('Loading your solves…');
    hold = null;
    for (const r of held.splice(0)) r();
    await settle();
    const items = [...root.querySelectorAll('.solves-list li')].map((li) => li.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain('Warm-up: 5 moves, peak 6, 0 hints.');
    expect(items[0]).toContain(NO_WARM_LINK);
    expect(items[1]).toContain("Goeritz's loop: 18 moves, peak 12, 2 hints.");
    expect(items[1]).toMatch(/2026/);
    expect(root.querySelector<HTMLAnchorElement>('.solves-list a')?.getAttribute('href')).toBe(`./#r=1:${WAY}`);
    // the error state, then Try again
    button('Close')?.click();
    hub.rest.down = /^GET \/rest\/v1\/solves$/;
    await openMySolves();
    expect($('.solves-status').textContent).toBe(LOAD_FAILED);
    hub.rest.down = null;
    button('Try again')?.click();
    await settle();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(2);
    // a replay link closes the list; the replay opens on the board
    root.querySelector<HTMLAnchorElement>('.solves-list a')?.focus();
    root.querySelector<HTMLAnchorElement>('.solves-list a')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect($('.my-solves').hidden).toBe(true);
    expect(document.activeElement).toBe($('.status')); // not the page's body (Manager's note 1)
  });

  it('a save while the list is open shows in it', async () => {
    await load(ANN, almost);
    await openMySolves();
    expect($('.solves-status').textContent).toBe(NO_SOLVES);
    await finish();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(1);
  });

  it('on sign-out My solves closes and its list is cleared; the game on the board stays', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(1);
    const kept = localStorage.getItem(KEY);
    await signOut();
    expect($('.my-solves').hidden).toBe(true);
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(0);
    expect($('.count').textContent).toBe('0');
    expect(localStorage.getItem(KEY)).toBe(kept);
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
  });
});

describe('the change of person (A signs out, B signs in)', () => {
  it('nothing of A\'s reaches B\'s view or B\'s next save', async () => {
    await load(ANN, almost);
    await finish();
    expect(keep()).toBe(SAVED);
    await openMySolves();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(1);
    await signOut();
    await signInAs(BOB);
    // B sees the board, not A's saved state or list
    expect(keep()).toBe(SAVE);
    expect($('.my-solves').hidden).toBe(true);
    await openMySolves();
    expect($('.solves-status').textContent).toBe(NO_SOLVES);
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED);
    const rows = await solvesRows();
    expect(rows.map((r) => r.user_id).sort()).toEqual([ANN.id, BOB.id].sort());
    // every request carried the token of the person it was made for
    for (const e of inserts()) expect([ANN.id, BOB.id]).toContain(e.who);
    expect(inserts().map((e) => e.who)).toEqual([ANN.id, BOB.id]);
  });

  it('A\'s save under way when B signs in: it stays A\'s, and B\'s view does not say "Saved"', async () => {
    await load(ANN, almost);
    hold = /^POST \/rest\/v1\/solves$/;
    (root.querySelector('.move[data-token="u0"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    await signInAs(BOB); // in this tab, as another tab's sign-in reaches it
    hold = null;
    for (const r of held.splice(0)) r();
    await settle();
    expect(keep()).toBe(SAVE);
    expect((await solvesRows()).map((r) => r.user_id)).toEqual([ANN.id]);
  });

  it('A\'s list answering after B signed in is not drawn for B', async () => {
    await hub.rest.db.query(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints) values ($1, 'goeritz', 'a', 18, 12, 0)`, [ANN.id]);
    await load(ANN);
    hold = /^GET \/rest\/v1\/solves$/;
    await openMySolves();
    await signInAs(BOB);
    hold = null;
    for (const r of held.splice(0)) r();
    await settle();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(0);
    expect($('.my-solves').hidden).toBe(true);
  });

  it('a finish made after the client changed to B but before the page heard of it saves nothing for either', async () => {
    await load(ANN, almost);
    // the client's session becomes B's without an event reaching the page yet (another tab wrote it)
    authStore.set(STORAGE_KEY, JSON.stringify(sessionFor(BOB)));
    const realGet = client.auth.getSession.bind(client.auth);
    const spy = vi.spyOn(client.auth, 'getSession').mockImplementation(async () => {
      const r = await realGet();
      return { ...r, data: { session: sessionFor(BOB) } } as unknown as Awaited<ReturnType<typeof realGet>>;
    });
    await finish();
    spy.mockRestore();
    expect(await solvesRows()).toEqual([]);
    expect(keep()).toBe(SAVE); // not a failure: the press of B, once the page shows B, saves it for B
  });
});

/**
 * R4.1-2: an hour has gone by and the connection is lost. The stored session's access token is past its hour and every
 * request fails; the library tries to renew the session for about 25 s (its backoff), then keeps it and sends no
 * event, so the page still shows the person. The test's own clock lets those 25 s pass at once.
 */
function anHourLaterOffline() {
  const s = JSON.parse(authStore.get(STORAGE_KEY) as string) as { expires_at: number };
  authStore.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
  offline = true;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
}
/** Runs the library's backoff out on the test's clock, then lets every answer reach the page. */
async function waitOut() {
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(31_000);
    await acct.settled();
  }
}
const retryShown = () => !(root.querySelector('[data-solves="retry"]') as HTMLButtonElement).hidden;

describe('R4.1-2 the connection lost with the token past its hour: a failure, not a change of person', () => {
  it('a save says it failed and keeps the game; "Save to my solves" tries again, and saves once the connection is back', async () => {
    await load(ANN, almost);
    anHourLaterOffline();
    (root.querySelector('.move[data-token="u0"]') as HTMLButtonElement).click();
    await waitOut();
    expect(acct.person()).toBe(ANN.id); // no event came: the page still shows Ann
    expect(keep()).toContain(SAVE_FAILED);
    expect(button(SAVE)).toBeTruthy();
    expect($('.count').textContent).toBe('0');
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe(WAY);
    button(SAVE)?.click();
    await waitOut();
    expect(keep()).toContain(SAVE_FAILED);
    // the connection is back: after the library's cool-down the session is renewed and the press saves it for Ann
    offline = false;
    await vi.advanceTimersByTimeAsync(61_000);
    button(SAVE)?.click();
    await waitOut();
    expect(keep()).toBe(SAVED);
    expect(inserts().map((e) => e.who)).toEqual([ANN.id]);
  });

  it('My solves, Export my data and Delete all my solves say they failed and offer "Try again"', async () => {
    await hub.rest.db.query(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints) values ($1, 'goeritz', 'a', 18, 12, 0)`, [ANN.id]);
    await load(ANN);
    await openMySolves();
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(1);
    anHourLaterOffline();
    button('Export my data')?.click();
    await waitOut();
    expect($('.solves-status').textContent).toBe(EXPORT_FAILED);
    expect(retryShown()).toBe(true);
    expect(downloads).toEqual([]);
    button('Delete all my solves')?.click();
    button('Yes, delete them')?.click();
    await waitOut();
    expect($('.solves-status').textContent).toBe(DELETE_FAILED);
    expect(retryShown()).toBe(true);
    button('Try again')?.click();
    await waitOut();
    expect($('.solves-status').textContent).toBe(DELETE_FAILED);
    expect(retryShown()).toBe(true);
    button('Close')?.click();
    root.querySelector<HTMLButtonElement>('.hw-signin-person')?.click();
    button('My solves')?.click();
    await waitOut();
    expect($('.solves-status').textContent).toBe(LOAD_FAILED);
    expect(retryShown()).toBe(true);
    expect(acct.person()).toBe(ANN.id);
    vi.useRealTimers();
    expect(await solvesRows()).toHaveLength(1);
  });

  it('the nearest case: the token still in its hour and the connection lost, the save says it failed', async () => {
    await load(ANN, almost);
    offline = true;
    await finish();
    expect(keep()).toContain(SAVE_FAILED);
    expect(acct.person()).toBe(ANN.id);
  });

  it('another form: the service refuses to renew (the sign-in ended): the page shows signed out and nothing is sent', async () => {
    await load(ANN, almost);
    const s = JSON.parse(authStore.get(STORAGE_KEY) as string) as { expires_at: number };
    authStore.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60, refresh_token: 'r-gone' }));
    await finish();
    await vi.waitFor(() => expect(acct.person()).toBeNull());
    await settle();
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
    expect(authStore.has(STORAGE_KEY)).toBe(false);
    expect(inserts()).toEqual([]);
  });
});

describe('R4.2-1 a failed save belongs to the sign-in it happened in', () => {
  it('the renewal refused during a save, then the same person signs in again in the page: "Save to my solves" with no failure sentence', async () => {
    await load(ANN, almost);
    const s = JSON.parse(authStore.get(STORAGE_KEY) as string) as { expires_at: number };
    authStore.set(STORAGE_KEY, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60, refresh_token: 'r-gone' }));
    await finish();
    await vi.waitFor(() => expect(acct.person()).toBeNull());
    await settle();
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
    await signInAs(ANN);
    expect(keep()).toBe(SAVE); // the button alone: nothing failed for this sign-in
    expect(keep()).not.toContain(SAVE_FAILED);
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED);
    expect(inserts().map((e) => e.who)).toEqual([ANN.id]);
  });

  it('the nearest case: a save that fails while the page still shows the person says so, and stays said until a press', async () => {
    await load(ANN, almost);
    hub.rest.down = /^POST \/rest\/v1\/solves$/;
    await finish();
    expect(keep()).toContain(SAVE_FAILED);
    await settle();
    expect(keep()).toContain(SAVE_FAILED);
    hub.rest.down = null;
    button(SAVE)?.click();
    await settle();
    expect(keep()).toBe(SAVED);
  });

  it('another form: a save that failed while signed in, then "Sign out" and the same person back: no failure sentence', async () => {
    await load(ANN, almost);
    hub.rest.down = /^POST \/rest\/v1\/solves$/;
    await finish();
    expect(keep()).toContain(SAVE_FAILED);
    hub.rest.down = null;
    await signOut();
    expect(keep()).toBe(SIGN_IN_TO_KEEP);
    await signInAs(ANN);
    expect(keep()).toBe(SAVE);
  });
});

describe('AC-41 export and delete', () => {
  it('Export my data downloads the solves and the first and last visit; a failure says so and offers Try again', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    hub.rest.down = /^GET \/rest\/v1\/visits$/;
    button('Export my data')?.click();
    await settle();
    expect($('.solves-status').textContent).toBe(EXPORT_FAILED);
    expect(downloads).toEqual([]);
    hub.rest.down = null;
    button('Try again')?.click();
    await settle();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe(EXPORT_FILE);
    const v = JSON.parse(downloads[0].text);
    expect(v.first_seen).toBeTruthy();
    expect(v.last_seen).toBeTruthy();
    expect(v.solves).toEqual([expect.objectContaining({ puzzle: 'goeritz', replay: WAY, moves: 18, peak: 12, hints: 0 })]);
    expect(downloads[0].text).not.toContain(ANN.email);
    expect(downloads[0].text).not.toContain(ANN.id);
  });

  it('Delete all my solves asks once, then removes them; a failure says so and offers Try again', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    button('Delete all my solves')?.click();
    expect($('.solves-confirm').hidden).toBe(false);
    expect(document.activeElement?.textContent).toBe('Keep them');
    button('Keep them')?.click();
    expect($('.solves-confirm').hidden).toBe(true);
    expect(await solvesRows()).toHaveLength(1);
    button('Delete all my solves')?.click();
    hub.rest.down = /^DELETE \/rest\/v1\/solves$/;
    button('Yes, delete them')?.click();
    await settle();
    expect($('.solves-status').textContent).toBe(DELETE_FAILED);
    expect(await solvesRows()).toHaveLength(1);
    hub.rest.down = null;
    button('Try again')?.click();
    await settle();
    expect($('.solves-status').textContent).toBe(DELETED);
    expect(await solvesRows()).toEqual([]);
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(0);
    // the finished line on the board is offered again
    expect(keep()).toBe(SAVE);
  });

  it('R4.1-3: while the delete is under way Export my data does nothing; the delete then says so and clears the list', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    button('Delete all my solves')?.click();
    hold = /^DELETE \/rest\/v1\/solves$/;
    button('Yes, delete them')?.click();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    expect(button('Export my data')?.getAttribute('aria-disabled')).toBe('true');
    expect(button('Delete all my solves')?.getAttribute('aria-disabled')).toBe('true');
    const gets = () => hub.rest.log.filter((e) => e.method === 'GET').length;
    const before = gets();
    button('Export my data')?.click();
    button('Delete all my solves')?.click();
    expect($('.solves-confirm').hidden).toBe(true);
    hold = null;
    for (const r of held.splice(0)) r();
    await settle();
    expect(gets()).toBe(before); // the export sent nothing
    expect(downloads).toEqual([]);
    expect($('.solves-status').textContent).toBe(DELETED);
    expect(root.querySelectorAll('.solves-list li')).toHaveLength(0);
    expect(keep()).toBe(SAVE);
    expect(await solvesRows()).toEqual([]);
    // the nearest case: once the delete has answered, the export runs, with no solve in it
    expect(button('Export my data')?.hasAttribute('aria-disabled')).toBe(false);
    button('Export my data')?.click();
    await settle();
    expect(downloads).toHaveLength(1);
    expect(JSON.parse(downloads[0].text).solves).toEqual([]);
  });

  it('R4.1-3, the other way: while the export is under way Delete all my solves does nothing', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    hold = /^GET \/rest\/v1\/visits$/;
    button('Export my data')?.click();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    button('Delete all my solves')?.click();
    expect($('.solves-confirm').hidden).toBe(true);
    hold = null;
    for (const r of held.splice(0)) r();
    await settle();
    expect(downloads).toHaveLength(1);
    expect(JSON.parse(downloads[0].text).solves).toHaveLength(1);
    expect(await solvesRows()).toHaveLength(1);
    button('Delete all my solves')?.click();
    expect($('.solves-confirm').hidden).toBe(false);
  });

  it('Escape closes the question', async () => {
    await load(ANN, WAY);
    button(SAVE)?.click();
    await settle();
    await openMySolves();
    button('Delete all my solves')?.click();
    $('.solves-confirm').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect($('.solves-confirm').hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe('Delete all my solves');
  });
});

describe('AC-43 analytics', () => {
  it('a first twist, a hint, a solve and a replay send a short name and counts only', async () => {
    await load(null, almost);
    await finish();
    events.length = 0;
    // a first twist (from the start, after Start again), counted once a game
    button('Start again')?.click();
    button('Sure? Start again')?.click();
    root.querySelector<SVGElement>('svg.board-svg');
    button('Add a twist')?.click();
    root.querySelector<HTMLButtonElement>('.strand-pick')?.click();
    root.querySelector<HTMLButtonElement>('.choice')?.click();
    button('Undo')?.click();
    button('Add a twist')?.click();
    root.querySelector<HTMLButtonElement>('.strand-pick')?.click();
    root.querySelector<HTMLButtonElement>('.choice')?.click();
    expect(events.filter(([n]) => n === 'first_twist')).toEqual([['first_twist', undefined]]);
    // a replay opened
    history.replaceState(null, '', `/#r=1:${WAY}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(events.at(-1)).toEqual(['replay_open', { moves: 18 }]);
    for (const [name, counts] of events) {
      expect(name).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      for (const v of Object.values(counts ?? {})) expect(typeof v).toBe('number');
    }
  });

  it('R4.1-4: a game brought back with a twist in it (a reload, or Play from here) does not count a first twist again', async () => {
    const twist = () => {
      button('Add a twist')?.click();
      root.querySelector<HTMLButtonElement>('.strand-pick')?.click();
      root.querySelector<HTMLButtonElement>('.choice')?.click();
    };
    const firsts = () => events.filter(([n]) => n === 'first_twist').length;
    await load(null, 'tr.2'); // a kept game whose first move is a twist
    twist();
    expect($('.count').textContent).toBe('13');
    expect(firsts()).toBe(0);
    // Play from here, one move into a replay that starts with a twist
    history.replaceState(null, '', `/#r=1:${WAY}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    button('Next')?.click();
    button('Play from here')?.click();
    expect($('.count').textContent).toBe('12');
    twist();
    expect($('.count').textContent).toBe('13');
    expect(firsts()).toBe(0);
    // the nearest cases: Start again counts the next first twist once, and Undo does not count it again
    button('Start again')?.click();
    button('Sure? Start again')?.click();
    twist();
    button('Undo')?.click();
    twist();
    expect(firsts()).toBe(1);
  });

  it('R4.1-4, the nearest case: a reload of a game with no twist in it counts its first twist', async () => {
    await load(null, null);
    button('Add a twist')?.click();
    root.querySelector<HTMLButtonElement>('.strand-pick')?.click();
    root.querySelector<HTMLButtonElement>('.choice')?.click();
    expect(events.filter(([n]) => n === 'first_twist')).toEqual([['first_twist', undefined]]);
  });

  it('a hint sends the count of hints taken', async () => {
    await load(null, almost);
    button('Hint')?.click();
    await vi.waitFor(() => expect(events).toContainEqual(['hint', { hints: 1 }]));
  });

  it('the solve event carries moves, peak and hints', async () => {
    await load(null, almost);
    await finish();
    expect(events).toContainEqual(['solve', { moves: 18, peak: 12, hints: 0 }]);
  });
});

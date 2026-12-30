// @vitest-environment jsdom
/**
 * Milestone 5 on the page, under jsdom: AC-10 (the template's sign-in in the top bar, with Google's dark values in the
 * dark theme), AC-30 (saved in this browser), AC-31 (the account's list, its states, the change of person and the
 * visit), AC-32 (the copy to the account), AC-33 (download, delete all, About's rows) and AC-34 (the admin page). The
 * account is the memory fake of test/fakes.ts, which test/account-data.test.ts holds to the database's rules; AC-34's
 * "fake data API" step runs the real calls against migration 0001 in PGlite (test/pglite-rest.ts).
 * e2e/m5.spec.ts does the browser's part on a build with the Supabase values and auth.hintwise.org answered by stubs.
 */
import fs from 'node:fs';
import { createClient, type Session, type User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { runAdversary } from '../src/core/adversary';
import { countComparisons } from '../src/core/sort';
import { mountSignIn, type AuthClient } from '../src/lib/auth';
import { SupabaseAccountData } from '../src/lib/account-data';
import { mountApp, type AccountHooks, type App, type AppOptions } from '../src/ui/app';
import { PRIVACY_M5 } from '../src/ui/privacy';
import { SAVED_KEY } from '../src/ui/saved-store';
import { dateText, dateTimeText } from '../src/ui/states';
import { KEYS, type Store } from '../src/ui/storage';
import { ADMIN as ADMIN_P, ANN, BOB, distinctArrangements, fakeAccount, World } from './fakes';
import { PgRest, SCHEMA, tokenFor } from './pglite-rest';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const css = fs.readFileSync('src/styles.css', 'utf8');
const ADV = runAdversary(20).arrangement;

class MemoryStore implements Store {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

let app: App | null = null;
let confirmAnswer = true;
const downloads: { name: string; text: string }[] = [];
const NOW = new Date('2026-12-27T12:00:00Z');
const start = (options: AppOptions = {}) => {
  document.body.innerHTML = bodyHtml;
  app = mountApp(document.getElementById('main')!, {
    store: new MemoryStore(),
    random: () => 0,
    columns: () => 10,
    clipboard: null,
    now: () => NOW,
    confirm: () => confirmAnswer,
    download: (name, text) => void downloads.push({ name, text }),
    ...options,
  });
  return app;
};
const main = () => document.getElementById('main')!;
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = (sel: string) => main().querySelector(sel)?.textContent ?? null;
const cards = () => [...main().querySelectorAll<HTMLButtonElement>('.card')];
const values = () => cards().map((c) => Number(c.querySelector('.card-number')!.textContent));
const swapPlaces = (i: number, j: number) => {
  cards()[i - 1].click();
  cards()[j - 1].click();
};
const rows = () => [...main().querySelectorAll('.saved-row')];
const rowCards = () => rows().map((r) => r.querySelector('.saved-cards')!.textContent!.split(' ').map(Number));
const rowButton = (i: number, name: string) => [...rows()[i].querySelectorAll('button')].find((b) => b.textContent === name)!;
const status = () => text('#saved-status');
const goQuiet = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => {
  for (let i = 0; i < 5; i++) await settle();
};
const savedIn = (store: MemoryStore) => (JSON.parse(store.getItem(SAVED_KEY) ?? '[]') as { cards: number[] }[]).map((s) => s.cards);

beforeEach(() => {
  history.replaceState(null, '', '/');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  confirmAnswer = true;
  downloads.length = 0;
});
afterEach(() => {
  app?.destroy();
  app = null;
});

describe('AC-10 the sign-in controls', () => {
  /** A fake of the client's auth, as the template's own tests make it. */
  function fakeAuth(session: Session | null) {
    let listener: ((e: string, s: Session | null) => void) | null = null;
    const auth = {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn((cb: (e: string, s: Session | null) => void) => {
        listener = cb;
        return { data: { subscription: { id: 's', callback: cb, unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn(async () => ({ error: null })),
      signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
    };
    return { client: { auth } as unknown as AuthClient, emit: (s: Session | null) => listener?.('SIGNED_IN', s) };
  }
  const hooksWith = (client: AuthClient, world: World): AccountHooks => ({
    onPerson: () => undefined,
    dataFor: (id) => world.data(id),
    mountSignIn: (el) => void mountSignIn(el, { client, profileClient: false, completeFromUrl: false, storage: null }),
  });

  it('mounts the template\'s controls at the right of the top bar, after the theme switch: Google with both Gs, and "Email code"', async () => {
    const { client } = fakeAuth(null);
    start({ account: hooksWith(client, new World()) });
    await flush();
    const actions = document.querySelector('.top-actions')!;
    const signin = actions.querySelector('#signin')!;
    expect(actions.lastElementChild).toBe(signin);
    expect(signin.previousElementSibling!.tagName).toBe('HW-THEME-TOGGLE');
    // The bar's two buttons (the email panel's own button waits, hidden, in its panel).
    const bar = [...signin.querySelectorAll<HTMLButtonElement>('.hw-signin-icon')];
    expect(bar.map((b) => b.textContent!.trim())).toEqual(['Sign in with Google', 'Email code']);
    expect(bar.every((b) => !b.closest('[hidden]'))).toBe(true);
    const logo = signin.querySelector('.hw-signin-google-logo')!;
    expect([...logo.children].map((s) => s.className)).toEqual(['hw-g-light', 'hw-g-dark']);
    expect(logo.querySelectorAll('svg')).toHaveLength(2);
  });

  it('signed in: the person, "Sign out", and "Delete my account" in the person\'s panel', async () => {
    const user = { id: ANN.id, email: ANN.email } as User;
    const { client } = fakeAuth({ access_token: 't', user } as Session);
    start({ account: hooksWith(client, new World()) });
    await flush();
    const signin = document.querySelector('#signin')!;
    expect(signin.textContent).toContain(ANN.email);
    expect([...signin.querySelectorAll('button')].some((b) => b.textContent!.includes('Sign out'))).toBe(true);
    expect([...signin.querySelectorAll('summary')].some((s) => s.textContent === 'Delete my account')).toBe(true);
  });

  it("the stylesheet: the template's light values in the light theme; Google's dark values and the page's dark surface and text in the dark one", () => {
    const block = (re: RegExp) => Object.fromEntries([...css.match(re)![1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
    const light = block(/:root\s*\{([^}]*)\}/);
    const dark = { ...light, ...block(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/) };
    const device = { ...light, ...block(/:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/) };
    expect([light['--signin-bg'], light['--signin-border'], light['--signin-text']]).toEqual(['#ffffff', '#747775', '#1f1f1f']);
    expect([dark['--signin-bg'], dark['--signin-border'], dark['--signin-text']]).toEqual(['#131314', '#8e918f', '#e3e3e3']);
    expect([dark['--signin-panel-bg'], dark['--signin-panel-text']]).toEqual([dark['--surface'], dark['--text']]);
    expect([light['--signin-panel-bg'], light['--signin-panel-text']]).toEqual(['#ffffff', '#1f1f1f']);
    expect([light['--g-light'], light['--g-dark'], dark['--g-light'], dark['--g-dark']]).toEqual(['block', 'none', 'none', 'block']);
    expect(device).toEqual(dark);
    // Both bar buttons are .hw-signin-button, so "Email code" takes the same three values.
    expect(css).toMatch(/\.hw-signin-button \{ background: var\(--signin-bg\); border-color: var\(--signin-border\); color: var\(--signin-text\); \}/);
    expect(css).toMatch(/\.hw-signin-panel \{ background: var\(--signin-panel-bg\); color: var\(--signin-panel-text\);/);
    expect(css).toMatch(/\.hw-signin-google-logo \.hw-g-dark \{ display: var\(--g-dark\); \}/);
  });

  it('without the account (a build without the Supabase values) the bar has no sign-in', () => {
    start();
    expect(document.querySelector('#signin')).toBeNull();
    expect(document.querySelector<HTMLElement>('#admin-link')!.hidden).toBe(true);
  });
});

describe('AC-30 saved in this browser', () => {
  it('with none the list says so; Save adds the cards with their count, numbers and date; it survives a reload', () => {
    const store = new MemoryStore();
    start({ store });
    expect(text('#saved h2')).toBe('Saved arrangements');
    expect(text('.saved-where')).toBe('Kept in this browser.');
    expect(text('.saved-empty')).toBe('Nothing saved yet. Press Save to keep the cards as they are now.');
    button('Reversed').click();
    button('Save').click();
    expect(status()).toBe('Saved.');
    expect(rowCards()).toEqual([reversedCards()]);
    expect(rows()[0].querySelector('.saved-count')!.textContent).toBe('75 comparisons');
    expect(rows()[0].querySelector('.saved-date')!.textContent).toBe(dateText(NOW.toISOString()));
    expect(rows()[0].querySelector('.saved-date')!.textContent).toBe('27 December 2026');
    swapPlaces(1, 2);
    button('Save').click();
    expect(rowCards().length).toBe(2);
    app!.destroy();
    start({ store });
    expect(rowCards()).toEqual([[19, 20, ...reversedCards().slice(2)], reversedCards()]);
    // The keys begin with wcw. (section 5).
    expect(store.getItem('wcw.saved')).not.toBeNull();
  });

  it('"Already saved." for a repeat; "You have 50 ..." for a 51st', () => {
    const store = new MemoryStore();
    const distinct = distinctArrangements(50);
    expect(new Set(distinct.map((d) => d.join())).size).toBe(50);
    store.setItem(SAVED_KEY, JSON.stringify(distinct.map((cards) => ({ cards, saved_at: NOW.toISOString() }))));
    start({ store });
    expect(rows()).toHaveLength(50);
    button('Save').click(); // sorted cards are not among them
    expect(status()).toBe('You have 50 saved arrangements. Delete one first.');
    app!.destroy();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: sortedCards(), saved_at: NOW.toISOString() }]));
    start({ store });
    button('Save').click();
    expect(status()).toBe('Already saved.');
    expect(rows()).toHaveLength(1);
  });

  it('"Load" puts the cards on the workshop without changing the best; Undo puts back what it replaced', () => {
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: organPipe(20), saved_at: NOW.toISOString() }]));
    start({ store });
    rowButton(0, 'Load').click();
    expect(values()).toEqual(organPipe(20));
    expect(text('#count')).toBe('127 comparisons');
    expect(text('.best-value')).toBe('Your best: 68');
    expect(text('#said')).toBe('Saved arrangement loaded. 127 comparisons, up 59.');
    button('Undo').click();
    expect(values()).toEqual(sortedCards());
    expect(text('.best-value')).toBe('Your best: 68');
  });

  it('"Delete" removes a row after the confirmation, and nothing without it; the focus goes to the list\'s heading', () => {
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: organPipe(20), saved_at: NOW.toISOString() }]));
    start({ store });
    confirmAnswer = false;
    rowButton(0, 'Delete').click();
    expect(rows()).toHaveLength(1);
    confirmAnswer = true;
    rowButton(0, 'Delete').focus();
    rowButton(0, 'Delete').click();
    expect(rows()).toHaveLength(0);
    expect(status()).toBe('Deleted.');
    expect(savedIn(store)).toEqual([]);
    expect(document.activeElement).toBe(main().querySelector('#saved-title'));
  });

  it('another tab\'s save shows here on its storage event; an unreadable value or a bad entry reads as nothing', () => {
    const store = new MemoryStore();
    start({ store });
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: organPipe(20), saved_at: NOW.toISOString() }, { cards: [1, 2], saved_at: 'x' }]));
    window.dispatchEvent(new StorageEvent('storage', { key: SAVED_KEY }));
    expect(rowCards()).toEqual([organPipe(20)]);
    store.setItem(SAVED_KEY, '{not json');
    window.dispatchEvent(new StorageEvent('storage', { key: SAVED_KEY }));
    expect(rows()).toHaveLength(0);
    expect(text('.saved-empty')).not.toBeNull();
  });

  it('with storage blocked, Save says "That did not save. Try again." and throws nothing', () => {
    const store = new MemoryStore();
    store.setItem = () => {
      throw new Error('blocked');
    };
    start({ store });
    button('Save').click();
    expect(status()).toBe('That did not save. Try again.');
    app!.destroy();
    start({ store: null });
    button('Save').click();
    expect(status()).toBe('That did not save. Try again.');
  });
});

describe('AC-31 the account\'s list, and the change of person', () => {
  const signedIn = (world: World, store = new MemoryStore()) => {
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    return acct;
  };

  it('loads the account\'s arrangements, newest first, with "Loading ..." meanwhile', async () => {
    const world = new World();
    const ann = world.data(ANN.id);
    await ann.add(reversedCards());
    await ann.add(organPipe(20));
    const release = world.hold('list');
    const acct = signedIn(world);
    acct.set(ANN);
    expect(text('.saved-where')).toBe('Kept in your account.');
    expect(text('.saved-loading')).toBe('Loading your saved arrangements...');
    release();
    await flush();
    expect(rowCards()).toEqual([organPipe(20), reversedCards()]);
  });

  it('a failed load says so with "Try again", which loads again', async () => {
    const world = new World();
    await world.data(ANN.id).add(reversedCards());
    world.failing.add('list');
    const acct = signedIn(world);
    acct.set(ANN);
    await flush();
    expect(main().querySelector('.saved-error p')!.textContent).toBe('Could not load your saved arrangements. Try again.');
    world.failing.delete('list');
    button('Try again').click();
    await flush();
    expect(rowCards()).toEqual([reversedCards()]);
  });

  it('Save, the two refusals and Delete act on the account; a failed write says so and leaves the list', async () => {
    const world = new World();
    const acct = signedIn(world);
    acct.set(ANN);
    await flush();
    button('Reversed').click();
    button('Save').click();
    await flush();
    expect(status()).toBe('Saved.');
    expect(rowCards()).toEqual([reversedCards()]);
    expect(world.rows.get(ANN.id)!.map((r) => r.cards)).toEqual([reversedCards()]);
    button('Save').click();
    await flush();
    expect(status()).toBe('Already saved.');
    world.failing.add('add');
    swapPlaces(1, 2);
    button('Save').click();
    await flush();
    expect(status()).toBe('That did not save. Try again.');
    expect(rowCards()).toEqual([reversedCards()]);
    world.failing.delete('add');
    // Without the confirmation nothing is asked of the account.
    confirmAnswer = false;
    rowButton(0, 'Delete').click();
    await flush();
    expect(world.calls.filter((c) => c.endsWith('remove'))).toEqual([]);
    confirmAnswer = true;
    world.failing.add('remove');
    rowButton(0, 'Delete').click();
    await flush();
    // The same sentence as the failed Save's: the live region is emptied, then says it again (R5.2-3).
    expect(status()).toBe('');
    await vi.waitFor(() => expect(status()).toBe('That did not save. Try again.'));
    expect(rowCards()).toEqual([reversedCards()]);
    world.failing.delete('remove');
    rowButton(0, 'Delete').click();
    await flush();
    expect(status()).toBe('Deleted.');
    expect(rows()).toHaveLength(0);
    expect(world.rows.get(ANN.id)).toEqual([]);
  });

  it('the 51st on the account: "You have 50 saved arrangements. Delete one first."', async () => {
    const world = new World();
    const ann = world.data(ANN.id);
    for (const c of distinctArrangements(50)) await ann.add(c);
    expect(world.rows.get(ANN.id)!.length).toBe(50);
    const acct = signedIn(world);
    acct.set(ANN);
    await flush();
    button('Shuffle').click();
    button('Save').click();
    await flush();
    expect(status()).toBe('You have 50 saved arrangements. Delete one first.');
  });

  it('on sign-out the account\'s list leaves the page at once; the cards, the best and Undo stay', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: reversedCards(), saved_at: NOW.toISOString() }]));
    const acct = signedIn(world, store);
    acct.set(ANN);
    await flush();
    button('Shuffle').click();
    expect(rowCards()).toEqual([organPipe(20)]);
    acct.set(null);
    expect(rowCards()).toEqual([reversedCards()]);
    expect(text('.saved-where')).toBe('Kept in this browser.');
    expect(text('#count')).toBe('82 comparisons');
    expect(text('.best-value')).toBe('Your best: 82');
    button('Undo').click();
    expect(values()).toEqual(sortedCards());
  });

  it('A signs out, B signs in: nothing of A\'s reaches B\'s view (a late answer for A is dropped), and B\'s save is B\'s', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    await world.data(BOB.id).add(reversedCards());
    const acct = signedIn(world);
    // A's list and A's save are on their way when A leaves.
    const holdList = world.hold('list');
    acct.set(ANN);
    const holdAdd = world.hold('add');
    button('Shuffle').click();
    button('Save').click();
    acct.set(null);
    acct.set(BOB);
    await flush();
    expect(rowCards()).toEqual([reversedCards()]);
    holdList();
    holdAdd();
    await flush();
    expect(rowCards()).toEqual([reversedCards()]);
    expect(status()).toBe('');
    // A's save, made by A, landed in A's account and nowhere near B's view.
    expect(world.rows.get(ANN.id)!.map((r) => r.cards)).toContainEqual([...sortedCards().slice(1), 1]);
    expect(world.rows.get(BOB.id)!.map((r) => r.cards)).not.toContainEqual([...sortedCards().slice(1), 1]);
    // B's next save goes to B.
    button('Sorted').click();
    button('Save').click();
    await flush();
    expect(world.rows.get(BOB.id)!.map((r) => r.cards)).toContainEqual(sortedCards());
    expect(world.rows.get(ANN.id)!.map((r) => r.cards)).not.toContainEqual(sortedCards());
    expect(rowCards()).toEqual([sortedCards(), reversedCards()]);
  });

  it('A then B directly: B\'s list replaces A\'s at once, with "Loading ..." meanwhile', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const acct = signedIn(world);
    acct.set(ANN);
    await flush();
    button('Save').click();
    await flush();
    expect(status()).toBe('Saved.');
    const release = world.hold('list');
    acct.set(BOB);
    // A's message leaves with A's list.
    expect(status()).toBe('');
    expect(rows()).toHaveLength(0);
    expect(text('.saved-loading')).toBe('Loading your saved arrangements...');
    release();
    await flush();
    expect(text('.saved-empty')).not.toBeNull();
  });

  it('touch_visit(): once for the person at page load, once after a sign-in or a change of person, never for a repeated SIGNED_IN, never signed out; a failure is silent', async () => {
    const world = new World();
    const acct = signedIn(world);
    const touches = () => world.calls.filter((c) => c.endsWith('touchVisit'));
    acct.set(null);
    expect(touches()).toEqual([]);
    acct.set(ANN);
    acct.set(ANN);
    acct.set(ANN);
    await flush();
    expect(touches()).toEqual([`${ANN.id} touchVisit`]);
    acct.set(BOB);
    await flush();
    expect(touches()).toEqual([`${ANN.id} touchVisit`, `${BOB.id} touchVisit`]);
    acct.set(null);
    acct.set(ANN);
    await flush();
    expect(touches()).toHaveLength(3);
    // A failure says nothing and throws nothing.
    world.failing.add('touchVisit');
    acct.set(BOB);
    await flush();
    expect(status()).toBe('');
    // A page load with a person signed in touches once.
    app!.destroy();
    const fresh = new World();
    const again = fakeAccount(fresh);
    start({ account: again.hooks });
    again.set(ANN);
    again.set(ANN);
    await flush();
    expect(fresh.calls.filter((c) => c.endsWith('touchVisit'))).toEqual([`${ANN.id} touchVisit`]);
  });
});

describe('AC-32 copy this browser\'s saves to the account', () => {
  const browserWith = (list: number[][]) => {
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify(list.map((cards, k) => ({ cards, saved_at: new Date(Date.UTC(2026, 11, 20 + k)).toISOString() }))));
    return store;
  };

  it('offered only signed in with saves in this browser; adds those not there, says the numbers, keeps the browser\'s copies', async () => {
    const world = new World();
    await world.data(ANN.id).add(reversedCards());
    const store = browserWith([organPipe(20), reversedCards(), ADV]);
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    const copy = () => main().querySelector<HTMLElement>('.saved-copy-box')!;
    expect(copy().hidden).toBe(true);
    acct.set(ANN);
    await flush();
    expect(copy().hidden).toBe(false);
    expect(button("Copy this browser's saved arrangements to my account")).toBeTruthy();
    button("Copy this browser's saved arrangements to my account").click();
    await flush();
    expect(status()).toBe('Copied to your account: 2 added, 0 left out. The copies in this browser stay.');
    expect(rowCards().map((c) => c.join())).toEqual(expect.arrayContaining([organPipe(20).join(), reversedCards().join(), ADV.join()]));
    expect(world.rows.get(ANN.id)).toHaveLength(3);
    // Only the two the account did not have were sent (one save already there, one add for it at the start).
    expect(world.calls.filter((c) => c.endsWith(' add'))).toHaveLength(3);
    expect(savedIn(store)).toHaveLength(3);
    // The browser's dates are kept.
    expect(world.rows.get(ANN.id)!.find((r) => r.cards.join() === organPipe(20).join())!.created_at).toBe(new Date(Date.UTC(2026, 11, 20)).toISOString());
    // A second press adds nothing.
    button("Copy this browser's saved arrangements to my account").click();
    await flush();
    expect(status()).toBe('Copied to your account: 0 added, 0 left out. The copies in this browser stay.');
  });

  it('up to the limit of 50: the rest are left out, and said', async () => {
    const world = new World();
    const ann = world.data(ANN.id);
    for (const c of distinctArrangements(48)) await ann.add(c);
    expect(world.rows.get(ANN.id)).toHaveLength(48);
    const store = browserWith([organPipe(20), ADV, sortedCards(), [...organPipe(20)].reverse()]);
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    acct.set(ANN);
    await flush();
    button("Copy this browser's saved arrangements to my account").click();
    await flush();
    expect(status()).toBe('Copied to your account: 2 added, 2 left out (an account keeps at most 50). The copies in this browser stay.');
    expect(world.rows.get(ANN.id)).toHaveLength(50);
    expect(savedIn(store)).toHaveLength(4);
  });

  it('a failure part way says "That did not save. Try again." and reads the list again', async () => {
    const world = new World();
    world.failing.add('add');
    const acct = fakeAccount(world);
    start({ store: browserWith([organPipe(20)]), account: acct.hooks });
    acct.set(ANN);
    await flush();
    button("Copy this browser's saved arrangements to my account").click();
    await flush();
    expect(status()).toBe('That did not save. Try again.');
    expect(world.calls.filter((c) => c.endsWith('list'))).toHaveLength(2);
  });
});

describe('AC-33 download, delete all, and About', () => {
  it('"Download my data" gives a JSON file of the arrangements and the visit; "Working..." meanwhile; a failure says so', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    acct.set(ANN);
    await flush();
    const release = world.hold('exportData');
    button('Download my data').focus();
    button('Download my data').click();
    const working = button('Working...');
    expect(working.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(working);
    release();
    await flush();
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe('worst-case-workshop-my-data.json');
    const file = JSON.parse(downloads[0].text) as { arrangements: { cards: number[]; created_at: string }[]; visit: { first_seen: string; last_seen: string } };
    expect(file.arrangements.map((a) => a.cards)).toEqual([organPipe(20)]);
    expect(typeof file.arrangements[0].created_at).toBe('string');
    expect(Object.keys(file.visit).sort()).toEqual(['first_seen', 'last_seen']);
    expect(status()).toBe('Your data is downloaded.');
    world.failing.add('exportData');
    button('Download my data').click();
    await flush();
    expect(status()).toBe('Could not download your data. Try again.');
    expect(downloads).toHaveLength(1);
  });

  it('"Delete all my data", after a confirmation: the account\'s rows and visit, then this browser\'s saves; the cards, the best and Undo stay', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: reversedCards(), saved_at: NOW.toISOString() }]));
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    acct.set(ANN);
    await flush();
    expect(world.visits.has(ANN.id)).toBe(true);
    button('Shuffle').click();
    confirmAnswer = false;
    button('Delete all my data').click();
    await flush();
    expect(world.rows.get(ANN.id)).toHaveLength(1);
    confirmAnswer = true;
    button('Delete all my data').click();
    await flush();
    expect(world.rows.has(ANN.id)).toBe(false);
    expect(world.visits.has(ANN.id)).toBe(false);
    expect(savedIn(store)).toEqual([]);
    expect(status()).toBe('Your saved arrangements and your visit record are deleted, and so are the arrangements saved in this browser.');
    expect(rows()).toHaveLength(0);
    expect(text('#count')).toBe('82 comparisons');
    expect(text('.best-value')).toBe('Your best: 82');
    button('Undo').click();
    expect(values()).toEqual(sortedCards());
    // The memory fake finds no row of hers left (the database's own test is test/account-data.test.ts).
    expect(await world.data(ANN.id).exportData()).toEqual({ arrangements: [], visit: null });
  });

  it('if a delete fails: the sentence, nothing in this browser removed, the list read again; a second press finishes', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: reversedCards(), saved_at: NOW.toISOString() }]));
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    acct.set(ANN);
    await flush();
    world.failing.add('deleteAll');
    const lists = () => world.calls.filter((c) => c.endsWith('list')).length;
    const before = lists();
    button('Delete all my data').click();
    await flush();
    expect(status()).toBe('Could not delete your saved data. Nothing in this browser was removed. Try again.');
    expect(savedIn(store)).toEqual([reversedCards()]);
    expect(lists()).toBe(before + 1);
    world.failing.delete('deleteAll');
    button('Delete all my data').click();
    await flush();
    expect(savedIn(store)).toEqual([]);
    expect(world.rows.has(ANN.id)).toBe(false);
  });

  it('About\'s "What is stored" also shows each milestone 5 row of section 5, word for word', () => {
    start();
    goQuiet('#/about');
    const shown = [...main().querySelectorAll('.stored-row')].slice(2).map((r) => ({ name: r.querySelector('h4')!.textContent, sentences: [...r.querySelectorAll('li')].map((li) => li.textContent) }));
    expect(shown.map((r) => r.name)).toEqual(['Your email and name', 'When you used the app', 'Arrangements saved to your account', 'Arrangements saved in this browser']);
    expect(shown).toEqual(PRIVACY_M5);
    expect(shown[1].sentences).toEqual([
      'It is kept until you press "Delete all my data" or delete your account.',
      '"Delete all my data" or "Delete my account" removes it; if you keep using the app signed in, a new visit record starts.',
      'You and HintWise admins can see when you first and last used the app.',
      'It is in the download.',
      'Supabase stores it (US East).',
    ]);
    expect(shown[3].sentences[4]).toBe('They are not sent anywhere unless you copy them to your account.');
  });
});

describe('AC-34 the admin page', () => {
  const adminLink = () => document.querySelector<HTMLAnchorElement>('#admin-link')!;

  it('anyone but an admin sees "Not found", and the page asks for no list; the link shows for admins only', async () => {
    // No account at all.
    start();
    goQuiet('#/admin');
    expect(text('h2')).toBe('Not found');
    app!.destroy();
    const world = new World();
    world.admins.add(ADMIN_P.id);
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    goQuiet('#/admin');
    // Before the account says who it is: waiting.
    expect(text('[role="status"]')).toBe('Loading people...');
    acct.set(null);
    expect(text('h2')).toBe('Not found');
    acct.set(ANN);
    await flush();
    expect(text('h2')).toBe('Not found');
    expect(adminLink().hidden).toBe(true);
    expect(world.calls.filter((c) => c.endsWith('adminUsers'))).toEqual([]);
    acct.set(ADMIN_P);
    await flush();
    expect(adminLink().hidden).toBe(false);
    expect(adminLink().getAttribute('href')).toBe('#/admin');
    expect(text('h2')).toBe('People who signed in');
    acct.set(BOB);
    expect(adminLink().hidden).toBe(true);
    await flush();
    expect(text('h2')).toBe('Not found');
  });

  it('lists the people: email, name, first and last seen, number saved, highest count; newest first, no visit last; names as text', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    world.emails.set(ADMIN_P.id, ADMIN_P.email);
    world.emails.set(ANN.id, '<img src=x onerror="window.hacked=1">@example.com');
    world.names.set(ANN.id, '<b>Ann</b>');
    await world.data(ANN.id).touchVisit();
    await world.data(ANN.id).add(organPipe(20));
    await world.data(ANN.id).add(reversedCards());
    await world.data(BOB.id).add(ADV); // arrangements, no visit
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    goQuiet('#/admin');
    const release = world.hold('adminUsers');
    acct.set(ADMIN_P);
    await flush();
    expect(text('#admin-status')).toBe('Loading people...');
    release();
    await flush();
    expect([...main().querySelectorAll('thead th')].map((t) => t.textContent)).toEqual(['Email', 'Name', 'First seen', 'Last seen', 'Saved', 'Highest count']);
    const body = [...main().querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    const admin = world.visits.get(ADMIN_P.id)!;
    const ann = world.visits.get(ANN.id)!;
    expect(body).toEqual([
      [ADMIN_P.email, '', dateTimeText(admin.first_seen), dateTimeText(admin.last_seen), '0', ''],
      ['<img src=x onerror="window.hacked=1">@example.com', '<b>Ann</b>', dateTimeText(ann.first_seen), dateTimeText(ann.last_seen), '2', String(countComparisons(organPipe(20)))],
      ['00bb@example.com', '', '', '', '1', '118'],
    ]);
    expect(main().querySelector('img, b')).toBeNull();
    // Wider than a phone, the table scrolls in a named region the keyboard reaches.
    const region = main().querySelector('.admin-list')!;
    expect([region.getAttribute('role'), region.getAttribute('aria-label'), region.getAttribute('tabindex')]).toEqual(['region', 'People who signed in, newest first', '0']);
  });

  it('an admin\'s late "yes" after a change of person shows no link and no list', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    goQuiet('#/admin');
    const release = world.hold('isAdmin');
    acct.set(ADMIN_P);
    acct.set(BOB);
    await flush();
    release();
    await flush();
    expect(adminLink().hidden).toBe(true);
    expect(text('h2')).toBe('Not found');
    expect(world.calls.filter((c) => c.endsWith('adminUsers'))).toEqual([]);
  });

  it('when is_admin() cannot be reached, the page says "Could not load the list." with "Try again", shows no link and asks for no list (AC-35, D-57)', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    world.failing.add('isAdmin');
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    goQuiet('#/admin');
    acct.set(ADMIN_P);
    await flush();
    expect(text('h2')).toBe('People who signed in');
    expect(text('#admin-status')).toBe('Could not load the list.');
    expect(adminLink().hidden).toBe(true);
    expect(world.calls.filter((c) => c.endsWith('adminUsers'))).toEqual([]);
    // "Try again" asks again; the focus goes to the heading, not to the top of the page.
    world.failing.delete('isAdmin');
    const retry = button('Try again');
    retry.focus();
    retry.click();
    expect(text('#admin-status')).toBe('Loading people...');
    expect(document.activeElement).toBe(main().querySelector('h2'));
    await flush();
    expect(main().querySelector('.admin-table')).not.toBeNull();
    expect(adminLink().hidden).toBe(false);
    // The same for a person who is not an admin: after "Try again" they get "Not found".
    world.failing.add('isAdmin');
    acct.set(BOB);
    await flush();
    expect(text('#admin-status')).toBe('Could not load the list.');
    world.failing.delete('isAdmin');
    button('Try again').click();
    await flush();
    expect(text('h2')).toBe('Not found');
  });

  it('R5.2-1: opened directly while the account is still loading, the admin page waits ("Loading people..."), never "Not found"; a module that fails says it could not load', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    goQuiet('#/admin');
    start({ accountPending: true });
    expect(text('h2')).toBe('People who signed in');
    expect(text('[role="status"]')).toBe('Loading people...');
    const acct = fakeAccount(world);
    app!.connect(acct.hooks);
    expect(text('h2')).toBe('People who signed in');
    acct.set(ADMIN_P);
    await flush();
    expect(main().querySelector('.admin-table')).not.toBeNull();
    app!.destroy();
    // The nearest case: no account coming (a build without the Supabase values) is "Not found" at once.
    goQuiet('#/admin');
    start();
    expect(text('h2')).toBe('Not found');
    app!.destroy();
    // The module could not be loaded: the list's error, and "Try again" loads the page again.
    const reload = vi.fn();
    goQuiet('#/admin');
    start({ accountPending: true, reload });
    app!.accountFailed();
    expect(text('#admin-status')).toBe('Could not load the list.');
    button('Try again').click();
    expect(reload).toHaveBeenCalledTimes(1);
    // A failure reported after the account connected changes nothing (R6.1-4 (b)): neither while the person is not
    // known yet, nor once the admin's list is shown.
    goQuiet('#/admin');
    start({ accountPending: true });
    const later = fakeAccount(world);
    app!.connect(later.hooks);
    app!.accountFailed();
    expect(text('[role="status"]')).toBe('Loading people...');
    later.set(ADMIN_P);
    await flush();
    expect(main().querySelector('.admin-table')).not.toBeNull();
    app!.accountFailed();
    expect(main().querySelector('.admin-table')).not.toBeNull();
    expect(text('#admin-status')).not.toBe('Could not load the list.');
  });

  it('"Nobody has signed in yet." when the list is empty; "Could not load the list." with "Try again"', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    world.failing.add('touchVisit');
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    goQuiet('#/admin');
    acct.set(ADMIN_P);
    await flush();
    expect(text('#admin-status')).toBe('Nobody has signed in yet.');
    world.failing.add('adminUsers');
    goQuiet('#/');
    goQuiet('#/admin');
    await flush();
    expect(text('#admin-status')).toBe('Could not load the list.');
    world.failing.delete('adminUsers');
    button('Try again').click();
    await flush();
    expect(text('#admin-status')).toBe('Nobody has signed in yet.');
  });

  it('with a fake data API over 0001: a person signing in then appears in the list, written by the page\'s touch_visit()', async () => {
    const rest = await PgRest.start();
    const dataFor = (id: string) =>
      new SupabaseAccountData(createClient('https://auth.hintwise.org', 'anon-key', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(id) }) as never, id);
    await rest.addUser(ADMIN_P.id, ADMIN_P.email);
    await rest.db.query('insert into platform.admins (user_id) values ($1)', [ADMIN_P.id]);
    // The person's page: they sign in, and the page touches the visit.
    const visitor: AccountHooks = { onPerson: (cb) => cb({ id: BOB.id, email: BOB.email }), dataFor, mountSignIn: () => undefined };
    start({ account: visitor });
    await vi.waitFor(async () => expect((await rest.db.query('select 1 from app_worst_case_workshop.visits where user_id = $1', [BOB.id])).rows).toHaveLength(1));
    app!.destroy();
    // The admin's page lists them.
    const adminHooks: AccountHooks = { onPerson: (cb) => cb({ id: ADMIN_P.id, email: ADMIN_P.email }), dataFor, mountSignIn: () => undefined };
    history.replaceState(null, '', '#/admin');
    start({ account: adminHooks });
    await vi.waitFor(() => expect(main().querySelectorAll('tbody tr').length).toBeGreaterThan(0));
    const emails = [...main().querySelectorAll('tbody tr')].map((tr) => tr.children[0].textContent);
    expect(emails).toContain(`${BOB.id.slice(-4)}@example.com`);
    await rest.db.close();
  }, 30_000);
});

describe('the workshop keeps its own state across all of this', () => {
  it('Save is between Undo and Copy link; the best stays the device\'s', () => {
    const store = new MemoryStore();
    store.setItem(KEYS.best, JSON.stringify(ADV));
    start({ store });
    expect([...main().querySelectorAll('.actions button')].map((b) => b.textContent).slice(0, 6)).toEqual(['Sorted', 'Reversed', 'Shuffle', 'Undo', 'Save', 'Copy link']);
    button('Save').click();
    expect(text('.best-value')).toBe('Your best: 118');
  });
});

describe('R5.1-2 and R5.1-3: what the account\'s actions say, and nothing of A\'s after a change of person', () => {
  const browserWith = (list: number[][]) => {
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify(list.map((cards, k) => ({ cards, saved_at: new Date(Date.UTC(2026, 11, 20 + k)).toISOString() }))));
    return store;
  };
  const ready = async (world: World, store = new MemoryStore()) => {
    const acct = fakeAccount(world);
    start({ store, account: acct.hooks });
    acct.set(ANN);
    await flush();
    return acct;
  };

  it('R5.1-2: when this browser\'s list cannot be emptied, "Delete all my data" says so; a second press finishes', async () => {
    const world = new World();
    await world.data(ANN.id).add(organPipe(20));
    const store = browserWith([reversedCards()]);
    let refuse = true;
    const write = store.setItem.bind(store);
    store.setItem = (k: string, v: string) => {
      if (refuse && k === SAVED_KEY) throw new Error('QuotaExceededError');
      write(k, v);
    };
    await ready(world, store);
    button('Delete all my data').click();
    await flush();
    expect(world.rows.has(ANN.id)).toBe(false);
    expect(savedIn(store)).toEqual([reversedCards()]);
    expect(status()).toBe('Your saved arrangements and your visit record are deleted. The arrangements saved in this browser could not be removed. Try again.');
    refuse = false;
    button('Delete all my data').click();
    await flush();
    expect(savedIn(store)).toEqual([]);
    expect(status()).toBe('Your saved arrangements and your visit record are deleted, and so are the arrangements saved in this browser.');
  });

  it('R5.1-2 (m6): with nothing saved in this browser, a store that refuses writes is no reason to say a save "could not be removed"', async () => {
    const full = 'Your saved arrangements and your visit record are deleted, and so are the arrangements saved in this browser.';
    // The case named: nothing saved and every write refused, pressed twice; then a store whose value cannot be read
    // (not JSON) and refuses writes; then one that refuses reads and writes.
    const refusing = (value: string | null, reads = true) => {
      const store = new MemoryStore();
      if (value !== null) store.map.set(SAVED_KEY, value);
      store.setItem = () => {
        throw new Error('QuotaExceededError');
      };
      if (!reads)
        store.getItem = () => {
          throw new Error('SecurityError');
        };
      return store;
    };
    for (const store of [refusing(null), refusing('[]'), refusing('not json'), refusing(null, false)]) {
      const world = new World();
      await world.data(ANN.id).add(organPipe(20));
      await ready(world, store);
      for (let press = 0; press < 2; press++) {
        button('Delete all my data').click();
        await flush();
        expect(world.rows.has(ANN.id)).toBe(false);
        await vi.waitFor(() => expect(status()).toBe(full));
      }
      app?.destroy();
      app = null;
    }
    // The nearest case: a refusing store that does hold a save still says it could not be removed (above, R5.1-2).
    const kept = refusing(JSON.stringify([{ cards: reversedCards(), saved_at: NOW.toISOString() }]));
    const world = new World();
    await ready(world, kept);
    button('Delete all my data').click();
    await flush();
    expect(status()).toBe('Your saved arrangements and your visit record are deleted. The arrangements saved in this browser could not be removed. Try again.');
  });

  it('R5.1-3 (m6): A\'s list that fails after A → B leaves B\'s list on the page, not an error', async () => {
    const world = new World();
    await world.data(BOB.id).add(reversedCards());
    const acct = fakeAccount(world);
    const release = world.hold('list');
    start({ account: acct.hooks });
    acct.set(ANN);
    await flush();
    acct.set(BOB);
    await flush();
    expect(rowCards()).toEqual([reversedCards()]);
    world.failing.add('list');
    release();
    await flush();
    expect(rowCards()).toEqual([reversedCards()]);
    expect(main().querySelector('.saved-error')).toBeNull();
    // The nearest case: B's own failed load does show the error.
    acct.set(null);
    acct.set(BOB);
    await flush();
    expect(main().querySelector('.saved-error')!.textContent).toContain('Could not load your saved arrangements. Try again.');
  });

  it('R5.1-3 (m6): A\'s Save that fails after A → B says nothing to B', async () => {
    const world = new World();
    const acct = await ready(world);
    const release = world.hold('add');
    button('Save').click();
    await flush();
    acct.set(BOB);
    await flush();
    world.failing.add('add');
    release();
    await flush();
    expect(status()).toBe('');
    // The nearest case: B's own failed Save says so.
    button('Save').click();
    await flush();
    expect(status()).toBe('That did not save. Try again.');
  });

  it('R5.1-3 (m6): A\'s is_admin() that fails after B, an admin, got a yes leaves B on the list', async () => {
    const world = new World();
    world.admins.add(ADMIN_P.id);
    await world.data(ANN.id).touchVisit();
    const acct = fakeAccount(world);
    const release = world.hold('isAdmin');
    start({ account: acct.hooks });
    goQuiet('#/admin');
    acct.set(ANN);
    await flush();
    acct.set(ADMIN_P);
    await flush();
    expect(main().querySelector('h2')!.textContent).toBe('People who signed in');
    world.failing.add('isAdmin');
    release();
    await flush();
    expect(main().querySelector('h2')!.textContent).toBe('People who signed in');
    expect(main().querySelector('.admin-table')).not.toBeNull();
    expect((document.getElementById('admin-link') as HTMLAnchorElement).hidden).toBe(false);
  });

  it('R5.1-3 (m6): a copy whose add A\'s account answers "already saved" after A → nobody → B sends nothing more', async () => {
    const world = new World();
    const store = browserWith([organPipe(20), reversedCards(), ADV]);
    const acct = await ready(world, store);
    // The account gains the oldest browser save after the list was read, so the copy's first add is a repeat.
    await world.data(ANN.id).add(ADV);
    const before = world.calls.length;
    const release = world.hold('add');
    button("Copy this browser's saved arrangements to my account").click();
    await flush();
    acct.set(null);
    acct.set(BOB);
    await flush();
    release();
    await flush();
    expect(world.calls.slice(before).filter((c) => c.endsWith(' add'))).toEqual([`${ANN.id} add`]);
    expect(world.rows.get(BOB.id) ?? []).toEqual([]);
    expect(world.rows.get(ANN.id)!.map((r) => r.cards)).toEqual([ADV]);
    expect(status()).toBe('');
  });

  it('copy: an answer that comes back after A → B ends the copy; nothing more is sent for A and B sees no message', async () => {
    for (const fail of [false, true]) {
      const world = new World();
      if (fail) world.failing.add('add');
      const store = browserWith([organPipe(20), reversedCards(), ADV]);
      const acct = await ready(world, store);
      const release = world.hold('add');
      button("Copy this browser's saved arrangements to my account").click();
      await flush();
      acct.set(null);
      acct.set(BOB);
      await flush();
      release();
      await flush();
      expect(world.calls.filter((c) => c.endsWith(' add'))).toEqual([`${ANN.id} add`]);
      expect(status()).toBe('');
      expect(world.rows.get(BOB.id) ?? []).toEqual([]);
      expect(savedIn(store)).toHaveLength(3);
      app?.destroy();
      app = null;
    }
  });

  it('download: A\'s file (or A\'s failure), ready after A → B, is not handed over or said in B\'s session', async () => {
    for (const fail of [false, true]) {
      const world = new World();
      if (fail) world.failing.add('exportData');
      await world.data(ANN.id).add(organPipe(20));
      const acct = await ready(world);
      const release = world.hold('exportData');
      button('Download my data').click();
      await flush();
      acct.set(BOB);
      await flush();
      release();
      await flush();
      expect(downloads).toEqual([]);
      expect(status()).toBe('');
      expect(button('Download my data').getAttribute('aria-disabled')).not.toBe('true');
      app?.destroy();
      app = null;
    }
  });

  it('delete all: A\'s late success after A → B empties nothing in this browser and says nothing to B', async () => {
    for (const fail of [false, true]) {
      const world = new World();
      if (fail) world.failing.add('deleteAll');
      await world.data(ANN.id).add(organPipe(20));
      const store = browserWith([reversedCards()]);
      const acct = await ready(world, store);
      const release = world.hold('deleteAll');
      button('Delete all my data').click();
      await flush();
      acct.set(BOB);
      await flush();
      const lists = world.calls.filter((c) => c === `${BOB.id} list`).length;
      release();
      await flush();
      expect(savedIn(store)).toEqual([reversedCards()]);
      expect(status()).toBe('');
      expect(world.calls.filter((c) => c === `${BOB.id} list`)).toHaveLength(lists);
      app?.destroy();
      app = null;
    }
  });

  it('row delete: A\'s late answer (done or failed) after A → B says nothing to B and leaves B\'s list', async () => {
    for (const fail of [false, true]) {
      const world = new World();
      if (fail) world.failing.add('remove');
      await world.data(ANN.id).add(organPipe(20));
      await world.data(BOB.id).add(reversedCards());
      const acct = await ready(world);
      const release = world.hold('remove');
      rowButton(0, 'Delete').click();
      await flush();
      acct.set(BOB);
      await flush();
      release();
      await flush();
      expect(status()).toBe('');
      expect(rowCards()).toEqual([reversedCards()]);
      app?.destroy();
      app = null;
    }
  });

  it('the admin list: an answer that comes after the page left the list fills nothing, not even the list\'s old nodes', async () => {
    for (const fail of [false, true]) {
      const world = new World();
      world.admins.add(ADMIN_P.id);
      await world.data(ANN.id).touchVisit();
      if (fail) world.failing.add('adminUsers');
      const acct = fakeAccount(world);
      start({ account: acct.hooks });
      goQuiet('#/admin');
      acct.set(ADMIN_P);
      await flush();
      const release = world.hold('adminUsers');
      // "Try again" or a fresh load: either way the list is asked for again and held.
      if (fail) button('Try again').click();
      else {
        goQuiet('#/');
        goQuiet('#/admin');
      }
      const box = main().querySelector('.admin-list')!;
      const said = main().querySelector('#admin-status')!;
      expect(said.textContent).toBe('Loading people...');
      acct.set(BOB);
      await flush();
      expect(main().querySelector('h2')!.textContent).toBe('Not found');
      release();
      await flush();
      expect(box.childElementCount).toBe(0);
      expect(said.textContent).toBe('Loading people...');
      app?.destroy();
      app = null;
    }
  });
});

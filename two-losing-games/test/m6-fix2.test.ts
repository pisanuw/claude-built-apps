// @vitest-environment jsdom
/**
 * Milestone 6's review round 2 (review-m6-r2.md): a change of person on a pattern address keeps the entry's list of
 * loads that heard sign-in's answer (R6.2-2, D-79), a second load's id joins an entry that already has a list
 * (R6.2-3, the Reviewer's probe S3 and mutant N14), and a hidden screen cleared at a sign-out drops an answer still on
 * its way when the same person signs in again (mutants N2 and N3). Each with its named case, the nearest case and
 * another form. History is modelled as the earlier rounds' tests do: a reload mounts the page again on the entry, and
 * Back writes the earlier entry's state and routes to it (Chromium keeps a reloaded tab's earlier hash entries in the
 * same document, so Back after a reload is a route, not a new load).
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIST_KEY } from '../src/lib/device-list';
import { mountApp, type App, type AppOptions } from '../src/ui/app';
import { ANN, BOB, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
const body = () => html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
let app: App;
let acc: ReturnType<typeof fakeAccount>;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const later = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const entry = () => ({ ...(history.state as Record<string, unknown>) });

let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);

const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = body();
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), account: acc.link, ...opts });
  return app;
};
/** A load of the page on the entry now shown, with a stored session and sign-in not yet answered. */
const reload = async (opts: AppOptions = { mayBeSignedIn: true }) => {
  mount({ account: undefined, signIn: true, ...opts });
  await app.route(window.location.hash, { first: true });
};
/** Back to an entry whose state was kept: the entry's state and address come back, then the page routes there. */
const back = async (state: Record<string, unknown>, hash: string) => {
  history.replaceState(state, '', hash);
  await app.route(hash);
};

/** The files the page saves: the Blobs behind its download links (the link's click itself does nothing here). */
const files = () => {
  const created: Blob[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:x'));
  URL.revokeObjectURL = vi.fn();
  return created;
};

beforeEach(() => {
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, o?: AddEventListenerOptions) => {
    if (type === 'storage') listeners.push(fn);
    addListener(type, fn, o);
  }) as never);
  window.scrollTo = () => undefined;
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  acc = fakeAccount();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
});

describe("R6.2-2 a change of person on a pattern address keeps the entry's answered list", () => {
  /** Ann's session is stored; she opens #/p/AAB before sign-in answers (held), moves on to #/p/ABB, and it answers Ann. */
  async function annHoldsAabThenAbb() {
    acc.startAs(ANN);
    history.replaceState(null, '', '#/p/AAB');
    await reload();
    const aab = entry();
    expect(aab.held).toBeDefined();
    await back({}, '#/p/ABB');
    app.connect(acc.link);
    await settle();
    await later();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    return aab;
  }

  it('the named case, probe S4: Ann removes AAB and signs out on #/p/ABB; Bob signs in with Google and comes back; Back to AAB before the answer saves nothing to Bob', async () => {
    const aab = await annHoldsAabThenAbb();
    byName('Remove AAB').click();
    await settle();
    await later();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    acc.signIn(null);
    await settle();
    await later();
    // The address and the run are gone (AC-30), the list stays.
    expect(window.location.hash).toBe('');
    const signedOut = entry();
    expect(signedOut.ran).toBeUndefined();
    expect(signedOut.held).toBeUndefined();
    expect(Array.isArray(signedOut.answered)).toBe(true);
    // Google's round trip leaves the page; the entry comes back as a new load whose sign-in is pending.
    acc.startAs(BOB);
    await reload();
    await back(aab, '#/p/AAB');
    app.connect(acc.link);
    await settle();
    await later();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.goal-status').textContent).toBe('');
  });

  it('another form, probe S1: Bob replaces Ann directly (another tab) while the address is #/p/ABB; reload; Back to AAB saves nothing', async () => {
    const aab = await annHoldsAabThenAbb();
    acc.signIn(BOB);
    await settle();
    await later();
    expect(window.location.hash).toBe('');
    expect(Array.isArray(entry().answered)).toBe(true);
    await reload();
    await back(aab, '#/p/AAB');
    app.connect(acc.link);
    await settle();
    await later();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.result-not-listed')).not.toBeNull();
  });

  it('the nearest case, probe S1n: a sign-out and then Bob signing in, in this tab: nothing saved to Bob either, as before', async () => {
    const aab = await annHoldsAabThenAbb();
    acc.signIn(null);
    await settle();
    acc.signIn(BOB);
    await settle();
    await later();
    await reload();
    await back(aab, '#/p/AAB');
    app.connect(acc.link);
    await settle();
    await later();
    expect(acc.saved(BOB)).toEqual([]);
  });

  it('another form: a sign-out on a pattern address before any load has answered leaves the entry empty, and a reload there runs nothing', async () => {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB', { first: true });
    // Sign-in answers nobody first, then Ann signs in and out in this tab: the entry keeps only the list.
    app.connect(acc.link);
    await settle();
    acc.signIn(ANN);
    await settle();
    await back(entry(), '#/p/ABB');
    acc.signIn(null);
    await settle();
    await later();
    expect(Object.keys(entry())).toEqual(['answered']);
    await reload({});
    expect($('.result').textContent).toBe('');
  });
});

describe("R6.2-3 a second load's id joins an entry that already has a list (probe S3, mutant N14)", () => {
  it("the named case, probe S3: L1 answers; a reload L2 holds AABB, moves on, answers nobody; AABB removed; Bob signs in; a reload and Back before its answer save nothing", async () => {
    // L1: answers nobody on the home entry, which then carries [L1].
    mount({ account: undefined, signIn: true });
    await app.route('', { first: true });
    app.connect(acc.link);
    await settle();
    expect((entry().answered as string[]).length).toBe(1);
    // L2: a reload on that entry; it holds AABB before its own answer and moves on to About.
    await reload({});
    await back({}, '#/p/AABB');
    const aabb = entry();
    expect(aabb.held).toBeDefined();
    await back({}, '#/about');
    app.connect(acc.link);
    await settle();
    await later();
    // About already carried [L1]; L2's answer adds L2 to it.
    expect((entry().answered as string[]).length).toBe(2);
    expect(entry().answered).toContain(aabb.held);
    localStorage.setItem(LIST_KEY, '[]');
    acc.signIn(BOB);
    await settle();
    await later();
    // L3: a reload on About, signed in and not yet answered; Back to the AABB entry.
    await reload();
    await back(aabb, '#/p/AABB');
    app.connect(acc.link);
    await settle();
    await later();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.goal-status').textContent).toBe('');
  });

  it('the nearest case: an entry whose list is already the same is left as it is (the same object, nothing written)', async () => {
    mount({ account: undefined, signIn: true });
    await app.route('', { first: true });
    app.connect(acc.link);
    await settle();
    const before = history.state as unknown;
    const write = vi.spyOn(history, 'replaceState');
    await app.route('');
    expect(write).not.toHaveBeenCalled();
    expect(history.state).toBe(before);
  });

  it("another form: a third load adds its id too, and the list keeps the newest 20 ids at most", async () => {
    history.replaceState({ answered: Array.from({ length: 20 }, (_, i) => `old${i}`) }, '', '/');
    mount({ account: undefined, signIn: true });
    await app.route('', { first: true });
    app.connect(acc.link);
    await settle();
    const list = entry().answered as string[];
    expect(list.length).toBe(20);
    expect(list).not.toContain('old0');
    expect(list.slice(0, 19)).toEqual(Array.from({ length: 19 }, (_, i) => `old${i + 1}`));
  });
});

describe('R6.1-4, mutants N2 and N3: a screen cleared at a sign-out drops an answer on its way when the same person signs in again', () => {
  it('the named case: Admin. Ann (an admin) opens it with the list held, goes home, signs out and in again; the late list stays out of the hidden screen', async () => {
    acc.admins.add(ANN.id);
    acc.db.set(BOB.id, { patterns: new Map([['B', 'x']]), visit: { first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-01T00:00:00Z' } });
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('adminUsers');
    await app.route('#/admin');
    await settle();
    await app.route('#/');
    acc.signIn(null);
    await settle();
    acc.signIn(ANN);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect($('.admin-table')).toBeNull();
    expect($('.admin-line').textContent).toBe('');
  });

  it("another form: My data. Ann presses Download with the read held, goes home, signs out and in again; the late answer saves no file", async () => {
    const created = files();
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    acc.holding.add('myData');
    byName('Download my data').click();
    await settle();
    await app.route('#/');
    acc.signIn(null);
    await settle();
    acc.signIn(ANN);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect(created).toEqual([]);
    expect($('.data').textContent).not.toContain('Saved');
  });

  it('the nearest case: the same Download with nobody signing out saves the file once the read answers', async () => {
    const created = files();
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    acc.holding.add('myData');
    byName('Download my data').click();
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect(created.length).toBe(1);
    expect($('.data').textContent).toContain('Saved two-losing-games-my-data.json.');
  });
});

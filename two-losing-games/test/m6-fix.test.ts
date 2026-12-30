// @vitest-environment jsdom
/**
 * Milestone 6's review round 1 (review-m6-r1.md) and Manager's REJECT (acceptance/m6.md): the address's first run
 * before the first paint (R6.1-1), hidden My data and Admin screens emptied at a change of person (R6.1-4), and Back
 * on a reloaded page whose sign-in is still pending (R6.1-5). The sizes (R6.1-2, R6.1-6) and the layout shift on a slow
 * processor are measured in e2e/m6-live.spec.ts. Each with its named case, the nearest case and another form.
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
const stored = () => JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as string[] | null;

let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);
/** A paint that never comes: only a run that needs no paint shows its result. */
const neverPaints = () => new Promise<void>(() => undefined);

const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = body();
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), account: acc.link, ...opts });
  return app;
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

describe("R6.1-1 the address's first run is drawn before the first paint", () => {
  it('the named case: #/p/ABB opened: the result and the chart are there without waiting for a paint, so nothing drawn moves', async () => {
    history.replaceState(null, '', '#/p/ABB');
    mount({ account: undefined, yieldToPaint: neverPaints });
    void app.route('#/p/ABB', { first: true });
    expect($('.result-pattern').textContent).toBe('ABB');
    expect($('.result .verdict').textContent).toBe('Climbs');
    expect($('.chart').hidden).toBe(false);
    expect($('.running')).toBeNull();
  });

  it('another form: a lower-case link with a seed (#/p/aab/7), and a bad link (its message at once, nothing run)', async () => {
    history.replaceState(null, '', '#/p/aab/7');
    mount({ account: undefined, yieldToPaint: neverPaints });
    void app.route('#/p/aab/7', { first: true });
    expect($('.result-pattern').textContent).toBe('AAB');
    expect(location.hash).toBe('#/p/AAB/7');
    history.replaceState(null, '', '#/p/ABC');
    mount({ account: undefined, yieldToPaint: neverPaints });
    void app.route('#/p/ABC', { first: true });
    expect($('.link-message').textContent).toBe("That link's pattern is not valid.");
    expect($('.result').textContent).toBe('');
  });

  it('the nearest case: a run by a button, and a later address (Back, a link), still paint "Running..." first', async () => {
    mount({ account: undefined, yieldToPaint: neverPaints });
    void app.route('#/', { first: true });
    byName('Play game A').click();
    expect($('.running')?.textContent).toBe('Running...');
    void app.route('#/p/ABB');
    expect($('.running')?.textContent).toBe('Running...');
  });
});

describe('R6.1-4 a change of person empties the hidden My data and Admin screens', () => {
  async function annTheAdminLooks() {
    acc.admins.add(ANN.id);
    acc.db.set(BOB.id, { patterns: new Map([['B', 'x']]), visit: { first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-01T00:00:00Z' } });
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/admin');
    await settle();
    expect($('.admin-table').textContent).toContain('bob@example.com');
    await app.route('#/data');
    await settle();
    expect($('.data').textContent).toContain('Signed in as ann@example.com');
    await app.route('#/');
  }

  it('the named case, Q1: Ann (an admin) looks at both, goes back to the game and signs out; Bob signs in: neither screen holds anything of hers', async () => {
    await annTheAdminLooks();
    acc.signIn(null);
    await settle();
    acc.signIn(BOB);
    await settle();
    expect($('.admin').textContent).not.toContain('bob@example.com');
    expect($('.admin-table')).toBeNull();
    expect($('.data').textContent).not.toContain('ann@example.com');
    // Opened again, each is drawn for Bob.
    await app.route('#/data');
    await settle();
    expect($('.data').textContent).toContain('Signed in as bob@example.com');
  });

  it('another form: Ann signs out and nobody signs in: the hidden screens are empty too; an admin answer still on its way is dropped', async () => {
    acc.admins.add(ANN.id);
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('adminUsers');
    await app.route('#/admin');
    await settle();
    await app.route('#/');
    acc.signIn(null);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.admin-table')).toBeNull();
    expect($('.admin-line').textContent).toBe('');
  });

  it('the nearest case: a screen that is shown is drawn again for the next person, as before', async () => {
    await annTheAdminLooks();
    await app.route('#/data');
    await settle();
    acc.signIn(BOB);
    await settle();
    expect($('.data').textContent).toContain('Signed in as bob@example.com');
  });
});

describe("R6.1-5 Back on a reloaded page whose sign-in is still pending", () => {
  /** Ann opens #/p/AAB, goes home before sign-in answers; it answers nobody; she removes AAB; Bob signs in. */
  async function annThenBob() {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB', { first: true });
    const aab = { ...(history.state as Record<string, unknown>) };
    history.replaceState(null, '', '#/');
    await app.route('#/');
    app.connect(acc.link);
    await settle();
    byName('Remove AAB').click();
    expect(stored()).toBeNull();
    acc.signIn(BOB);
    await settle();
    return { aab, home: { ...(history.state as Record<string, unknown>) } };
  }

  it('the named case, Q2: Bob reloads, then goes Back to the AAB entry before the new load\'s sign-in answers: nothing is saved to Bob', async () => {
    const { aab, home } = await annThenBob();
    // The reload: a new load on the home entry, its state kept; sign-in not answered yet.
    history.replaceState(home, '', '/');
    mount({ account: undefined, signIn: true, mayBeSignedIn: true });
    await app.route('', { first: true });
    history.replaceState(aab, '', '#/p/AAB');
    await app.route('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.goal-status').textContent).toBe('');
    expect($('.result-not-listed')).toBeTruthy();
  });

  it('another form: Bob moves on to a newer entry (About) after the answer and reloads there; Back to the AAB entry still saves nothing', async () => {
    const { aab } = await annThenBob();
    // A new entry, made after the answer: the load stamps it when it shows it.
    history.replaceState(null, '', '#/about');
    await app.route('#/about');
    const about = { ...(history.state as Record<string, unknown>) };
    expect(Array.isArray(about.answered)).toBe(true);
    history.replaceState(about, '', '#/about');
    mount({ account: undefined, signIn: true, mayBeSignedIn: true });
    await app.route('#/about', { first: true });
    history.replaceState(aab, '', '#/p/AAB');
    await app.route('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
  });

  it("the nearest case (R4.F1-2): the held entry itself reloaded before its own load's answer still counts as a fresh link", async () => {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB', { first: true });
    const aab = { ...(history.state as Record<string, unknown>) };
    mount({ account: undefined, signIn: true });
    history.replaceState(aab, '', '#/p/AAB');
    await app.route('#/p/AAB', { first: true });
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
  });

  it('another form: the answered list travels on: a second reload, then Back, still saves nothing, and signed out the Remove sticks', async () => {
    const { aab, home } = await annThenBob();
    history.replaceState(home, '', '/');
    mount({ signIn: true });
    await app.route('', { first: true });
    await settle();
    const after = { ...(history.state as Record<string, unknown>) };
    expect(Array.isArray(after.answered)).toBe(true);
    acc.signIn(null);
    await settle();
    history.replaceState(after, '', '/');
    mount({ account: undefined, signIn: true });
    await app.route('', { first: true });
    history.replaceState(aab, '', '#/p/AAB');
    await app.route('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(stored()).toBeNull();
    expect(acc.saved(BOB)).toEqual([]);
  });
});

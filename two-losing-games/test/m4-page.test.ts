// @vitest-environment jsdom
/**
 * Milestone 4 on the page, in jsdom, with a fake account link (test/m4-account.ts): the visit record (AC-28, S2-1),
 * the device's patterns joining the account and the list following it (AC-29, S2-4), a sign-out and a change of
 * person (AC-30), failures (AC-31), My data (AC-33), the admin's list (AC-34, AC-35) and About's M4 rows (AC-52).
 * The real sign-in panel, Google's round trip and the stand-in database are in e2e/m4.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exactForPattern } from '../src/core/drift';
import { FULL_MESSAGE } from '../src/core/list';
import { allStrategyForms } from '../src/core/strategy';
import { deleteAccountControl, SIGN_IN_CHANGED, type AccountClient } from '../src/lib/account';
import { LIST_KEY } from '../src/lib/device-list';
import { LAST_KEY } from '../src/lib/last-run';
import { SERVICES_2, SIGN_IN_SENTENCE, SIGNED_OUT_PATTERNS_AT_SIGN_IN } from '../src/ui/about';
import { DATA_FILE, DELETE_DATA_LINE } from '../src/ui/account-screens';
import { didNotFit, mountApp, type App, type AppOptions } from '../src/ui/app';
import { ANN, BOB, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
let app: App;
let acc: ReturnType<typeof fakeAccount>;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const entries = () => $$('.tried-list li').map((li) => li.dataset.form);
const stored = () => JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as string[] | null;
const note = () => $('.account-note').textContent;
/** The question of AC-55, and its two answers (milestone 5: the browser's patterns join an account only on a yes). */
const question = () => $('.browser-question').textContent;
const addThem = () => byName('Add them').click();

/** The storage listeners of the pages this file mounts, taken off after each test (as in test/m3-page.test.ts). */
let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);

const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
});

describe('AC-28 and S2-1 the visit record', () => {
  it('a load with a session calls touch_visit once; the same person again (the tab shown) does not call it again', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    expect(acc.calls.filter((c) => c.startsWith('touchVisit'))).toEqual([`touchVisit ${ANN.id}`]);
    acc.again();
    acc.again();
    await settle();
    expect(acc.calls.filter((c) => c.startsWith('touchVisit'))).toHaveLength(1);
  });

  it('a sign-in on the page (the emailed code) calls it too, once per person per page; another person gets their own', async () => {
    mount();
    await settle();
    expect(acc.calls).toEqual([]);
    acc.signIn(ANN);
    await settle();
    acc.signIn(null);
    acc.signIn(ANN);
    await settle();
    acc.signIn(BOB);
    await settle();
    expect(acc.calls.filter((c) => c.startsWith('touchVisit'))).toEqual([`touchVisit ${ANN.id}`, `touchVisit ${BOB.id}`]);
  });

  it('a failing touch_visit is silent: nothing is said and the game and the list work', async () => {
    acc.failing.add('touchVisit');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(note()).toBe('');
    await app.run('ABB');
    await settle();
    expect(entries()).toEqual(['ABB']);
  });

  it('a signed-out visit calls nothing: runs, Remove, the list, My data, the admin page and About', async () => {
    mount();
    await settle();
    await app.run('A');
    await app.run('ABB');
    byName('Remove A').click();
    await app.route('#/data');
    await app.route('#/admin');
    await app.route('#/about');
    await app.route('#/');
    await settle();
    expect(acc.calls).toEqual([]);
    expect(stored()).toEqual(['ABB']);
  });
});

describe('AC-29 the list follows the account', () => {
  it("on the yes after sign-in the device's patterns join the account (repeats ignored), leave localStorage, and the list and goals show the account's", async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB","A"]');
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z'], ['B', '2026-12-01T00:00:01Z']]), visit: null });
    mount();
    expect(entries().sort()).toEqual(['A', 'AAB', 'ABB']);
    acc.signIn(ANN);
    await settle();
    expect(entries().sort()).toEqual(['ABB', 'B']);
    addThem();
    await settle();
    expect(acc.saved(ANN)).toEqual(['A', 'AAB', 'ABB', 'B']);
    expect(localStorage.getItem(LIST_KEY)).toBeNull();
    expect(entries().sort()).toEqual(['A', 'AAB', 'ABB', 'B']);
    // G1 (a pattern of A and B that climbs) is solved by the account's list.
    expect($('.goal-count').textContent).toMatch(/^[1-6] of 6/);
    expect(acc.calls.filter((c) => c.startsWith('save'))).toHaveLength(1);
  });

  it('a run signed in is saved to the account and listed; it shows on a second browser after sign-in; Remove deletes it from the account', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    await app.run('ABB');
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(entries()).toEqual(['ABB']);
    // Nothing goes to the device while signed in.
    expect(stored()).toBeNull();
    // A second browser: no device list, the same account.
    localStorage.clear();
    acc.startAs(null);
    mount();
    expect(entries()).toEqual([]);
    acc.signIn(ANN);
    await settle();
    expect(entries()).toEqual(['ABB']);
    byName('Remove ABB').click();
    await settle();
    expect(acc.saved(ANN)).toEqual([]);
    expect(entries()).toEqual([]);
    expect($('.list-status').textContent).toBe('Removed ABB. One goal is open again.');
    expect(document.activeElement).toBe($('#list-heading'));
  });

  it('with a browser that keeps nothing, the "not keeping your list" line shows signed out only: signed in, the account keeps it', async () => {
    const throwing = () => {
      throw new Error('blocked');
    };
    mount({ storage: throwing as never });
    expect($('.not-kept').hidden).toBe(false);
    acc.signIn(ANN);
    await settle();
    expect($('.not-kept').hidden).toBe(true);
    acc.signIn(null);
    await settle();
    expect($('.not-kept').hidden).toBe(false);
  });

  it('a repeat signed in sends no save; a rotation says "Same strategy as" and saves the form', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    await app.run('BAB');
    await settle();
    expect($('.result-same').textContent).toBe('Same strategy as ABB');
    expect(acc.saved(ANN)).toEqual(['ABB']);
    const saves = acc.calls.filter((c) => c.startsWith('save')).length;
    await app.run('ABB');
    await settle();
    expect(acc.calls.filter((c) => c.startsWith('save'))).toHaveLength(saves);
  });

  it('S2-4: past 500, the device patterns with the highest drift are added up to 500, every device pattern leaves, and the page says how many did not fit', async () => {
    const forms = allStrategyForms(12).filter((f) => f.length >= 9);
    const accountForms = forms.slice(0, 495);
    acc.db.set(ANN.id, { patterns: new Map(accountForms.map((f) => [f, '2026-12-01T00:00:00Z'])), visit: null });
    const device = ['ABB', 'ABABB', 'AAB', 'AABB', 'AB', 'A', 'B', forms[0], 'AAABB'];
    localStorage.setItem(LIST_KEY, JSON.stringify(device));
    mount();
    acc.signIn(ANN);
    await settle();
    addThem();
    await settle();
    const fresh = device.filter((f) => !accountForms.includes(f));
    const best = [...fresh].sort((a, b) => exactForPattern(b).drift - exactForPattern(a).drift).slice(0, 5);
    expect(acc.saved(ANN).filter((f) => !accountForms.includes(f)).sort()).toEqual([...best].sort());
    expect(acc.saved(ANN)).toHaveLength(500);
    expect(localStorage.getItem(LIST_KEY)).toBeNull();
    expect(note()).toBe(`${FULL_MESSAGE} ${didNotFit(3)}`);
    expect(entries()).toHaveLength(500);
    // The nearest case: everything fits, nothing is said.
    acc.signIn(null);
    acc.db.set(BOB.id, { patterns: new Map(), visit: null });
    localStorage.setItem(LIST_KEY, JSON.stringify(device));
    acc.signIn(BOB);
    await settle();
    addThem();
    await settle();
    expect(note()).toBe('');
    expect(acc.saved(BOB)).toHaveLength(device.length);
    expect(didNotFit(1)).toBe('1 pattern from this device did not fit in your list of 500. Remove some and run them again to keep them.');
  });

  it('while the list loads it says "Loading your patterns...", and a run meanwhile is kept beside what loads', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.holding.add('load');
    mount();
    acc.signIn(ANN);
    await settle();
    expect($('.tried .loading').textContent).toBe('Loading your patterns...');
    await app.run('AAB');
    await settle();
    acc.holding.delete('load');
    acc.release('load');
    await settle();
    expect($('.tried .loading')).toBeNull();
    expect(entries().sort()).toEqual(['AAB', 'ABABB']);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABABB']);
  });

  it('a 501st pattern saved from another device: the save is refused with the full-list message, and the list is unchanged', async () => {
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 499);
    acc.db.set(ANN.id, { patterns: new Map(forms.map((f) => [f, '2026-12-01T00:00:00Z'])), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    // Another device fills the last place.
    acc.db.get(ANN.id)!.patterns.set('AB', '2026-12-02T00:00:00Z');
    await app.run('ABB');
    await settle();
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
    expect(entries()).not.toContain('ABB');
  });
});

describe('AC-30 a sign-out or another person', () => {
  async function annWithEverything() {
    acc.db.set(ANN.id, { patterns: new Map([['ABABB', '2026-12-01T00:00:00Z'], ['A', '2026-12-01T00:00:01Z']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    await app.run('ABB');
    await settle();
    byName('Show 5 single players').click();
    sessionStorage.setItem(LAST_KEY, 'ABB/1');
    expect(entries().sort()).toEqual(['A', 'ABABB', 'ABB']);
    expect($('.reveal')).not.toBeNull();
  }
  const nothingOfAnn = () => {
    expect(entries()).toEqual([]);
    expect($('.tried .empty').textContent).toBe('Nothing yet. Play game A to start.');
    expect($('.goal-count').textContent).toMatch(/^0 of 6/);
    expect($('.result').textContent).toBe('');
    expect($('.chart').hidden).toBe(true);
    expect($('.reveal')).toBeNull();
    expect(location.hash).toBe('');
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    expect(document.body.textContent).not.toMatch(/ABABB|Same strategy/);
  };

  it('signed out: nothing of the list, the goals, the runs or the reveal is shown, and nothing of it is on the device', async () => {
    await annWithEverything();
    acc.signIn(null);
    await settle();
    nothingOfAnn();
    expect(stored()).toBeNull();
    // A reload signed out brings nothing back.
    mount();
    await settle();
    nothingOfAnn();
  });

  it('another person signs in: only their list, and nothing of the first person is written to their account', async () => {
    await annWithEverything();
    acc.db.set(BOB.id, { patterns: new Map([['B', '2026-12-01T00:00:00Z']]), visit: null });
    acc.signIn(BOB);
    await settle();
    expect(entries()).toEqual(['B']);
    expect(acc.saved(BOB)).toEqual(['B']);
    expect(document.body.textContent).not.toMatch(/ABABB/);
    expect(acc.saved(ANN)).toEqual(['A', 'ABABB', 'ABB']);
  });

  it("answers on their way at the change are dropped: Ann's held load, save and removal never reach Bob's page or account", async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    acc.holding.add('remove');
    await app.run('AABB');
    byName('Remove ABABB').click();
    await settle();
    expect(acc.heldCount()).toBe(2);
    acc.holding.add('load');
    acc.signIn(BOB);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    // Bob's list loaded once his own load came back; Ann's late answers changed nothing on his page.
    expect(entries()).toEqual([]);
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.home').textContent).not.toMatch(/AABB|ABABB/);
    expect($('.chart-svg').innerHTML).toBe('');
  });

  it('a failed save\'s "Try again", a failed load\'s and the full-list note go with the person', async () => {
    acc.startAs(ANN);
    acc.failing.add('save');
    mount();
    await settle();
    await app.run('ABB');
    await settle();
    expect($('.result-not-saved')).not.toBeNull();
    acc.failing.clear();
    acc.signIn(BOB);
    await settle();
    expect($('.result-not-saved')).toBeNull();
    expect(byName('Try again')).toBeUndefined();
    expect(acc.saved(BOB)).toEqual([]);
  });

  it('My data and the admin page drawn for Ann are drawn again for Bob, and for nobody', async () => {
    acc.admins.add(ANN.id);
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/admin');
    await settle();
    expect($('.admin-table')).not.toBeNull();
    acc.signIn(BOB);
    await settle();
    expect($('.admin-table')).toBeNull();
    expect($('.admin-body').textContent).toBe('This page is for HintWise admins');
    await app.route('#/data');
    await settle();
    expect($('.data').textContent).toContain('Signed in as bob@example.com');
    acc.signIn(null);
    await settle();
    expect($('.data').textContent).not.toContain('bob@example.com');
    expect($('.data').textContent).toContain('You are not signed in.');
  });
});

describe('AC-31 a failing Data API', () => {
  it('a failed load says so with "Try again", keeps the device\'s patterns, and the game runs; "Try again" loads, then asks', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.failing.add('load');
    mount();
    acc.signIn(ANN);
    await settle();
    expect(note()).toBe('Your patterns could not be loaded. Try again');
    expect(stored()).toEqual(['AAB']);
    await app.run('ABB');
    expect($('.result .verdict').textContent).toBe('Climbs');
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect(note()).toBe('');
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(question()).toBe('This browser has patterns that are not in your account: 1. Add them to your account?');
    addThem();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(stored()).toBeNull();
  });

  it("a failed merge (the yes's adding) leaves the device's patterns in place, with \"Try again\" on the same yes", async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.failing.add('save');
    mount();
    acc.signIn(ANN);
    await settle();
    addThem();
    await settle();
    expect(note()).toBe('The patterns from this browser were not saved. Try again');
    expect(stored()).toEqual(['AAB', 'ABB']);
    expect(acc.saved(ANN)).toEqual([]);
    expect(question()).toBe('');
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect(note()).toBe('');
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(stored()).toBeNull();
  });

  it('a failed save says "That pattern was not saved." with "Try again" under the result; the list is unchanged until it works', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    acc.failing.add('save');
    await app.run('ABB');
    await settle();
    expect($('.result-not-saved').textContent).toBe('That pattern was not saved. Try again');
    expect(entries()).toEqual([]);
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect($('.result-not-saved')).toBeNull();
    expect(entries()).toEqual(['ABB']);
    expect($('.goal-status').textContent).not.toBe('');
  });

  it('a failed removal says "That pattern was not removed." with "Try again"; the entry stays until it works', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    acc.failing.add('remove');
    byName('Remove ABB').click();
    await settle();
    expect(note()).toBe('That pattern was not removed. Try again');
    expect(entries()).toEqual(['ABB']);
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect(note()).toBe('');
    expect(entries()).toEqual([]);
    expect(acc.saved(ANN)).toEqual([]);
  });
});

describe('AC-33 My data', () => {
  it('signed in: the summary, "Download my data" saves the file with the patterns, their dates and the visit, read by select', async () => {
    const save = vi.fn();
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00.000Z'], ['A', '2026-12-02T00:00:00.000Z']]), visit: null });
    acc.holding.add('myData');
    acc.startAs(ANN);
    mount();
    await settle();
    // The download's saver is the screen's own; a test swaps the anchor's click for the file's contents.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      save(this.download, this.href);
    });
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:x'));
    URL.revokeObjectURL = vi.fn();
    await app.route('#/data');
    expect(document.activeElement).toBe($('#data-heading'));
    expect($('.data-summary').textContent).toBe('Loading your data...');
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.data-summary').textContent).toMatch(/^You have 2 patterns saved\. First used signed in: \d{4}-\d\d-\d\d \d\d:\d\d UTC\. Last: /);
    byName('Download my data').click();
    await settle();
    expect(save).toHaveBeenCalledWith(DATA_FILE, 'blob:x');
    const text = await new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.readAsText(created[0]);
    });
    const file = JSON.parse(text) as { patterns: { pattern: string; created_at: string }[]; first_seen: string; last_seen: string };
    expect(file.patterns).toEqual([
      { pattern: 'ABB', created_at: '2026-12-01T00:00:00.000Z' },
      { pattern: 'A', created_at: '2026-12-02T00:00:00.000Z' },
    ]);
    expect(Date.parse(file.first_seen)).toBeGreaterThan(0);
    expect(Date.parse(file.last_seen)).toBeGreaterThan(0);
    expect($('.data-status').textContent).toBe(`Saved ${DATA_FILE}.`);
    expect(acc.calls.filter((c) => c.startsWith('myData'))).toHaveLength(2);
    expect($('.data').textContent).toContain(DELETE_DATA_LINE);
    expect($('.data .hw-account-delete summary').textContent).toBe('Delete my account');
  });

  it('a failed read says "Your data could not be loaded." with "Try again"; a failed download says "The download failed. Try again."', async () => {
    acc.startAs(ANN);
    acc.failing.add('myData');
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    expect($('.data-summary').textContent).toBe('Your data could not be loaded. Try again');
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect($('.data-summary').textContent).toMatch(/^You have no saved patterns\. First used signed in: /);
    URL.createObjectURL = vi.fn(() => {
      throw new Error('no blobs');
    });
    byName('Download my data').click();
    await settle();
    expect($('.data-status').textContent).toBe('The download failed. Try again. Try again');
  });

  it('"Delete my data in this app" asks first, calls delete_my_data, says how many and empties the list; Cancel does nothing', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z'], ['A', '2026-12-01T00:00:01Z']]), visit: { first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-01T00:00:00Z' } });
    // A device pattern whose adding failed is still waiting on the device: the delete leaves it (it may be another
    // person's), and nothing adds it afterwards without a new yes (AC-57, milestone 5; corrects D-49).
    localStorage.setItem(LIST_KEY, '["B"]');
    acc.failing.add('save');
    acc.startAs(ANN);
    mount();
    await settle();
    addThem();
    await settle();
    expect(stored()).toEqual(['B']);
    acc.failing.clear();
    await app.route('#/data');
    await settle();
    byName('Delete my data in this app').click();
    expect($('.data .confirm').hidden).toBe(false);
    byName('Cancel').click();
    expect($('.data .confirm').hidden).toBe(true);
    expect(acc.calls.filter((c) => c.startsWith('deleteMyData'))).toEqual([]);
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    expect(acc.db.get(ANN.id)!.visit).toBeNull();
    expect(acc.saved(ANN)).toEqual([]);
    expect(entries()).toEqual([]);
    expect(stored()).toEqual(['B']);
    expect(acc.calls.filter((c) => c.startsWith('save'))).toHaveLength(1);
  });

  it('a failed delete says "Nothing was deleted. Try again." and leaves the list unchanged', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    acc.failing.add('deleteMyData');
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    expect($('.data-status').textContent).toBe('Nothing was deleted. Try again. Try again');
    expect(entries()).toEqual(['ABB']);
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect($('.data-status').textContent).toBe('Deleted 1 pattern. Your list is empty.');
  });

  it('"Delete my account" on the screen: afterwards the signed-out screen shows its farewell', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    byName('Delete my account now').click();
    await settle();
    expect($('.data').textContent).toContain('You are not signed in.');
    expect($('.data-status').textContent).toBe('Your account is deleted.');
  });

  it('"Delete my account" on the screen deletes the person it shows, and nobody when the session is no longer theirs', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const asked: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => (asked.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ status: 'error', message: 'Not now.' }), { status: 500 }))),
    );
    let session = ANN.id;
    const client = { auth: { getSession: async () => ({ data: { session: { access_token: `${session}-token`, user: { id: session } } }, error: null }), signOut: async () => ({ error: null }) } } as unknown as AccountClient;
    acc.link.deleteAccount = (onDone, personId) => deleteAccountControl({ client, expectedUserId: personId, onDone });
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    const press = async () => {
      const box = $('.data .hw-account-delete');
      const word = box.querySelector('input')!;
      word.value = 'DELETE';
      word.dispatchEvent(new Event('input'));
      box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      const said = box.querySelector('[role="status"]')!;
      await vi.waitFor(() => expect(said.textContent).not.toMatch(/^(Deleting\.\.\.)?$/));
      return said.textContent;
    };
    // Another tab signed Bob in; this page was not told.
    session = BOB.id;
    expect(await press()).toBe(SIGN_IN_CHANGED);
    expect(asked).toEqual([]);
    // The same press with Ann's own session goes out, for Ann; once the screen shows Bob, for Bob.
    session = ANN.id;
    expect(await press()).toBe('Not now.');
    session = BOB.id;
    acc.signIn(BOB);
    await settle();
    await app.route('#/data');
    await settle();
    expect(await press()).toBe('Not now.');
    expect(asked).toEqual([
      { confirm: 'DELETE', expectedUserId: ANN.id },
      { confirm: 'DELETE', expectedUserId: BOB.id },
    ]);
  });

  it('signed out: "You have no saved patterns." with none; with some, "Clear the patterns on this device" asks first and clears them', async () => {
    mount({ account: undefined });
    await app.route('#/data');
    expect($('.data-summary').textContent).toBe('You have no saved patterns.');
    expect(byName('Download my data')).toBeUndefined();
    await app.route('#/');
    await app.run('ABB');
    await app.run('A');
    await app.route('#/data');
    expect($('.data-summary').textContent).toBe('2 patterns are saved on this device.');
    byName('Clear the patterns on this device').click();
    expect($('.data .confirm').textContent).toContain('Clear 2 patterns from this device? This cannot be undone.');
    byName('Cancel').click();
    expect(stored()).toEqual(['ABB', 'A']);
    byName('Clear the patterns on this device').click();
    byName('Yes, clear').click();
    expect(stored()).toBeNull();
    expect($('.data-status').textContent).toBe('Cleared 2 patterns from this device.');
    expect($('.data-summary').textContent).toBe('You have no saved patterns.');
    await app.route('#/');
    expect(entries()).toEqual([]);
  });
});

describe('AC-34 and AC-35 the admin page', () => {
  it('signed out, and for a signed-in non-admin, it says "This page is for HintWise admins"; signed out, no admin function is called', async () => {
    mount();
    await app.route('#/admin');
    expect($('.admin-body').textContent).toBe('This page is for HintWise admins');
    expect(acc.calls).toEqual([]);
    acc.signIn(BOB);
    await settle();
    expect($('.admin-body').textContent).toBe('This page is for HintWise admins');
    expect(acc.calls).toContain(`isAdmin ${BOB.id}`);
    expect(acc.calls.some((c) => c.startsWith('adminUsers'))).toBe(false);
  });

  it('an admin sees the rows newest first, every value as text; "Loading..." while loading; "Nobody has signed in yet." when empty', async () => {
    acc.admins.add(ANN.id);
    acc.startAs(ANN);
    acc.holding.add('isAdmin');
    mount();
    await settle();
    await app.route('#/admin');
    expect($('.admin-body').textContent).toBe('Loading...');
    acc.holding.clear();
    acc.release();
    await settle();
    // Ann's own visit and Bob's, older.
    expect($$('.admin-table tbody tr')).toHaveLength(1);
    acc.db.set(BOB.id, { patterns: new Map([['<b>x</b>', '2026-12-01T00:00:00Z']]), visit: { first_seen: '2026-11-01T00:00:00Z', last_seen: '2026-11-02T00:00:00Z' } });
    await app.route('#/');
    await app.route('#/admin');
    await settle();
    const rows = $$('.admin-table tbody tr').map((tr) => [...tr.children].map((td) => td.textContent));
    expect(rows[0][0]).toBe('ann@example.com');
    expect(rows[1]).toEqual(['bob@example.com', '-', '2026-11-01 00:00 UTC', '2026-11-02 00:00 UTC', '1']);
    expect($('.admin-table').innerHTML).not.toContain('<b>');
    acc.db.clear();
    await app.route('#/');
    await app.route('#/admin');
    await settle();
    expect($('.admin-body').textContent).toBe('Nobody has signed in yet.');
  });

  it('a failure says so plainly with "Try again"', async () => {
    acc.admins.add(ANN.id);
    acc.startAs(ANN);
    acc.failing.add('adminUsers');
    mount();
    await settle();
    await app.route('#/admin');
    await settle();
    expect($('.admin-body').textContent).toBe('The list could not be loaded. Try again');
    acc.failing.clear();
    byName('Try again').click();
    await settle();
    expect($('.admin-table')).not.toBeNull();
  });
});

describe('AC-52 About once sign-in is there', () => {
  it('says each M4 row of the privacy table and the second services sentence; without sign-in it says none of them', async () => {
    mount();
    await app.route('#/about');
    const text = $('.about').textContent!;
    for (const words of [
      'Your email address and name, if you sign in.',
      'shared by every HintWise app',
      'The patterns you tried, when signed in.',
      'HintWise admins see how many you have, not which',
      'When you first and last used this app signed in.',
      'they are recorded again if you come back signed in',
      'On this device when you sign in.',
      'until it is read or the tab closes',
      'A record of each request for a sign-in code.',
      '30 days',
    ]) {
      expect(text, words).toContain(words);
    }
    expect(text).toContain(SERVICES_2);
    expect($('.about').querySelector('a[href="#/data"]')).not.toBeNull();
    mount({ account: undefined });
    expect($('.about').textContent).not.toContain(SERVICES_2);
    expect($('.about').textContent).not.toMatch(/sign in|account/i);
  });

  it('connected after the page is drawn (the sign-in module loads later), About gains the rows in place', async () => {
    mount({ account: undefined });
    await app.route('#/about');
    app.connect(acc.link);
    expect($('.about').hidden).toBe(false);
    expect($('.about').textContent).toContain(SERVICES_2);
    expect($$('.about')).toHaveLength(1);
    app.connect(fakeAccount().link);
    expect($$('.about')).toHaveLength(1);
  });
});

describe('R4.1-1 a reload of a run\'s address, signed in: judged again once the account\'s list is there', () => {
  /** As main.ts does: the page routes first, and sign-in connects when its module has loaded. */
  async function reload(hash: string, mark: string) {
    history.replaceState({ ran: mark }, '', hash);
    mount({ account: undefined });
    await app.route(hash);
    const before = $('.result-not-listed') !== null;
    app.connect(acc.link);
    await settle();
    return before;
  }

  it('the named case: ABB saved in the account, a reload of #/p/ABB says no "not in your list" once the list loads', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    // Judged against the empty device list before sign-in has said who is there.
    expect(await reload('#/p/ABB', 'ABB')).toBe(true);
    expect(entries()).toEqual(['ABB']);
    expect($('.result-pattern').textContent).toBe('ABB');
    expect($('.result-not-listed')).toBeNull();
    expect($('.result-full')).toBeNull();
    // Nothing was saved for it: it was already there.
    expect(acc.calls.filter((c) => c.startsWith('save'))).toEqual([]);
  });

  it('the nearest cases the old code got right: signed out, a listed pattern is not "not in your list"; a removed one still is, signed in too', async () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    history.replaceState({ ran: 'ABB' }, '', '#/p/ABB');
    mount({ account: undefined });
    await app.route('#/p/ABB');
    expect($('.result-not-listed')).toBeNull();
    // Removed from the account: the reload of its entry still says it is not in the list (D-31).
    localStorage.clear();
    acc.db.set(ANN.id, { patterns: new Map([['AAB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    await reload('#/p/ABB', 'ABB');
    expect(entries()).toEqual(['AAB']);
    expect($('.result-not-listed').textContent).toBe('This run is not in your list. Press Run to add it.');
  });

  it('other forms: a rotation with a seed (#/p/bab/9), a full account (the full-list line instead), and a run judged while the list loads', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    await reload('#/p/bab/9', 'ABB');
    expect(location.hash).toBe('#/p/BAB/9');
    expect($('.result-not-listed')).toBeNull();
    // A full account without ABABB: the full-list line, not "Press Run".
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
    acc.db.set(ANN.id, { patterns: new Map(forms.map((f) => [f, '2026-12-01T00:00:00Z'])), visit: null });
    await reload('#/p/ABABB', 'ABABB');
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
    expect($('.result-not-listed')).toBeNull();
    // Signed in already, the list still loading: judged again when it arrives.
    acc.db.set(ANN.id, { patterns: new Map([['AABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.holding.add('load');
    mount();
    await settle();
    history.replaceState({ ran: 'AABB' }, '', '#/p/AABB');
    await app.route('#/p/AABB');
    expect($('.result-not-listed')).not.toBeNull();
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.result-not-listed')).toBeNull();
    expect(entries()).toEqual(['AABB']);
  });
});

describe('R4.1-4 a change of person while the merge is saving', () => {
  it("the named case: Ann signs out while the merge's save is on its way; once it lands in her account, the patterns leave the device, are not shown signed out, and Bob does not get them", async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB"]');
    acc.holding.add('save');
    mount();
    acc.signIn(ANN);
    await settle();
    addThem();
    await settle();
    expect(acc.heldCount()).toBe(1);
    acc.signIn(null);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(stored()).toBeNull();
    expect(entries()).toEqual([]);
    acc.signIn(BOB);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
  });

  it('the nearest case: with no change of person the merge empties the device as before; another form: a pattern the next player runs meanwhile stays', async () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    mount();
    acc.signIn(ANN);
    await settle();
    addThem();
    await settle();
    expect(stored()).toBeNull();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    // Another form: Bob's device patterns, then a sign-out mid-save and a pattern run signed out meanwhile.
    acc.signIn(null);
    await settle();
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.holding.add('save');
    acc.signIn(BOB);
    await settle();
    addThem();
    await settle();
    acc.signIn(null);
    await settle();
    await app.run('AABB');
    expect(stored()).toEqual(['AAB', 'AABB']);
    acc.holding.clear();
    acc.release();
    await settle();
    expect(acc.saved(BOB)).toEqual(['AAB']);
    expect(stored()).toEqual(['AABB']);
    expect(entries()).toEqual(['AABB']);
  });
});

describe('R4.1-6, R4.1-7 and R4.1-9 the account\'s lines when the run is no longer shown, and goals while the list loads', () => {
  it('R4.1-6: a "not saved" line moved to the list goes when its Try again works; the nearest case under the result goes too', async () => {
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    acc.failing.add('save');
    await app.run('AB');
    acc.holding.delete('save');
    acc.failing.clear();
    await app.run('ABB');
    await settle();
    acc.failing.add('save');
    acc.release();
    await settle();
    expect(note()).toBe('AB: That pattern was not saved. Try again');
    acc.failing.clear();
    $('.account-note').querySelector('button')!.click();
    await settle();
    expect(note()).toBe('');
    expect(entries().sort()).toEqual(['AB', 'ABB']);
    expect(acc.calls.filter((c) => c.startsWith('save'))).toHaveLength(3);
    // Under the result, as before.
    acc.failing.add('save');
    await app.run('AAB');
    await settle();
    expect($('.result-not-saved')).not.toBeNull();
    acc.failing.clear();
    $('.result-not-saved button')!.click();
    await settle();
    expect($('.result-not-saved')).toBeNull();
    expect(entries()).toContain('AAB');
  });

  it("R4.1-7: a save the full account refuses after another run is shown says so in the list's note, naming the pattern; the nearest case under the result", async () => {
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 499);
    acc.db.set(ANN.id, { patterns: new Map([...forms, 'ABB'].map((f) => [f, '2026-12-01T00:00:00Z'])), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    // The local list holds 500: a new pattern is refused at once, with no request (AC-20).
    await app.run('AABAB');
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
    // Another device removes one; this page still has 500 listed, so remove one here to let a save go, held.
    acc.db.get(ANN.id)!.patterns.delete(forms[0]);
    byName(`Remove ${forms[1]}`).click();
    await settle();
    acc.db.get(ANN.id)!.patterns.set('AB', '2026-12-02T00:00:00Z');
    acc.db.get(ANN.id)!.patterns.set('B', '2026-12-02T00:00:00Z');
    acc.holding.add('save');
    await app.run('AABAB');
    await app.run('ABB');
    acc.holding.clear();
    acc.release();
    await settle();
    expect(note()).toBe(`${FULL_MESSAGE} AABAB was not saved.`);
    expect(entries()).not.toContain('AABAB');
  });

  it('R4.1-9 (a): a run during the load of a pattern the account has is not announced; a new one is, once the list is there', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.holding.add('load');
    mount();
    acc.signIn(ANN);
    await settle();
    await app.run('ABB');
    await settle();
    expect($('.goal-status').textContent).toBe('');
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.goal-status').textContent).toBe('');
    expect(entries()).toEqual(['ABB']);
    // The account had it: no save was sent.
    expect(acc.calls.filter((c) => c === `save ${ANN.id}`)).toEqual([]);
    // Another form: a pattern the account lacks, run during the load, is announced when the list arrives.
    acc.signIn(null);
    acc.db.set(BOB.id, { patterns: new Map([['A', '2026-12-01T00:00:00Z']]), visit: null });
    acc.holding.add('load');
    acc.signIn(BOB);
    await settle();
    await app.run('ABABB');
    await settle();
    expect($('.goal-status').textContent).toBe('');
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.goal-status').textContent).not.toBe('');
    expect(entries().sort()).toEqual(['A', 'ABABB']);
  });
});

describe('R4.1-5 a delete that answers after My data was drawn again', () => {
  async function deleteHeld() {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z'], ['AAB', '2026-12-01T00:00:01Z']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    acc.holding.add('deleteMyData');
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
  }

  it('the named case: away to the game and back to My data, then the answer: the list, the goals and the screen follow it', async () => {
    await deleteHeld();
    await app.route('#/');
    await app.route('#/data');
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    expect(acc.saved(ANN)).toEqual([]);
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    expect($('.data-summary').textContent).toMatch(/^You have no saved patterns\./);
    await app.route('#/');
    expect(entries()).toEqual([]);
    expect($('.goal-count').textContent).toMatch(/^0 of 6/);
  });

  it('the nearest case: on the same drawing, as before; another form: the answer comes while the game is shown, and My data says it next time', async () => {
    await deleteHeld();
    acc.holding.clear();
    acc.release();
    await settle();
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    await deleteHeld();
    await app.route('#/');
    acc.holding.clear();
    acc.release();
    await settle();
    expect(entries()).toEqual([]);
    await app.route('#/data');
    await settle();
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    // And for another person the late answer changes nothing.
    await deleteHeld();
    acc.db.set(BOB.id, { patterns: new Map([['B', '2026-12-01T00:00:00Z']]), visit: null });
    acc.signIn(BOB);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    await app.route('#/');
    expect(entries()).toEqual(['B']);
  });
});

describe('R4.1-9 (b) the admin table is outside the status region', () => {
  it('the status line is short ("Loading...", then how many); the table is not inside any role="status"', async () => {
    acc.admins.add(ANN.id);
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/admin');
    await settle();
    expect($('.admin-line').getAttribute('role')).toBe('status');
    expect($('.admin-line').textContent).toBe('1 person has signed in.');
    expect($('.admin-table').closest('[role="status"]')).toBeNull();
    // The nearest cases: the one-line answers stay in the status line.
    acc.admins.clear();
    await app.route('#/');
    await app.route('#/admin');
    await settle();
    expect($('.admin-line').textContent).toBe('This page is for HintWise admins');
    expect($('.admin-table')).toBeNull();
  });
});

describe('AC-30 path 1 (D-59): in a build with sign-in, a run before sign-in answers waits to be added', () => {
  /** As main.ts does in a build with sign-in: the page routes first, and sign-in connects when its module has loaded. */
  async function open(hash: string) {
    history.replaceState(null, '', hash);
    mount({ account: undefined, signIn: true });
    await app.route(hash);
  }

  it('the named case: Ann, signed in with ABB, opens a fresh #/p/ABB: nothing on the device, no goal announced, no save', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.startAs(ANN);
    await open('#/p/ABB');
    expect(stored()).toBeNull();
    expect($('.goal-status').textContent).toBe('');
    app.connect(acc.link);
    await settle();
    expect(stored()).toBeNull();
    expect($('.goal-status').textContent).toBe('');
    expect(entries()).toEqual(['ABB']);
    expect(acc.calls.filter((c) => c.startsWith('save'))).toEqual([]);
    expect($('.result-not-listed')).toBeNull();
  });

  it('other forms: a lower-case link with a seed (#/p/aab/5) goes to the account and is announced; a run by a button before the answer too', async () => {
    acc.startAs(ANN);
    await open('#/p/aab/5');
    byName('Play game A').click();
    await settle();
    expect(stored()).toBeNull();
    app.connect(acc.link);
    await settle();
    expect(stored()).toBeNull();
    expect(acc.saved(ANN)).toEqual(['A', 'AAB']);
    expect(entries().sort()).toEqual(['A', 'AAB']);
    expect($('.goal-status').textContent).not.toBe('');
  });

  it("another form: the account's list fails to load: the link never reaches the device; after Ann's sign-out the list is empty, and Bob gets nothing", async () => {
    acc.startAs(ANN);
    acc.failing.add('load');
    await open('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(stored()).toBeNull();
    expect(note()).toBe('Your patterns could not be loaded. Try again');
    acc.signIn(null);
    await settle();
    expect(entries()).toEqual([]);
    expect(stored()).toBeNull();
    acc.failing.clear();
    acc.signIn(BOB);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
  });

  it('the nearest cases: signed out, a fresh link still adds to the device (D-23) when sign-in answers nobody, or when sign-in cannot load', async () => {
    acc.startAs(null);
    await open('#/p/AAB');
    expect(stored()).toBeNull();
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    expect(entries()).toEqual(['AAB']);
    localStorage.clear();
    await open('#/p/ABB/7');
    app.signInUnavailable();
    expect(stored()).toEqual(['ABB']);
    app.signInUnavailable();
    expect(stored()).toEqual(['ABB']);
    // A build without sign-in adds at once, as before.
    localStorage.clear();
    history.replaceState(null, '', '#/p/A');
    mount({ account: undefined });
    await app.route('#/p/A');
    expect(stored()).toEqual(['A']);
  });

  it('signed out with a full device list, the waiting run gets the full-list line when sign-in answers nobody', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500)));
    acc.startAs(null);
    await open('#/p/ABB');
    expect($('.result-full')).toBeNull();
    app.connect(acc.link);
    await settle();
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
  });
});

describe('AC-30 path 2 (R4.2-1): the kept "Deleted N patterns" line belongs to the person who deleted', () => {
  async function annDeletesAway() {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z'], ['AAB', '2026-12-01T00:00:01Z']]), visit: null });
    acc.db.set(BOB.id, { patterns: new Map([['A', 'x'], ['B', 'y'], ['AB', 'z']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    await app.route('#/data');
    await settle();
    acc.holding.add('deleteMyData');
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await app.route('#/');
    acc.holding.clear();
    acc.release();
    await settle();
  }

  it("the named case: Ann's delete answers while My data is hidden; Bob signs in and opens My data: no line of Ann's", async () => {
    await annDeletesAway();
    acc.signIn(BOB);
    await settle();
    await app.route('#/data');
    await settle();
    expect($('.data-status').textContent).toBe('');
    expect($('.data-summary').textContent).toMatch(/^You have 3 patterns saved\./);
  });

  it('the nearest case: Ann opens My data again herself and reads it; another form: a signed-out drawing in between uses it up', async () => {
    await annDeletesAway();
    await app.route('#/data');
    await settle();
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    await annDeletesAway();
    acc.signIn(null);
    await settle();
    await app.route('#/data');
    expect($('.data-status').textContent).toBe('');
    acc.signIn(ANN);
    await settle();
    await app.route('#/data');
    await settle();
    expect($('.data-status').textContent).toBe('');
  });
});

describe('AC-58 (milestone 5) what signing in does to the patterns kept in this browser, said on About, My data and in the README', () => {
  const ROW_START = 'The patterns you tried, when not signed in.';
  it("with sign-in: About's signed-out row says the sign-in sentence, section 6's row from M5, and never that signing in adds them by itself or that \"Delete my data in this app\" removes them", async () => {
    expect(SIGN_IN_SENTENCE).toBe('When you sign in, the page asks before adding the patterns in this browser to your account.');
    mount();
    await app.route('#/about');
    const row = $$('.about .stored li').find((li) => li.textContent!.startsWith(ROW_START))!;
    expect(row.textContent).toBe(
      `${ROW_START} They are kept in this browser until you remove them with "Remove" in the list or clear the browser's data, or until they join your account. Anyone who uses this browser can see them. When you sign in, the page asks before adding the patterns in this browser to your account. If you say yes, they join your account and leave this browser; if your list would pass 500, the ones with the highest drift are added first, the rest are deleted from this browser, and the page says how many did not fit. "Clear the patterns on this device" on My data also deletes them.`,
    );
    // Neither the old M4 words nor "Delete my data in this app" are said of these patterns.
    expect(row.textContent).not.toContain('Delete my data in this app');
    expect(row.textContent).not.toMatch(/When you sign in, they join/);
    await app.route('#/data');
    expect($('.data-signed-out').textContent).toBe(`You are not signed in. The patterns you try are kept in this browser only. ${SIGNED_OUT_PATTERNS_AT_SIGN_IN}`);
    expect($('.data-signed-out').textContent).not.toContain('Delete my data in this app');
  });

  it('the README says the sign-in sentence, never that signing in adds them by itself, and never that "Delete my data in this app" removes them', () => {
    const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
    expect(readme).toContain(SIGN_IN_SENTENCE);
    expect(readme).not.toMatch(/When you sign in, the patterns kept in this browser join/);
    expect(readme).toContain('Neither touches the patterns kept in this browser while signed out');
    expect(readme).toContain('the rest are deleted from this browser');
    // Every sentence that names "Delete my data in this app" is about the account's data only.
    for (const sentence of readme.split(/(?<=\.) /).filter((x) => x.includes('Delete my data in this app'))) expect(sentence).not.toMatch(/browser/);
  });

  it('the nearest case: a build without sign-in says only that they are kept in this browser, as milestone 2 did', async () => {
    mount({ account: undefined });
    await app.route('#/about');
    expect($('.about').textContent).not.toContain('When you sign in');
    expect($('.about .stored li').textContent).toBe(
      'The patterns you tried. They are kept in this browser only, until you remove them with "Remove" in the list or clear the browser\'s data. Anyone who uses this browser can see them.',
    );
    await app.route('#/data');
    expect($('.data-signed-out').textContent).toBe('You are not signed in. The patterns you try are kept in this browser only.');
  });

  it('another form: connected after the page is drawn, the row gains the sentence, and the code does what it says (asks; on the yes they leave the browser)', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    mount({ account: undefined });
    await app.route('#/about');
    expect($('.about').textContent).not.toContain(SIGN_IN_SENTENCE);
    app.connect(acc.link);
    expect($('.about').textContent).toContain(SIGN_IN_SENTENCE);
    acc.signIn(ANN);
    await settle();
    expect(stored()).toEqual(['AAB']);
    expect(acc.saved(ANN)).toEqual([]);
    expect(question()).toBe('This browser has patterns that are not in your account: 1. Add them to your account?');
    addThem();
    await settle();
    expect(stored()).toBeNull();
    expect(acc.saved(ANN)).toEqual(['AAB']);
  });
});

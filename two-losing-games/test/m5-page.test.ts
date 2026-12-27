// @vitest-environment jsdom
/**
 * Milestone 5 on the page, in jsdom, with the fake account link (test/m4-account.ts): the question before this
 * browser's signed-out patterns join an account (CR-2: AC-55, AC-56, AC-57), with the Builder gate's change of person
 * (a yes given by Ann never counts for Bob), and the findings carried from milestone 4 (R4.2-2 to R4.2-4, R4.F1-1 to
 * R4.F1-4). Each fix has its named case, the nearest case the old code got right, and another form of the input.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_MESSAGE } from '../src/core/list';
import { allStrategyForms } from '../src/core/strategy';
import { LIST_KEY } from '../src/lib/device-list';
import type { AccountApi } from '../src/lib/patterns-api';
import { mountApp, NOT_ADDED, type App, type AppOptions } from '../src/ui/app';
import { questionText } from '../src/ui/list';
import { ANN, BOB, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
let app: App;
let acc: ReturnType<typeof fakeAccount>;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement;
const tryAgains = () => [...document.querySelectorAll<HTMLButtonElement>('.account-note .try-again')];
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const entries = () => $$('.tried-list li').map((li) => li.dataset.form);
const stored = () => JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as string[] | null;
const note = () => $('.account-note').textContent;
const question = () => $('.browser-question').textContent;
const asked = () => !$('.browser-question-actions').hidden;
const addThem = () => byName('Add them').click();
const keepThem = () => byName('Keep them on this browser').click();
const saves = () => acc.calls.filter((c) => c.startsWith('save'));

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
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
});

describe('AC-55 the page asks before adding the patterns kept in this browser', () => {
  it('after a sign-in, once the list has loaded: nothing is added, the question counts the ones the account lacks, and they are not shown or counted', async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB","A"]');
    acc.db.set(ANN.id, { patterns: new Map([['A', '2026-12-01T00:00:00Z']]), visit: null });
    mount();
    expect($('.goal-count').textContent).toMatch(/^[1-6] of 6/);
    acc.holding.add('load');
    acc.signIn(ANN);
    await settle();
    // Not before the list has loaded.
    expect(asked()).toBe(false);
    expect(question()).toBe('');
    acc.holding.clear();
    acc.release();
    await settle();
    expect(question()).toBe('This browser has patterns that are not in your account: 2. Add them to your account?');
    expect(asked()).toBe(true);
    expect($('.browser-question').getAttribute('role')).toBe('status');
    expect(byName('Add them')).toBeTruthy();
    expect(byName('Keep them on this browser')).toBeTruthy();
    // Nothing added: no save, the browser keeps them, and the list, the goals and the reveal count the account's only.
    expect(saves()).toEqual([]);
    expect(stored()).toEqual(['ABB', 'AAB', 'A']);
    expect(entries()).toEqual(['A']);
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect($('.reveal')).toBeNull();
  });

  it('on a load with a session too; and when the account already has every one, nothing is asked and they stay in the browser', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(question()).toBe(questionText(1));
    // The nearest case: the account has them all.
    localStorage.setItem(LIST_KEY, '["ABB","BAB"]');
    acc.db.set(BOB.id, { patterns: new Map([['ABB', '2026-12-01T00:00:00Z']]), visit: null });
    acc.signIn(BOB);
    await settle();
    expect(question()).toBe('');
    expect(asked()).toBe(false);
    expect(stored()).toEqual(['ABB', 'BAB']);
    expect(saves()).toEqual([]);
  });

  it('another form: a run of a browser pattern while asked saves it to the account, and the count follows; at 0 the question goes', async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(question()).toBe(questionText(2));
    await app.run('BAB');
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(question()).toBe(questionText(1));
    await app.run('AAB');
    await settle();
    expect(asked()).toBe(false);
    expect(stored()).toEqual(['ABB', 'AAB']);
  });
});

describe('AC-56 the two answers', () => {
  it('"Add them": added as AC-29 says, the browser emptied, the list and goals count them, the question goes and the focus is on the list\'s heading', async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    addThem();
    expect(document.activeElement).toBe($('#list-heading'));
    expect(asked()).toBe(false);
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(stored()).toBeNull();
    expect(entries()).toEqual(['ABB', 'AAB']);
    expect($('.goal-count').textContent).toBe('2 of 6 solved');
    expect($('.goal-status').textContent).toMatch(/^Goal solved: /);
  });

  it('"Keep them on this browser": nothing added, they stay, shown again after a sign-out, asked again at a later sign-in and at a page load', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    keepThem();
    expect(document.activeElement).toBe($('#list-heading'));
    expect(asked()).toBe(false);
    await settle();
    expect(saves()).toEqual([]);
    expect(stored()).toEqual(['AAB']);
    // The same person again (the tab shown) does not ask again.
    acc.again();
    await settle();
    expect(asked()).toBe(false);
    acc.signIn(null);
    await settle();
    expect(entries()).toEqual(['AAB']);
    acc.signIn(ANN);
    await settle();
    expect(question()).toBe(questionText(1));
    keepThem();
    // A page load.
    mount();
    await settle();
    expect(question()).toBe(questionText(1));
    expect(saves()).toEqual([]);
  });

  it('another form: past 500 on the yes, the highest drifts are added, every browser pattern leaves, and the page says how many did not fit', async () => {
    const forms = allStrategyForms(12).filter((f) => f.length >= 9);
    acc.db.set(ANN.id, { patterns: new Map(forms.slice(0, 499).map((f) => [f, 'x'])), visit: null });
    localStorage.setItem(LIST_KEY, '["AAB","ABB","AB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(question()).toBe(questionText(3));
    addThem();
    await settle();
    expect(acc.saved(ANN)).toContain('ABB');
    expect(acc.saved(ANN)).toHaveLength(500);
    expect(stored()).toBeNull();
    expect(note()).toBe(`${FULL_MESSAGE} 2 patterns from this device did not fit in your list of 500. Remove some and run them again to keep them.`);
  });
});

describe('AC-57 a yes counts only for the person who gave it (the Builder gate: a change of person)', () => {
  it('the question goes at a sign-out and when another person signs in; Bob is asked for himself', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(asked()).toBe(true);
    acc.signIn(null);
    await settle();
    expect(asked()).toBe(false);
    expect(question()).toBe('');
    acc.signIn(ANN);
    await settle();
    acc.signIn(BOB);
    await settle();
    expect(question()).toBe(questionText(1));
    expect(saves()).toEqual([]);
  });

  it("R4.2-2's named case: Ann's yes is on its way, she signs out and Bob signs in and loads first: Bob is not asked about them and never gets them; they land in Ann's account and leave the browser", async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    addThem();
    await settle();
    acc.signIn(null);
    await settle();
    acc.signIn(BOB);
    await settle();
    // Bob's list has loaded before Ann's save answered.
    expect(acc.calls).toContain(`load ${BOB.id}`);
    expect(asked()).toBe(false);
    expect(question()).toBe('');
    acc.holding.clear();
    acc.release();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(acc.saved(BOB)).toEqual([]);
    expect(stored()).toBeNull();
    expect(asked()).toBe(false);
    expect(entries()).toEqual([]);
  });

  it("another form: Ann's yes fails after Bob signed in: the patterns stay in the browser, Bob is asked, and nothing goes to Bob without his own yes", async () => {
    localStorage.setItem(LIST_KEY, '["ABB","AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    acc.failing.add('save');
    addThem();
    await settle();
    acc.signIn(BOB);
    await settle();
    expect(asked()).toBe(false);
    acc.holding.clear();
    acc.release();
    await settle();
    acc.failing.clear();
    expect(stored()).toEqual(['ABB', 'AAB']);
    // Ann's "Try again" is not offered to Bob, and his question counts them now.
    expect(tryAgains()).toEqual([]);
    expect(question()).toBe(questionText(2));
    expect(acc.saved(BOB)).toEqual([]);
    expect(acc.saved(ANN)).toEqual([]);
    addThem();
    await settle();
    expect(acc.saved(BOB)).toEqual(['AAB', 'ABB']);
  });

  it('the nearest case: with no change of person, the yes adds them (as M4 did at every sign-in)', async () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    addThem();
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(stored()).toBeNull();
  });

  it('a failed adding keeps them with "Try again" on the same yes; a reload, a change of person or a deletion forgets the yes, so the question is asked again', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.db.set(ANN.id, { patterns: new Map([['A', 'x']]), visit: null });
    acc.failing.add('save');
    acc.startAs(ANN);
    mount();
    await settle();
    addThem();
    await settle();
    expect(note()).toBe(`${NOT_ADDED} Try again`);
    expect(stored()).toEqual(['AAB']);
    expect(asked()).toBe(false);
    // A reload forgets it.
    mount();
    await settle();
    expect(note()).toBe('');
    expect(question()).toBe(questionText(1));
    addThem();
    await settle();
    // A change of person (Ann out and in again) forgets it.
    acc.signIn(null);
    await settle();
    acc.signIn(ANN);
    await settle();
    expect(note()).toBe('');
    expect(question()).toBe(questionText(1));
    addThem();
    await settle();
    expect(tryAgains()).toHaveLength(1);
    // A deletion forgets it: "Delete my data in this app" leaves the browser's patterns, and asks again.
    acc.failing.clear();
    await app.route('#/data');
    await settle();
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    await app.route('#/');
    expect(stored()).toEqual(['AAB']);
    expect(acc.saved(ANN)).toEqual([]);
    expect(tryAgains()).toEqual([]);
    expect(question()).toBe(questionText(1));
    // Nothing was added without a new yes.
    expect(saves().length).toBe(3);
    addThem();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB']);
  });

  it('"Delete my account" leaves the browser\'s signed-out patterns in place, and they are not added to anyone afterwards', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.db.set(ANN.id, { patterns: new Map([['ABB', 'x']]), visit: null });
    acc.startAs(ANN);
    mount();
    await settle();
    keepThem();
    await app.route('#/data');
    await settle();
    byName('Delete my account now').click();
    await settle();
    expect(stored()).toEqual(['AAB']);
    await app.route('#/');
    expect(entries()).toEqual(['AAB']);
    acc.signIn(BOB);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect(question()).toBe(questionText(1));
  });

  it("another form: a \"Keep\" given by Ann does not hold for Bob, and Bob's \"Keep\" does not hold for Ann", async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    keepThem();
    acc.signIn(BOB);
    await settle();
    expect(asked()).toBe(true);
    keepThem();
    acc.signIn(ANN);
    await settle();
    expect(asked()).toBe(true);
  });
});

describe('R4.2-3 the list\'s note keeps one line per pattern', () => {
  async function twoOffScreenFailures() {
    acc.startAs(ANN);
    mount();
    await settle();
    acc.failing.add('save');
    acc.holding.add('save');
    await app.run('AB');
    await app.run('A');
    acc.holding.clear();
    acc.release();
    await settle();
    // AB's line went to the note, A's is under the result; then a third run moves A's to the note too.
    acc.holding.add('save');
    await app.run('AABAB');
    await app.run('B');
    acc.holding.clear();
    acc.release();
    await settle();
  }

  it('the named case: AB and then AABAB fail off screen: both lines stay, each with its own "Try again"', async () => {
    await twoOffScreenFailures();
    expect(note()).toContain('AB: That pattern was not saved.');
    expect(note()).toContain('AABAB: That pattern was not saved.');
    expect(tryAgains()).toHaveLength(2);
    acc.failing.clear();
    tryAgains()[0].click();
    await settle();
    expect(note()).toBe('AABAB: That pattern was not saved. Try again');
    tryAgains()[0].click();
    await settle();
    expect(note()).toBe('');
    expect(acc.saved(ANN)).toEqual(['AABAB', 'AB']);
  });

  it("the nearest case: one line, and its Try again, as before; another form: a full refusal and a Remove of another entry keep a pattern's line", async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', 'x']]), visit: null });
    await twoOffScreenFailures();
    acc.failing.clear();
    // Remove another entry: only its own line (none) and the full-list lines go.
    byName('Remove ABB').click();
    await settle();
    expect(tryAgains()).toHaveLength(2);
    // A full refusal of another pattern off screen adds its line beside them.
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
    acc.db.get(ANN.id)!.patterns = new Map(forms.map((f) => [f, 'x']));
    acc.holding.add('save');
    await app.run('AAB');
    await app.run('AABB');
    acc.holding.clear();
    acc.release();
    await settle();
    expect(note()).toContain(`${FULL_MESSAGE} AAB was not saved.`);
    expect(tryAgains()).toHaveLength(2);
  });
});

describe('R4.2-4 a save that answers while the list loads again stays in the list', () => {
  it('the named case: the load and a save fail; the list\'s "Try again", then the result\'s: the save waits for the list, and ABB is listed when it loads', async () => {
    acc.startAs(ANN);
    acc.failing.add('load');
    mount();
    await settle();
    acc.failing.add('save');
    await app.run('ABB');
    await settle();
    expect($('.result-not-saved')).toBeTruthy();
    acc.failing.clear();
    acc.holding.add('load');
    tryAgains()[0].click();
    await settle();
    ($('.result-not-saved .try-again') as HTMLButtonElement).click();
    await settle();
    // No save goes out while the list loads.
    expect(saves()).toHaveLength(1);
    acc.holding.clear();
    acc.release();
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(entries()).toEqual(['ABB']);
    expect($('.goal-count').textContent).toMatch(/^[1-6] of 6/);
  });

  it('another form: a save on its way when the list\'s "Try again" starts a load that reads the rows first: the save answers, then the load, and ABB stays', async () => {
    acc.startAs(ANN);
    acc.failing.add('load');
    mount();
    await settle();
    acc.failing.clear();
    acc.holding.add('save');
    await app.run('ABB');
    await settle();
    // A load that reads the rows when it is called and answers when the test says.
    let answer: () => void = () => undefined;
    const api = acc.link.api as AccountApi;
    api.load = () => {
      const rows = acc.saved(ANN);
      return new Promise((res) => {
        answer = () => res(rows);
      });
    };
    tryAgains()[0].click();
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    expect(entries()).toEqual([]);
    answer();
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(entries()).toEqual(['ABB']);
    expect($('.goal-count').textContent).toMatch(/^[1-6] of 6/);
  });

  it('the nearest case: a save answering before the first load answers is kept (D-56 sends it after the list instead)', async () => {
    acc.startAs(ANN);
    acc.holding.add('load');
    mount();
    await settle();
    await app.run('AAB');
    expect(saves()).toEqual([]);
    acc.holding.clear();
    acc.release();
    await settle();
    expect(entries()).toEqual(['AAB']);
  });
});

describe('R4.F1-1 a sign-in module that loads and then throws counts as signed out', () => {
  const settleT = async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  };
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('../src/lib/supabase');
    vi.doUnmock('../src/signin');
  });

  it('the named case: the client throws as it starts (a bad URL): a fresh link still reaches the device, and Play game A adds', async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    vi.doMock('../src/lib/supabase', async (orig) => ({
      ...(await orig<typeof import('../src/lib/supabase')>()),
      getSupabase: () => {
        throw new Error('Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL.');
      },
    }));
    history.replaceState(null, '', '/#/p/ABB');
    await import('../src/main');
    await vi.waitFor(() => expect(stored()).toEqual(['ABB']), { timeout: 5000 });
    byName('Play game A').click();
    await vi.waitFor(() => expect(stored()).toEqual(['ABB', 'A']));
  });

  it('the nearest case: the module fails to load at all (as before); another form: startSignIn itself throws', async () => {
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    vi.doMock('../src/signin', () => {
      throw new Error('chunk failed');
    });
    history.replaceState(null, '', '/#/p/AAB');
    await import('../src/main');
    await vi.waitFor(() => expect(stored()).toEqual(['AAB']), { timeout: 5000 });
    vi.doUnmock('../src/signin');
    vi.resetModules();
    localStorage.clear();
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    vi.doMock('../src/signin', () => ({
      startSignIn: () => {
        throw new Error('cannot start');
      },
    }));
    history.replaceState(null, '', '/#/p/AABB');
    await import('../src/main');
    await vi.waitFor(() => expect(stored()).toEqual(['AABB']), { timeout: 5000 });
    await settleT();
  });
});

describe('R4.F1-2 a reload before sign-in answers keeps a fresh link\'s pattern', () => {
  async function open(hash: string, state: unknown = null) {
    history.replaceState(state, '', hash);
    mount({ account: undefined, signIn: true });
    await app.route(hash);
  }

  it('the named case: #/p/AAB opened, reloaded before the answer: signed out it reaches the device; signed in, the account', async () => {
    await open('#/p/AAB');
    expect(typeof (history.state as { held?: unknown }).held).toBe('string');
    // The reload: the same entry, its state kept.
    await open('#/p/AAB', history.state);
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    expect($('.result-not-listed')).toBeNull();
    // The mark goes once sign-in has answered.
    expect((history.state as { held?: boolean }).held).toBeUndefined();
    expect((history.state as { ran?: string }).ran).toBe('AAB');
    localStorage.clear();
    history.replaceState(null, '', '/');
    acc.startAs(ANN);
    await open('#/p/AAB');
    await open('#/p/AAB', history.state);
    app.connect(acc.link);
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB']);
    expect(stored()).toBeNull();
  });

  it('the nearest case (R4.F1-4, 1): an entry that ran before sign-in was there (not held) is not put back, signed in and the account lacking it', async () => {
    acc.startAs(ANN);
    await open('#/p/ABB', { ran: 'ABB' });
    app.connect(acc.link);
    await settle();
    expect(saves()).toEqual([]);
    expect(acc.saved(ANN)).toEqual([]);
    expect($('.result-not-listed')).toBeTruthy();
  });

  it('another form: a held rotation with a seed (#/p/bab/4) reloaded twice still adds its form once', async () => {
    await open('#/p/bab/4');
    await open('#/p/BAB/4', history.state);
    await open('#/p/BAB/4', history.state);
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['ABB']);
  });
});

describe('R4.F1-3 a later run of a held form takes its place', () => {
  const full = () => allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
  async function open(hash: string) {
    history.replaceState(null, '', hash);
    mount({ account: undefined, signIn: true, newSeed: () => 42 });
    await app.route(hash);
  }

  it('the named case: a full device list, #/p/ABB then "New luck" before the answer: the run shown gets the full-list line', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(full()));
    await open('#/p/ABB');
    byName('New luck').click();
    await settle();
    expect($('.result').textContent).toContain('ABB');
    app.connect(acc.link);
    await settle();
    expect($('.result-full')?.textContent).toBe(FULL_MESSAGE);
  });

  it('another form: signed in, a failing save of the held form puts its line under the newest run, not in the list\'s note', async () => {
    acc.startAs(ANN);
    acc.failing.add('save');
    await open('#/p/ABB');
    byName('New luck').click();
    await settle();
    app.connect(acc.link);
    await settle();
    expect($('.result-not-saved')).toBeTruthy();
    expect(note()).toBe('');
  });

  it('the nearest case: with no second run, the held run itself gets the line, as at 8b4f21f', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(full()));
    await open('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect($('.result-full')?.textContent).toBe(FULL_MESSAGE);
  });
});

describe('R4.F1-4 the guards no test covered', () => {
  it('(2) a held signed-out run announces the goal it solves when sign-in answers nobody', async () => {
    history.replaceState(null, '', '#/p/ABB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/ABB');
    expect($('.goal-status').textContent).toBe('');
    app.connect(acc.link);
    await settle();
    expect($('.goal-status').textContent).toBe('Goal solved: Make your chips climb.');
  });

  it('(3) a signed-out drawing of My data uses up the kept delete line: Ann\'s next drawing, made by her sign-in, says nothing', async () => {
    acc.db.set(ANN.id, { patterns: new Map([['ABB', 'x']]), visit: null });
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
    acc.signIn(null);
    await settle();
    await app.route('#/data');
    acc.signIn(ANN);
    await settle();
    // Read at once: the drawing made by the sign-in, before any route draws it again.
    expect($('.data-status').textContent).toBe('');
  });
});

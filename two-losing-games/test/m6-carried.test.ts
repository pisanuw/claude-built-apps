// @vitest-environment jsdom
/**
 * The findings carried from milestone 5's fix check (review-m5-fix1, acceptance/m5.md) into milestone 6: R5.F1-2 (a
 * hidden load answered "nobody" announced old goals), R5.F1-1 with Manager's P9b and P9d (a held mark read as a fresh
 * link after a reload or Back), R5.F1-3 (a held run of a browser pattern said nothing), R5.F1-4 (My data counted the
 * browser before sign-in answered) and R5.F1-5 (the six mutants that matter: F4, F5, F20, F27, F29, F30). Each with its
 * named case, the nearest case the old code got right, and another form of the input.
 */
import { readFileSync } from 'node:fs';
import type { Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_MESSAGE } from '../src/core/list';
import { allStrategyForms } from '../src/core/strategy';
import { LIST_KEY } from '../src/lib/device-list';
import { LAST_KEY } from '../src/lib/last-run';
import { mountApp, NOT_LISTED, type App, type AppOptions } from '../src/ui/app';
import { questionText } from '../src/ui/list';
import { ANN, BOB, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
const body = () => html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
let app: App;
let acc: ReturnType<typeof fakeAccount>;

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = (sel: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(sel)];
const byName = (name: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const later = async (n = 4) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const entries = (root: ParentNode = document) => $$('.tried-list li', root).map((li) => li.dataset.form);
const stored = () => JSON.parse(localStorage.getItem(LIST_KEY) ?? 'null') as string[] | null;
const question = (root: ParentNode = document) => $('.browser-question', root).textContent;
const asked = (root: ParentNode = document) => !$('.browser-question-actions', root).hidden;

let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);

const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = body();
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), account: acc.link, ...opts });
  return app;
};
const hidden = (opts: AppOptions = {}) => mount({ account: undefined, signIn: true, mayBeSignedIn: true, ...opts });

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
  delete window.hintwise;
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
  delete window.hintwise;
});

describe('R5.F1-2 a hidden load answered "nobody" does not announce the goals the browser already held', () => {
  it('the named case, PE: AAB and ABABB on the device, AABB run before the answer: only what AABB adds is announced, and goal_solved is sent for it alone', async () => {
    const sent: string[] = [];
    window.hintwise = { track: (name, props) => void sent.push(`${name} ${JSON.stringify(props ?? {})}`) };
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    hidden();
    await app.run('AABB');
    app.connect(acc.link);
    await settle();
    expect(entries().sort()).toEqual(['AAB', 'AABB', 'ABABB']);
    // AABB solves nothing the browser did not already hold (G1, G2, G5, G6 are AAB's and ABABB's).
    expect($('.goal-status').textContent).toBe('');
    expect(sent.filter((s) => s.startsWith('goal_solved'))).toEqual([]);
  });

  it('the nearest case: an early run that solves a new goal is still announced, that goal alone; another form: no early run, nothing announced', async () => {
    const sent: string[] = [];
    window.hintwise = { track: (name, props) => void sent.push(`${name} ${JSON.stringify(props ?? {})}`) };
    localStorage.setItem(LIST_KEY, '["ABB"]');
    hidden();
    await app.run('AABAB');
    app.connect(acc.link);
    await settle();
    // AABAB solves G2 and G4, which ABB does not; ABB's G1 is not news.
    expect($('.goal-status').textContent).toBe('Goal solved: Use more A than B, and still climb; Never two B\'s in a row, +20 or better.');
    expect(sent.filter((s) => s.startsWith('goal_solved'))).toEqual(['goal_solved {"goal":"G2"}', 'goal_solved {"goal":"G4"}']);
    sent.length = 0;
    localStorage.setItem(LIST_KEY, '["ABB","ABABB"]');
    hidden();
    app.connect(acc.link);
    await settle();
    expect($('.goal-status').textContent).toBe('');
    expect(sent.filter((s) => s.startsWith('goal_solved'))).toEqual([]);
  });
});

describe("R5.F1-1 with Manager's P9b and P9d: a held mark left on an entry is a fresh link only while this page's sign-in is pending", () => {
  async function annOpensAndLeaves() {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB');
    const entry = { ...(history.state as Record<string, unknown>) };
    history.replaceState(null, '', '#/about');
    await app.route('#/about');
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    return entry;
  }

  it('the named case, PA (P9b): Bob signs in, reloads and goes Back to the AAB entry: nothing is saved to Bob, and he is asked', async () => {
    const entry = await annOpensAndLeaves();
    acc.signIn(BOB);
    await settle();
    // The reload: a new page load, Bob's session stored and answered.
    history.replaceState(null, '', '#/about');
    mount({ signIn: true, mayBeSignedIn: true });
    await app.route('#/about');
    await settle();
    history.replaceState(entry, '', '#/p/AAB');
    await app.route('#/p/AAB');
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.goal-status').textContent).toBe('');
    expect(question()).toBe(questionText(1));
    expect($('.result-not-listed')?.textContent).toBe(NOT_LISTED);
  });

  it('another form, PA2 (P9d): signed out, Ann removes AAB, reloads and goes Back: the Remove sticks', async () => {
    const entry = await annOpensAndLeaves();
    history.replaceState(null, '', '#/');
    await app.route('#/');
    byName('Remove AAB').click();
    expect(stored()).toBeNull();
    mount({ signIn: true });
    await app.route('#/');
    await settle();
    history.replaceState(entry, '', '#/p/AAB');
    await app.route('#/p/AAB');
    expect(stored()).toBeNull();
  });

  it('the nearest case (R4.F1-2): the held entry reloaded before the answer still keeps its pattern, signed out and signed in', async () => {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB');
    const entry = history.state as Record<string, unknown>;
    mount({ account: undefined, signIn: true });
    history.replaceState(entry, '', '#/p/AAB');
    await app.route('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    localStorage.clear();
    acc.startAs(ANN);
    history.replaceState(null, '', '#/p/ABB');
    mount({ account: undefined, signIn: true, mayBeSignedIn: true });
    await app.route('#/p/ABB');
    const e2 = history.state as Record<string, unknown>;
    mount({ account: undefined, signIn: true, mayBeSignedIn: true });
    history.replaceState(e2, '', '#/p/ABB');
    await app.route('#/p/ABB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
  });
});

describe('R5.F1-3 a held run of a pattern this browser holds says it is not in the list', () => {
  it('the named case, PB: Bob types ABABB (Ann\'s, on the device) before the answer: after it, "not in your list" under it; after Keep too; Run saves it', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    acc.startAs(BOB);
    hidden();
    await app.run('ABABB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.result-not-listed')?.textContent).toBe(NOT_LISTED);
    expect(question()).toBe(questionText(2));
    byName('Keep them on this browser').click();
    expect($('.result-not-listed')?.textContent).toBe(NOT_LISTED);
    $<HTMLInputElement>('#pattern').value = 'ABABB';
    byName('Run').click();
    await settle();
    expect(acc.saved(BOB)).toEqual(['ABABB']);
  });

  it('the nearest case: a held run of a new pattern is saved and has no line; another form: the account already has the browser pattern: no line either', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.db.set(BOB.id, { patterns: new Map([['AAB', 'x']]), visit: null });
    acc.startAs(BOB);
    hidden();
    await app.run('AABB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(BOB)).toEqual(['AAB', 'AABB']);
    expect($('.result-not-listed')).toBeNull();
    acc.signIn(null);
    await settle();
    acc.startAs(BOB);
    hidden();
    await app.run('AAB');
    app.connect(acc.link);
    await settle();
    expect($('.result-not-listed')).toBeNull();
    expect(asked()).toBe(false);
  });
});

describe('R5.F1-4 My data waits for sign-in on a load that may be someone\'s', () => {
  it('the named case, PF: Bob\'s session stored, Ann\'s two patterns on the device: My data counts nothing and offers no Clear until the answer, then shows Bob\'s data', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    acc.startAs(BOB);
    hidden();
    await app.route('#/data');
    expect($('.data-summary').textContent).toBe('Loading your data...');
    expect(byName('Clear the patterns on this device')).toBeUndefined();
    expect($('.data').textContent).not.toMatch(/2 patterns/);
    app.connect(acc.link);
    await settle();
    expect($('.data').textContent).toContain('Signed in as bob@example.com');
  });

  it('the nearest case: with no stored session My data counts the browser at once; another form: a stale session answered "nobody" then counts it', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    mount({ account: undefined, signIn: true });
    await app.route('#/data');
    expect($('.data-summary').textContent).toBe('2 patterns are saved on this device.');
    hidden();
    await app.route('#/data');
    expect($('.data-summary').textContent).toBe('Loading your data...');
    app.connect(acc.link);
    await settle();
    expect($('.data-summary').textContent).toBe('2 patterns are saved on this device.');
    expect(byName('Clear the patterns on this device')).toBeTruthy();
  });
});

describe('R5.F1-5 the mutants that matter', () => {
  it('F4: after a hidden load answered "nobody", another tab\'s write is drawn here (R2.1-2 holds for that page)', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    hidden();
    app.connect(acc.link);
    await settle();
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(entries().sort()).toEqual(['AAB', 'ABB']);
  });

  it('F5: before sign-in answers on a hidden load, another tab\'s write draws nothing', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    hidden();
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(entries()).toEqual([]);
    expect($('.tried .loading').textContent).toBe('Loading your patterns...');
    // Nor counted: AAB and ABB would solve two goals.
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
  });

  it("F20: tab 2's yes leaves out the patterns tab 1's yes is taking: Bob in tab 2 gets AABB only", async () => {
    if (typeof BroadcastChannel !== 'function') return;
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    document.body.innerHTML = '<div id="t1"></div><div id="t2"></div>';
    const t1 = document.getElementById('t1')!;
    const t2 = document.getElementById('t2')!;
    mountApp(t1, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    const app2 = mountApp(t2, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    await settle();
    acc.holding.add('save');
    byName('Add them', t1).click();
    await later();
    acc.signIn(null);
    await settle();
    await app2.run('AABB');
    acc.signIn(BOB);
    await settle();
    await later();
    expect(question(t2)).toBe(questionText(1));
    byName('Add them', t2).click();
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect(acc.saved(BOB)).toEqual(['AABB']);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
  });

  it("F30: Ann's yes refused as full after Bob signed in: Bob's question is drawn again with the patterns back", async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
    acc.startAs(ANN);
    mount();
    await settle();
    acc.db.set(ANN.id, { patterns: new Map(forms.map((f) => [f, 'x'])), visit: null });
    acc.holding.add('save');
    byName('Add them').click();
    await settle();
    // Bob signs in while Ann's save waits; it answers "full" with Ann's token.
    acc.signIn(BOB);
    await settle();
    expect(asked()).toBe(false);
    acc.startAs(ANN);
    acc.holding.clear();
    acc.release();
    await settle();
    acc.startAs(BOB);
    expect(question()).toBe(questionText(2));
    expect(acc.saved(BOB)).toEqual([]);
    expect($('.account-note').textContent).not.toContain(FULL_MESSAGE);
  });
});

/** The supabase-js surface main.ts and the panel use, with `getSession` answering only when the test says. */
function slowClient(session: Session | null) {
  let answer!: () => void;
  const answered = new Promise<void>((r) => (answer = r));
  const empty = { data: [], error: null };
  // Each request carries its person's token (D-81): `setHeader` on every builder.
  const one: Record<string, unknown> = { setHeader: () => one, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  const call: Record<string, unknown> = { setHeader: () => call, range: () => call, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  const query = { select: () => query, order: () => query, eq: () => query, range: () => query, setHeader: () => query, maybeSingle: () => one, upsert: () => ({ setHeader: async () => ({ error: null }) }), then: (ok: (v: unknown) => unknown) => Promise.resolve(empty).then(ok) };
  const client = {
    auth: {
      signInWithOAuth: vi.fn(),
      verifyOtp: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => {
        await answered;
        return { data: { session }, error: null };
      }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => query),
    rpc: vi.fn(() => call),
  };
  return { client, answer };
}

describe("R5.F1-5 F27 and F29: main.ts decides from the address and the storage what shows before sign-in answers", () => {
  async function start(search: string, sessionKey: boolean, last: string | null = null) {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const fake = slowClient(sessionKey || search ? ({ access_token: 't', user: { id: BOB.id, email: BOB.email } as User } as Session) : null);
    vi.doMock('../src/lib/supabase', async (orig) => ({ ...(await orig<typeof import('../src/lib/supabase')>()), getSupabase: () => fake.client }));
    document.body.innerHTML = body();
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    if (sessionKey) localStorage.setItem('sb-auth-auth-token', '{}');
    if (last) sessionStorage.setItem(LAST_KEY, last);
    history.replaceState(null, '', `/${search}`);
    await import('../src/main');
    await vi.waitFor(() => expect(fake.client.auth.getSession).toHaveBeenCalled());
    await later();
    return fake;
  }
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('../src/lib/supabase');
  });

  it('F27, the named case: a Google return (?code=, no session stored yet): before sign-in answers, nothing of the browser shows', async () => {
    const fake = await start('?code=abc', false);
    expect(entries()).toEqual([]);
    expect($('.tried .loading').textContent).toBe('Loading your patterns...');
    expect($('.reveal')).toBeNull();
    fake.answer();
    await vi.waitFor(() => expect(question()).toBe(questionText(2)));
  });

  it('another form: an emailed link coming back (?token_hash=) hides it too; and a stored session does', async () => {
    let fake = await start('?token_hash=t&type=email', false);
    expect(entries()).toEqual([]);
    fake.answer();
    localStorage.clear();
    fake = await start('', true);
    expect(entries()).toEqual([]);
    expect($('.tried .loading').textContent).toBe('Loading your patterns...');
    fake.answer();
  });

  it('F29, the nearest case: a build with sign-in, no session stored and no sign-in coming back: the browser\'s list shows at once, before sign-in answers', async () => {
    const fake = await start('', false);
    expect(entries().sort()).toEqual(['AAB', 'ABABB']);
    expect($('.tried .loading')).toBeNull();
    expect($('.goal-count').textContent).toMatch(/^[1-6] of 6/);
    fake.answer();
  });
});

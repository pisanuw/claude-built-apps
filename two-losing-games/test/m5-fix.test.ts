// @vitest-environment jsdom
/**
 * Milestone 5's fix after Manager's REJECT at 7d6ac04 (acceptance/m5.md): a run the page itself brings back across a
 * sign-in (AC-32's restored run, J1 and K2) or one held before sign-in answers whose pattern is this browser's (K3) is
 * never saved by itself, and nothing of the browser shows before sign-in answers on a load that may be someone's
 * (R5.1-5). Then review-m5-r1's minors: R5.1-1 to R5.1-4, R5.1-6 and R5.1-7. Each with its named case, the nearest
 * case the old code got right, and another form of the input.
 */
import { readFileSync } from 'node:fs';
import type { Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_MESSAGE } from '../src/core/list';
import { allStrategyForms } from '../src/core/strategy';
import { LIST_KEY } from '../src/lib/device-list';
import { LAST_KEY } from '../src/lib/last-run';
import { mountApp, NOT_ADDED, type App, type AppOptions } from '../src/ui/app';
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
const note = () => $('.account-note').textContent;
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

/** The supabase-js surface main.ts and the panel use: a stored session, an empty list, and every upsert recorded. */
function fakeClient(session: Session | null) {
  const upserts: unknown[] = [];
  const empty = { data: [], error: null };
  // Each request carries its person's token (D-81): `setHeader` on every builder.
  const one: Record<string, unknown> = { setHeader: () => one, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  const call: Record<string, unknown> = { setHeader: () => call, range: () => call, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  const query = {
    select: () => query,
    order: () => query,
    eq: () => query,
    range: () => query,
    setHeader: () => query,
    maybeSingle: () => one,
    upsert: (rows: unknown) => {
      upserts.push(rows);
      return { setHeader: async () => ({ error: null }) };
    },
    then: (ok: (v: unknown) => unknown) => Promise.resolve(empty).then(ok),
  };
  const client = {
    auth: {
      signInWithOAuth: vi.fn(),
      verifyOtp: vi.fn(),
      signOut: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => query),
    rpc: vi.fn(() => call),
  };
  return { client, upserts };
}
const sessionOf = (id: string, email: string) => ({ access_token: 'tok', user: { id, email } as User }) as Session;

describe("AC-55 (Manager's REJECT): a run the page brings back across a sign-in is shown, not saved by itself", () => {
  async function comeBack(who: Session, last: string, device: string[]) {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const fake = fakeClient(who);
    vi.doMock('../src/lib/supabase', async (orig) => ({ ...(await orig<typeof import('../src/lib/supabase')>()), getSupabase: () => fake.client }));
    document.body.innerHTML = body();
    if (device.length > 0) localStorage.setItem(LIST_KEY, JSON.stringify(device));
    sessionStorage.setItem(LAST_KEY, last);
    history.replaceState(null, '', '/?code=abc');
    await import('../src/main');
    await vi.waitFor(() => expect($('.hw-signin-person')).not.toBeNull());
    await later(6);
    return fake;
  }
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock('../src/lib/supabase');
  });

  it("J1, the named case: Ann leaves ABABB on screen and Bob comes back from Google: ABABB is shown again, nothing is saved, and Bob is asked about both", async () => {
    const fake = await comeBack(sessionOf(BOB.id, BOB.email!), 'ABABB/1', ['AAB', 'ABABB']);
    expect(location.hash).toBe('#/p/ABABB');
    expect($('.result-pattern').textContent).toBe('ABABB');
    expect(fake.upserts).toEqual([]);
    expect(question()).toBe(questionText(2));
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect($('.goal-status').textContent).toBe('');
    expect((history.state as { ran?: string }).ran).toBe('ABABB');
  });

  it('K2, another form: a sinking "New luck" run (AB, seed 549561) comes back: shown with its seed, not saved', async () => {
    const fake = await comeBack(sessionOf(BOB.id, BOB.email!), 'AB/549561', ['ABB', 'AB']);
    expect(location.hash).toBe('#/p/AB/549561');
    expect($('.result-pattern').textContent).toBe('AB');
    expect(fake.upserts).toEqual([]);
    expect(question()).toBe(questionText(2));
  });

  it("the nearest case, K1: Ann's own Google return shows her run again (AC-32), and ABABB is in her question; a run not in this browser's list is not saved either and says so", async () => {
    let fake = await comeBack(sessionOf(ANN.id, ANN.email!), 'ABABB/1', ['AAB', 'ABABB']);
    expect($('.result-pattern').textContent).toBe('ABABB');
    expect(question()).toBe(questionText(2));
    expect(fake.upserts).toEqual([]);
    localStorage.clear();
    sessionStorage.clear();
    fake = await comeBack(sessionOf(ANN.id, ANN.email!), 'AABB/3', []);
    expect($('.result-pattern').textContent).toBe('AABB');
    expect(fake.upserts).toEqual([]);
    expect($('.result-not-listed')).toBeTruthy();
  });
});

describe('AC-55 K3 and R5.1-5: before sign-in answers on a load that may be someone\'s', () => {
  const pending = (opts: AppOptions = {}) => mount({ account: undefined, signIn: true, mayBeSignedIn: true, ...opts });

  it("K3, the named case: Bob's session is stored and Ann's patterns are on the device: nothing of them is shown, counted or revealed, and a run of one of them waits for the question", async () => {
    const sent: string[] = [];
    window.hintwise = { track: (name) => void sent.push(name) };
    localStorage.setItem(LIST_KEY, '["AAB","ABABB"]');
    acc.startAs(BOB);
    pending();
    expect(entries()).toEqual([]);
    expect($('.tried .loading').textContent).toBe('Loading your patterns...');
    expect($('.goal-count').textContent).toBe('0 of 6 solved');
    expect($('.reveal')).toBeNull();
    expect($('.share-challenge').hidden).toBe(true);
    expect(sent).toEqual([]);
    // Runs before the answer: one of the browser's patterns (typed) and a new one.
    await app.run('ABABB');
    await app.run('AABB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(BOB)).toEqual(['AABB']);
    expect(question()).toBe(questionText(2));
    expect(stored()).toEqual(['AAB', 'ABABB']);
  });

  it("the nearest case, M4's H1: a fresh link opened while signed in, not in this browser's list, still goes to the account and never to the device", async () => {
    acc.startAs(ANN);
    history.replaceState(null, '', '#/p/ABB');
    pending();
    await app.route('#/p/ABB');
    app.connect(acc.link);
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(stored()).toBeNull();
  });

  it('another form: the stored session is stale and sign-in answers nobody: the browser\'s list is drawn then, and a waiting run joins it', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    pending();
    await app.run('AABB');
    expect(entries()).toEqual([]);
    app.connect(acc.link);
    await settle();
    expect(entries().sort()).toEqual(['AAB', 'AABB']);
    expect(stored()).toEqual(['AAB', 'AABB']);
    expect($('.tried .loading')).toBeNull();
  });

  it('why_shown once per person per page: the browser and the account both hold a climber, and one load sends it once', async () => {
    const sent: string[] = [];
    window.hintwise = { track: (name) => void sent.push(name) };
    localStorage.setItem(LIST_KEY, '["ABB"]');
    acc.db.set(ANN.id, { patterns: new Map([['ABABB', 'x']]), visit: null });
    acc.startAs(ANN);
    pending();
    app.connect(acc.link);
    await settle();
    expect($('.reveal')).toBeTruthy();
    expect(sent.filter((n) => n === 'why_shown')).toHaveLength(1);
    // Ann out and in again on this page: the reveal is drawn anew, and not counted again for her.
    localStorage.clear();
    acc.signIn(null);
    await settle();
    expect($('.reveal')).toBeNull();
    acc.signIn(ANN);
    await settle();
    expect($('.reveal')).toBeTruthy();
    expect(sent.filter((n) => n === 'why_shown')).toHaveLength(1);
  });
});

describe('R5.1-4 each saved row names its person (with D-81: and goes with that person\'s token)', () => {
  it("the named case, L1: Ann is asked; Bob's session lands in this tab unheard; \"Add them\" goes with the token Ann's event carried: Ann gets them, Bob nothing", async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.storeOnly(BOB);
    byName('Add them').click();
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(acc.calls.filter((c) => c.startsWith('save'))).toEqual([`save ${ANN.id}`]);
  });

  it('the nearest case: with no change of session the yes saves to Ann; another form: a single run saved after the swap goes to Ann too', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    byName('Add them').click();
    await settle();
    expect(acc.saved(ANN)).toEqual(['AAB']);
    acc.storeOnly(BOB);
    await app.run('ABB');
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
  });

  it("another form: no token is Ann's any more (storage is Bob's and her event's session has gone): the yes and a run are refused unsent, nobody gets them, and Ann's lines say so", async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.storeOnly(BOB);
    acc.dropCarried();
    byName('Add them').click();
    await settle();
    expect(acc.saved(BOB)).toEqual([]);
    expect(acc.saved(ANN)).toEqual([]);
    expect(stored()).toEqual(['AAB', 'ABB']);
    expect(note()).toBe(`${NOT_ADDED} Try again`);
    await app.run('AABB');
    await settle();
    expect($('.result-not-saved')).toBeTruthy();
    expect(acc.calls.filter((c) => c.startsWith('save'))).toEqual(['save anon', 'save anon']);
  });
});

describe('R5.1-1 "Delete my data in this app" while a yes is on its way', () => {
  async function yesOnItsWay() {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    byName('Add them').click();
    await settle();
    await app.route('#/data');
    await settle();
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
  }

  it('the named case, P1: the delete waits for the yes to answer; then it deletes, and nothing comes back', async () => {
    await yesOnItsWay();
    expect(acc.calls.filter((c) => c.startsWith('deleteMyData'))).toEqual([]);
    acc.holding.clear();
    acc.release();
    await settle();
    await settle();
    expect(acc.calls.filter((c) => c.startsWith('deleteMyData'))).toHaveLength(1);
    expect(acc.saved(ANN)).toEqual([]);
    expect($('.data-status').textContent).toBe('Deleted 2 patterns. Your list is empty.');
    await app.route('#/');
    expect(entries()).toEqual([]);
    expect(stored()).toBeNull();
  });

  it('the nearest case, P1c: the yes answers before the delete is pressed: the same end; another form: Ann signs out and Bob in while it waits: nothing of Bob is deleted', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    byName('Add them').click();
    await settle();
    await app.route('#/data');
    await settle();
    byName('Delete my data in this app').click();
    byName('Yes, delete').click();
    await settle();
    expect(acc.saved(ANN)).toEqual([]);
    expect(stored()).toBeNull();
    // Another form.
    acc.db.set(BOB.id, { patterns: new Map([['B', 'x']]), visit: null });
    await yesOnItsWay();
    acc.signIn(null);
    acc.signIn(BOB);
    await settle();
    acc.holding.clear();
    acc.release();
    await settle();
    await settle();
    expect(acc.saved(BOB)).toEqual(['B']);
    expect(acc.calls.filter((c) => c === `deleteMyData ${BOB.id}`)).toEqual([]);
  });
});

describe('R5.1-2 a yes the full account refuses', () => {
  it('the named case, P5: the note offers "Try again"; after room is made, it adds on the same yes', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    // Another device fills the account after the question.
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
    acc.db.set(ANN.id, { patterns: new Map(forms.map((f) => [f, 'x'])), visit: null });
    byName('Add them').click();
    await settle();
    expect(note()).toBe(`${FULL_MESSAGE} ${NOT_ADDED} Try again`);
    expect(stored()).toEqual(['AAB', 'ABB']);
    acc.db.get(ANN.id)!.patterns.delete(forms[0]);
    acc.db.get(ANN.id)!.patterns.delete(forms[1]);
    byName('Try again', $('.account-note')).click();
    await settle();
    expect(acc.saved(ANN)).toContain('ABB');
    expect(stored()).toBeNull();
    expect(note()).toBe('');
  });

  it('the nearest case: a failed (not full) adding keeps its "Try again" as before; another form: the full line survives a Remove of another entry', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.db.set(ANN.id, { patterns: new Map([['B', 'x']]), visit: null });
    acc.startAs(ANN);
    acc.failing.add('save');
    mount();
    await settle();
    byName('Add them').click();
    await settle();
    expect(note()).toBe(`${NOT_ADDED} Try again`);
    acc.failing.clear();
    const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 499);
    for (const f of forms) acc.db.get(ANN.id)!.patterns.set(f, 'x');
    byName('Try again', $('.account-note')).click();
    await settle();
    expect(note()).toBe(`${FULL_MESSAGE} ${NOT_ADDED} Try again`);
    byName('Remove B').click();
    await settle();
    expect(note()).toBe(`${FULL_MESSAGE} ${NOT_ADDED} Try again`);
  });
});

describe('R5.1-6 the guards that survived every test', () => {
  it("(1) M2: Bob's yes reads the browser without the patterns Ann's yes is taking: Bob gets AABB only", async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    acc.holding.add('save');
    byName('Add them').click();
    await settle();
    acc.signIn(null);
    await settle();
    await app.run('AABB');
    acc.signIn(BOB);
    await settle();
    expect(question()).toBe(questionText(1));
    byName('Add them').click();
    acc.holding.clear();
    acc.release();
    await settle();
    await settle();
    expect(acc.saved(BOB)).toEqual(['AABB']);
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
  });

  it("(2) M26 and (3) M25: Ann's copy boxes (no clipboard) are emptied at the change of person: no pattern, seed or drift of hers for Bob", async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined });
    acc.startAs(ANN);
    mount({ newSeed: () => 4242 });
    await settle();
    await app.run('ABABB');
    byName('New luck').click();
    await settle();
    byName('Copy link to this pattern').click();
    byName('Challenge a friend').click();
    await settle();
    expect($<HTMLTextAreaElement>('.share-pattern .copy-box').value).toContain('ABABB/4242');
    expect($<HTMLTextAreaElement>('.share-challenge .copy-box').value).toContain('+65.2');
    acc.signIn(BOB);
    await settle();
    for (const sel of ['.share-pattern .copy-box', '.share-challenge .copy-box']) {
      expect($<HTMLTextAreaElement>(sel).value, sel).toBe('');
      expect($<HTMLTextAreaElement>(sel).hidden, sel).toBe(true);
    }
  });

  it('(4) M15: "Keep them on this browser" sticks for the person: a later save that redraws the list does not bring the question back', async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    byName('Keep them on this browser').click();
    await app.run('ABB');
    await settle();
    expect(acc.saved(ANN)).toEqual(['ABB']);
    expect(asked()).toBe(false);
  });

  it("(6) M19: another tab's yes empties the browser: this tab's question goes when it hears the storage change", async () => {
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    mount();
    await settle();
    expect(asked()).toBe(true);
    localStorage.removeItem(LIST_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(asked()).toBe(false);
  });
});

describe('R5.1-7 a held mark left on another entry', () => {
  it('the named case: #/p/AAB opened, left for About before sign-in answers; AAB added, then removed; back on its entry, it is not put back', async () => {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB');
    const aabEntry = history.state as Record<string, unknown>;
    expect(typeof aabEntry.held).toBe('string');
    history.replaceState(null, '', '#/about');
    await app.route('#/about');
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    history.replaceState(null, '', '#/');
    await app.route('#/');
    byName('Remove AAB').click();
    expect(stored()).toBeNull();
    // Back to the AAB entry, its state as it was left.
    history.replaceState(aabEntry, '', '#/p/AAB');
    await app.route('#/p/AAB');
    expect(stored()).toBeNull();
    expect($('.result-not-listed')).toBeTruthy();
  });

  it('the nearest case: a held entry of this page met again before sign-in answers is still a fresh link; another form: a held mark of another page load (a reload) is one too', async () => {
    history.replaceState(null, '', '#/p/AAB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/AAB');
    await app.route('#/p/AAB');
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['AAB']);
    localStorage.clear();
    history.replaceState({ ran: 'ABB', held: 'another-load' }, '', '#/p/ABB');
    mount({ account: undefined, signIn: true });
    await app.route('#/p/ABB');
    app.connect(acc.link);
    await settle();
    expect(stored()).toEqual(['ABB']);
  });
});

describe('R5.1-3 a second tab of this browser hears a yes on its way', () => {
  it('the named case, P2: two tabs ask Ann; she says yes in tab 1 (held); Ann out, Bob in: tab 2 does not ask Bob about them, and on the answer they are gone from both', async () => {
    if (typeof BroadcastChannel !== 'function') return;
    localStorage.setItem(LIST_KEY, '["AAB","ABB"]');
    acc.startAs(ANN);
    document.body.innerHTML = '<div id="t1"></div><div id="t2"></div>';
    const t1 = document.getElementById('t1')!;
    const t2 = document.getElementById('t2')!;
    mountApp(t1, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    mountApp(t2, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    await settle();
    expect(question(t2)).toBe(questionText(2));
    acc.holding.add('save');
    byName('Add them', t1).click();
    await later();
    expect(asked(t2)).toBe(false);
    acc.signIn(null);
    acc.signIn(BOB);
    await settle();
    await later();
    expect(asked(t2)).toBe(false);
    expect(asked(t1)).toBe(false);
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect(acc.saved(ANN)).toEqual(['AAB', 'ABB']);
    expect(acc.saved(BOB)).toEqual([]);
    expect(asked(t2)).toBe(false);
  });

  it("the nearest case: one tab, as before (D-63); another form: tab 1's yes fails: tab 2 hears it and asks again", async () => {
    if (typeof BroadcastChannel !== 'function') return;
    localStorage.setItem(LIST_KEY, '["AAB"]');
    acc.startAs(ANN);
    acc.failing.add('save');
    document.body.innerHTML = '<div id="t1"></div><div id="t2"></div>';
    const t1 = document.getElementById('t1')!;
    const t2 = document.getElementById('t2')!;
    mountApp(t1, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    mountApp(t2, { yieldToPaint: () => Promise.resolve(), account: acc.link });
    await settle();
    acc.holding.add('save');
    byName('Add them', t1).click();
    await later();
    expect(asked(t2)).toBe(false);
    acc.holding.clear();
    acc.release();
    await settle();
    await later();
    expect(question(t2)).toBe(questionText(1));
  });
});

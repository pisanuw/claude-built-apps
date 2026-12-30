// @vitest-environment jsdom
/**
 * Milestone 6: the findings carried from milestones 4 and 5 (build/review-index.md): R4.1-2 (a challenge's verdict
 * dropped the focus), R5.F1-1 (a write from a tab that was behind made another tab start afresh), R5.F1-2 (a page back
 * from the back-forward cache kept the deleted "More programs" bets and saved rows) and R5.F1-3 (applySaved's open-bet
 * return). The same two-tab harness as m5-r1 to m5-r3; each case has its nearest case beside it.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { encodeProgram } from '../src/core/challenge';
import { moreOrder, todaysFive } from '../src/core/day';
import { MSG, runEndWords } from '../src/core/messages';
import type { Program } from '../src/core/program';
import { judge as judgeHere, type Verdict } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import { dayKeyOf, readDay, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { moreKeyOf, readMore } from '../src/lib/more-store';
import { enqueue, rowOfDaily, type ResultRow } from '../src/lib/saves';
import { mountApp, type Person, type Track } from '../src/ui/app';
import type { Judge, Judged } from '../src/ui/judge';
import { lastTurnShown, type Schedule } from '../src/ui/run';
import { startSession } from '../src/ui/session';
import { memDb } from './cloud-fake';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const inner = body.replace(/^\s*<div id="app">/, '').replace(/<\/div>\s*$/, '');
const bank = loadBank();
const NOW = Date.parse('2026-12-26T12:00:00Z');
const TODAY = todaysFive(bank, 1);
const ids = TODAY.map((p) => p.id);
const noClock: Schedule = () => () => undefined;
const A: Person = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com' };
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};
const instantJudge: Judge = (p) => ({ result: Promise.resolve({ kind: 'verdict', verdict: judgeHere(p) }), cancel: () => undefined });
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
/** A storage event as another tab's write or removal of `key` would send. */
const heard = (key: string, store: KV) => window.dispatchEvent(new StorageEvent('storage', { key, newValue: store.get(key) }));
const right = (k: number) => judgeHere(TODAY[k].program).kind === 'stops';

interface TabOpts {
  person?: Person | null;
  fetch?: typeof fetch;
  track?: Track;
  signInStored?: boolean;
  signInWait?: Schedule;
  /** The record check's 3-second wait (never ending by default). */
  recordWait?: Schedule;
  /** Runs shown turn by turn on this timer (by default reduced motion: no run shown). */
  schedule?: Schedule;
}

/** One tab: a session on `root` over `store`, with a fake sign-in the test tells of each change. */
function tab(root: HTMLElement, store: KV, db: ReturnType<typeof memDb>, o: TabOpts = {}) {
  const crowd: Crowd = { record: async () => ({ stops: 1, forever: 0 }), tally: async () => ({ stops: 1, forever: 0 }) };
  let notify: ((p: Person | null) => void) | null = null;
  let deleteFetch: typeof fetch | null = null;
  const downloads: string[] = [];
  const session = startSession({
    root,
    store,
    fetch: o.fetch,
    signInStored: o.signInStored,
    signInWait: o.signInWait,
    app: {
      now: () => NOW,
      clock: noClock,
      reducedMotion: () => o.schedule === undefined,
      schedule: o.schedule ?? (() => () => undefined),
      crowd,
      recordWait: o.recordWait ?? (() => () => undefined),
      track: o.track ?? (() => undefined),
      judge: instantJudge,
      download: (_n, t) => void downloads.push(t),
    },
  });
  const attach = () =>
    session.attach({
      onAuth: (cb) => ((notify = cb), cb(o.person ?? null), () => (notify = null)),
      mountSignIn: (_h, f) => ((deleteFetch = f), () => undefined),
      cloudFor: (p) => supabaseCloud(db.client, p.id),
    });
  if (o.signInStored === undefined) attach();
  const btn = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name);
  const press = (name: string) => {
    const b = btn(name);
    if (!b) throw new Error(`no "${name}" in ${root.querySelector('main')?.textContent}`);
    b.click();
  };
  const text = (sel: string) => root.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  return {
    session,
    attach,
    press,
    btn,
    text,
    root,
    downloads,
    notify: (p: Person | null) => notify?.(p),
    deleteFetch: () => deleteFetch!,
    /** Bets today's program on "It stops", skips the bonus, and goes on. */
    bet(next = true) {
      press('It stops');
      press(MSG.justRun);
      if (next && btn('Next program')) press('Next program');
    },
  };
}

function oneRoot() {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = body;
  return document.getElementById('app')!;
}
function twoRoots() {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = body + `<div id="app2">${inner}</div>`;
  return [document.getElementById('app')!, document.getElementById('app2')!] as const;
}
/** "Delete my history" on My record in tab `t` (the route is the window's, so both tabs go there). */
async function deleteHistory(t: ReturnType<typeof tab>) {
  go('#/stats');
  await settle();
  t.press(MSG.deleteHistory);
  (t.root.querySelector('.delete-confirm') as HTMLButtonElement).click();
  await settle();
}

beforeEach(() => {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = '';
});

/** A persisted pageshow: the page is back from the back-forward cache, where it heard no storage event. */
const pageBack = (persisted = true) => {
  const ev = new Event('pageshow') as PageTransitionEvent;
  Object.defineProperty(ev, 'persisted', { value: persisted });
  window.dispatchEvent(ev);
};

const betOf = (k: number, side: 'stops' | 'forever' = 'stops'): Bet => {
  const correct = side === 'stops' ? right(k) : !right(k);
  return { id: ids[k], side, stake: 10, correct, bonus: null, bonusCorrect: null, chipsDelta: correct ? 10 : -10, at: '2026-12-26T09:00:00.000Z' };
};
/** A's row of program `k` from another device. */
const rowOf = (k: number, side: 'stops' | 'forever'): ResultRow => rowOfDaily(betOf(k, side), 1);
const sides = (s: KV, owner: string) => readDay(s, 1, owner)?.bets.map((b) => [b.id, b.side, b.open === true]) ?? null;
/** The database's copy of program `k` for A becomes the other side (another device's row won it, AC-40). */
function flip(db: ReturnType<typeof memDb>, k: number) {
  const r = db.rows.find((x) => x.user_id === A.id && x.puzzle_id === ids[k])!;
  r.side = r.side === 'stops' ? 'forever' : 'stops';
  r.correct = !r.correct;
  r.chips_delta = -r.chips_delta;
}

describe('R5.F1-1: every writer of the day record takes another tab\'s newer record first', () => {
  /** Tab 1 of A has bet programs 1 and 2; the database's program 1 differs; tab 2 loads with its day's read held. */
  async function twoTabs() {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(r1, store, db, { person: A });
    await settle();
    t1.bet();
    t1.bet();
    await settle();
    flip(db, 0);
    db.hold('daily');
    const t2 = tab(r2, store, db, { person: A });
    await settle();
    return { store, db, t1, t2 };
  }

  it('the day\'s read answers in tab 2 before it hears tab 1\'s open bet: the bet and tab 1\'s bonus step stay', async () => {
    const { store, db, t1 } = await twoTabs();
    t1.press('It stops');
    db.release('daily');
    await settle();
    expect(sides(store, A.id)).toEqual([
      [ids[0], 'forever', false],
      [ids[1], 'stops', false],
      [ids[2], 'stops', true],
    ]);
    heard(dayKeyOf(A.id), store);
    await settle();
    expect(t1.text('#program-heading')).toBe('Program 3 of 5');
    expect(t1.btn(MSG.justRun)).toBeDefined();
    expect(t1.btn('It never stops')).toBeUndefined();
  });

  it('the same with tab 1\'s program 3 settled: it is never offered again, and its bet stays in the record', async () => {
    const { store, db, t1 } = await twoTabs();
    t1.press('It stops');
    t1.press(MSG.justRun);
    db.release('daily');
    await settle();
    heard(dayKeyOf(A.id), store);
    await settle();
    expect(sides(store, A.id)).toEqual([
      [ids[0], 'forever', false],
      [ids[1], 'stops', false],
      [ids[2], 'stops', false],
    ]);
    expect(t1.text('#program-heading')).not.toBe('Program 3 of 5');
  });

  it('nearest case: tab 2 heard tab 1\'s open bet before its read answered: the same three bets, the bonus step stays', async () => {
    const { store, db, t1 } = await twoTabs();
    t1.press('It stops');
    heard(dayKeyOf(A.id), store);
    await settle();
    db.release('daily');
    await settle();
    heard(dayKeyOf(A.id), store);
    await settle();
    expect(readDay(store, 1, A.id)!.bets.length).toBe(3);
    expect(t1.btn(MSG.justRun)).toBeDefined();
  });

  it('a duplicate answer in a tab that is behind goes onto the newer record', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    db.put(A.id, rowOf(0, 'forever'));
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0)], at: 1 }, NOW);
    // A queued row of program 1 goes at load, and its answer is held; the day's read is held throughout.
    enqueue(store, A.id, rowOf(0, 'stops'));
    db.hold('insert');
    db.hold('daily');
    tab(oneRoot(), store, db, { person: A });
    await settle();
    // Another tab bets program 2, and this page does not hear it; then the duplicate answer comes.
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0), betOf(1)], at: 2 }, NOW);
    db.release('insert');
    await settle();
    expect(sides(store, A.id)).toEqual([
      [ids[0], 'forever', false],
      [ids[1], 'stops', false],
    ]);
  });

  it('a late answer to the day\'s read that only brings another tab\'s newer record shows it', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(r1, store, db, { person: A });
    await settle();
    t1.bet();
    await settle();
    // Tab 2's wait ends at once (the read is late), and it shows program 2.
    db.hold('daily');
    const t2 = tab(r2, store, db, { person: A, recordWait: (go) => (go(), () => undefined) });
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    t1.bet();
    await settle();
    db.release('daily');
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 3 of 5');
  });

  it('nearest case: a late answer that changes nothing (no other tab moved on) leaves the screen as it was', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(oneRoot(), store, db, { person: A });
    await settle();
    t1.bet();
    await settle();
    db.hold('daily');
    document.body.innerHTML = '';
    const t2 = tab(oneRoot(), store, db, { person: A, recordWait: (go) => (go(), () => undefined) });
    await settle();
    t2.btn('It stops')!.focus();
    db.release('daily');
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    expect(document.activeElement?.textContent).toBe('It stops');
  });

  it('a sign-out in a tab that missed another tab\'s settle and bet leaves the stored record whole', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    await settle();
    t1.bet();
    t1.press('It stops'); // tab 1's bonus step on program 2
    heard(dayKeyOf('guest'), store);
    await settle();
    // Tab 2 settles that bet and bets program 3; tab 1 hears none of it.
    t2.press(MSG.justRun);
    t2.press('Next program');
    t2.bet(false);
    await settle();
    expect(readDay(store, 1, 'guest')!.bets.length).toBe(3);
    // Tab 1's person changes (a sign-in): its page leaves, and writes nothing shorter.
    db.session = A.id;
    t1.notify(A);
    await settle();
    expect(readDay(store, 1, 'guest')?.bets.length ?? 3).toBe(3);
  });

  it('nearest case: a sign-out at the page\'s own bonus step with nothing elsewhere settles it as "Just run it"', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    t.press('It stops');
    db.session = null;
    t.notify(null);
    await settle();
    const bet = readDay(store, 1, A.id)!.bets[0];
    expect(bet.open).toBeUndefined();
    expect(bet.bonus).toBeNull();
  });
});

describe('R5.F1-2: a page back from the back-forward cache reads the "More programs" bets and the saved rows again', () => {
  async function run(tab2Bets: number) {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    await settle();
    for (let k = 0; k < tab2Bets; k++) t2.bet(k < tab2Bets - 1);
    heard(dayKeyOf('guest'), store);
    go('#/more');
    await settle();
    t2.press('It stops');
    t2.press('Next program');
    heard(moreKeyOf('guest'), store);
    await settle();
    expect(readMore(store, 'guest').played.length).toBe(1);
    // Tab 2 goes into the back-forward cache; tab 1 deletes and bets again.
    await deleteHistory(t1);
    go('#/');
    await settle();
    t1.bet();
    await settle();
    pageBack();
    await settle();
    go('#/more');
    await settle();
    return { store, t1, t2 };
  }

  it('after a delete and as many new daily bets elsewhere, "More programs" offers what the other tab offers', async () => {
    const { store, t1, t2 } = await run(1);
    expect(readMore(store, 'guest').played).toEqual([]);
    expect(t2.text('.card li')).toBe(t1.text('.card li'));
  });

  it('nearest case: fewer new bets elsewhere (a shorter record): the page starts afresh, and offers the same', async () => {
    const { t1, t2 } = await run(2);
    expect(t2.text('.card li')).toBe(t1.text('.card li'));
  });

  it('signed in: the deleted saved rows are read again, so a shared link no longer shows a deleted bet', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const id = 72;
    db.put(A.id, { day: '2026-12-25', puzzle_id: id, mode: 'more', side: 'stops', stake: 10, bonus: null, correct: true, bonus_correct: null, chips_delta: 0 });
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    go(`#/p/${id}`);
    await settle();
    expect(t.btn('It never stops')).toBeUndefined();
    // Another tab deleted the history (its rows went from the database) while this page was away.
    db.rows.splice(0, db.rows.length);
    pageBack(false);
    await settle();
    expect(t.btn('It never stops')).toBeUndefined();
    pageBack();
    await settle();
    go('#/');
    go(`#/p/${id}`);
    await settle();
    expect(t.btn('It never stops')).toBeDefined();
  });
});

describe('R5.F1-3: a duplicate answer never replaces a bet open at its bonus step', () => {
  /** The guest bets program 1; A signs in and bets program 1 (its bonus step), then says "Yes", and the queue is sent. */
  async function setup(settleFirst: boolean) {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    await settle();
    t.bet(false);
    await settle();
    db.session = A.id;
    t.notify(A);
    await settle();
    db.hold('insert');
    t.press('It stops');
    if (settleFirst) t.press(MSG.justRun);
    await settle();
    // Meanwhile A bet program 1 on another device, on the other side; and a row of program 1 is queued in this
    // browser (as a kept guest row would be), sent at "Yes" and refused as a duplicate.
    db.put(A.id, rowOf(0, 'forever'));
    enqueue(store, A.id, rowOf(0, 'stops'));
    t.press(MSG.yes);
    await settle();
    db.release('insert');
    await settle();
    return { store, t };
  }

  it('the open bet stays open, on its side, and the bonus step stays', async () => {
    const { store, t } = await setup(false);
    expect(sides(store, A.id)).toEqual([[ids[0], 'stops', true]]);
    expect(t.btn(MSG.justRun)).toBeDefined();
  });

  it('nearest case: the bet settled first takes the database\'s copy (AC-40)', async () => {
    const { store } = await setup(true);
    expect(sides(store, A.id)).toEqual([[ids[0], 'forever', false]]);
  });
});

describe('R4.1-2: a challenge\'s verdict that comes after the player moved the focus keeps it', () => {
  function handJudge() {
    const calls: Program[] = [];
    const answers: ((j: Judged) => void)[] = [];
    const judge: Judge = (p) => {
      calls.push(p);
      let done!: (j: Judged) => void;
      const result = new Promise<Judged>((r) => (done = r));
      answers.push(done);
      return { result, cancel: () => done({ kind: 'cancelled' }) };
    };
    return { judge, answer: () => answers.shift()!({ kind: 'verdict', verdict: judgeHere(calls[calls.length - 1]) }) };
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
  function page(judge: Judge) {
    history.replaceState(null, '', `#/c/${encodeProgram(F.F1)}`);
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, judge, now: () => NOW, store: memory() });
  }

  it('the focus on "It stops" stays on it', async () => {
    const h = handJudge();
    const app = page(h.judge);
    button('It stops')!.focus();
    h.answer();
    await settle();
    expect(document.activeElement?.textContent).toBe('It stops');
    expect(document.querySelector('.checking')).toBeNull();
    app.stop();
  });

  it('the first turn, opened before the verdict, keeps the focus', async () => {
    const h = handJudge();
    const app = page(h.judge);
    button(MSG.firstTurn)!.click();
    expect(document.activeElement?.className).toBe('first-turn');
    h.answer();
    await settle();
    expect(document.activeElement?.className).toBe('first-turn');
    app.stop();
  });

  it('nearest case: a side chosen before the verdict: the focus goes to the run or the result, as before', async () => {
    const h = handJudge();
    const app = page(h.judge);
    button('It stops')!.click();
    h.answer();
    await settle();
    expect(document.activeElement).not.toBe(document.body);
    expect(main().contains(document.activeElement)).toBe(true);
    app.stop();
  });

  it('nearest case: the focus outside the screen (the menu) stays where it was', async () => {
    const h = handJudge();
    document.body.innerHTML = '';
    const app = page(h.judge);
    const link = document.createElement('a');
    link.href = '#/why';
    link.textContent = 'Why?';
    document.body.prepend(link);
    link.focus();
    h.answer();
    await settle();
    expect(document.activeElement).toBe(link);
    app.stop();
  });

  it('the saved rows answering on "More programs" keep the focus on "It stops"', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    db.hold('select');
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    go('#/more');
    await settle();
    t.btn('It stops')!.focus();
    db.release('select');
    await settle();
    expect(document.activeElement?.textContent).toBe('It stops');
  });
});

const main = () => document.querySelector('main')!;

describe('polish (Manager\'s suggestions at milestones 4 and 5)', () => {
  function mounted(hash: string, o: { signInOffered?: boolean; person?: Person | null } = {}) {
    history.replaceState(null, '', hash);
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const db = memDb();
    if (o.person) db.session = o.person.id;
    return mountApp(document.getElementById('app')!, {
      clock: noClock,
      reducedMotion: () => true,
      now: () => NOW,
      store: memory(),
      recordWait: () => () => undefined,
      signInOffered: o.signInOffered,
      person: o.person ?? null,
      cloud: o.person ? supabaseCloud(db.client, o.person.id) : null,
    });
  }

  it('make: the card first, "Ask the referee" right under it, then the lists', () => {
    const app = mounted('#/make');
    const layout = [...document.querySelector('.mk-layout')!.children].map((c) => c.className);
    expect(layout).toEqual(['mk-card', 'mk-referee', 'mk-form']);
    expect(document.querySelector('.mk-referee button')?.textContent).toBe(MSG.askReferee);
    app.stop();
  });

  it('make: each start has a visible "red starts at" label, and "is … or more" is not followed by a second "or more"', () => {
    const app = mounted('#/make');
    const starts = [...document.querySelectorAll('label.mk-start')];
    expect(starts.map((l) => l.querySelector('.mk-word')?.textContent)).toEqual(['red starts at', 'blue starts at']);
    expect(starts.map((l) => l.querySelector('select')?.id)).toEqual(['mk-start-0', 'mk-start-1']);
    // The example's line 1 is "If blue is 3 or more": the list says "is … or more", then the number, and nothing after.
    const line = document.querySelector('.mk-line .mk-if')!;
    expect((line.querySelector('#mk-l0-op') as HTMLSelectElement).value).toBe('ge');
    expect([...line.children].map((c) => c.textContent).filter((t) => t === 'or more')).toEqual([]);
    expect(document.querySelector('.mk-card .program')?.textContent).toContain('If blue is 3 or more');
    app.stop();
  });

  it('My record signed out, with sign-in in the build: one line says what signing in is for', () => {
    const app = mounted('#/stats', { signInOffered: true });
    expect(document.querySelector('.record-signin')?.textContent).toBe('Sign in to keep this record on any device.');
    app.stop();
  });

  it('nearest cases: no sign-in in the build, or signed in: no such line', async () => {
    let app = mounted('#/stats');
    expect(document.querySelector('.record-signin')).toBeNull();
    app.stop();
    app = mounted('#/stats', { signInOffered: true, person: A });
    await settle();
    expect(document.querySelector('.record-whose')?.textContent).toContain('Signed in as');
    expect(document.querySelector('.record-signin')).toBeNull();
    app.stop();
  });
});

describe('AC-48: a run is announced once, as how it ended, by the page\'s one polite live region', () => {
  /** A timer run by hand: each tick fires the next frame. */
  function handTimer() {
    const queue: (() => void)[] = [];
    return { schedule: ((fn: () => void) => (queue.push(fn), () => undefined)) as Schedule, ticks: () => queue.length, tick: () => queue.shift()?.() };
  }
  const live = () => [...document.querySelectorAll('[aria-live="polite"]')];
  function mountToday(o: { reducedMotion: boolean; schedule?: Schedule; hash?: string }) {
    history.replaceState(null, '', o.hash ?? '#/');
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => o.reducedMotion, schedule: o.schedule, now: () => NOW, store: memory(), judge: instantJudge });
  }
  const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);

  it('Today: nothing while the turns play; once, at the end, how the run ended; the focus on the result heading', () => {
    const t = handTimer();
    const app = mountToday({ reducedMotion: false, schedule: t.schedule });
    expect(live()).toHaveLength(1);
    const said = live()[0];
    expect(said.closest('main')).toBeNull();
    button('It stops')!.click();
    button(MSG.justRun)!.click();
    let frames = 0;
    while (t.ticks() > 0 && document.querySelector('.run-turn')) {
      t.tick();
      frames++;
      if (document.querySelector('.run-turn')) expect(said.textContent).toBe('');
    }
    expect(frames).toBeGreaterThan(1);
    const v = judgeHere(TODAY[0].program);
    expect(said.textContent).toBe(runEndWordsOf(v));
    expect(document.activeElement?.classList.contains('result-heading')).toBe(true);
    // The turn and line are not live, and sit in no live region.
    expect(document.querySelector('.run-turn')).toBeNull();
    app.stop();
    expect(live()).toHaveLength(0);
  });

  it('with reduced motion (no run shown): the same words at once', () => {
    const app = mountToday({ reducedMotion: true });
    button('It stops')!.click();
    button(MSG.justRun)!.click();
    expect(live()[0].textContent).toBe(runEndWordsOf(judgeHere(TODAY[0].program)));
    app.stop();
  });

  it('"Skip to the result" says it once too', () => {
    const t = handTimer();
    const app = mountToday({ reducedMotion: false, schedule: t.schedule });
    button('It stops')!.click();
    button(MSG.justRun)!.click();
    t.tick();
    expect(live()[0].textContent).toBe('');
    button(MSG.skip)!.click();
    expect(live()[0].textContent).toBe(runEndWordsOf(judgeHere(TODAY[0].program)));
    app.stop();
  });

  it('a challenge and a "More programs" bet say how their run ended', async () => {
    let app = mountToday({ reducedMotion: true, hash: `#/c/${encodeProgram(F.F9)}` });
    await settle();
    button('It stops')!.click();
    expect(live()[0].textContent).toBe('The run stops showing at turn 40. It would go on like this for ever.');
    app.stop();
    app = mountToday({ reducedMotion: true, hash: '#/more' });
    button('It stops')!.click();
    expect(live()[0].textContent).not.toBe('');
    app.stop();
  });

  it('"Just run it" on another tab\'s open bet says it; nearest case: reopening a result from the day card says nothing', () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const a = mountApp(r1, { clock: noClock, reducedMotion: () => true, now: () => NOW, store, judge: instantJudge });
    const b = mountApp(r2, { clock: noClock, reducedMotion: () => true, now: () => NOW, store, judge: instantJudge });
    const inA = (name: string) => [...r1.querySelectorAll('button')].find((x) => x.textContent === name)!;
    const inB = (name: string) => [...r2.querySelectorAll('button')].find((x) => x.textContent === name)!;
    inA('It stops').click(); // tab A's bonus step
    heard(dayKeyOf('guest'), store);
    const saidB = r2.querySelector('[aria-live="polite"]')!;
    expect(saidB.textContent).toBe('');
    inB(MSG.justRun).click();
    expect(saidB.textContent).toBe(runEndWordsOf(judgeHere(TODAY[0].program)));
    // Tab B plays the day out, then reopens program 1 from the day card: no run, nothing said.
    for (let k = 1; k < 5; k++) {
      inB('Next program').click();
      inB('It stops').click();
      inB(MSG.justRun).click();
    }
    saidB.textContent = '';
    inB(r2.querySelector('.reopen')!.textContent!).click();
    expect(r2.querySelector('.result')).not.toBeNull();
    expect(saidB.textContent).toBe('');
    a.stop();
    b.stop();
  });

  it('animated runs on "More programs" and on a challenge say it once, at their end', async () => {
    for (const hash of ['#/more', `#/c/${encodeProgram(F.F1)}`]) {
      const t = handTimer();
      const app = mountToday({ reducedMotion: false, schedule: t.schedule, hash });
      await settle();
      button('It stops')!.click();
      const said = live()[0];
      t.tick();
      expect(document.querySelector('.run-turn'), hash).not.toBeNull();
      expect(said.textContent, hash).toBe('');
      while (t.ticks() > 0) t.tick();
      expect(said.textContent, hash).toMatch(/^(The run stopped after|At turn|The run stops showing at turn)/);
      app.stop();
    }
  });

  it('nearest case: a "More programs" program another tab bet first shows that bet, with no run, and says nothing', () => {
    const [r1, r2] = twoRoots();
    history.replaceState(null, '', '#/more');
    const store = memory();
    const opts = { clock: noClock, reducedMotion: () => true, now: () => NOW, store, judge: instantJudge };
    const a = mountApp(r1, opts);
    const b = mountApp(r2, opts);
    const inA = (name: string) => [...r1.querySelectorAll('button')].find((x) => x.textContent === name)!;
    const inB = (name: string) => [...r2.querySelectorAll('button')].find((x) => x.textContent === name)!;
    expect(r1.querySelector('.card li')?.textContent).toBe(r2.querySelector('.card li')?.textContent);
    inB('It stops').click(); // tab A hears nothing of it
    const saidA = r1.querySelector('[aria-live="polite"]')!;
    inA('It stops').click();
    expect(r1.querySelector('.result')).not.toBeNull();
    expect(saidA.textContent).toBe('');
    a.stop();
    b.stop();
  });

  it('runEndWords for each kind of verdict', () => {
    expect(runEndWords({ kind: 'stops', turns: 1 } as Verdict, 1)).toBe('The run stopped after 1 turn.');
    expect(runEndWords({ kind: 'stops', turns: 1234 } as Verdict, 40)).toBe('The run stopped after 1,234 turns.');
    expect(runEndWords({ kind: 'circle', first: 0, second: 4 } as Verdict, 4)).toBe('At turn 4 the jars are as they were at the start: it goes round for ever.');
    expect(runEndWords({ kind: 'circle', first: 2, second: 1500 } as Verdict, 1500)).toBe('At turn 1,500 the jars are as they were after turn 2: it goes round for ever.');
    expect(runEndWords({ kind: 'grows' } as Verdict, 40)).toBe('The run stops showing at turn 40. It would go on like this for ever.');
    expect(runEndWords({ kind: 'trapped' } as Verdict, 12)).toBe('The run stops showing at turn 12. It would go on like this for ever.');
    expect(runEndWords({ kind: 'unknown', lastTurn: 10_000, passedAt: null }, 0)).toBe('');
  });
});

const runEndWordsOf = (v: Verdict) => runEndWords(v, lastTurnShown(v));

/** "More programs" for day 1 without today's five: the order the screen offers them in. */
const MORE = moreOrder(bank, 1).filter((p) => !ids.includes(p.id));
/** A's saved "More programs" row of program `id`, from another device. */
const moreRow = (id: number): Omit<ResultRow, 'user_id'> => ({ day: '2026-12-25', puzzle_id: id, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: true, bonus_correct: null, chips_delta: 0 });
const focusedText = () => document.activeElement?.textContent ?? null;

describe('R6.1-3: a redraw the player did not ask for keeps the focus on its control only while that control and the program are there', () => {
  /** A on `hash` with the saved rows `rows` held, the focus on "It stops"; then the rows answer. */
  async function rowsArrive(hash: string, rows: number[]) {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    for (const id of rows) db.put(A.id, moreRow(id) as ResultRow);
    db.hold('select');
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    go(hash);
    await settle();
    const before = t.text('.card .program');
    t.btn('It stops')!.focus();
    db.release('select');
    await settle();
    return { t, before };
  }

  it('the saved rows show the program offered was bet on another device: the program changes, and the focus goes to the heading', async () => {
    const { t, before } = await rowsArrive('#/more', [MORE[0].id]);
    expect(t.text('.card .program')).not.toBe(before);
    expect(document.activeElement?.id).toBe('program-heading');
    // A "Stops" pressed now would bet a program the player has not read: the button does not have the focus.
    expect(focusedText()).not.toBe('It stops');
  });

  it('nearest case: the saved rows change nothing on the screen: the focus stays on "It stops"', async () => {
    const { t, before } = await rowsArrive('#/more', [MORE[5].id]);
    expect(t.text('.card .program')).toBe(before);
    expect(focusedText()).toBe('It stops');
  });

  it('a shared link whose program was bet on another device: the result replaces the buttons, and the focus goes to the heading, not the page', async () => {
    const { t, before } = await rowsArrive(`#/p/${MORE[0].id}`, [MORE[0].id]);
    expect(t.text('.card .program')).toBe(before);
    expect(t.text('.result h3')).not.toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.id).toBe('program-heading');
  });

  it('nearest case: a shared link whose program has no saved row keeps the focus on "It stops"', async () => {
    await rowsArrive(`#/p/${MORE[0].id}`, [MORE[5].id]);
    expect(focusedText()).toBe('It stops');
  });

  it('the saved rows answering during a "More programs" run leave the run as it is', async () => {
    const queue: (() => void)[] = [];
    const schedule: Schedule = (fn) => (queue.push(fn), () => undefined);
    const store = memory();
    const db = memDb();
    db.session = A.id;
    db.put(A.id, moreRow(MORE[5].id) as ResultRow);
    db.hold('select');
    const t = tab(oneRoot(), store, db, { person: A, schedule });
    await settle();
    go('#/more');
    await settle();
    t.press('It stops');
    queue.shift()!();
    queue.shift()!();
    const turn = t.root.querySelector('.run-turn')!;
    const words = turn.textContent;
    const focused = document.activeElement;
    db.release('select');
    await settle();
    expect(t.root.querySelector('.run-turn')).toBe(turn);
    expect(turn.textContent).toBe(words);
    expect(document.activeElement).toBe(focused);
  });
});

describe('R6.1-3: a page back from the back-forward cache on "More programs" keeps the focus', () => {
  async function guestOnMore() {
    const t = tab(oneRoot(), memory(), memDb());
    await settle();
    go('#/more');
    await settle();
    return t;
  }

  it('nothing changed elsewhere: the focus on "It stops" stays on it', async () => {
    const t = await guestOnMore();
    const program = t.text('.card .program');
    t.btn('It stops')!.focus();
    pageBack();
    await settle();
    expect(focusedText()).toBe('It stops');
    expect(t.text('.card .program')).toBe(program);
  });

  it('the same with the focus on "It never stops" (found by its text, not only its class)', async () => {
    const t = await guestOnMore();
    t.btn('It never stops')!.focus();
    pageBack();
    await settle();
    expect(focusedText()).toBe('It never stops');
  });

  it('nearest case: a pageshow that is not from the cache draws nothing: the very same button keeps the focus', async () => {
    const t = await guestOnMore();
    const b = t.btn('It stops')!;
    b.focus();
    pageBack(false);
    await settle();
    expect(document.activeElement).toBe(b);
  });

  it('another tab bet the program offered: its result replaces the buttons, and the focus goes to the heading', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const t1 = tab(r1, store, memDb());
    const t2 = tab(r2, store, memDb());
    await settle();
    go('#/more');
    await settle();
    expect(t1.text('.card .program')).toBe(t2.text('.card .program'));
    t2.press('It stops');
    t1.btn('It stops')!.focus();
    heard(moreKeyOf('guest'), store);
    await settle();
    expect(t1.root.querySelector('.result')).not.toBeNull();
    expect(t1.root.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.id).toBe('program-heading');
  });

  it('after the page stops, a return from the cache asks nothing more of the database', async () => {
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), memory(), db, { person: A });
    await settle();
    go('#/more');
    await settle();
    t.notify(null);
    await settle();
    const before = db.calls('select').length;
    pageBack();
    await settle();
    expect(db.calls('select').length).toBe(before);
    // Nearest case: the page of whoever is signed in now (the guest) is the one that reads, and it has no saved rows.
    expect(t.root.querySelector('#program-heading')?.textContent).toBe(MSG.more);
  });
});

describe('R4.1-2: the focus on "It never stops" stays on it at a challenge\'s verdict', () => {
  it('found by its class and its text, not the first button of its class', async () => {
    let done!: (j: Judged) => void;
    const judge: Judge = (p) => ({ result: new Promise<Judged>((r) => (done = (j) => r(j.kind === 'verdict' ? { kind: 'verdict', verdict: judgeHere(p) } : j))), cancel: () => undefined });
    history.replaceState(null, '', `#/c/${encodeProgram(F.F1)}`);
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const app = mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, judge, now: () => NOW, store: memory() });
    const never = [...document.querySelectorAll('button')].find((b) => b.textContent === 'It never stops')!;
    expect(never.className).toBe([...document.querySelectorAll('button')].find((b) => b.textContent === 'It stops')!.className);
    never.focus();
    done({ kind: 'verdict', verdict: judgeHere(F.F1) });
    await settle();
    expect(focusedText()).toBe('It never stops');
    app.stop();
  });
});

describe('R6.1-5: the live region holds a run\'s words only while its result is on the screen', () => {
  const said = () => document.querySelector('.run-said')!.textContent;
  const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)!;
  function mount(hash = '#/') {
    history.replaceState(null, '', hash);
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, now: () => NOW, store: memory(), judge: instantJudge });
  }

  it('Today: "Next program" empties it, and the next bet says its own run', () => {
    const app = mount();
    button('It stops').click();
    button(MSG.justRun).click();
    expect(said()).toBe(runEndWordsOf(judgeHere(TODAY[0].program)));
    button('Next program').click();
    expect(said()).toBe('');
    button('It stops').click();
    expect(said()).toBe('');
    button(MSG.justRun).click();
    expect(said()).toBe(runEndWordsOf(judgeHere(TODAY[1].program)));
    app.stop();
  });

  it('another screen empties it; nearest case: opening "Check it yourself" under the result keeps it', () => {
    const app = mount();
    button('It stops').click();
    button(MSG.justRun).click();
    const words = said();
    button(MSG.check).click();
    expect(said()).toBe(words);
    for (const hash of ['#/privacy', '#/why', '#/stats']) {
      go('#/');
      button(MSG.check)?.click();
      go(hash);
      expect(said(), hash).toBe('');
    }
    app.stop();
  });

  it('a result reopened from the day card empties it', () => {
    const app = mount();
    for (let k = 0; k < 5; k++) {
      button('It stops').click();
      button(MSG.justRun).click();
      if (k < 4) button('Next program').click();
    }
    expect(said()).not.toBe('');
    button(document.querySelector('.reopen')!.textContent!).click();
    expect(said()).toBe('');
    app.stop();
  });

  it('"More programs": "Next program" empties it, and the next bet fills it afresh', () => {
    const app = mount('#/more');
    button('It stops').click();
    expect(said()).not.toBe('');
    button('Next program').click();
    expect(said()).toBe('');
    button('It stops').click();
    expect(said()).not.toBe('');
    app.stop();
  });

  it('a challenge: the side chosen empties what an earlier run left', async () => {
    const app = mount('#/more');
    button('It stops').click();
    expect(said()).not.toBe('');
    go(`#/c/${encodeProgram(F.F1)}`);
    await settle();
    expect(said()).toBe('');
    document.querySelector('.run-said')!.textContent = 'old words';
    button('It stops').click();
    expect(said()).toBe(runEndWordsOf(judgeHere(F.F1)));
    app.stop();
  });

  it('another tab moving the day on to a later program empties it', () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const opts = { clock: noClock, reducedMotion: () => true, now: () => NOW, store, judge: instantJudge };
    const a = mountApp(r1, opts);
    const b = mountApp(r2, opts);
    const inA = (name: string) => [...r1.querySelectorAll('button')].find((x) => x.textContent === name)!;
    const inB = (name: string) => [...r2.querySelectorAll('button')].find((x) => x.textContent === name)!;
    inA('It stops').click();
    inA(MSG.justRun).click();
    heard(dayKeyOf('guest'), store);
    const saidA = r1.querySelector('.run-said')!;
    expect(saidA.textContent).not.toBe('');
    // Tab B goes on to program 2 and bets it; tab A follows to a later program.
    inB('Next program').click();
    inB('It stops').click();
    inB(MSG.justRun).click();
    inB('Next program').click();
    heard(dayKeyOf('guest'), store);
    expect(r1.querySelector('#program-heading')?.textContent).toBe('Program 3 of 5');
    expect(saidA.textContent).toBe('');
    a.stop();
    b.stop();
  });
});

describe('R6.1-5: a fresh start empties the live region', () => {
  it('the day record deleted in another tab while a result shows: the page starts afresh on program 1, and the region is empty', () => {
    history.replaceState(null, '', '#/');
    document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
    const store = memory();
    const app = mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, now: () => NOW, store, judge: instantJudge });
    const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)!;
    button('It stops').click();
    button(MSG.justRun).click();
    const region = document.querySelector('.run-said')!;
    expect(region.textContent).not.toBe('');
    store.map.delete(dayKeyOf('guest'));
    heard(dayKeyOf('guest'), store);
    expect(document.querySelector('#program-heading')?.textContent).toBe('Program 1 of 5');
    expect(document.querySelector('.result')).toBeNull();
    expect(region.textContent).toBe('');
    app.stop();
  });
});

describe('R6.1-6: a duplicate answer in a tab that is behind draws the newer record, whatever the row', () => {
  /** This page is on program 2; another tab bets program 2 unheard; then the answer to a queued `row` comes. */
  async function behind(row: ResultRow) {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    db.put(A.id, row);
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0)], at: 1 }, NOW);
    enqueue(store, A.id, row);
    db.hold('insert');
    db.hold('daily');
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(t.text('#program-heading')).toBe('Program 2 of 5');
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0), betOf(1)], at: 2 }, NOW);
    db.release('insert');
    await settle();
    return t;
  }

  it('a row of another day: the page shows program 3, where the day is', async () => {
    const t = await behind(rowOfDaily(betOf(0), 0));
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
  });

  it('a row equal to the page\'s bet: the page shows program 3', async () => {
    const t = await behind(rowOf(0, 'stops'));
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
  });

  it('nearest case: a row that differs from the bet takes the database\'s side, and shows program 3', async () => {
    const t = await behind(rowOf(0, 'forever'));
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
  });
});

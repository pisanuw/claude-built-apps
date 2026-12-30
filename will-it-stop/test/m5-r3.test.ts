// @vitest-environment jsdom
/**
 * Milestone 5's review round 3 (build/review-m5-r3.md): R5.3-1 (takeKept took several bets and left the place behind
 * them: a record readDay refuses, and no way on from program 5), R5.2-1 in its other form (a late answer to the day's
 * read), R5.3-2 (the past results' copy of a kept bet after the database's answer), R5.3-3 (a page that missed a
 * deletion followed by a new bet) and R5.3-4 (tests). The same two-tab harness as m5-r1 and m5-r2. Each case has its
 * nearest case beside it, and every record the page writes is read back with readDay, as a reload would.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { todaysFive } from '../src/core/day';
import { MSG } from '../src/core/messages';
import { judge as judgeHere } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import { dayKeyOf, keepPast, readDay, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { rowOfDaily } from '../src/lib/saves';
import type { Person, Track } from '../src/ui/app';
import type { Judge } from '../src/ui/judge';
import type { Schedule } from '../src/ui/run';
import { startSession } from '../src/ui/session';
import { memDb } from './cloud-fake';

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
      reducedMotion: () => true,
      schedule: () => () => undefined,
      crowd,
      recordWait: () => () => undefined,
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
const dayIds = (store: KV, owner: string) => readDay(store, 1, owner)?.bets.map((b) => b.id) ?? null;

const at = (s: KV, owner: string) => readDay(s, 1, owner)?.at ?? null;
const sides = (s: KV, owner: string) => readDay(s, 1, owner)?.bets.map((b) => [b.id, b.side]) ?? null;
const betOf = (k: number, side: 'stops' | 'forever' = 'stops', when = '2026-12-26T09:00:00.000Z'): Bet => {
  const correct = side === 'stops' ? right(k) : !right(k);
  return { id: ids[k], side, stake: 10, correct, bonus: null, bonusCorrect: null, chipsDelta: correct ? 10 : -10, at: when };
};
/** The database's row of program `k` for A, bet on another device. */
const rowOf = (k: number, side: 'stops' | 'forever') => rowOfDaily(betOf(k, side), 1);
const counts = (names: string[], name: string) => names.filter((n) => n === name).length;

/** The guest bets `n` programs on "It stops"; A signs in, bets program 1 (its bonus step), says "Yes", "Just run it". */
async function keptSetup(n: number, o: { root?: HTMLElement; store?: ReturnType<typeof memory>; db?: ReturnType<typeof memDb>; track?: Track } = {}) {
  const store = o.store ?? memory();
  const db = o.db ?? memDb();
  const t = tab(o.root ?? oneRoot(), store, db, { track: o.track });
  await settle();
  for (let k = 0; k < n; k++) t.bet();
  await settle();
  db.session = A.id;
  t.notify(A);
  await settle();
  t.press('It stops');
  t.press(MSG.yes);
  await settle();
  t.press(MSG.justRun);
  await settle();
  return { store, db, t };
}

describe('R5.3-1: takeKept takes the kept bet of the program the page is on, one at a time, and the place moves with it', () => {
  it('three kept bets: each "Next program" shows the next one\'s result, every stored record reads back, then program 4 is offered', async () => {
    const { store, t } = await keptSetup(3);
    t.press('Next program');
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1]]);
    expect(at(store, A.id)).toBe(1);
    expect(t.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.text('.result h3')).not.toBeNull();
    expect(t.btn('It never stops')).toBeUndefined();
    t.press('Next program');
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1], ids[2]]);
    expect(at(store, A.id)).toBe(2);
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It never stops')).toBeUndefined();
    t.press('Next program');
    expect(at(store, A.id)).toBe(3);
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1], ids[2]]);
    expect(t.text('#program-heading')).toBe('Program 4 of 5');
    expect(t.btn('It never stops')).toBeDefined();
  });

  it('nearest case: one kept bet, as in round 2: shown at "Next program", then program 3 is offered', async () => {
    const { store, t } = await keptSetup(2);
    t.press('Next program');
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1]]);
    expect(at(store, A.id)).toBe(1);
    t.press('Next program');
    expect(at(store, A.id)).toBe(2);
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It never stops')).toBeDefined();
  });

  it('a second page of the account that loads then, offline, keeps the record: no empty day is written over it', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const { t } = await keptSetup(3, { root: r1, store, db });
    t.press('Next program');
    await settle();
    const before = store.get(dayKeyOf(A.id));
    db.hold('daily');
    db.fail('insert');
    const t2 = tab(r2, store, db, { person: A });
    await settle();
    expect(store.get(dayKeyOf(A.id))).toBe(before);
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1]]);
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    expect(t2.text('.result h3')).not.toBeNull();
  });

  it('five kept bets: the fifth taken moves the place to the day card, under program 5\'s result; no second day_done', async () => {
    const tracked: string[] = [];
    const { store, t } = await keptSetup(5, { track: (name) => void tracked.push(name) });
    const guestDone = counts(tracked, 'day_done');
    let presses = 0;
    while (t.btn('Next program') && presses < 6) {
      t.press('Next program');
      presses++;
    }
    expect(presses).toBe(4);
    expect(at(store, A.id)).toBe(5);
    expect(dayIds(store, A.id)).toEqual(ids);
    expect(t.text('#day-heading')).not.toBeNull();
    // As after a fifth bet placed here: its result stays above the day card.
    expect(t.text('#program-heading')).toBe('Program 5 of 5');
    expect(t.text('.result h3')).not.toBeNull();
    // The day was the guest's to finish, and its day_done was sent then: none again for the bets it moved.
    expect(guestDone).toBe(1);
    expect(counts(tracked, 'day_done')).toBe(1);
  });

  it('nearest case: the account bets program 5 itself: the day card follows, with its day_done', async () => {
    const tracked: string[] = [];
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A, track: (name) => void tracked.push(name) });
    await settle();
    for (let k = 0; k < 5; k++) t.bet();
    expect(t.text('#day-heading')).not.toBeNull();
    expect(at(store, A.id)).toBe(5);
    expect(counts(tracked, 'day_done')).toBe(1);
  });

  it('a page that loads with two kept bets ahead takes only the one at hand, and the record reads back', async () => {
    const store = memory();
    const db = memDb();
    keepPast(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0), betOf(1)], at: 2 });
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(dayIds(store, A.id)).toEqual([ids[0]]);
    expect(at(store, A.id)).toBe(0);
    expect(t.text('#program-heading')).toBe('Program 1 of 5');
    expect(t.text('.result h3')).not.toBeNull();
    t.press('Next program');
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1]]);
    expect(at(store, A.id)).toBe(1);
    t.press('Next program');
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It never stops')).toBeDefined();
  });

  it('nearest case: a page that loads on a result (the program it is on is bet) takes nothing until "Next program"', async () => {
    const store = memory();
    const db = memDb();
    keepPast(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0), betOf(1)], at: 2 });
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [betOf(0)], at: 0 }, NOW);
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(dayIds(store, A.id)).toEqual([ids[0]]);
    expect(at(store, A.id)).toBe(0);
    t.press('Next program');
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1]]);
    expect(at(store, A.id)).toBe(1);
  });
});

/** R5.1-3's path: the guest bets programs 1 and 2, says "No", bets program 3; A bet 1 and 2 on another device. */
async function noThenYes(o: { holdInsert: boolean }) {
  const store = memory();
  const db = memDb();
  const t = tab(oneRoot(), store, db);
  await settle();
  t.bet();
  t.bet();
  db.session = A.id;
  t.notify(A);
  await settle();
  t.press(MSG.no);
  db.session = null;
  t.notify(null);
  await settle();
  t.bet(false);
  await settle();
  for (const k of [0, 1]) db.put(A.id, rowOf(k, 'forever'));
  db.hold('daily');
  if (o.holdInsert) db.hold('insert');
  db.session = A.id;
  t.notify(A);
  await settle();
  t.press(MSG.yes);
  await settle();
  db.release('daily');
  await settle();
  return { store, db, t };
}

describe('R5.2-1, round 3: a late answer to the day\'s read that brings the day up to a kept bet shows it as bet', () => {
  it('the read answers before the guest\'s program 3 is saved: program 3 shows the kept bet, with no side buttons', async () => {
    const { store, db, t } = await noThenYes({ holdInsert: true });
    expect(sides(store, A.id)).toEqual([
      [ids[0], 'forever'],
      [ids[1], 'forever'],
      [ids[2], 'stops'],
    ]);
    expect(at(store, A.id)).toBe(2);
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It never stops')).toBeUndefined();
    expect(t.text('.result h3')).not.toBeNull();
    db.release('insert');
    await settle();
  });

  it('nearest case: the database already holds program 3 when the read answers: program 4 is offered as usual', async () => {
    const { store, t } = await noThenYes({ holdInsert: false });
    expect(dayIds(store, A.id)).toEqual([ids[0], ids[1], ids[2]]);
    expect(t.text('#program-heading')).toBe('Program 4 of 5');
    expect(t.btn('It never stops')).toBeDefined();
  });
});

describe('R5.3-2: the database\'s copy of a kept bet replaces both copies, the day record\'s and the past results\'', () => {
  it('a kept bet taken into the day record while its save failed; the account bet it on another device, on the other side', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    await settle();
    t.bet();
    t.bet();
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press('It stops');
    db.fail('insert');
    t.press(MSG.yes);
    await settle();
    t.press(MSG.justRun);
    await settle();
    t.press('Next program');
    await settle();
    db.put(A.id, rowOf(1, 'forever'));
    db.fail('insert', false);
    // The next page of A sends the queue again and reads the day.
    tab(oneRoot(), store, db, { person: A });
    await settle();
    const day = readDay(store, 1, A.id)!.bets.find((b) => b.id === ids[1]);
    const past = readPast(store, A.id).days.find((d) => d.day === 1)?.bets.find((b) => b.id === ids[1]);
    expect(day?.side).toBe('forever');
    expect(past?.side).toBe('forever');
    expect(past?.correct).toBe(day?.correct);
  });

  it('the same with the saves still failing: the day\'s read alone brings the database\'s copy to both', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    await settle();
    t.bet();
    t.bet();
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press('It stops');
    db.fail('insert');
    t.press(MSG.yes);
    await settle();
    t.press(MSG.justRun);
    await settle();
    t.press('Next program');
    await settle();
    db.put(A.id, rowOf(1, 'forever'));
    tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(readDay(store, 1, A.id)!.bets.find((b) => b.id === ids[1])?.side).toBe('forever');
    expect(readPast(store, A.id).days.find((d) => d.day === 1)?.bets.find((b) => b.id === ids[1])?.side).toBe('forever');
  });

  it('the same answered as a duplicate only (the day\'s read held): both copies change too', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    await settle();
    t.bet();
    t.bet();
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press('It stops');
    db.fail('insert');
    t.press(MSG.yes);
    await settle();
    t.press(MSG.justRun);
    await settle();
    t.press('Next program');
    await settle();
    db.put(A.id, rowOf(1, 'forever'));
    db.fail('insert', false);
    db.hold('daily');
    tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(readDay(store, 1, A.id)!.bets.find((b) => b.id === ids[1])?.side).toBe('forever');
    expect(readPast(store, A.id).days.find((d) => d.day === 1)?.bets.find((b) => b.id === ids[1])?.side).toBe('forever');
  });

  it('nearest case: a bet never kept: the database\'s copy replaces the day record\'s, and the past results gain nothing', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    db.fail('insert');
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    t.bet(false);
    await settle();
    db.put(A.id, rowOf(0, 'forever'));
    db.fail('insert', false);
    tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(sides(store, A.id)).toEqual([[ids[0], 'forever']]);
    expect(readPast(store, A.id).days).toEqual([]);
  });
});

describe('R5.3-3: a page that missed a deletion followed by a new bet in another tab takes the new record', () => {
  /** Tab 2 bets three programs; tab 1 follows. Then tab 1 deletes the history and bets once, with no event to tab 2. */
  async function deletedAndBetAgain() {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    await settle();
    t2.bet();
    t2.bet();
    t2.bet();
    heard(dayKeyOf('guest'), store);
    await settle();
    await deleteHistory(t1);
    go('#/');
    await settle();
    t1.bet();
    await settle();
    expect(dayIds(store, 'guest')).toEqual([ids[0]]);
    expect(t2.text('#program-heading')).toBe('Program 4 of 5');
    return { store, t1, t2 };
  }

  it('back from the back-forward cache: tab 2 shows the stored record, and its bet goes on from it', async () => {
    const { store, t2 } = await deletedAndBetAgain();
    pageBack();
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    t2.bet(false);
    await settle();
    expect(dayIds(store, 'guest')).toEqual([ids[0], ids[1]]);
  });

  it('a live tab that hears only the later write (no event for the removal) does the same', async () => {
    const { store, t2 } = await deletedAndBetAgain();
    heard(dayKeyOf('guest'), store);
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    t2.bet(false);
    await settle();
    expect(dayIds(store, 'guest')).toEqual([ids[0], ids[1]]);
  });

  it('nearest case: tab 1 only went on while tab 2 was away (a longer record that goes on from it): followed, as before', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    await settle();
    t2.bet();
    heard(dayKeyOf('guest'), store);
    await settle();
    t1.bet();
    t1.bet();
    await settle();
    pageBack();
    await settle();
    expect(t2.text('#program-heading')).toBe('Program 4 of 5');
    t2.bet(false);
    await settle();
    expect(dayIds(store, 'guest')).toEqual([ids[0], ids[1], ids[2], ids[3]]);
  });

  it('nearest case: the stored record is the page\'s own, its open bet settled by another tab: nothing starts afresh', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    await settle();
    t2.bet();
    t2.press('It stops'); // program 2, open at its bonus step
    heard(dayKeyOf('guest'), store);
    await settle();
    t1.press(MSG.justRun); // tab 1 settles it as "Just run it"
    await settle();
    expect(readDay(store, 1, 'guest')!.bets.at(-1)?.open).toBeUndefined();
    pageBack();
    await settle();
    expect(dayIds(store, 'guest')).toEqual([ids[0], ids[1]]);
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    expect(t2.text('.result h3')).not.toBeNull();
  });
});

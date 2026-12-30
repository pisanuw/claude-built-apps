// @vitest-environment jsdom
/**
 * Milestone 5's review round 2 (build/review-m5-r2.md): R5.1-1 reopened (a second delete missed by a tab that only
 * followed; "Next program", a late answer and a page back from the back-forward cache with no storage event; the
 * "storage cleared" event), R5.2-1 (a guest bet moved to today's past results is offered again), R5.2-2 (after one
 * failed write a tab stopped following the key) and R5.2-3 (their tests). The same two-tab harness as m5-r1.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { todaysFive } from '../src/core/day';
import { MSG } from '../src/core/messages';
import { judge as judgeHere } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import { browserStore, dayKeyOf, keepPast, readDay, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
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

describe('R5.1-1 reopened, form 1: a second delete in a tab that only followed other tabs since the first', () => {
  for (const who of [null, A] as const) {
    const name = who ? 'signed in' : 'guest';
    it(`${name}: tab 2 follows tab 1's bets after the first delete; the second delete holds, and tab 2's bet is the only one`, async () => {
      const [r1, r2] = twoRoots();
      const store = memory();
      const db = memDb();
      db.session = who?.id ?? null;
      const owner = who?.id ?? 'guest';
      const t1 = tab(r1, store, db, { person: who });
      const t2 = tab(r2, store, db, { person: who });
      await settle();
      t2.bet();
      heard(dayKeyOf(owner), store);
      await settle();
      await deleteHistory(t1);
      heard(dayKeyOf(owner), store);
      go('#/');
      await settle();
      t1.bet();
      heard(dayKeyOf(owner), store);
      t1.bet();
      heard(dayKeyOf(owner), store);
      await settle();
      expect(t2.text('#program-heading')).toBe('Program 3 of 5');
      await deleteHistory(t1);
      heard(dayKeyOf(owner), store);
      go('#/');
      await settle();
      expect(t2.text('#program-heading')).toBe('Program 1 of 5');
      t2.bet(false);
      await settle();
      expect(dayIds(store, owner)).toEqual([ids[0]]);
      if (who) expect(db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
    });
  }

  it('the same with no event at the second delete: tab 2\'s next tap starts it afresh, and nothing is written back', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    t2.bet();
    await deleteHistory(t1);
    heard(dayKeyOf('guest'), store);
    go('#/');
    t1.bet();
    heard(dayKeyOf('guest'), store);
    await deleteHistory(t1);
    go('#/');
    t2.press('It stops');
    expect(dayIds(store, 'guest')).toBeNull();
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
  });

  it('nearest case: tab 2 bets between the two deletes (it has written): the second delete holds too', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    t2.bet();
    await deleteHistory(t1);
    heard(dayKeyOf('guest'), store);
    go('#/');
    t2.bet();
    heard(dayKeyOf('guest'), store);
    await deleteHistory(t1);
    heard(dayKeyOf('guest'), store);
    go('#/');
    t2.bet(false);
    expect(dayIds(store, 'guest')).toEqual([ids[0]]);
  });
});

describe('R5.1-1 reopened, form 2: every write of the day record checks for a deletion', () => {
  it('"Next program" with no storage event after another tab\'s delete: nothing written back, a fresh day', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    t2.bet();
    t2.bet(false);
    expect(t2.btn('Next program')).toBeDefined();
    await deleteHistory(t1);
    go('#/');
    t2.press('Next program');
    expect(dayIds(store, 'guest')).toBeNull();
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
  });

  it('nearest case: "Next program" with the record still there moves on and writes it', async () => {
    const store = memory();
    const t = tab(oneRoot(), store, memDb());
    t.bet(false);
    t.press('Next program');
    expect(readDay(store, 1, 'guest')!.at).toBe(1);
    expect(t.text('#program-heading')).toBe('Program 2 of 5');
  });

  it('a page back from the back-forward cache after a delete starts afresh; not persisted, or with the record there, nothing changes', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    t2.bet();
    t2.bet(false);
    pageBack();
    expect(t2.btn('Next program')).toBeDefined();
    await deleteHistory(t1);
    go('#/stats');
    pageBack(false);
    go('#/');
    // Not persisted: no check yet (the next tap would make it).
    expect(t2.btn('Next program')).toBeDefined();
    pageBack();
    expect(t2.btn('Next program')).toBeUndefined();
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
    expect(dayIds(store, 'guest')).toBeNull();
  });

  it('the "storage cleared" event (key null, another tab\'s localStorage.clear()): a fresh day; with the record there, nothing changes', async () => {
    const store = memory();
    const t = tab(oneRoot(), store, memDb());
    t.bet();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(t.text('#program-heading')).toBe('Program 2 of 5');
    store.map.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(t.text('#program-heading')).toBe('Program 1 of 5');
    expect(t.root.querySelector('.result')).toBeNull();
    t.bet(false);
    expect(dayIds(store, 'guest')).toEqual([ids[0]]);
  });

  it('a late answer to the day\'s read, after another tab deleted the history: nothing written back', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(r1, store, db, { person: A });
    await settle();
    t1.bet();
    await settle();
    // Tab 2 loads (it takes the stored record) and asks for the day's rows; the answer is held.
    db.hold('daily');
    const t2 = tab(r2, store, db, { person: A });
    await settle();
    await deleteHistory(t1);
    go('#/');
    await settle();
    // With no storage event, tab 2 still shows where the deleted record was.
    expect(t2.text('#program-heading')).toBe('Program 2 of 5');
    // The held read answers with a row of the database from before the delete, on the other side.
    db.rows.push({ day: '2026-12-26', puzzle_id: ids[0], mode: 'daily', side: 'forever', stake: 25, bonus: null, correct: !right(0), bonus_correct: null, chips_delta: right(0) ? -25 : 25, user_id: A.id, id: 'late', created_at: '2026-12-26T11:00:00.000Z' });
    db.release('daily');
    await settle();
    expect(dayIds(store, A.id)).toBeNull();
    // The refused write starts tab 2 afresh at once, before any tap (R5.3-4).
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
    expect(t2.btn('It stops')).toBeDefined();
  });

  it('nearest case: the same late answer with no delete is applied (the database\'s row replaces the browser\'s copy)', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(r1, store, db, { person: A });
    await settle();
    t1.bet();
    await settle();
    db.hold('daily');
    tab(r2, store, db, { person: A });
    await settle();
    db.rows.splice(0, db.rows.length, { day: '2026-12-26', puzzle_id: ids[0], mode: 'daily', side: 'forever', stake: 25, bonus: null, correct: !right(0), bonus_correct: null, chips_delta: right(0) ? -25 : 25, user_id: A.id, id: 'late', created_at: '2026-12-26T11:00:00.000Z' });
    db.release('daily');
    await settle();
    expect(readDay(store, 1, A.id)!.bets.map((b) => [b.side, b.stake])).toEqual([['forever', 25]]);
  });
});

describe('R5.2-1: a guest bet that "Yes" put in today\'s past results is the account\'s bet of that program', () => {
  it('Q3: "Yes" at the account\'s bonus step; after program 1, program 2 shows the guest\'s bet, with no side buttons', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    t.bet();
    t.bet();
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press('It stops');
    t.press(MSG.yes);
    await settle();
    t.press(MSG.justRun);
    await settle();
    t.press('Next program');
    expect(t.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.btn('It never stops')).toBeUndefined();
    expect(t.text('.result h3')).not.toBeNull();
    expect(readDay(store, 1, A.id)!.bets.map((b) => [b.id, b.side])).toEqual([
      [ids[0], 'stops'],
      [ids[1], 'stops'],
    ]);
    t.press('Next program');
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It stops')).toBeDefined();
    await settle();
    expect(db.mine(A.id).map((r) => r.puzzle_id).sort()).toEqual([ids[0], ids[1]].sort());
  });

  it('Q3b: "No", the guest\'s program 3, "Yes": the account reaches program 3 and sees the guest\'s bet', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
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
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press(MSG.yes);
    await settle();
    t.bet();
    t.bet();
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.btn('It never stops')).toBeUndefined();
    expect(readDay(store, 1, A.id)!.bets.map((b) => b.id)).toEqual([ids[0], ids[1], ids[2]]);
  });

  it('a page that loads with such a bet ahead shows it as bet; and a tap on a program the past holds shows that bet, taking none', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const bet = (k: number): Bet => ({ id: ids[k], side: 'stops', stake: 10, correct: right(k), bonus: null, bonusCorrect: null, chipsDelta: right(k) ? 10 : -10, at: '2026-12-26T10:00:00.000Z' });
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [], at: 0 }, NOW);
    keepPast(store, { v: 1, owner: A.id, day: 1, ids, bets: [bet(0)], at: 0 });
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    expect(t.text('.result h3')).not.toBeNull();
    expect(readDay(store, 1, A.id)!.bets.map((b) => b.id)).toEqual([ids[0]]);
    t.session.stop();
    // A tap: the past gained program 2 after the page drew it.
    const t2 = tab(oneRoot(), store, db, { person: A });
    await settle();
    t2.press('Next program');
    keepPast(store, { v: 1, owner: A.id, day: 1, ids, bets: [bet(1)], at: 0 });
    t2.press('It never stops');
    expect(readDay(store, 1, A.id)!.bets.map((b) => [b.id, b.side])).toEqual([
      [ids[0], 'stops'],
      [ids[1], 'stops'],
    ]);
    expect(t2.text('.result h3')).not.toBeNull();
  });

  it('nearest case: a guest bet of an earlier day still goes to the past results, and today\'s programs are offered', async () => {
    const store = memory();
    const db = memDb();
    const old: Bet = { id: 999, side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '2026-12-20T10:00:00.000Z' };
    keepPast(store, { v: 1, owner: 'guest', day: 0, ids: [], bets: [old], at: 0 });
    const t = tab(oneRoot(), store, db);
    db.session = A.id;
    t.notify(A);
    await settle();
    t.press(MSG.yes);
    await settle();
    expect(readPast(store, A.id).days.map((d) => d.day)).toEqual([0]);
    expect(readDay(store, 1, A.id)!.bets).toEqual([]);
    expect(t.btn('It stops')).toBeDefined();
  });
});

describe('R5.2-2: after one failed write, the store reads another tab\'s later write or removal of that key', () => {
  function setup() {
    const shared = new Map<string, string>();
    let full = false;
    const storage = {
      getItem: (k: string) => shared.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new DOMException('full', 'QuotaExceededError');
        shared.set(k, v);
      },
      removeItem: (k: string) => void shared.delete(k),
    } as unknown as Storage;
    return { shared, store: browserStore(() => storage), setFull: (v: boolean) => (full = v) };
  }

  it('Q5, with no storage event: a write that failed, then another tab writes and then removes the key: both are read', () => {
    const t = setup();
    t.store.set('wis.day.guest', 'A-1');
    t.setFull(true);
    t.store.set('wis.day.guest', 'A-2');
    t.setFull(false);
    t.shared.set('wis.day.guest', 'B-3');
    expect(t.store.get('wis.day.guest')).toBe('B-3');
    t.shared.delete('wis.day.guest');
    expect(t.store.get('wis.day.guest')).toBeNull();
  });

  it('the same with the removal first, and with the key never written before the failure', () => {
    const t = setup();
    t.store.set('k', '1');
    t.setFull(true);
    t.store.set('k', '2');
    t.shared.delete('k');
    expect(t.store.get('k')).toBeNull();
    t.store.set('n', 'mine');
    expect(t.store.get('n')).toBe('mine');
    t.shared.set('n', 'theirs');
    expect(t.store.get('n')).toBe('theirs');
  });

  it('nearest cases: full with no other tab, the page reads its own newer copy, also after a second failed write over another tab\'s value', () => {
    const t = setup();
    t.store.set('a', '1');
    t.setFull(true);
    t.store.set('a', '2');
    expect(t.store.get('a')).toBe('2');
    expect(t.store.get('a')).toBe('2');
    // Another tab writes; this tab then writes again and fails: its write is the newer one.
    t.shared.set('a', 'other');
    t.store.set('a', '3');
    expect(t.store.get('a')).toBe('3');
    // Room again: a write goes through and is read from localStorage.
    t.setFull(false);
    t.store.set('a', '4');
    t.shared.set('a', 'later');
    expect(t.store.get('a')).toBe('later');
  });

  it('blocked storage: the page\'s copy, always', () => {
    const s = browserStore(() => {
      throw new Error('blocked');
    });
    s.set('k', 'v');
    expect(s.get('k')).toBe('v');
    s.remove!('k');
    expect(s.get('k')).toBeNull();
  });
});

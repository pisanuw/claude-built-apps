// @vitest-environment jsdom
/**
 * Milestone 5, "My record" (SPEC AC-39 to AC-46), on the page: index.html's body, the session (ui/session.ts) with a
 * fake sign-in, and the real lib/cloud.ts over a fake of the one Supabase client (test/cloud-fake.ts), whose session
 * changes as a person signs in and out, as in the browser. No test waits on the clock: the 3-second wait for the
 * record is a timer the test fires, and the database's answers are held and released by the test.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { encodeProgram } from '../src/core/challenge';
import { replay } from '../src/core/chips';
import { dayDate, moreOrder, todaysFive } from '../src/core/day';
import { guestOfferWords, MSG } from '../src/core/messages';
import { judge as judgeHere } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import { browserStore, dayKeyOf, keepPast, pastKeyOf, readDay, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { ASKED_KEY } from '../src/lib/history';
import { moreKeyOf, readMore, writeMore } from '../src/lib/more-store';
import { queueKeyOf, readQueue, rowOfDaily, type ResultRow } from '../src/lib/saves';
import { RECORD_MS, type Person, type Track } from '../src/ui/app';
import type { Judge } from '../src/ui/judge';
import { CROWD_KEPT, PRIVACY, SIGN_IN_KEPT } from '../src/ui/record';
import { BROWSER_ID_KEY, CODE_ASKED_KEY, SIGN_IN_CODE_MINUTES } from '../src/lib/auth';
import { COUNTED_KEY, SAID_KEEP, SAID_KEY } from '../src/lib/crowd';
import { signInKeyOf } from '../src/lib/supabase-env';
import type { Schedule } from '../src/ui/run';
import { startSession } from '../src/ui/session';
import { memDb } from './cloud-fake';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const bank = loadBank();
const NOW = Date.parse('2026-12-26T12:00:00Z');
const TODAY = todaysFive(bank, 1);
const ids = TODAY.map((p) => p.id);
const noClock: Schedule = () => () => undefined;
const A: Person = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com' };
const B: Person = { id: '22222222-2222-4222-8222-222222222222', email: 'bo@example.com' };

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const text = (sel: string) => $(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string) => {
  const b = button(name);
  if (!b) throw new Error(`no button "${name}" in: ${document.querySelector('main')?.textContent}`);
  b.click();
};
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
/** The first line of a program's card: which program a screen shows. */
const shows = () => text('.card li');
const firstLine = (id: number) => `Start: ${bank.find((p) => p.id === id)!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`;
const right = (p: { program: Parameters<typeof judgeHere>[0] }) => judgeHere(p.program).kind === 'stops';
/** Bets today's current program on `side` and skips the bonus; then "Next program" when `next`. */
const betToday = (side: 'It stops' | 'It never stops' = 'It stops', next = true) => {
  press(side);
  press(MSG.justRun);
  if (next && button('Next program')) press('Next program');
};
const instantJudge: Judge = (p) => ({ result: Promise.resolve({ kind: 'verdict', verdict: judgeHere(p) }), cancel: () => undefined });

interface Boot {
  store?: ReturnType<typeof memory>;
  db?: ReturnType<typeof memDb>;
  person?: Person | null;
  hash?: string;
  fetch?: typeof fetch;
  motion?: boolean;
  now?: number;
  /** A clock the test moves. */
  clockAt?: () => number;
  noDownload?: boolean;
}

/** The page as main.ts starts it, with sign-in attached; `signIn(p)` changes the session, then tells the page. */
function boot(o: Boot = {}) {
  history.replaceState(null, '', o.hash ?? '#/');
  document.body.innerHTML = body;
  const store = o.store ?? memory();
  const db = o.db ?? memDb();
  const waits: (() => void)[] = [];
  const recordWait: Schedule = (fn) => {
    waits.push(fn);
    return () => {
      const i = waits.indexOf(fn);
      if (i >= 0) waits.splice(i, 1);
    };
  };
  const runJobs: (() => void)[] = [];
  const counted: number[] = [];
  const crowd: Crowd = {
    record: async (id) => (counted.push(id), { stops: 1, forever: 0 }),
    tally: async () => ({ stops: 1, forever: 0 }),
  };
  const tracked: [string, unknown][] = [];
  const track: Track = (name, props) => void tracked.push([name, props]);
  const downloads: [string, string][] = [];
  let current: Person | null = o.person ?? null;
  db.session = current?.id ?? null;
  let notify: ((p: Person | null) => void) | null = null;
  let deleteFetch: typeof fetch | null = null;
  const session = startSession({
    root: document.getElementById('app')!,
    store,
    fetch: o.fetch,
    app: {
      now: () => o.clockAt?.() ?? o.now ?? NOW,
      clock: noClock,
      reducedMotion: () => !o.motion,
      schedule: (fn) => {
        runJobs.push(fn);
        return () => {
          const i = runJobs.indexOf(fn);
          if (i >= 0) runJobs.splice(i, 1);
        };
      },
      crowd,
      recordWait,
      track,
      judge: instantJudge,
      download: o.noDownload ? undefined : (name, t) => void downloads.push([name, t]),
    },
  });
  session.attach({
    onAuth: (cb) => {
      notify = cb;
      cb(current);
      return () => {
        notify = null;
      };
    },
    mountSignIn: (host, f) => {
      deleteFetch = f;
      host.append(Object.assign(document.createElement('button'), { className: 'hw-signin-button', textContent: 'Sign in with Google' }));
      return () => host.replaceChildren();
    },
    cloudFor: (p) => supabaseCloud(db.client, p.id),
  });
  return {
    store,
    db,
    session,
    waits,
    runJobs,
    counted,
    tracked,
    downloads,
    signIn(p: Person | null) {
      current = p;
      db.session = p?.id ?? null;
      notify?.(p);
    },
    fireWait: () => waits.splice(0).forEach((f) => f()),
    deleteFetch: () => deleteFetch!,
  };
}

const dayOf = (s: KV, owner: string) => readDay(s, 1, owner);
const heading = () => text('#program-heading');
const balance = () => text('.balance');

beforeEach(() => {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = '';
});

describe('AC-39: the header and play without signing in', () => {
  it('sign-in sits in the header after the theme switch; the game plays in full with no sign-in loaded', async () => {
    history.replaceState(null, '', '#/');
    document.body.innerHTML = body;
    const store = memory();
    const s = startSession({ root: document.getElementById('app')!, store, app: { now: () => NOW, clock: noClock, reducedMotion: () => true } });
    expect($('header hw-theme-toggle')!.nextElementSibling!.id).toBe('signin');
    expect($('#signin')!.childElementCount).toBe(0);
    for (let k = 0; k < 5; k++) betToday();
    expect(dayOf(store, 'guest')!.bets).toHaveLength(5);
    expect(text('.day-card h2')).not.toBeNull();
    s.stop();
  });

  it('once attached, the template\'s controls are mounted in #signin, and unmounted at stop', async () => {
    const t = boot();
    expect(text('#signin')).toBe('Sign in with Google');
    t.session.stop();
    expect($('#signin')!.childElementCount).toBe(0);
    // A second attach is ignored.
    t.session.attach({ onAuth: () => () => undefined });
  });

  it('the Google button\'s colours, in both themes, are BUILD_ROUTINE.md\'s, and the G for dark shows only on a dark page', () => {
    const css = readFileSync('src/styles.css', 'utf8');
    const light = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
    expect(light).toMatch(/--signin-fill: #ffffff;/i);
    expect(light).toMatch(/--signin-stroke: #747775;/i);
    expect(light).toMatch(/--signin-text: #1f1f1f;/i);
    const darks = [...css.matchAll(/--signin-fill: #131314;\s*--signin-stroke: #8e918f;\s*--signin-text: #e3e3e3;\s*--g-light: none;\s*--g-dark: block;/gi)];
    expect(darks).toHaveLength(2);
    expect(css).toMatch(/\.hw-signin \.hw-signin-button \{\s*background: var\(--signin-fill\);\s*border-color: var\(--signin-stroke\);\s*color: var\(--signin-text\);/);
    expect(css).toMatch(/\.hw-signin-google-logo \.hw-g-dark \{\s*display: var\(--g-dark\);/);
    expect(css).toMatch(/\.hw-signin-panel \{[^}]*background: var\(--surface\)/);
  });
});

describe('AC-40 "Saving": a signed-in player\'s settled bets become results rows', () => {
  it('a daily bet at "Just run it", a More bet, a shared link\'s bet: one row each, as played; a challenge bet: none', async () => {
    const t = boot({ person: A });
    await settle();
    betToday('It stops', false);
    await settle();
    const mine = dayOf(t.store, A.id)!.bets[0];
    expect(t.db.mine(A.id).map(({ id: _i, created_at: _c, user_id, ...r }) => [user_id, r])).toEqual([[A.id, rowOfDaily(mine, 1)]]);
    go('#/more');
    const m = moreOrder(bank, 1).find((p) => !ids.includes(p.id))!;
    expect(shows()).toBe(firstLine(m.id));
    press('It never stops');
    go('#/p/150');
    press('It stops');
    await settle();
    expect(t.db.mine(A.id).map((r) => [r.mode, r.puzzle_id, r.stake, r.chips_delta, r.bonus])).toEqual([
      ['daily', ids[0], 10, mine.chipsDelta, null],
      ['more', m.id, 0, 0, null],
      ['more', 150, 0, 0, null],
    ]);
    const before = JSON.stringify([...t.store.map.entries()]);
    go(`#/c/${encodeProgram(F.F6)}`);
    await settle();
    press('It stops');
    await settle();
    expect(text('.result h3')).not.toBeNull();
    expect(t.db.mine(A.id)).toHaveLength(3);
    expect(JSON.stringify([...t.store.map.entries()])).toBe(before);
    expect(readQueue(t.store, A.id)).toEqual([]);
  });

  it('a bonus chosen: the row holds the bonus and whether it was right, and the chips with it', async () => {
    const t = boot({ person: A });
    await settle();
    press('It stops');
    const choice = $$('.bonus button').find((b) => b.textContent !== MSG.justRun)!;
    choice.click();
    await settle();
    const mine = dayOf(t.store, A.id)!.bets[0];
    expect(mine.bonus).not.toBeNull();
    expect(t.db.mine(A.id)[0]).toMatchObject({ bonus: mine.bonus, bonus_correct: mine.bonusCorrect, chips_delta: mine.chipsDelta });
  });

  it('touch_person() at sign-in and once on each load with a session; a repeated notice for the same person is not a sign-in', async () => {
    const t = boot();
    await settle();
    expect(t.db.calls('touch')).toHaveLength(0);
    t.signIn(A);
    await settle();
    expect(t.db.calls('touch').map((c) => c.user)).toEqual([A.id]);
    t.signIn({ ...A });
    await settle();
    expect(t.db.calls('touch')).toHaveLength(1);
    expect(t.db.people.get(A.id)).toBeDefined();
    // A reload with the session: once more.
    t.session.stop();
    const again = boot({ store: t.store, db: t.db, person: A });
    await settle();
    expect(again.db.calls('touch')).toHaveLength(2);
  });

  it('a failed save stays in the browser under that account, is not sent signed out or for another account, and is sent at its next sign-in', async () => {
    const t = boot({ person: A });
    await settle();
    t.db.fail('insert');
    betToday();
    await settle();
    expect(readQueue(t.store, A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
    t.db.fail('insert', false);
    t.signIn(null);
    await settle();
    betToday();
    await settle();
    t.signIn(B);
    await settle();
    // B's page sends nothing of A's (and the offer of the guest's bet is not answered).
    expect(t.db.calls('insert').filter((c) => (c.detail as ResultRow & { user_id: string }).user_id === A.id && c.user !== A.id)).toEqual([]);
    expect(t.db.mine(B.id)).toEqual([]);
    expect(readQueue(t.store, A.id)).toHaveLength(1);
    t.signIn(A);
    await settle();
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
    expect(readQueue(t.store, A.id)).toEqual([]);
  });

  it('a duplicate from a second device (23505): it leaves the queue and the browser takes the row\'s side, stake, result and chips', async () => {
    const db = memDb();
    const p = TODAY[0];
    const theirs = db.put(A.id, { day: dayDate(1), puzzle_id: p.id, mode: 'daily', side: 'forever', stake: 25, bonus: null, correct: !right(p), bonus_correct: null, chips_delta: right(p) ? -25 : 25 });
    // This page could not read the day's rows, so it lets the program be bet again.
    db.fail('daily');
    const t = boot({ db, person: A });
    await settle();
    expect(heading()).toBe('Program 1 of 5');
    betToday('It stops', false);
    await settle();
    const bet = dayOf(t.store, A.id)!.bets[0];
    expect([bet.side, bet.stake, bet.correct, bet.chipsDelta]).toEqual([theirs.side, theirs.stake, theirs.correct, theirs.chips_delta]);
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(t.db.mine(A.id)).toHaveLength(1);
    expect(balance()).toBe(String(replay([bet]).after));
  });

  it('a More duplicate: the browser takes the row\'s side and result; the nearest case, the same side, changes nothing', async () => {
    const db = memDb();
    const m = moreOrder(bank, 1).find((p) => !ids.includes(p.id))!;
    db.put(A.id, { day: dayDate(1), puzzle_id: m.id, mode: 'more', side: 'forever', stake: 0, bonus: null, correct: !right(m), bonus_correct: null, chips_delta: 0 });
    db.fail('select');
    const t = boot({ db, person: A, hash: '#/more' });
    await settle();
    t.db.fail('select', false);
    expect(shows()).toBe(firstLine(m.id));
    press('It stops');
    await settle();
    expect(readMore(t.store, A.id).played.map((b) => [b.id, b.side, b.correct])).toEqual([[m.id, 'forever', !right(m)]]);
  });

  it('a save refused with daily_limit counts as saved: it leaves the queue, the browser keeps its copy, and the next load does not send it', async () => {
    const db = memDb();
    for (let k = 0; k < 5; k++) db.put(A.id, { day: dayDate(1), puzzle_id: 4000 + k, mode: 'daily', side: 'stops', stake: 10, bonus: null, correct: true, bonus_correct: null, chips_delta: 10 });
    const t = boot({ db, person: A });
    await settle();
    betToday('It never stops', false);
    await settle();
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(dayOf(t.store, A.id)!.bets[0].side).toBe('forever');
    const inserts = t.db.calls('insert').length;
    expect(inserts).toBe(1);
    t.session.stop();
    boot({ store: t.store, db, person: A });
    await settle();
    expect(db.calls('insert')).toHaveLength(inserts);
  });

  it('a row the database can never take leaves the queue; one that failed stays, and the rows after it are still sent', async () => {
    const t = boot({ person: A });
    await settle();
    t.db.fail('insert');
    betToday();
    betToday();
    await settle();
    expect(readQueue(t.store, A.id)).toHaveLength(2);
    t.db.fail('insert', false);
    // The first queued row is one the database refuses for good (a check), the second goes.
    const q = readQueue(t.store, A.id);
    t.store.set(queueKeyOf(A.id), JSON.stringify([{ ...q[0], day: '2026-12-26', puzzle_id: 5001 }, q[1]]));
    const orig = t.db.client.from.bind(t.db.client);
    t.db.client.from = (table) => {
      const q2 = orig(table);
      const insert = q2.insert.bind(q2);
      q2.insert = (row) => ((row as ResultRow).puzzle_id === 5001 ? Object.assign(q2, { then: (ok: (a: unknown) => unknown) => Promise.resolve({ data: null, error: { code: '23514', message: 'check' } }).then(ok) }) : insert(row));
      return q2;
    };
    t.signIn(null);
    t.signIn(A);
    await settle();
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[1]]);
  });
});

describe('AC-40 "Saving": the queue, one pass at a time', () => {
  it('a row that fails is kept and the rows after it are still sent in the same pass; the next pass sends it', async () => {
    const t = boot({ person: A });
    await settle();
    t.db.fail('insert');
    betToday();
    betToday();
    await settle();
    t.db.fail('insert', false);
    // Program 1's row fails once more (the network), program 2's goes.
    let refuse = true;
    const orig = t.db.client.from.bind(t.db.client);
    t.db.client.from = (table) => {
      const q = orig(table);
      const insert = q.insert.bind(q);
      q.insert = (row) =>
        refuse && (row as ResultRow).puzzle_id === ids[0]
          ? Object.assign(q, { then: (ok: (a: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }).then(ok) })
          : insert(row);
      return q;
    };
    t.signIn(null);
    t.signIn(A);
    await settle();
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[1]]);
    expect(readQueue(t.store, A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
    refuse = false;
    t.signIn(null);
    t.signIn(A);
    await settle();
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[1], ids[0]]);
    expect(readQueue(t.store, A.id)).toEqual([]);
  });
});

describe('AC-40 "Saving" and acceptance/m2.md observation 4: a tab still on yesterday\'s set', () => {
  it('after another tab began today\'s set, its settled bet is not in the day record but is kept in the past results and saved', async () => {
    let clockNow = Date.parse('2026-12-26T23:59:00Z');
    const t = boot({ person: A, clockAt: () => clockNow });
    await settle();
    // 00:01 UTC: another tab of the same account has begun day 2; this one still shows day 1.
    clockNow = Date.parse('2026-12-27T00:01:00Z');
    const ids2 = todaysFive(bank, 2).map((p) => p.id);
    writeDay(t.store, { v: 1, owner: A.id, day: 2, ids: ids2, bets: [], at: 0 }, clockNow);
    press('It never stops');
    press(MSG.justRun);
    await settle();
    expect(readDay(t.store, 2, A.id)!.bets).toEqual([]);
    expect(readPast(t.store, A.id).days.find((d) => d.day === 1)!.bets.map((b) => [b.id, b.side])).toEqual([[ids[0], 'forever']]);
    expect(t.db.mine(A.id).map((r) => [r.day, r.puzzle_id, r.side])).toEqual([[dayDate(1), ids[0], 'forever']]);
    expect(readQueue(t.store, A.id)).toEqual([]);
  });
});

describe('AC-40 "Another device": the day\'s rows read at load and at sign-in', () => {
  const twoBet = (db: ReturnType<typeof memDb>) =>
    [0, 1].map((k) =>
      db.put(A.id, { day: dayDate(1), puzzle_id: ids[k], mode: 'daily', side: 'stops', stake: 25, bonus: null, correct: right(TODAY[k]), bonus_correct: null, chips_delta: right(TODAY[k]) ? 25 : -25 }),
    );

  it('"Checking your record..." while it reads; then the two programs show as bet, the third is next, no record_bet for them, the chips replayed', async () => {
    const db = memDb();
    const rows = twoBet(db);
    db.hold('daily');
    const t = boot({ db });
    t.signIn(A);
    await settle();
    expect(text('.checking-record')).toBe(MSG.checkingRecord);
    expect(button('It stops')).toBeUndefined();
    expect(t.waits).toHaveLength(1);
    db.release('daily');
    await settle();
    expect(t.waits).toHaveLength(0);
    expect(heading()).toBe('Program 3 of 5');
    expect(button('It stops')).toBeDefined();
    const expected = replay(rows.map((r) => ({ stake: r.stake, correct: r.correct, bonusCorrect: r.bonus_correct }))).after;
    expect(balance()).toBe(String(expected));
    expect(dayOf(t.store, A.id)!.bets.map((b) => b.id)).toEqual([ids[0], ids[1]]);
    betToday();
    await settle();
    expect(t.counted).toEqual([ids[2]]);
    expect(t.db.mine(A.id)).toHaveLength(3);
  });

  it('the wait is RECORD_MS; past it the set plays from this browser, and an answer that comes later replaces the browser\'s copy', async () => {
    expect(RECORD_MS).toBe(3000);
    const db = memDb();
    twoBet(db);
    db.hold('daily');
    const t = boot({ db, person: A });
    await settle();
    expect(text('.checking-record')).toBe(MSG.checkingRecord);
    t.fireWait();
    expect(text('.checking-record')).toBeNull();
    expect(heading()).toBe('Program 1 of 5');
    // The player bets program 1 here, the other side from the other device's row; the save is a duplicate.
    db.hold('insert');
    betToday('It never stops', false);
    expect(dayOf(t.store, A.id)!.bets[0].side).toBe('forever');
    db.release('daily');
    await settle();
    expect(dayOf(t.store, A.id)!.bets.map((b) => [b.id, b.side])).toEqual([
      [ids[0], 'stops'],
      [ids[1], 'stops'],
    ]);
    db.release('insert');
    await settle();
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(t.db.mine(A.id)).toHaveLength(2);
    // The next program is the first one without a bet.
    expect(heading()).toBe('Program 3 of 5');
  });

  it('a read that fails: the set plays from this browser\'s record for the account, at once', async () => {
    const db = memDb();
    twoBet(db);
    db.fail('daily');
    const t = boot({ db, person: A });
    await settle();
    expect(text('.checking-record')).toBeNull();
    expect(heading()).toBe('Program 1 of 5');
    expect(t.waits).toHaveLength(0);
    // The nearest case: the wait fired first, then the failure: nothing more is drawn.
    const db2 = memDb();
    db2.hold('daily');
    const t2 = boot({ db: db2, person: A });
    await settle();
    t2.fireWait();
    db2.fail('daily');
    db2.release('daily');
    await settle();
    expect(heading()).toBe('Program 1 of 5');
  });

  it('a read that answers with rows the browser already has changes nothing and sends nothing', async () => {
    const store = memory();
    const db = memDb();
    const t = boot({ store, db, person: A });
    await settle();
    betToday();
    await settle();
    const before = store.get(dayKeyOf(A.id));
    t.session.stop();
    boot({ store, db, person: A });
    await settle();
    expect(store.get(dayKeyOf(A.id))).toBe(before);
    expect(db.calls('insert')).toHaveLength(1);
    expect(heading()).toBe('Program 2 of 5');
  });

  it('"More programs" skips programs in the person\'s saved rows; a shared link to one shows its result', async () => {
    const db = memDb();
    const order = moreOrder(bank, 1).filter((p) => !ids.includes(p.id));
    db.put(A.id, { day: '2026-12-20', puzzle_id: order[0].id, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: right(order[0]), bonus_correct: null, chips_delta: 0 });
    const t = boot({ db, hash: '#/more' });
    await settle();
    expect(shows()).toBe(firstLine(order[0].id));
    t.signIn(A);
    await settle();
    expect(shows()).toBe(firstLine(order[1].id));
    go(`#/p/${order[0].id}`);
    expect(text('.result h3')).not.toBeNull();
    expect(button('It stops')).toBeUndefined();
  });
});

describe('AC-40 "Whose records": a change of person', () => {
  it('THE CHANGE-OF-PERSON TEST: A signs out at the bonus step and B signs in; nothing of A reaches B\'s view or B\'s next save', async () => {
    const t = boot({ person: A });
    await settle();
    betToday('It never stops');
    go('#/more');
    press('It stops');
    await settle();
    go('#/');
    // A at the bonus step of program 2, with any save held in flight.
    t.db.hold('insert');
    press('It never stops');
    expect($('.bonus')).not.toBeNull();
    t.signIn(null);
    await settle();
    t.signIn(B);
    await settle();
    t.db.release('insert');
    await settle();

    // B's view: a fresh day, no chips of A's, no result, no More bet of A's, and My record empty.
    expect(heading()).toBe('Program 1 of 5');
    expect(balance()).toBe('100');
    expect($('.result')).toBeNull();
    expect($('.bonus')).toBeNull();
    expect($('.guest-offer')).toBeNull();
    go('#/more');
    expect(shows()).toBe(firstLine(moreOrder(bank, 1).find((p) => !ids.includes(p.id))!.id));
    go('#/stats');
    await settle();
    expect(text('.record-empty')).toBe(MSG.noBets);
    expect(text('.record-whose')).toContain(B.email!);
    go('#/');

    // B's next save is B's bet only.
    betToday('It stops', false);
    await settle();
    expect(t.db.mine(B.id).map((r) => [r.mode, r.puzzle_id, r.side])).toEqual([['daily', ids[0], 'stops']]);
    expect(readQueue(t.store, B.id)).toEqual([]);
    expect(dayOf(t.store, B.id)!.bets.map((b) => b.side)).toEqual(['stops']);
    // No insert of A's was made in B's session, and A's program 2 was not sent at all (it was only queued).
    for (const c of t.db.calls('insert')) expect((c.detail as { user_id: string }).user_id === A.id && c.user === B.id).toBe(false);
    const moreId = moreOrder(bank, 1).find((p) => !ids.includes(p.id))!.id;
    expect(t.db.calls('insert').map((c) => [(c.detail as { user_id: string }).user_id, (c.detail as ResultRow).puzzle_id])).toEqual([
      [A.id, ids[0]],
      [A.id, moreId],
      [B.id, ids[0]],
    ]);

    // A's program 2 was settled for A as "Just run it", queued, not sent.
    const aDay = dayOf(t.store, A.id)!;
    expect(aDay.bets.map((b) => [b.side, b.bonus, !!b.open])).toEqual([
      ['forever', null, false],
      ['forever', null, false],
    ]);
    expect(t.db.mine(A.id).map((r) => r.mode)).toEqual(['daily', 'more']);
    expect(readQueue(t.store, A.id).map((r) => r.puzzle_id)).toEqual([ids[1]]);
    // The guest's record holds nothing of the bet.
    expect(dayOf(t.store, 'guest')?.bets ?? []).toEqual([]);

    // A back: A's day, and the queued bet sent.
    t.signIn(A);
    await settle();
    expect(heading()).toBe('Program 2 of 5');
    expect(text('.result h3')).not.toBeNull();
    expect(button('Next program')).toBeDefined();
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0], moreOrder(bank, 1).find((p) => !ids.includes(p.id))!.id, ids[1]]);
  });

  it('A to B directly (no sign-out between): A\'s save in flight sent under B\'s session is refused, stays A\'s, and B gets nothing of it', async () => {
    const t = boot({ person: A });
    await settle();
    t.db.hold('insert');
    betToday('It never stops');
    // And A at the bonus step of program 2.
    press('It stops');
    t.signIn(B);
    t.db.release('insert');
    await settle();
    expect(t.db.mine(B.id)).toEqual([]);
    expect(t.db.mine(A.id)).toEqual([]);
    expect(readQueue(t.store, A.id).map((r) => r.puzzle_id)).toEqual([ids[0], ids[1]]);
    // One insert only, program 1's, already asked for by A's page (it reached the database in B's session, where its
    // account refused it); none for the bet settled at the change, and no more of A's queue.
    expect(t.db.calls('insert').map((c) => [(c.detail as ResultRow & { user_id: string }).user_id, (c.detail as ResultRow).puzzle_id])).toEqual([[A.id, ids[0]]]);
    expect(heading()).toBe('Program 1 of 5');
    expect($('.result')).toBeNull();
    // A's page sends no more after the change, even with rows left in A's queue.
    const sent = t.db.calls('insert').length;
    await settle();
    expect(t.db.calls('insert')).toHaveLength(sent);
  });

  it('A late answer to A\'s reads after the change draws nothing on B\'s page and writes nothing of B\'s', async () => {
    const db = memDb();
    db.put(A.id, { day: dayDate(1), puzzle_id: ids[0], mode: 'daily', side: 'stops', stake: 10, bonus: null, correct: right(TODAY[0]), bonus_correct: null, chips_delta: right(TODAY[0]) ? 10 : -10 });
    db.hold('daily');
    db.hold('select');
    const t = boot({ db, person: A });
    await settle();
    t.signIn(B);
    await settle();
    // B's own reads are held too; let all go: A's page is gone, and B has no rows.
    db.release('daily');
    db.release('select');
    await settle();
    expect(heading()).toBe('Program 1 of 5');
    expect(dayOf(t.store, B.id)?.bets ?? []).toEqual([]);
    expect(text('.checking-record')).toBeNull();
  });

  it('a sign-out halfway through a day: the guest\'s own record shows; the account keeps its bets', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    betToday();
    await settle();
    t.signIn(null);
    await settle();
    expect(heading()).toBe('Program 1 of 5');
    expect(balance()).toBe('100');
    expect(dayOf(t.store, A.id)!.bets).toHaveLength(2);
    expect(t.db.mine(A.id)).toHaveLength(2);
    expect(dayOf(t.store, 'guest')?.bets ?? []).toEqual([]);
  });

  it('a sign-out during the run: the bet was settled at "Just run it" and saved; the run ends and draws nothing on the guest\'s page', async () => {
    const t = boot({ person: A, motion: true });
    await settle();
    press('It stops');
    press(MSG.justRun);
    expect(button(MSG.skip)).toBeDefined();
    await settle();
    expect(t.db.mine(A.id)).toHaveLength(1);
    t.signIn(null);
    await settle();
    t.runJobs.splice(0).forEach((f) => f());
    expect(heading()).toBe('Program 1 of 5');
    expect($('.result')).toBeNull();
    expect(button(MSG.skip)).toBeUndefined();
    expect(dayOf(t.store, 'guest')?.bets ?? []).toEqual([]);
    expect(dayOf(t.store, A.id)!.bets[0].open).toBeUndefined();
  });

  it('the bet settled at a change of person is reported once, as bet (and day_done when it is the fifth); a page with nothing open reports nothing', async () => {
    const t = boot({ person: A });
    await settle();
    for (let k = 0; k < 4; k++) betToday();
    press('It stops');
    t.tracked.length = 0;
    t.signIn(null);
    await settle();
    const aDay = dayOf(t.store, A.id)!;
    expect(t.tracked).toEqual([
      ['bet', { tier: TODAY[4].tier, side: 'stops', right: right(TODAY[4]) }],
      ['day_done', { chips: replay(aDay.bets).after }],
    ]);
    t.signIn(A);
    await settle();
    t.tracked.length = 0;
    t.signIn(null);
    await settle();
    expect(t.tracked).toEqual([]);
  });

  it('#/stats and #/admin drop what they showed for the person before', async () => {
    const t = boot({ person: A, hash: '#/stats' });
    await settle();
    go('#/');
    betToday();
    await settle();
    go('#/stats');
    await settle();
    expect(text('.record-numbers')).toContain('Days played1');
    t.signIn(null);
    await settle();
    expect(text('.record-empty')).toBe(MSG.noBets);
    t.db.admins.add(A.id);
    t.db.adminData.users = [{ user_id: A.id, email: A.email, display_name: 'Ann', first_seen: '2026-12-26T10:00:00Z', last_seen: '2026-12-26T11:00:00Z', days_played: 1, bets: 1 }];
    t.signIn(A);
    go('#/admin');
    await settle();
    expect(text('.admin-people')).toContain(A.email!);
    t.signIn(B);
    await settle();
    expect(text('.admin-people')).toBeNull();
    expect(text('.admin-only')).toBe(MSG.adminsOnly);
  });
});

describe('AC-40 "Guest bets": asked once at a sign-in', () => {
  it('"Yes" moves the guest\'s bets to the account and saves them; after a sign-out the guest starts a fresh day', async () => {
    const t = boot();
    betToday('It stops');
    betToday('It never stops');
    t.signIn(A);
    await settle();
    expect(text('.guest-offer p')).toBe(guestOfferWords(2));
    expect(text('.guest-offer p')).toBe('Add the 2 bets played in this browser before you signed in to your record?');
    press(MSG.yes);
    await settle();
    expect($('.guest-offer')).toBeNull();
    expect(heading()).toBe('Program 3 of 5');
    expect(t.db.mine(A.id).map((r) => [r.puzzle_id, r.side])).toEqual([
      [ids[0], 'stops'],
      [ids[1], 'forever'],
    ]);
    t.signIn(null);
    await settle();
    expect(heading()).toBe('Program 1 of 5');
    expect(dayOf(t.store, 'guest')?.bets ?? []).toEqual([]);
    expect(guestOfferWords(1)).toBe('Add the 1 bet played in this browser before you signed in to your record?');
  });

  it('"Yes" when the account already has a day record in this browser: the account\'s bet wins', async () => {
    const store = memory();
    const mine: Bet = { ...rowBet(0, 'forever'), at: '2026-12-26T09:00:00.000Z' };
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [mine], at: 1 }, NOW);
    const t = boot({ store });
    betToday('It stops');
    betToday('It stops');
    t.signIn(A);
    await settle();
    expect(text('.guest-offer p')).toBe(guestOfferWords(2));
    press(MSG.yes);
    await settle();
    expect(dayOf(store, A.id)!.bets.map((b) => [b.id, b.side])).toEqual([
      [ids[0], 'forever'],
      [ids[1], 'stops'],
    ]);
    // The account's own bet of program 1 went first (its load), then the guest's program 2.
    expect(t.db.mine(A.id).map((r) => [r.puzzle_id, r.side])).toEqual([
      [ids[1], 'stops'],
    ]);
  });

  it('"No" on a shared computer: the account has none of the guest\'s bets, the guest keeps them, and they are not asked about again', async () => {
    const t = boot();
    betToday();
    betToday();
    t.signIn(A);
    await settle();
    press(MSG.no);
    await settle();
    expect($('.guest-offer')).toBeNull();
    expect(heading()).toBe('Program 1 of 5');
    expect(dayOf(t.store, A.id)?.bets ?? []).toEqual([]);
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(t.db.mine(A.id)).toEqual([]);
    expect(JSON.parse(t.store.get(ASKED_KEY)!)).toHaveLength(2);
    t.signIn(null);
    await settle();
    expect(heading()).toBe('Program 3 of 5');
    t.signIn(B);
    await settle();
    expect($('.guest-offer')).toBeNull();
    t.signIn(A);
    await settle();
    expect($('.guest-offer')).toBeNull();
  });

  it('guest results played after a sign-out are asked about at the next sign-in, alone', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    t.signIn(null);
    await settle();
    betToday();
    t.signIn(A);
    await settle();
    expect(text('.guest-offer p')).toBe(guestOfferWords(1));
    // The offer closes at a change of person, unanswered, and is asked again at the next sign-in.
    t.signIn(null);
    await settle();
    expect($('.guest-offer')).toBeNull();
    t.signIn(A);
    await settle();
    expect(text('.guest-offer p')).toBe(guestOfferWords(1));
    press(MSG.yes);
    await settle();
    // The account's program 1 wins over the guest's.
    expect(t.db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
  });

  it('no offer with no guest bets, and "Yes" pressed after a change of person does nothing', async () => {
    const t = boot({ person: A });
    await settle();
    expect($('.guest-offer')).toBeNull();
    t.signIn(null);
    await settle();
    betToday();
    t.signIn(A);
    await settle();
    const yes = button(MSG.yes)!;
    t.signIn(null);
    expect($('.guest-offer')).toBeNull();
    yes.click();
    await settle();
    expect(dayOf(t.store, A.id)?.bets ?? []).toEqual([]);
  });

  it('More bets join too; a challenge bet is never asked about (it is never stored)', async () => {
    const t = boot({ hash: '#/more' });
    press('It stops');
    go(`#/c/${encodeProgram(F.F6)}`);
    await settle();
    press('It stops');
    t.signIn(A);
    await settle();
    expect(text('.guest-offer p')).toBe(guestOfferWords(1));
    press(MSG.yes);
    await settle();
    expect(t.db.mine(A.id).map((r) => r.mode)).toEqual(['more']);
    expect(readMore(t.store, 'guest').played).toEqual([]);
  });
});

/** A bet on today's program k, settled. */
function rowBet(k: number, side: 'stops' | 'forever'): Bet {
  const ok = right(TODAY[k]) === (side === 'stops');
  return { id: ids[k], side, stake: 10, correct: ok, bonus: null, bonusCorrect: null, chipsDelta: ok ? 10 : -10, at: '2026-12-26T10:00:00.000Z' };
}

describe('AC-43 "Delete my account": this browser drops that account\'s records', () => {
  const answer = (status: unknown) => async () => new Response(JSON.stringify({ status }), { headers: { 'content-type': 'application/json' } });

  it.each(['deleted', 'data-deleted'])('answered %s: the day record, past results, More bets, saves still to send and the open bet go', async (status) => {
    const store = memory();
    keepPast(store, { v: 1, owner: A.id, day: 0 + 1, ids: [], bets: [], at: 0 });
    const t = boot({ store, person: A, fetch: answer(status) });
    await settle();
    t.db.fail('insert');
    betToday();
    go('#/more');
    press('It stops');
    go('#/');
    press('It stops');
    await settle();
    expect(readQueue(store, A.id)).toHaveLength(2);
    const res = await t.deleteFetch()('https://auth.example/functions/v1/delete-account', { method: 'POST' });
    expect(await res.json()).toEqual({ status });
    for (const k of [dayKeyOf(A.id), pastKeyOf(A.id), moreKeyOf(A.id), queueKeyOf(A.id)]) expect(store.get(k)).toBeNull();
    t.db.fail('insert', false);
    t.signIn(null);
    await settle();
    // Nothing of A's is written again at the sign-out (the open bet is not settled for A).
    for (const k of [dayKeyOf(A.id), pastKeyOf(A.id), moreKeyOf(A.id), queueKeyOf(A.id)]) expect(store.get(k)).toBeNull();
    expect(t.db.calls('insert').every((c) => c.user === A.id)).toBe(true);
  });

  it('any other answer, or one that is not JSON, removes nothing; signed out, nothing is removed either', async () => {
    for (const f of [answer('error'), answer(undefined), async () => new Response('oops', { status: 500 })]) {
      const t = boot({ person: A, fetch: f });
      await settle();
      betToday();
      await t.deleteFetch()('https://x', {});
      expect(dayOf(t.store, A.id)!.bets).toHaveLength(1);
      t.session.stop();
    }
    const t = boot({ fetch: answer('deleted') });
    betToday();
    await t.deleteFetch()('https://x', {});
    expect(dayOf(t.store, 'guest')!.bets).toHaveLength(1);
  });
});

describe('AC-41 "My record"', () => {
  /** A guest history: day 1 with five bets, a past day, and a More bet. */
  function guestHistory(store: KV) {
    const bets = TODAY.map((_, k) => rowBet(k, k < 3 ? 'stops' : 'forever'));
    writeDay(store, { v: 1, owner: 'guest', day: 1, ids, bets, at: 5 }, NOW);
    writeMore(store, { v: 1, owner: 'guest', played: [{ id: 150, side: 'stops', correct: true, at: '2026-12-26T11:00:00.000Z' }] });
    return bets;
  }

  it('signed out it uses the guest\'s history, with the numbers of statsOf; with none, "No bets yet." and a link to today\'s set', async () => {
    const store = memory();
    const bets = guestHistory(store);
    const t = boot({ store, hash: '#/stats' });
    await settle();
    expect(text('#stats-heading')).toBe(MSG.myRecord);
    const dl = $$('.record-numbers dt').map((d) => [d.textContent, d.nextElementSibling!.textContent]);
    const rightN = bets.filter((b) => b.correct).length;
    const tens = (n: number) => `${n}, ${Math.round((100 * rightN) / n)}% right`;
    expect(dl).toEqual([
      ['Days played', '1'],
      ['Days in a row with all five bet', '1'],
      ["Best day's chips", String(replay(bets).after)],
      ["Bets on today's programs", tens(5)],
      ['Bets on "More programs"', '1, 100% right'],
      ['Bets at stake 10', tens(5)],
      ['Bets at stake 25', 'none'],
      ['Bets at stake 50', 'none'],
    ]);
    expect(button(MSG.downloadData)).toBeUndefined();
    t.session.stop();
    boot({ hash: '#/stats' });
    await settle();
    expect(text('.record-empty')).toBe(MSG.noBets);
    expect($('.record a')!.getAttribute('href')).toBe('#/');
  });

  it('signed in: loading, then an error with "Try again", then the person\'s rows (1,001, read in pages under a cap of 500)', async () => {
    const db = memDb({ cap: 500 });
    for (let i = 0; i < 1001; i++) db.put(A.id, { day: '2026-12-20', puzzle_id: 1 + i, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: i % 4 === 0, bonus_correct: null, chips_delta: 0 });
    db.put(B.id, { day: '2026-12-20', puzzle_id: 3000, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: true, bonus_correct: null, chips_delta: 0 });
    db.hold('select');
    const t = boot({ db, person: A, hash: '#/stats' });
    await settle();
    expect(text('.record-loading')).toBe(MSG.readingRecord);
    db.fail('select');
    db.release('select');
    await settle();
    expect(text('.record-error')).toBe(MSG.recordFailed);
    expect(document.activeElement).toBe(button(MSG.tryAgain));
    db.fail('select', false);
    press(MSG.tryAgain);
    expect(text('.record-loading')).toBe(MSG.readingRecord);
    await settle();
    const more = $$('.record-numbers dt').find((d) => d.textContent === 'Bets on "More programs"')!.nextElementSibling!.textContent;
    expect(more).toBe(`1001, ${Math.round((100 * 251) / 1001)}% right`);
    expect(t.db.calls('select').filter((c) => (c.detail as [string, unknown[]][]).some(([n]) => n === 'range')).length).toBeGreaterThanOrEqual(4);
  });

  it('signed in, a save still to send counts with the saved rows, once', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    await settle();
    t.db.fail('insert');
    betToday();
    await settle();
    go('#/stats');
    await settle();
    expect($$('.record-numbers dd')[3].textContent).toMatch(/^2, /);
  });
});

describe('AC-42 "Download my data"', () => {
  it('a JSON file: the export time, the email, first_seen, last_seen and every row of this person (1,001), no one else\'s', async () => {
    const db = memDb({ cap: 1000 });
    for (let i = 0; i < 1001; i++) db.put(A.id, { day: '2026-12-20', puzzle_id: 1 + i, mode: 'more', side: 'forever', stake: 0, bonus: null, correct: false, bonus_correct: null, chips_delta: 0 });
    db.put(B.id, { day: '2026-12-20', puzzle_id: 4999, mode: 'more', side: 'stops', stake: 0, bonus: null, correct: true, bonus_correct: null, chips_delta: 0 });
    const t = boot({ db, person: A, hash: '#/stats' });
    await settle();
    press(MSG.downloadData);
    await settle();
    expect(t.downloads).toHaveLength(1);
    const [name, json] = t.downloads[0];
    expect(name).toBe('will-it-stop-my-data.json');
    const file = JSON.parse(json);
    expect(Object.keys(file)).toEqual(['exported_at', 'email', 'first_seen', 'last_seen', 'results']);
    expect(file.exported_at).toBe(new Date(NOW).toISOString());
    expect(file.email).toBe(A.email);
    expect(file.first_seen).toBe(db.people.get(A.id)!.first_seen);
    expect(file.last_seen).toBe(db.people.get(A.id)!.last_seen);
    expect(file.results).toHaveLength(1001);
    expect(file.results.map((r: ResultRow) => r.puzzle_id)).not.toContain(4999);
    expect(json).not.toContain(B.id);
    expect(json).not.toContain('user_id');
  });

  it('a failed read says so, and no file is made; signed out there is no download button', async () => {
    const db = memDb();
    db.put(A.id, { day: '2026-12-20', puzzle_id: 7, mode: 'more', side: 'forever', stake: 0, bonus: null, correct: false, bonus_correct: null, chips_delta: 0 });
    const t = boot({ db, person: A, hash: '#/stats' });
    await settle();
    db.fail('people');
    press(MSG.downloadData);
    await settle();
    expect(text('.download-status')).toBe(MSG.downloadFailed);
    expect(t.downloads).toEqual([]);
    db.fail('people', false);
    db.people.delete(A.id);
    press(MSG.downloadData);
    await settle();
    expect(text('.download-status')).toBe('');
    expect(JSON.parse(t.downloads[0][1])).toMatchObject({ first_seen: null, last_seen: null });
  });
});

describe('AC-43 "Delete my history"', () => {
  it('confirmed: the rows, the browser\'s copy and the saves still to send are gone, "No bets yet.", and nothing queued is sent after', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    await settle();
    t.db.fail('insert');
    betToday();
    await settle();
    expect(readQueue(t.store, A.id)).toHaveLength(1);
    t.db.fail('insert', false);
    go('#/stats');
    await settle();
    press(MSG.deleteHistory);
    expect(text('#delete-question')).toBe(MSG.deleteConfirm);
    expect(document.activeElement).toBe($('.delete-confirm'));
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(text('.record-empty')).toBe(MSG.noBets);
    expect(t.db.mine(A.id)).toEqual([]);
    expect(readQueue(t.store, A.id)).toEqual([]);
    expect(dayOf(t.store, A.id)?.bets ?? []).toEqual([]);
    expect(readPast(t.store, A.id).days).toEqual([]);
    const inserts = t.db.calls('insert').length;
    t.signIn(null);
    t.signIn(A);
    await settle();
    expect(t.db.calls('insert')).toHaveLength(inserts);
    expect(t.db.mine(A.id)).toEqual([]);
    go('#/');
    expect(heading()).toBe('Program 1 of 5');
  });

  it('cancelling changes nothing', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    await settle();
    go('#/stats');
    await settle();
    const before = JSON.stringify([...t.store.map.entries()]);
    press(MSG.deleteHistory);
    press(MSG.cancel);
    expect(button(MSG.deleteHistory)).toBeDefined();
    expect($('.delete-box')).toBeNull();
    expect(t.db.mine(A.id)).toHaveLength(1);
    expect(t.db.calls('delete')).toEqual([]);
    expect(JSON.stringify([...t.store.map.entries()])).toBe(before);
  });

  it('signed out: the guest history goes; the account\'s records here stay', async () => {
    const store = memory();
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [rowBet(0, 'stops')], at: 1 }, NOW);
    const t = boot({ store });
    betToday();
    go('#/more');
    press('It stops');
    go('#/stats');
    await settle();
    press(MSG.deleteHistory);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(text('.record-empty')).toBe(MSG.noBets);
    expect(dayOf(store, 'guest')?.bets ?? []).toEqual([]);
    expect(readMore(store, 'guest').played).toEqual([]);
    expect(dayOf(store, A.id)!.bets).toHaveLength(1);
    expect(t.db.calls('delete')).toEqual([]);
  });

  it('signed out, the list of guest results answered "No" goes too; signed in, it stays (it is the guest\'s)', async () => {
    const t = boot();
    betToday();
    t.signIn(A);
    await settle();
    press(MSG.no);
    betToday();
    await settle();
    go('#/stats');
    await settle();
    press(MSG.deleteHistory);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(t.store.get(ASKED_KEY)).not.toBeNull();
    t.signIn(null);
    await settle();
    go('#/');
    go('#/stats');
    await settle();
    press(MSG.deleteHistory);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(t.store.get(ASKED_KEY)).toBeNull();
    expect(text('.record-empty')).toBe(MSG.noBets);
  });

  it('a delete the database refuses says so, and the confirm stays', async () => {
    const t = boot({ person: A });
    await settle();
    betToday();
    await settle();
    go('#/stats');
    await settle();
    t.db.fail('delete');
    press(MSG.deleteHistory);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(text('.delete-error')).toBe(MSG.deleteFailed);
    expect(t.db.mine(A.id)).toHaveLength(1);
    t.db.fail('delete', false);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(t.db.mine(A.id)).toEqual([]);
  });
});

describe('AC-44 the privacy note', () => {
  it('linked from every screen: the menu is in the header, outside the screens', async () => {
    const t = boot();
    for (const hash of ['#/', '#/more', '#/make', '#/nobody', '#/why', '#/stats', '#/privacy', '#/admin', '#/p/150']) {
      go(hash);
      expect($('header .menu a[href="#/privacy"]')!.textContent).toBe('Privacy');
    }
    t.session.stop();
  });

  it('says what section 5\'s "Personal data" table says', () => {
    boot({ hash: '#/privacy' });
    expect(text('#privacy-heading')).toBe(MSG.privacy);
    const all = text('.privacy')!;
    for (const [, lines] of PRIVACY) for (const l of lines) expect(all).toContain(l);
    const need = [
      // What is stored, kept how long, who sees it, deleted by.
      /email address and your name/,
      /while your account exists/,
      /You and HintWise’s admins can see them/,
      /"Delete my account" deletes them, unless another app on HintWise’s shared sign-in still uses your sign-in: then it deletes your data in Will It Stop\? but keeps your sign-in, and its message tells you so/,
      /When you first and last used the app/,
      // CR-6: everything a saved bet holds.
      /program’s number, the day, whether it was one of today’s five or from "More programs", your side, your stake, any bonus guess and whether it was right, whether you were right, the chips, and when the bet was saved/,
      /until you delete them with "Delete my history" or delete your account/,
      /admins see only how many bets and days you have/,
      // The copies in each browser.
      /Each browser where you were signed in keeps a copy of your bets, and shows it only to your signed-in account/,
      /Deleting your account in one browser does not reach the copies in other browsers/,
      // The export.
      /"Download my data" .* your email, when you first and last used the app, and every bet/,
      // Guest bets join only after a yes.
      /join your account only after you say yes/,
      // The crowd counts hold no person; visits without cookies.
      /They hold nothing about who bet/,
      /counted without cookies/,
      // CR-9 (standing requirement 16): the sign-in kept in the browser (supabase-js's session) until "Sign out".
      /it keeps your sign-in, until you press "Sign out" or the sign-in ends\. That is your email address, your account’s id, the keys that keep you signed in/,
      /if you have used Google sign-in, Google’s own id for you; after a Google sign-in it may also hold the key Google gave for that sign-in/,
      // The random browser id, which stays after "Sign out" and "Delete my account".
      /Asking for a code by email keeps a random id for this browser, which the sign-in service uses against abuse/,
      /The id is sent with each request for a code and each code you type\. It stays after "Sign out", "Delete my account" and "Delete my history", until you clear the site’s data/,
      // The time of the last code request (not a log), until the next sign-in.
      /The time of your last code request \(a time only, not your address or the code\) is kept until your next sign-in/,
      // The Google one-time value (CR-13): a copy stays after the return, until a sign-out.
      /Signing in with Google keeps a one-time value that checks Google’s answer\. It holds nothing about you and cannot be used again once Google has sent you back, and it stays until you sign out or clear the site’s data/,
      // The platform's log of code requests, as keyed hashes: 30 days, then deleted at a later request (CR-14).
      /logs each request for a code for 30 days, then deletes it when a later request is logged\. The log holds your email address, your network address and the browser id only as keyed hashes/,
      /The code itself is kept only as a keyed hash, until it is used or a new code replaces it; an unused code is deleted an hour or more after its 10 minutes are up/,
      // CR-10 and CR-14: what the browser's two crowd lists hold, and that they stay after the deletions.
      /a list of program numbers: the programs bet on here and, once you sign in, every program in your saved record, so that no bet is counted twice/,
      /For the last 20 of them it also keeps the counts it was sent and when the bet was sent/,
      /The list holds no side and no result, and it stays after "Delete my history", "Sign out" and "Delete my account", until you clear the site’s data/,
      // The processors.
      /Supabase \(the database and sign-in, in the US East region\), Netlify \(hosting\), Resend \(the email with your sign-in code\), Google \(if you sign in with Google\) and Cloudflare \(DNS and the sign-in check\)/,
    ];
    for (const re of need) expect(all).toMatch(re);
    // The old sentences are gone: the stored sign-in only; the Google value gone at the return; the lists "about no one".
    expect(all).not.toContain('the key that shows it is you');
    expect(all).not.toContain('until Google sends you back');
    // ("They hold nothing about who bet" stays true of the database's two counts per program, the sentence before.)
    expect(CROWD_KEPT).not.toContain('nothing about who bet');
  });

  it('CR-9 and CR-10: the note\'s numbers and keys are the code\'s', () => {
    expect(SIGN_IN_CODE_MINUTES).toBe(10);
    expect(SIGN_IN_KEPT).toContain(`after its ${SIGN_IN_CODE_MINUTES} minutes are up`);
    expect(SAID_KEEP).toBe(20);
    expect(CROWD_KEPT).toContain(`For the last ${SAID_KEEP} of them`);
    // The keys the note describes without naming them: the stored sign-in, the browser id and the code time.
    expect(signInKeyOf('https://auth.hintwise.org')).toBe('sb-auth-auth-token');
    expect([BROWSER_ID_KEY, CODE_ASKED_KEY, COUNTED_KEY, SAID_KEY]).toEqual(['hintwise.browserId', 'hintwise.signInCodeAt', 'wis.counted', 'wis.crowd.said']);
    // The note sits in the parts a reader looks in: sign-in under "If you sign in", the crowd lists under "For everyone".
    expect(PRIVACY.find(([t]) => t === 'If you sign in')![1]).toContain(SIGN_IN_KEPT);
    expect(PRIVACY.find(([t]) => t === 'For everyone')![1]).toContain(CROWD_KEPT);
  });

  /** A's program saved from another device (never bet here), and A's own bet here, then the lists as stored. */
  async function listsOfA(fetch?: typeof globalThis.fetch) {
    const store = memory();
    const db = memDb();
    const elsewhere = 4321;
    db.put(A.id, { day: dayDate(1), puzzle_id: elsewhere, mode: 'more', side: 'forever', stake: 0, bonus: null, correct: true, bonus_correct: null, chips_delta: 0 });
    const t = boot({ store, db, person: A, fetch });
    await settle();
    t.fireWait();
    await settle();
    betToday();
    await settle();
    const here = readDay(store, 1, A.id)!.bets[0].id;
    return { t, store, db, elsewhere, here, counted: () => JSON.parse(store.get(COUNTED_KEY)!) as number[], said: () => store.get(SAID_KEY) };
  }

  it('CR-14: wis.counted holds the program bet here and, once signed in, the account\'s program saved elsewhere; wis.crowd.said holds the counts and when the bet was sent', async () => {
    const l = await listsOfA();
    expect(l.counted()).toEqual(expect.arrayContaining([l.here, l.elsewhere]));
    // No record_bet for the program saved elsewhere: its bet was counted where it was made.
    expect(l.t.counted).toEqual([l.here]);
    const said = JSON.parse(l.said()!) as { list: [number, { at: number; stops?: number }][] };
    const entry = said.list.find(([id]) => id === l.here)![1];
    expect(entry.at).toBe(NOW);
    expect(entry.stops).toBe(1);
    // No side and no result in either list.
    expect(l.store.get(COUNTED_KEY)).not.toMatch(/stops|forever|correct|side/);
    expect(l.said()).not.toMatch(/side|correct|forever"?:\s*"|"right"/);
    l.t.session.stop();
  });

  it('CR-10 and CR-14: "Delete my history" and "Sign out" leave both lists as they were (nearest case: the bets go)', async () => {
    const l = await listsOfA();
    const counted = l.store.get(COUNTED_KEY);
    const said = l.said();
    go('#/stats');
    await settle();
    press(MSG.deleteHistory);
    ($('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(l.store.get(dayKeyOf(A.id))).toBeNull();
    expect(l.store.get(COUNTED_KEY)).toBe(counted);
    expect(l.said()).toBe(said);
    l.t.signIn(null);
    await settle();
    expect(l.store.get(COUNTED_KEY)).toBe(counted);
    expect(l.said()).toBe(said);
    l.t.session.stop();
  });

  it('CR-14: "Delete my account" leaves both lists, the account\'s program from another device included', async () => {
    const answer = async () => new Response(JSON.stringify({ status: 'deleted' }), { headers: { 'content-type': 'application/json' } });
    const l = await listsOfA(answer as unknown as typeof fetch);
    const counted = l.store.get(COUNTED_KEY);
    const said = l.said();
    await l.t.deleteFetch()('https://auth.example/functions/v1/delete-account', { method: 'POST' });
    l.t.signIn(null);
    await settle();
    expect(l.store.get(dayKeyOf(A.id))).toBeNull();
    expect(l.store.get(COUNTED_KEY)).toBe(counted);
    expect(l.counted()).toContain(l.elsewhere);
    expect(l.said()).toBe(said);
    l.t.session.stop();
  });
});

describe('AC-45 and AC-46 the admin panel', () => {
  it('signed out: "This page is for HintWise admins", and no admin function is called', async () => {
    const t = boot({ hash: '#/admin' });
    await settle();
    expect(text('#admin-heading')).toBe(MSG.admin);
    expect(text('.admin-only')).toBe(MSG.adminsOnly);
    expect(t.db.calls('admin')).toEqual([]);
  });

  it('a signed-in non-admin: the same words, after only the call that decides it', async () => {
    const t = boot({ person: A, hash: '#/admin' });
    await settle();
    expect(text('.admin-only')).toBe(MSG.adminsOnly);
    expect(t.db.calls('admin').map((c) => c.detail)).toEqual(['admin_stats']);
  });

  it('an admin: the people (as text, in the order given: newest first), the totals, and the programs the crowd gets wrong, linked', async () => {
    const db = memDb();
    db.admins.add(A.id);
    const evil = '<img src=x onerror="window.hacked=1">';
    db.adminData = {
      stats: { people: 2, new_7_days: 1, saved_bets: 12, crowd_bets: 345 },
      users: [
        { user_id: B.id, email: evil, display_name: '<b>Bo</b>', first_seen: '2026-12-26T10:00:00+00:00', last_seen: '2026-12-26T11:00:00+00:00', days_played: 1, bets: 5 },
        { user_id: A.id, email: A.email, display_name: null, first_seen: '2026-12-20T10:00:00+00:00', last_seen: '2026-12-25T11:00:00+00:00', days_played: 3, bets: 7 },
        { user_id: 'x', email: null, display_name: null, first_seen: '2026-12-19T10:00:00+00:00', last_seen: '2026-12-19T10:00:00+00:00', days_played: 0, bets: 0 },
      ],
      tallies: [
        { puzzle_id: TODAY[0].id, stops: 3, forever: 7 },
        { puzzle_id: TODAY[1].id, stops: 1, forever: 1 },
      ],
    };
    db.hold('admin');
    boot({ db, person: A, hash: '#/admin' });
    await settle();
    expect(text('.admin-loading')).toBe(MSG.adminLoading);
    db.release('admin');
    await settle();
    expect($$('.admin-totals dt').map((d) => [d.textContent, d.nextElementSibling!.textContent])).toEqual([
      ['People', '2'],
      ['New in 7 days', '1'],
      ['Saved bets', '12'],
      ['Crowd bets', '345'],
    ]);
    expect($$('.admin-people th').map((h) => h.textContent)).toEqual(['Email', 'Name', 'First seen', 'Last seen', 'Days played', 'Bets']);
    expect($$('.admin-people tbody tr').map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      [evil, '<b>Bo</b>', '2026-12-26', '2026-12-26', '1', '5'],
      [A.email, '', '2026-12-20', '2026-12-25', '3', '7'],
      ['', '', '2026-12-19', '2026-12-19', '0', '0'],
    ]);
    expect($('.admin-people img')).toBeNull();
    expect($('.admin-people b')).toBeNull();
    const wrong = TODAY[0].verdict === 'stops' ? 7 : 3;
    expect($$('.admin-fooled li').map((li) => [li.querySelector('a')!.getAttribute('href'), li.textContent])).toEqual([
      [`#/p/${TODAY[0].id}`, `Program ${TODAY[0].id}: ${Math.round((100 * wrong) / 10)}% of 10 bets on the wrong side`],
    ]);
    expect(db.calls('admin').map((c) => c.detail)).toEqual(['admin_stats', 'admin_users', 'admin_tallies']);
  });

  it('empty: no one yet, no program with 10 bets; an error with "Try again"', async () => {
    const db = memDb();
    db.admins.add(A.id);
    db.fail('admin');
    boot({ db, person: A, hash: '#/admin' });
    await settle();
    expect(text('.admin-error')).toBe(MSG.adminFailed);
    expect(document.activeElement).toBe(button(MSG.tryAgain));
    db.fail('admin', false);
    press(MSG.tryAgain);
    expect(text('.admin-loading')).toBe(MSG.adminLoading);
    await settle();
    expect(text('.admin-people')).toBeNull();
    expect($$('.admin-empty').map((p) => p.textContent)).toEqual(['No one has signed in yet.', 'No program has 10 bets yet.']);
    // Each visit reads afresh.
    go('#/');
    go('#/admin');
    await settle();
    expect(db.calls('admin').filter((c) => c.detail === 'admin_stats')).toHaveLength(3);
  });

  it('#/admin is not in the menu, and the page can be reached by its address alone', () => {
    expect(body).not.toContain('#/admin');
  });
});

describe('the pieces around the edges', () => {
  it('a duplicate of a past day\'s bet, sent the next day: the database\'s copy replaces the past result; the same copy changes nothing', async () => {
    const store = memory();
    const db = memDb();
    const t1 = boot({ store, db, person: A });
    await settle();
    db.fail('insert');
    betToday('It stops', false);
    await settle();
    t1.session.stop();
    const p = TODAY[0];
    db.fail('insert', false);
    db.put(A.id, { day: dayDate(1), puzzle_id: p.id, mode: 'daily', side: 'forever', stake: 50, bonus: null, correct: !right(p), bonus_correct: null, chips_delta: right(p) ? -50 : 50 });
    boot({ store, db, person: A, now: NOW + 86_400_000 });
    await settle();
    expect(readQueue(store, A.id)).toEqual([]);
    const past = readPast(store, A.id).days.find((d) => d.day === 1)!.bets[0];
    expect([past.side, past.stake, past.correct]).toEqual(['forever', 50, !right(p)]);
    expect(heading()).toBe('Program 1 of 5');
  });

  it('browserStore.remove takes the key from localStorage and the page\'s copy; with storage blocked it still forgets it', () => {
    const s = browserStore();
    s.set('wis.test', 'x');
    expect(localStorage.getItem('wis.test')).toBe('x');
    s.remove!('wis.test');
    expect(localStorage.getItem('wis.test')).toBeNull();
    expect(s.get('wis.test')).toBeNull();
    const blocked = browserStore(() => {
      throw new Error('blocked');
    });
    blocked.set('k', 'v');
    expect(blocked.get('k')).toBe('v');
    blocked.remove!('k');
    expect(blocked.get('k')).toBeNull();
  });

  it('the default download: a link to a JSON blob, clicked, then removed', async () => {
    const made: Blob[] = [];
    const clicked: string[] = [];
    const orig = { create: URL.createObjectURL, revoke: URL.revokeObjectURL, click: HTMLAnchorElement.prototype.click };
    URL.createObjectURL = (b: Blob) => (made.push(b), 'blob:x');
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicked.push(`${this.getAttribute('download')} ${this.href}`);
    };
    try {
      const db = memDb();
      db.put(A.id, { day: '2026-12-20', puzzle_id: 7, mode: 'more', side: 'forever', stake: 0, bonus: null, correct: false, bonus_correct: null, chips_delta: 0 });
      boot({ db, person: A, hash: '#/stats', noDownload: true });
      await settle();
      press(MSG.downloadData);
      await settle();
      expect(clicked).toEqual(['will-it-stop-my-data.json blob:x']);
      expect(made[0].type).toBe('application/json');
      expect(document.querySelector('a[download]')).toBeNull();
    } finally {
      URL.createObjectURL = orig.create;
      URL.revokeObjectURL = orig.revoke;
      HTMLAnchorElement.prototype.click = orig.click;
    }
  });

  it('the guest offer goes at the top of the page when there is no main yet', async () => {
    history.replaceState(null, '', '#/');
    document.body.innerHTML = '<div id="app"></div>';
    const store = memory();
    writeDay(store, { v: 1, owner: 'guest', day: 1, ids, bets: [rowBet(0, 'stops')], at: 1 }, NOW);
    const root = document.getElementById('app')!;
    const s = startSession({ root, store, app: { now: () => NOW, clock: noClock, reducedMotion: () => true } });
    root.querySelector('#main')!.remove();
    let cb: (p: Person | null) => void = () => undefined;
    s.attach({ onAuth: (c) => ((cb = c), () => undefined) });
    cb(A);
    expect(root.firstElementChild!.className).toBe('guest-offer');
    s.stop();
  });
});

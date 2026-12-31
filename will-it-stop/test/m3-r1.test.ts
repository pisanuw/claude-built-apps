// @vitest-environment jsdom
/**
 * Milestone 3, round 1 (build/review-m3-r1.md, acceptance/m3.md): the reviewer's probes M1 to M6 kept as tests, with
 * the nearest cases the old code got right and other forms of each input, and one test for each of R3.1-5's gaps.
 */
import { describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { moreOrder, todaysFive } from '../src/core/day';
import { SAID_KEY, writeSaid, type Crowd, type Tally } from '../src/lib/crowd';
import { dailyBets, DAY_KEY, keepPast, PAST_KEY, readPast, writeDay, type Bet, type DayRecord, type KV } from '../src/lib/day-store';
import { MORE_KEY } from '../src/lib/more-store';
import { mountApp, type AppOptions, type ShareNav } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';

const bank = loadBank();
const noClock: Schedule = () => () => undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));
const at = (iso: string) => Date.parse(iso);
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const firstLine = (id: number) => `Start: ${bank.find((p) => p.id === id)!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`;
const $ = (sel: string, root: ParentNode = document) => root.querySelector<HTMLElement>(sel);
const text = (sel: string, root: ParentNode = document) => $(sel, root)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string, root: ParentNode = document) => [...root.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string, root: ParentNode = document) => button(name, root)!.click();
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

/** One page at `hash`, on the clock `now`. */
function page(opts: AppOptions, hash = '#/') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
  return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, ...opts });
}

/** Bets "It stops" on `n` programs of the day the page is on ("Just run it" each time). */
function play(n: number, root: ParentNode = document) {
  for (let k = 0; k < n; k++) {
    press('It stops', root);
    press('Just run it', root);
    if (k < n - 1 && button('Next program', root)) press('Next program', root);
  }
}

/** Plays `n` of day `day`'s programs in a page of its own, then closes it. */
function playDay(store: KV, day: string, n = 5) {
  const app = page({ store, now: () => at(day) });
  play(n);
  app.stop();
}

const day1 = todaysFive(bank, 1).map((p) => p.id); // [1, 4, 7, 10, 13]: 1, 7 and 13 stop; 4 and 10 never do

describe('R3.1-1 (major), AC-30 and AC-31: programs bet on a past day are already played', () => {
  it('M1: day 1 played in full; on day 2 "More programs" begins with the first program of the order not played on day 1', () => {
    const store = memory();
    playDay(store, '2026-12-26T12:00:00Z');
    const app = page({ store, now: () => at('2026-12-27T12:00:00Z') }, '#/more');
    const first = moreOrder(bank, 2).find((p) => !day1.includes(p.id))!;
    // The order puts day 1's five first (the longest wait); none of them is offered.
    expect(moreOrder(bank, 2).slice(0, 5).map((p) => p.id)).toEqual(day1);
    expect(text('.card li')).toBe(firstLine(first.id));
    // Played through, More never offers one of them.
    const offered: number[] = [];
    for (let k = 0; k < 12; k++) {
      const id = moreOrder(bank, 2).find((p) => text('.card li') === firstLine(p.id))!.id;
      offered.push(id);
      press('It stops');
      press('Next program');
    }
    expect(offered.filter((id) => day1.includes(id))).toEqual([]);
    expect(offered[0]).toBe(first.id);
    app.stop();
  });

  it('M1: day 1 played; on day 2 a link to one of its programs shows the result, with its set, and no buttons', () => {
    const store = memory();
    playDay(store, '2026-12-26T12:00:00Z');
    const app = page({ store, now: () => at('2026-12-27T12:00:00Z') }, `#/p/${day1[2]}`);
    expect(button('It stops')).toBeUndefined();
    expect(text('.result-heading')).toBe('You were right');
    expect(text('.past-set')).toBe('You bet on this one in Set #1.');
    // A wrong one says so.
    go(`#/p/${day1[1]}`);
    expect(text('.result-heading')).toBe('You were wrong');
    app.stop();
  });

  it('other forms: a day several days back; a day half played (its unbet programs are still offered); a bet left open at the day change', () => {
    const store = memory();
    playDay(store, '2026-12-26T12:00:00Z', 2); // ids 1 and 4 bet
    // Day 2's page opens a fresh day: day 1's two settled bets reach the past results.
    let app = page({ store, now: () => at('2026-12-27T12:00:00Z') });
    press('It stops'); // day 2's first program left open at the bonus step
    app.stop();
    app = page({ store, now: () => at('2026-12-30T12:00:00Z') }, '#/more'); // day 5
    expect(readPast(store).days.map((d) => [d.day, d.bets.map((b) => b.id)])).toEqual([
      [1, [1, 4]],
      [2, [todaysFive(bank, 2)[0].id]],
    ]);
    const played = new Set([1, 4, todaysFive(bank, 2)[0].id]);
    const expected = moreOrder(bank, 5).filter((p) => !played.has(p.id));
    expect(text('.card li')).toBe(firstLine(expected[0].id));
    // Day 1's unbet programs (7, 10, 13) come in their place in the order.
    expect(expected.map((p) => p.id).filter((id) => day1.includes(id))).toEqual([7, 10, 13]);
    app.stop();
  });

  it('nearest case: a browser that played no past day is offered the order from its first program', () => {
    const app = page({ store: memory(), now: () => at('2026-12-27T12:00:00Z') }, '#/more');
    expect(text('.card li')).toBe(firstLine(moreOrder(bank, 2)[0].id));
    app.stop();
  });

  it('a More bet and a link bet still count as played, and More bets win over a past daily bet of the same program', () => {
    const store = memory();
    playDay(store, '2026-12-26T12:00:00Z');
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 7, side: 'forever', correct: false, at: 'x' }] }));
    const app = page({ store, now: () => at('2026-12-27T12:00:00Z') }, '#/p/7');
    expect(text('.result-heading')).toBe('You were wrong');
    expect($('.past-set')).toBeNull();
    app.stop();
  });

  it('a tab still on yesterday\'s set, after another tab began today\'s: its settled bets reach the past results (acceptance/m2.md, observation 4)', () => {
    const store = memory();
    let t = at('2026-12-26T23:59:00Z');
    const old = page({ store, now: () => t });
    t = at('2026-12-27T00:01:00Z');
    // Another tab begins day 2.
    writeDay(store, { v: 1, owner: 'guest', day: 2, ids: todaysFive(bank, 2).map((p) => p.id), bets: [], at: 0 }, t);
    play(2); // the old tab plays day 1 on, in memory
    expect(JSON.parse(store.get(DAY_KEY)!).day).toBe(2);
    expect(readPast(store).days).toEqual([{ day: 1, bets: [expect.objectContaining({ id: 1 }), expect.objectContaining({ id: 4 })] }]);
    old.stop();
  });

  it('the bet on a program already played is refused in another tab that still offers it', () => {
    const store = memory();
    const app = page({ store, now: () => at('2026-12-27T12:00:00Z') }, '#/p/1');
    // Meanwhile the past results gain a bet on program 1 (another tab's day change).
    keepPast(store, { v: 1, owner: 'guest', day: 1, ids: day1, bets: [bet(1, 'stops', true)], at: 1 });
    press('It never stops');
    expect(text('.result-heading')).toBe('You were right');
    expect(store.get(MORE_KEY)).toBeNull();
    app.stop();
  });
});

const bet = (id: number, side: 'stops' | 'forever', correct: boolean, open = false): Bet => ({
  id,
  side,
  stake: 10,
  correct,
  bonus: null,
  bonusCorrect: null,
  chipsDelta: correct ? 10 : -10,
  at: '2026-12-26T12:00:00Z',
  ...(open ? { open: true as const } : {}),
});
/** A readable record of `day`: the place is on an open bet, else after the last bet (or `place`). */
const rec = (day: number, bets: Bet[], place?: number): DayRecord => ({
  v: 1,
  owner: 'guest',
  day,
  ids: todaysFive(bank, day).map((p) => p.id),
  bets,
  at: place ?? (bets.some((b) => b.open) ? bets.length - 1 : Math.min(bets.length, 5)),
});

describe('the past results in the browser (day-store)', () => {
  const t2 = at('2026-12-27T12:00:00Z');

  it('writeDay keeps the replaced record\'s bets under its day; a bet left open there counts as "Just run it" (AC-13)', () => {
    const store = memory();
    writeDay(store, rec(1, [bet(1, 'stops', true), bet(4, 'stops', false), bet(7, 'forever', false, true)]), t2);
    expect(store.get(PAST_KEY)).toBeNull();
    writeDay(store, rec(2, []), t2);
    expect(readPast(store)).toEqual({ v: 1, owner: 'guest', days: [{ day: 1, bets: [bet(1, 'stops', true), bet(4, 'stops', false), bet(7, 'forever', false)] }] });
  });

  it('a refused record (a tab on an older set) keeps only its settled bets: its open bet is still that tab\'s to settle', () => {
    const store = memory();
    writeDay(store, rec(2, []), t2);
    expect(writeDay(store, rec(1, [bet(1, 'stops', true), bet(4, 'stops', false, true)]), t2)).toBe(false);
    expect(readPast(store).days).toEqual([{ day: 1, bets: [bet(1, 'stops', true)] }]);
  });

  it('a record of the same day replaced keeps nothing; one with no settled bet writes nothing', () => {
    const store = memory();
    writeDay(store, rec(2, [bet(2, 'stops', true)]), t2);
    writeDay(store, rec(2, [bet(2, 'stops', true), bet(5, 'stops', true)]), t2);
    expect(store.get(PAST_KEY)).toBeNull();
    writeDay(store, rec(1, []), at('2026-12-26T12:00:00Z'));
    const s2 = memory();
    writeDay(s2, rec(1, []), t2);
    writeDay(s2, rec(2, []), t2);
    expect(s2.get(PAST_KEY)).toBeNull();
  });

  it('a stored record of a day still to come (a clock that was ahead) is written over and not kept', () => {
    const store = memory();
    store.set(DAY_KEY, JSON.stringify(rec(3, [bet(3, 'stops', true)])));
    expect(writeDay(store, rec(2, []), t2)).toBe(true);
    expect(store.get(PAST_KEY)).toBeNull();
  });

  it('keepPast: merges by day, keeps the first bet on a program, sorts the days; a write only when something is new', () => {
    const writes: string[] = [];
    const base = memory();
    const store: KV = { get: base.get, set: (k, v) => (writes.push(k), base.set(k, v)) };
    keepPast(store, rec(2, [bet(2, 'stops', true)]));
    keepPast(store, rec(1, [bet(1, 'forever', false)]));
    keepPast(store, rec(2, [bet(2, 'forever', false), bet(5, 'stops', true)]));
    keepPast(store, rec(2, [bet(2, 'forever', false), bet(5, 'stops', true)]));
    expect(writes).toEqual([PAST_KEY, PAST_KEY, PAST_KEY]);
    expect(readPast(store).days).toEqual([
      { day: 1, bets: [bet(1, 'forever', false)] },
      { day: 2, bets: [bet(2, 'stops', true), bet(5, 'stops', true)] },
    ]);
  });

  it('readPast is lenient: a malformed record is empty; a malformed day, a repeated day, a malformed, open or repeated bet is dropped', () => {
    const store = memory();
    for (const bad of ['{x', 'null', '{"v":2,"owner":"guest","days":[]}', '{"v":1,"owner":"x","days":[]}', '{"v":1,"owner":"guest"}']) {
      store.set(PAST_KEY, bad);
      expect(readPast(store), bad).toEqual({ v: 1, owner: 'guest', days: [] });
    }
    store.set(
      PAST_KEY,
      JSON.stringify({
        v: 1,
        owner: 'guest',
        days: [null, { day: 'x', bets: [] }, { day: 1, bets: 'x' }, { day: 1, bets: [bet(1, 'stops', true), null, { ...bet(4, 'stops', true), side: 'x' }, bet(7, 'stops', true, true), bet(1, 'forever', false), { ...bet(4, 'stops', true), id: 4.5 }] }, { day: 1, bets: [] }],
      }),
    );
    expect(readPast(store).days).toEqual([{ day: 1, bets: [bet(1, 'stops', true)] }]);
  });

  it('dailyBets: the latest bet on each program, from the past results and the stored record', () => {
    const store = memory();
    keepPast(store, rec(1, [bet(1, 'stops', true), bet(4, 'stops', false)]));
    keepPast(store, rec(61, [bet(1, 'forever', false)])); // program 1 again, 60 days on
    store.set(DAY_KEY, JSON.stringify(rec(62, [bet(2, 'stops', true), bet(5, 'forever', true, true)])));
    const m = dailyBets(store);
    expect([...m.keys()].sort((a, b) => a - b)).toEqual([1, 2, 4]);
    expect(m.get(1)).toMatchObject({ day: 61, side: 'forever', correct: false });
    expect(m.get(2)).toMatchObject({ day: 62 });
    expect(m.has(5)).toBe(false); // open: not a bet yet
    store.set(DAY_KEY, '{x');
    expect([...dailyBets(store).keys()].sort((a, b) => a - b)).toEqual([1, 4]);
  });
});

/** As in test/m2-r2.test.ts: B sees A's writes one by one, in order, each with its storage event. */
function lagging() {
  const real = new Map<string, string>();
  const queue: [string, string][] = [];
  const viewB = new Map<string, string>();
  const a: KV = { get: (k) => real.get(k) ?? null, set: (k, v) => (real.set(k, v), queue.push([k, v])) };
  const b: KV = { get: (k) => viewB.get(k) ?? null, set: (k, v) => (real.set(k, v), viewB.set(k, v)) };
  const deliver = () => {
    while (queue.length) {
      const [k, v] = queue.shift()!;
      viewB.set(k, v);
      window.dispatchEvent(new StorageEvent('storage', { key: k }));
    }
  };
  const openB = () => queue.splice(0).forEach(([k, v]) => viewB.set(k, v));
  return { a, b, deliver, openB };
}

function twoTabs(hashB: string, extraB: AppOptions = {}, extraA: AppOptions = {}) {
  document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
  const a = document.getElementById('tab-a')!;
  const b = document.getElementById('tab-b')!;
  const s = lagging();
  const o = { now: () => at('2026-12-26T12:00:00Z'), clock: noClock, reducedMotion: () => true };
  history.replaceState(null, '', '#/');
  const appA = mountApp(a, { ...o, store: s.a, ...extraA });
  s.openB();
  history.replaceState(null, '', hashB);
  const appB = mountApp(b, { ...o, store: s.b, ...extraB });
  return { a, b, s, appA, appB, stop: () => (appA.stop(), appB.stop()) };
}

describe('R3.1-2: another tab\'s bet on Today leaves the other routes as they are', () => {
  it('M2: B on #/why has answered; A bets: B keeps its answer and the lesson', () => {
    const { a, b, s, stop } = twoTabs('#/why');
    press('You will stop', b);
    press('It stops', a);
    s.deliver();
    expect(text('.why-outcome', b)).toBe('You said Contrary will stop. So Contrary goes round for ever: your answer was wrong.');
    expect($('.why-lesson', b)!.hidden).toBe(false);
    stop();
  });

  it('M2: B on #/nobody has run 837,799; A bets: B keeps its start and result', () => {
    const { a, b, s, stop } = twoTabs('#/nobody');
    ($('#nobody-start', b) as HTMLInputElement).value = '837799';
    press('Run', b);
    press('It stops', a);
    s.deliver();
    expect(($('#nobody-start', b) as HTMLInputElement).value).toBe('837799');
    expect(text('.nobody-result', b)).toBe('It stopped after 524 turns. The highest value was 2,974,984,576.');
    stop();
  });

  it('M2: B watches a More run; A bets and moves on: the run goes on, and ends on its last frame', () => {
    const jobs: (() => void)[] = [];
    const { a, b, s, stop } = twoTabs('#/more', { reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) });
    press('It stops', b);
    play(2, a);
    s.deliver();
    expect($('.run', b)).not.toBeNull();
    press('Skip to the result', b);
    expect(text('.result-heading', b)).not.toBeNull();
    expect($('.jars', b)!.getAttribute('aria-label')).toBe('The jars after the run');
    stop();
  });

  it('nearest case: back on Today, B shows where A\'s day is; and a B on Today still follows at once', () => {
    const { a, b, s, stop } = twoTabs('#/why');
    play(2, a);
    press('Next program', a);
    s.deliver();
    go('#/');
    expect(text('#program-heading', b)).toBe('Program 3 of 5');
    press('It stops', a);
    s.deliver();
    expect($('.other-open', b)).not.toBeNull();
    stop();
  });
});

describe('R3.1-3: a 5 s wait only for a program whose call is out', () => {
  function crowdWith(record: () => Promise<Tally>) {
    const calls: string[] = [];
    const crowd: Crowd = { record: (id) => (calls.push(`record_bet ${id}`), record()), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 80, forever: 50 }) };
    return { calls, crowd };
  }

  it('M3: B on #/why while A plays all five; B reopens program 1: puzzle_tally at once, with the bet in it', async () => {
    const timers: number[] = [];
    const c = crowdWith(async () => ({ stops: 80, forever: 50 }));
    const { a, b, s, stop } = twoTabs('#/why', { crowd: c.crowd, crowdTimer: (_fn, ms) => (timers.push(ms), () => undefined) }, { crowd: c.crowd });
    play(5, a);
    await flush();
    s.deliver();
    go('#/');
    (b.querySelector('.reopen') as HTMLButtonElement).click();
    await flush();
    expect(text('.crowd', b)).toBe('62% of 130 bets said it stops.');
    expect(c.calls.filter((x) => x.startsWith('puzzle_tally'))).toEqual(['puzzle_tally 1']);
    // Only the call's own limit: no wait before it.
    expect(timers).toEqual([5000]);
    stop();
  });

  it('a program whose call is out shows that call\'s answer; one whose call failed is read at once', async () => {
    let fail = false;
    const c = crowdWith(() => (fail ? Promise.reject(new Error('down')) : Promise.resolve({ stops: 80, forever: 50 })));
    const timers: number[] = [];
    const { a, b, s, stop } = twoTabs('#/', { crowd: c.crowd, crowdTimer: (_fn, ms) => (timers.push(ms), () => undefined) }, { crowd: c.crowd });
    press('It stops', a);
    press('Just run it', a);
    s.deliver(); // the mark, "pending", the day record: B waits
    expect(text('.crowd', b)).toBe('Counting the other bets...');
    expect(timers).toEqual([5000]);
    await flush();
    s.deliver(); // A's answer
    expect(text('.crowd', b)).toBe('62% of 130 bets said it stops.');
    // Program 2: A's call fails, and the failure is stored before B draws.
    fail = true;
    press('Next program', a);
    press('It stops', a);
    press('Just run it', a);
    await flush();
    s.deliver();
    await flush();
    expect(c.calls).toEqual(['record_bet 1', 'record_bet 4', 'puzzle_tally 4']);
    expect(text('.crowd', b)).toBe('62% of 130 bets said it stops.');
    stop();
  });

  it('a "pending" left by a tab that closed long ago is not waited for; a recent one is waited for only what is left of 5 s', () => {
    for (const [ago, wait] of [
      [6000, null],
      [5000, null],
      [2000, 3000],
    ] as const) {
      const store = memory();
      const now = at('2026-12-26T12:00:00Z');
      store.set('wis.counted', '[1]');
      writeSaid(store, 1, { at: now - ago, pending: true }, 1);
      store.set(DAY_KEY, JSON.stringify(rec(1, [bet(1, 'stops', true)], 0)));
      const calls: string[] = [];
      const timers: number[] = [];
      const crowd: Crowd = { record: async () => ({ stops: 1, forever: 0 }), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 1, forever: 0 }) };
      const app = page({ store, now: () => now, crowd, crowdTimer: (_fn, ms) => (timers.push(ms), () => undefined) });
      if (wait === null) expect(calls, String(ago)).toEqual(['puzzle_tally 1']);
      else {
        expect(calls, String(ago)).toEqual([]);
        expect(timers).toEqual([wait]);
      }
      app.stop();
    }
  });

  it('R3.1-5 gap: an answer for another program does not end the wait, whatever program it is', async () => {
    const c = crowdWith(() => new Promise<Tally>(() => undefined));
    const { a, b, s, stop } = twoTabs('#/', { crowd: c.crowd }, { crowd: c.crowd });
    press('It stops', a);
    press('Just run it', a);
    s.deliver();
    for (const id of [4, 2, 1000]) writeSaid(s.b, id, { at: at('2026-12-26T12:00:00Z'), stops: 9, forever: 9 }, id);
    window.dispatchEvent(new StorageEvent('storage', { key: SAID_KEY }));
    await flush();
    expect(text('.crowd', b)).toBe('Counting the other bets...');
    expect(c.calls).toEqual(['record_bet 1']);
    stop();
  });

  it('R3.1-5 gap: a stopped page cancels its waits and no longer takes answers', async () => {
    const c = crowdWith(async () => ({ stops: 80, forever: 50 }));
    const cancelled: number[] = [];
    let n = 0;
    const { a, b, s, appA, appB } = twoTabs('#/', { crowd: c.crowd, crowdTimer: () => ((k) => () => cancelled.push(k))(++n) }, { crowd: c.crowd });
    press('It stops', a);
    press('Just run it', a);
    s.deliver();
    appB.stop();
    expect(cancelled).toEqual([1]);
    await flush();
    s.deliver();
    expect(text('.crowd', b)).toBe('Counting the other bets...');
    appA.stop();
  });
});

describe('R3.1-4: the link notice ends with its day', () => {
  it('M5: a link to one of today\'s five on a finished day, then 00:00 UTC and "New programs are ready": no notice above the new set', () => {
    let t = at('2026-12-26T23:50:00Z');
    const ticks: (() => void)[] = [];
    const app = page({ store: memory(), now: () => t, clock: (fn) => (ticks.push(fn), () => undefined) });
    play(5);
    go(`#/p/${day1[2]}`);
    expect(text('.link-notice')).toBe("This one is number 3 of today's five.");
    t = at('2026-12-27T00:00:30Z');
    ticks.splice(0).forEach((f) => f());
    press('New programs are ready');
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect($('.link-notice')).toBeNull();
    app.stop();
  });

  it('nearest case: the notice stays while the day card shows, until the player moves on', () => {
    const app = page({ store: memory(), now: () => at('2026-12-26T23:50:00Z') });
    play(5);
    go(`#/p/${day1[2]}`);
    press('Program 1: you said "It stops", right, +10');
    press('Back to the day card');
    expect(text('.link-notice')).toBe("This one is number 3 of today's five.");
    app.stop();
  });
});

describe('R3.1-5 (b): each run keeps its own last frame', () => {
  it('M6: today\'s run skipped, then a More run skipped; back on Today the result keeps the jars after its run', () => {
    const jobs: (() => void)[] = [];
    const app = page({ store: memory(), now: () => at('2026-12-26T12:00:00Z'), reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) });
    press('It stops');
    press('Just run it');
    press('Skip to the result');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    go('#/more');
    press('It stops');
    press('Skip to the result');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    go('#/');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    go('#/more');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    app.stop();
  });

  it('a never-stopping program keeps "The run showed 40 turns" after a More run', () => {
    const jobs: (() => void)[] = [];
    const app = page({ store: memory(), now: () => at('2026-12-26T12:00:00Z'), reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) });
    press('It stops');
    press('Just run it');
    press('Skip to the result');
    press('Next program'); // program 2 (id 4) never stops
    press('It never stops');
    press('Just run it');
    press('Skip to the result');
    const cut = text('.run-end');
    expect(cut).toMatch(/^The run stops showing at turn \d+\. It would go on like this for ever\.$/);
    go('#/more');
    press('It stops');
    press('Skip to the result');
    go('#/');
    expect(text('.run-end')).toBe(cut);
    app.stop();
  });
});

describe('R3.1-5: the other test gaps', () => {
  it('The one nobody knows clears its alert before a good start', () => {
    const app = page({ store: memory(), now: () => at('2026-12-26T12:00:00Z') }, '#/nobody');
    const run = (v: string) => {
      ($('#nobody-start') as HTMLInputElement).value = v;
      press('Run');
    };
    run('abc');
    expect(text('.nobody-problem')).toBe('Enter a whole number from 1 to 1,000,000.');
    run('27');
    expect(text('.nobody-problem')).toBe('');
    expect(text('.nobody-result')).toBe('It stopped after 111 turns. The highest value was 9,232.');
    run('0');
    expect(text('.nobody-result')).toBe('');
    run('1');
    expect(text('.nobody-problem')).toBe('');
    app.stop();
  });

  it('"Send this program to a friend" asks canShare about the link it will share; refused, it copies', async () => {
    const asked: unknown[] = [];
    const shared: unknown[] = [];
    const copied: string[] = [];
    const nav: ShareNav = {
      canShare: (d) => (asked.push(d), Boolean(d.url) && !d.text),
      share: async (d) => void shared.push(d),
      clipboard: { writeText: async (t) => void copied.push(t) },
    };
    const app = page({ store: memory(), now: () => at('2026-12-26T12:00:00Z'), nav });
    press('It stops');
    press('Just run it');
    press('Send this program to a friend');
    await flush();
    expect(asked).toEqual([{ url: 'https://will-it-stop.hintwise.org/#/p/1' }]);
    expect(shared).toEqual([{ url: 'https://will-it-stop.hintwise.org/#/p/1' }]);
    nav.canShare = (d) => (asked.push(d), false);
    press('Send this program to a friend');
    await flush();
    expect(shared).toHaveLength(1);
    expect(copied).toEqual(['https://will-it-stop.hintwise.org/#/p/1']);
    app.stop();
  });

  it('a More bet of "It never stops": right on a program that never stops, wrong on one that stops', () => {
    const store = memory();
    const app = page({ store, now: () => at('2026-12-26T12:00:00Z') }, '#/p/3'); // grows: never stops
    press('It never stops');
    expect(text('.result-heading')).toBe('You were right');
    go('#/p/2'); // circle: never stops
    press('It never stops');
    expect(text('.result-heading')).toBe('You were right');
    go('#/p/16'); // stops
    press('It never stops');
    expect(text('.result-heading')).toBe('You were wrong');
    go('#/p/18'); // stops
    press('It stops');
    expect(text('.result-heading')).toBe('You were right');
    expect(JSON.parse(store.get(MORE_KEY)!).played.map((b: { id: number; correct: boolean }) => [b.id, b.correct])).toEqual([
      [3, true],
      [2, true],
      [16, false],
      [18, true],
    ]);
    app.stop();
  });
});

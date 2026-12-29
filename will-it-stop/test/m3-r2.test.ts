// @vitest-environment jsdom
/**
 * The findings of milestone 3's review round 2 carried to milestone 4 (build/review-m3-r2.md): R3.2-1, R3.2-2,
 * R3.2-4, and R3.2-3, which falls out of the same code. The reviewer's probes N1 and N3 are kept as tests, with the
 * nearest cases and other forms of each input.
 */
import { describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { todaysFive } from '../src/core/day';
import { COUNTED_KEY, SAID_KEY, writeSaid, type Crowd, type Tally } from '../src/lib/crowd';
import { DAY_KEY, PAST_KEY, keepPast, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { mountApp, type AppOptions } from '../src/ui/app';
import type { Schedule } from '../src/ui/run';

const bank = loadBank();
const noClock: Schedule = () => () => undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));
const at = (iso: string) => Date.parse(iso);
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const $ = (sel: string, root: ParentNode = document) => root.querySelector<HTMLElement>(sel);
const text = (sel: string, root: ParentNode = document) => $(sel, root)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string, root: ParentNode = document) => [...root.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string, root: ParentNode = document) => button(name, root)!.click();
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const event = (key: string) => window.dispatchEvent(new StorageEvent('storage', { key }));
function page(opts: AppOptions, hash = '#/') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
  return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, ...opts });
}
const day1 = todaysFive(bank, 1).map((p) => p.id);
const settledBet = (id: number): Bet => ({ id, side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '2026-12-26T12:00:00Z' });

describe('R3.2-1: a "pending" stamped ahead of the page clock is not waited for', () => {
  const NOW = at('2026-12-26T12:00:00Z');
  function shownWith(pendingAt: number) {
    const store = memory();
    store.set(COUNTED_KEY, '[1]');
    writeSaid(store, 1, { at: pendingAt, pending: true }, 1);
    store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: day1, bets: [settledBet(1)], at: 0 }));
    const calls: string[] = [];
    const timers: number[] = [];
    const crowd: Crowd = { record: async () => ({ stops: 1, forever: 0 }), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 1, forever: 0 }) };
    const app = page({ store, now: () => NOW, crowd, crowdTimer: (_fn, ms) => (timers.push(ms), () => undefined) });
    return { app, calls, timers };
  }

  it('N1: written 1 h ahead (a clock that was ahead, then corrected): puzzle_tally at once', () => {
    const { app, calls, timers } = shownWith(NOW + 3_600_000);
    expect(calls).toEqual(['puzzle_tally 1']);
    expect(timers).toEqual([5000]); // the call's own limit only
    app.stop();
  });

  it('nearest cases: within 1 s ahead (two tabs\' clocks differ a little) it is waited for, never more than 5 s; 1.001 s ahead is not; this very moment is', () => {
    for (const [ahead, waited] of [
      [1, 5000],
      [1000, 5000],
      [1001, null],
      [0, 5000],
      [-2000, 3000],
    ] as const) {
      const r = shownWith(NOW + ahead);
      if (waited === null) expect(r.calls, String(ahead)).toEqual(['puzzle_tally 1']);
      else {
        expect(r.calls, String(ahead)).toEqual([]);
        expect(r.timers, String(ahead)).toEqual([waited]);
      }
      r.app.stop();
    }
  });
});

describe('R3.2-2: a bet left open at the day change is counted when it is settled', () => {
  function recording() {
    const calls: string[] = [];
    const crowd: Crowd = { record: async (id) => (calls.push(`record_bet ${id}`), { stops: 1, forever: 0 }), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 1, forever: 0 }) };
    return { calls, crowd };
  }

  it('N3: left at the bonus step on day 1, page closed; the load on day 2 keeps it as "Just run it" and sends record_bet, the mark first', async () => {
    const store = memory();
    const c = recording();
    let app = page({ store, now: () => at('2026-12-26T12:00:00Z'), crowd: c.crowd });
    press('It stops');
    app.stop();
    const writes: string[] = [];
    const watched: KV = { get: store.get, set: (k, v) => (writes.push(k), store.set(k, v)) };
    app = page({ store: watched, now: () => at('2026-12-27T12:00:00Z'), crowd: c.crowd });
    await flush();
    expect(readPast(store).days[0].bets.map((b) => [b.id, b.bonus])).toEqual([[1, null]]);
    expect(c.calls).toEqual(['record_bet 1']);
    expect(JSON.parse(store.get(COUNTED_KEY)!)).toEqual([1]);
    expect(writes.slice(0, 4)).toEqual([COUNTED_KEY, SAID_KEY, PAST_KEY, DAY_KEY]);
    app.stop();
  });

  it('nearest case: the same bet reloaded on day 1 is counted as before; a settled bet carried to day 2 sends nothing more', async () => {
    const store = memory();
    const c = recording();
    let app = page({ store, now: () => at('2026-12-26T12:00:00Z'), crowd: c.crowd });
    press('It stops');
    app.stop();
    app = page({ store, now: () => at('2026-12-26T13:00:00Z'), crowd: c.crowd });
    await flush();
    expect(c.calls).toEqual(['record_bet 1']);
    app.stop();
    app = page({ store, now: () => at('2026-12-27T12:00:00Z'), crowd: c.crowd });
    await flush();
    expect(c.calls).toEqual(['record_bet 1']);
    app.stop();
  });

  it('other forms: a bet left open several days back; the third program left open, after two settled ones', async () => {
    const store = memory();
    const c = recording();
    let app = page({ store, now: () => at('2026-12-26T12:00:00Z'), crowd: c.crowd });
    press('It stops');
    app.stop();
    app = page({ store, now: () => at('2026-12-31T12:00:00Z'), crowd: c.crowd }); // day 6
    await flush();
    expect(c.calls).toEqual(['record_bet 1']);
    app.stop();

    const s2 = memory();
    const c2 = recording();
    app = page({ store: s2, now: () => at('2026-12-26T12:00:00Z'), crowd: c2.crowd });
    for (let k = 0; k < 2; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press('It never stops'); // day 1's third program (id 7), left open
    app.stop();
    await flush();
    expect(c2.calls).toEqual(['record_bet 1', 'record_bet 4']);
    app = page({ store: s2, now: () => at('2026-12-27T12:00:00Z'), crowd: c2.crowd });
    await flush();
    expect(c2.calls).toEqual(['record_bet 1', 'record_bet 4', 'record_bet 7']);
    expect(readPast(s2).days[0].bets.map((b) => [b.id, b.side])).toEqual([
      [1, 'stops'],
      [4, 'stops'],
      [7, 'forever'],
    ]);
    app.stop();
  });
});

describe('R3.2-3: the past results keep the bonus the betting tab chose', () => {
  it('N3: a tab still on day 1 settles its open bet with a bonus after another tab began day 2', () => {
    const store = memory();
    let t = at('2026-12-26T23:59:00Z');
    const old = page({ store, now: () => t });
    press('It stops');
    t = at('2026-12-27T00:01:00Z');
    writeDay(store, { v: 1, owner: 'guest', day: 2, ids: todaysFive(bank, 2).map((p) => p.id), bets: [], at: 0 }, t);
    expect(readPast(store).days[0].bets[0]).toMatchObject({ id: 1, bonus: null });
    ($('.bonus-option') as HTMLButtonElement).click();
    const mine = old.record()!.bets[0];
    expect(mine.bonus).not.toBeNull();
    expect(readPast(store).days[0].bets[0]).toMatchObject({ id: 1, bonus: mine.bonus, chipsDelta: mine.chipsDelta });
    old.stop();
  });

  it('nearest cases: another bet on the same program (another time or side) does not replace the kept one; the same bet again writes nothing', () => {
    const writes: string[] = [];
    const base = memory();
    const store: KV = { get: base.get, set: (k, v) => (writes.push(k), base.set(k, v)) };
    const rec = (bets: Bet[]) => ({ v: 1 as const, owner: 'guest' as const, day: 1, ids: day1, bets, at: bets.length });
    keepPast(store, rec([settledBet(1)]));
    keepPast(store, rec([{ ...settledBet(1), at: '2026-12-26T12:00:01Z', chipsDelta: 20 }]));
    keepPast(store, rec([{ ...settledBet(1), side: 'forever', correct: false, chipsDelta: -10 }]));
    keepPast(store, rec([settledBet(1)]));
    expect(writes).toEqual([PAST_KEY]);
    expect(readPast(store).days[0].bets).toEqual([settledBet(1)]);
    keepPast(store, rec([{ ...settledBet(1), bonus: 'short', bonusCorrect: true, chipsDelta: 20 }]));
    expect(readPast(store).days[0].bets).toEqual([{ ...settledBet(1), bonus: 'short', bonusCorrect: true, chipsDelta: 20 }]);
  });
});

describe('R3.2-4 (a): what follow resets on another route', () => {
  /** Two tabs on one store; storage events only when the test sends them. */
  function two() {
    const store = memory();
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const a = document.getElementById('tab-a')!;
    const b = document.getElementById('tab-b')!;
    const o = { now: () => at('2026-12-26T12:00:00Z'), clock: noClock, store, reducedMotion: () => true };
    history.replaceState(null, '', '#/');
    let appA = mountApp(a, o);
    const appB = mountApp(b, o);
    /** Tab A again, after B has left Today (A's own route stays Today). */
    const remountA = () => {
      appA.stop();
      history.replaceState(null, '', '#/');
      a.innerHTML = '<main id="main"></main>';
      appA = mountApp(a, o);
    };
    return { a, b, store, remountA, stopA: () => appA.stop(), stop: () => (appA.stop(), appB.stop()) };
  }

  it('the stake: B chose 50 on program 2 and went to Why?; A bets program 2 and moves on; back on Today B is at 10 on program 3', () => {
    const t = two();
    press('It stops', t.a);
    press('Just run it', t.a);
    press('Next program', t.a);
    event(DAY_KEY);
    expect(text('#program-heading', t.b)).toBe('Program 2 of 5');
    ($('input[name="stake"][value="50"]', t.b) as HTMLInputElement).click();
    t.stopA();
    go('#/why');
    t.remountA();
    press('It stops', t.a);
    press('Just run it', t.a);
    press('Next program', t.a);
    event(DAY_KEY);
    go('#/');
    expect(text('#program-heading', t.b)).toBe('Program 3 of 5');
    expect(($('input[name="stake"]:checked', t.b) as HTMLInputElement).value).toBe('10');
    t.stop();
  });

  it('nearest case: the day not moved on (A only settles), B keeps its 50', () => {
    const t = two();
    press('It stops', t.a);
    press('Just run it', t.a);
    press('Next program', t.a);
    event(DAY_KEY);
    ($('input[name="stake"][value="50"]', t.b) as HTMLInputElement).click();
    t.stopA();
    go('#/why');
    // A write of the same day and place (another tab's theme of nothing new): no change of place.
    t.store.set(DAY_KEY, JSON.stringify({ ...JSON.parse(t.store.get(DAY_KEY)!) }));
    event(DAY_KEY);
    go('#/');
    expect(($('input[name="stake"]:checked', t.b) as HTMLInputElement).value).toBe('50');
    t.stop();
  });

  it('`shown`: B showed A\'s bet on program 1, went to Why?; the day moved on; back on Today B shows where the day is', () => {
    const t = two();
    press('It stops', t.a);
    press('Just run it', t.a);
    press('Next program', t.a);
    // B, not yet told, tries to bet program 1: A's bet shows instead (D-17).
    press('It stops', t.b);
    expect(text('.notice', t.b)).toBe('This program was already bet in another tab of this page.');
    t.stopA();
    go('#/why');
    t.remountA();
    press('It stops', t.a);
    press('Just run it', t.a);
    press('Next program', t.a);
    event(DAY_KEY);
    go('#/');
    expect(text('#program-heading', t.b)).toBe('Program 3 of 5');
    t.stop();
  });
});

describe('R3.2-4 (b): an answer list that lost the program\'s entry', () => {
  it('B keeps waiting (no puzzle_tally before A\'s call lands); its timer then asks', async () => {
    const calls: string[] = [];
    const crowd: Crowd = { record: (id) => (calls.push(`record_bet ${id}`), new Promise<Tally>(() => undefined)), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 1, forever: 0 }) };
    const store = memory();
    const jobs: (() => void)[] = [];
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const a = document.getElementById('tab-a')!;
    const b = document.getElementById('tab-b')!;
    const o = { now: () => at('2026-12-26T12:00:00Z'), clock: noClock, store, crowd, reducedMotion: () => true };
    history.replaceState(null, '', '#/');
    const appA = mountApp(a, o);
    const appB = mountApp(b, { ...o, crowdTimer: (fn) => (jobs.push(fn), () => undefined) });
    press('It stops', a);
    press('Just run it', a);
    event(DAY_KEY);
    expect(text('.crowd', b)).toBe('Counting the other bets...');
    // Another tab rewrote the list at the same moment, without program 1.
    store.set(SAID_KEY, JSON.stringify({ n: 99, list: [[4, { at: 1, stops: 9, forever: 9 }]] }));
    event(SAID_KEY);
    await flush();
    expect(calls).toEqual(['record_bet 1']);
    expect(text('.crowd', b)).toBe('Counting the other bets...');
    jobs.at(-1)!();
    await flush();
    expect(calls).toEqual(['record_bet 1', 'puzzle_tally 1']);
    appA.stop();
    appB.stop();
  });
});

describe('R3.2-4 (c) and (d)', () => {
  it('"New programs are ready" keeps a More result\'s jars after its run', () => {
    let motion = true;
    let t = at('2026-12-26T23:50:00Z');
    const ticks: (() => void)[] = [];
    const jobs: (() => void)[] = [];
    const app = page({ store: memory(), now: () => t, reducedMotion: () => !motion, clock: (fn) => (ticks.push(fn), () => undefined), schedule: (fn) => (jobs.push(fn), () => undefined) }, '#/more');
    press('It stops');
    press('Skip to the result');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    motion = false;
    go('#/');
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    t = at('2026-12-27T00:00:30Z');
    ticks.splice(0).forEach((f) => f());
    press('New programs are ready');
    go('#/more');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    app.stop();
  });

  it('readPast reads only the guest\'s record', () => {
    const store = memory();
    for (const owner of ['x', 'user-1', undefined]) {
      store.set(PAST_KEY, JSON.stringify({ v: 1, owner, days: [{ day: 1, bets: [settledBet(1)] }] }));
      expect(readPast(store).days, String(owner)).toEqual([]);
    }
    store.set(PAST_KEY, JSON.stringify({ v: 1, owner: 'guest', days: [{ day: 1, bets: [settledBet(1)] }] }));
    expect(readPast(store).days).toEqual([{ day: 1, bets: [settledBet(1)] }]);
  });
});

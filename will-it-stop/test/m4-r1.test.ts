// @vitest-environment jsdom
/**
 * The findings of milestone 4's review round 1 carried to milestone 5 (build/review-m4-r1.md): R4.1-1 (the past
 * results keep the bonus, and one bet is reported once), R4.1-3 (a percent-encoded challenge link) and R4.1-4 (the
 * analytics calls of the reload settle and of "Just run it" on another tab's bet; a bet before the verdict, with
 * motion). Each with the case named, the nearest case the old code got right, and other forms of the input.
 */
import { describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { todaysFive } from '../src/core/day';
import { decodeProgram, encodeProgram, unescapeUnreserved } from '../src/core/challenge';
import { judge as judgeHere } from '../src/core/referee';
import { DAY_KEY, keepPast, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { mountApp, type AppOptions, type Track } from '../src/ui/app';
import type { Judge, Judged } from '../src/ui/judge';
import type { Program } from '../src/core/program';
import type { Schedule } from '../src/ui/run';
import { F } from './fixtures';

const bank = loadBank();
const noClock: Schedule = () => () => undefined;
const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};
const at = (iso: string) => Date.parse(iso);
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const $ = (sel: string, root: ParentNode = document) => root.querySelector<HTMLElement>(sel);
const text = (sel: string, root: ParentNode = document) => $(sel, root)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string, root: ParentNode = document) => [...root.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string, root: ParentNode = document) => button(name, root)!.click();
function page(opts: AppOptions, hash = '#/') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = '<div id="app"><main id="main"></main></div>';
  return mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, ...opts });
}
function recorder() {
  const calls: [string, Record<string, unknown> | undefined][] = [];
  const track: Track = (name, props) => void calls.push([name, props]);
  return { calls, track };
}

const ids1 = todaysFive(bank, 1).map((p) => p.id);
const p1 = todaysFive(bank, 1)[0];
const right1 = judgeHere(p1.program).kind === 'stops';
const open: Bet = { id: p1.id, side: 'stops', stake: 10, correct: right1, bonus: null, bonusCorrect: null, chipsDelta: right1 ? 10 : -10, at: '2026-12-26T23:59:10.000Z', open: true };
const withBonus: Bet = { id: p1.id, side: 'stops', stake: 10, correct: right1, bonus: 'short', bonusCorrect: true, chipsDelta: right1 ? 20 : -10, at: open.at };

/** Tab B on day 1, showing tab A's open bet locked; then 00:01 UTC, and a third tab opens day 2. */
function acrossMidnight(track?: Track) {
  const store = memory();
  let t = at('2026-12-26T23:59:00Z');
  const b = page({ store, now: () => t, track });
  store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: ids1, bets: [open], at: 0 }));
  window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
  expect(button('Just run it')).toBeDefined();
  t = at('2026-12-27T00:01:00Z');
  writeDay(store, { v: 1, owner: 'guest', day: 2, ids: todaysFive(bank, 2).map((p) => p.id), bets: [], at: 0 }, t);
  return { store, b };
}
const keepBonus = (store: KV) => keepPast(store, { v: 1, owner: 'guest', day: 1, ids: ids1, bets: [withBonus], at: 0 });

describe('R4.1-1: the past results keep the bonus, whichever tab writes last; one bet is reported once', () => {
  it('U1: A chose a bonus (kept), then B presses "Just run it" on the bet it shows: the bonus stays, and B sends no bet', () => {
    const r = recorder();
    const { store, b } = acrossMidnight(r.track);
    keepBonus(store);
    expect(readPast(store).days[0].bets[0].bonus).toBe('short');
    press('Just run it');
    expect(readPast(store).days[0].bets[0]).toEqual(withBonus);
    expect(r.calls).toEqual([]);
    b.stop();
  });

  it('nearest case: B presses before A chooses: B\'s copy is the day change\'s, and A\'s bonus then still wins', () => {
    const r = recorder();
    const { store, b } = acrossMidnight(r.track);
    press('Just run it');
    expect(readPast(store).days[0].bets[0].bonus).toBeNull();
    // The day change kept the bet before B: B's write is refused and the bet was already kept, so no bet event.
    expect(r.calls).toEqual([]);
    keepBonus(store);
    expect(readPast(store).days[0].bets[0]).toEqual(withBonus);
    b.stop();
  });

  it('nearest case: "Just run it" on another tab\'s open bet on the same day still reports the bet once', () => {
    const r = recorder();
    const store = memory();
    const b = page({ store, now: () => at('2026-12-26T12:00:00Z'), track: r.track });
    store.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: ids1, bets: [{ ...open, at: '2026-12-26T11:59:00.000Z' }], at: 0 }));
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    press('Just run it');
    expect(r.calls).toEqual([['bet', { tier: 1, side: 'stops', right: right1 }]]);
    b.stop();
  });

  it('keepPast: a copy with no bonus never replaces one with it; a copy with a bonus replaces one without; another time or side changes nothing', () => {
    const store = memory();
    const rec = (bets: Bet[]) => ({ v: 1 as const, owner: 'guest' as const, day: 1, ids: ids1, bets, at: 1 });
    const plain: Bet = { ...withBonus, bonus: null, bonusCorrect: null, chipsDelta: right1 ? 10 : -10 };
    keepPast(store, rec([withBonus]));
    keepPast(store, rec([plain]));
    expect(readPast(store).days[0].bets).toEqual([withBonus]);
    const s2 = memory();
    keepPast(s2, rec([plain]));
    keepPast(s2, rec([withBonus]));
    expect(readPast(s2).days[0].bets).toEqual([withBonus]);
    keepPast(s2, rec([{ ...withBonus, bonus: 'long', bonusCorrect: false, chipsDelta: 10 }])); // a second bonus copy: the first stays
    keepPast(s2, rec([{ ...withBonus, at: '2026-12-26T23:59:11.000Z', bonus: 'long' }]));
    expect(readPast(s2).days[0].bets).toEqual([withBonus]);
  });
});

describe('R4.1-3: a challenge link whose unreserved characters were percent-encoded on the way', () => {
  const f6 = encodeProgram(F.F6); // 1.5-0.re0.bg3_tb3~ar1.otr1~ab2

  it.each([
    [f6.replaceAll('~', '%7E'), '~ as %7E'],
    [f6.replaceAll('~', '%7e'), '~ as %7e'],
    [f6.replaceAll('.', '%2E'), '. as %2E'],
    [f6.replace('_', '%5F'), '_ as %5F'],
    [f6.replace('-', '%2D'), '- as %2D'],
    [f6.replace('re0', '%72e%30'), 'a letter and a digit'],
  ])('%s (%s) is F6', (code) => {
    expect(decodeProgram(code)).toEqual(F.F6);
    const h = page({ judge: neverJudge }, `#/c/${code}`);
    expect(text('#program-heading')).toBe('A friend bets you cannot call this one.');
    h.stop();
  });

  it('nearest case: the plain code is F6 as before', () => {
    expect(decodeProgram(f6)).toEqual(F.F6);
    expect(unescapeUnreserved(f6)).toBe(f6);
  });

  it.each([
    [f6.replace('~', '%7C'), 'an escape of a character the code does not use'],
    [f6.replace('~', '%25'), 'an escaped %'],
    [f6.replace('~', '%2F'), 'an escaped /'],
    [`${f6}%2Es17`, 'a verdict added, escaped'],
    ['1.%305.re0.otr1', 'a leading zero, escaped'],
    [f6.replace('~', '%7'), 'a broken escape'],
    [f6 + '%7E'.repeat(600), 'too long once read'],
    ['%7E'.repeat(601), 'too long before it is read'],
  ])('%s (%s) is still broken', (code) => {
    expect(decodeProgram(code)).toBeNull();
  });
});

const neverJudge: Judge = () => ({ result: new Promise<Judged>(() => undefined), cancel: () => undefined });

describe('R4.1-4: the analytics calls of the reload settle and of "Just run it" on another tab\'s open bet', () => {
  /** Day 1 with four bets settled and the fifth left at the bonus step. */
  function fifthOpen(store: KV) {
    const p = page({ store, now: () => at('2026-12-26T12:00:00Z') });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press('It never stops');
    p.stop();
  }

  it('a reload at the fifth bet\'s bonus step: bet, then day_done, each with its keys only', () => {
    const store = memory();
    fifthOpen(store);
    const r = recorder();
    const p = page({ store, now: () => at('2026-12-26T12:05:00Z'), track: r.track });
    expect(r.calls.map(([n]) => n)).toEqual(['bet', 'day_done']);
    expect(r.calls[0][1]).toEqual({ tier: 5, side: 'forever', right: judgeHere(todaysFive(bank, 1)[4].program).kind !== 'stops' });
    expect(Object.keys(r.calls[1][1]!)).toEqual(['chips']);
    expect(r.calls[1][1]!.chips).toBe(Number(text('.day-chips strong')));
    p.stop();
  });

  it('nearest case: a reload with no bet left open reports nothing', () => {
    const store = memory();
    fifthOpen(store);
    page({ store, now: () => at('2026-12-26T12:05:00Z') }).stop(); // the settle at this load
    const r = recorder();
    page({ store, now: () => at('2026-12-26T12:06:00Z'), track: r.track }).stop();
    expect(r.calls).toEqual([]);
  });

  it('"Just run it" on another tab\'s open fifth bet: bet, then day_done', () => {
    const store = memory();
    const r = recorder();
    const b = page({ store, now: () => at('2026-12-26T12:00:00Z'), track: r.track });
    // Another tab plays four and leaves the fifth open; this tab follows.
    const rec = JSON.parse(store.get(DAY_KEY)!);
    const settled = (id: number, i: number): Bet => ({ id, side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: `2026-12-26T11:5${i}:00.000Z` });
    rec.bets = [...ids1.slice(0, 4).map(settled), { ...settled(ids1[4], 5), side: 'forever', open: true }];
    rec.at = 4;
    store.set(DAY_KEY, JSON.stringify(rec));
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    press('Just run it');
    expect(r.calls.map(([n]) => n)).toEqual(['bet', 'day_done']);
    expect(Object.keys(r.calls[0][1]!).sort()).toEqual(['right', 'side', 'tier']);
    expect(r.calls[0][1]!.tier).toBe(5);
    expect(Object.keys(r.calls[1][1]!)).toEqual(['chips']);
    b.stop();
  });
});

describe('R4.1-4: a challenge bet placed before the verdict, with motion', () => {
  function handJudge() {
    const calls: Program[] = [];
    let give!: (j: Judged) => void;
    const judge: Judge = (p) => {
      calls.push(p);
      return { result: new Promise<Judged>((r) => (give = r)), cancel: () => undefined };
    };
    return { judge, calls, real: () => give({ kind: 'verdict', verdict: judgeHere(calls[calls.length - 1]) }) };
  }

  it('the run plays once the verdict comes, then the result', async () => {
    const h = handJudge();
    const jobs: (() => void)[] = [];
    const p = page({ judge: h.judge, reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined), now: () => at('2026-12-26T12:00:00Z'), store: memory() }, `#/c/${encodeProgram(F.F1)}`);
    press('It stops');
    expect(text('.checking')).toBe('Checking...');
    h.real();
    await flush();
    expect($('.checking')).toBeNull();
    expect(text('#run-heading')).toBe('You said it stops.');
    expect(button('Skip to the result')).toBeDefined();
    expect($('.result-heading')).toBeNull();
    jobs.shift()!();
    expect(text('.run-turn')).toMatch(/^Turn 1/);
    press('Skip to the result');
    expect(text('.result-heading')).toBe('You were right');
    p.stop();
  });

  it('nearest case: with reduced motion the result comes at once', async () => {
    const h = handJudge();
    const p = page({ judge: h.judge, now: () => at('2026-12-26T12:00:00Z'), store: memory() }, `#/c/${encodeProgram(F.F1)}`);
    press('It stops');
    h.real();
    await flush();
    expect(text('.result-heading')).toBe('You were right');
    p.stop();
  });
});

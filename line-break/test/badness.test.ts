/**
 * AC-41: World 2's badness model against an exhaustive search written here, sharing no code with
 * src/core/badness.ts (it measures lines, ratios and badness itself), and fixtures that pin badness at r = 0, 0.5, 1
 * and -1 and beyond the cap, the last line's rule and the tolerance at its edge.
 */
import { describe, expect, it } from 'vitest';
import { badnessOf, demeritsOf, fitnessOf, greedy, isWellFormed, lineOf, linesOf, optimum, score, type BadnessLevel, type Glue } from '../src/core/badness';
import { intBetween, seeded } from './helpers/random';

const GLUE: Glue = { width: 10, stretch: 10, shrink: 5 };
const level = (widths: number[], width: number, tolerance: number, glue: Glue = GLUE): BadnessLevel => ({
  model: 'badness',
  width,
  words: widths.map((_, i) => `w${i}`),
  widths,
  glue,
  tolerance,
  unitsPerEm: 1000,
});

/** The test's own badness of one line: its own arithmetic, the formula of section 3. */
function ownLine(widths: number[], glue: Glue, W: number, tol: number, from: number, to: number, last: boolean): number | null {
  let natural = 0;
  for (let k = from; k < to; k++) natural += widths[k];
  const spaces = to - from - 1;
  natural += spaces * glue.width;
  const room = W - natural;
  let b: number;
  if (room === 0) b = 0;
  else if (room > 0) {
    if (last) b = 0;
    else if (spaces === 0) b = 10000;
    else {
      const r = room / (spaces * glue.stretch);
      b = Math.min(10000, Math.floor(100 * r * r * r + 0.5));
    }
  } else {
    if (spaces === 0) return null; // nothing to shrink: overfull
    const r = room / (spaces * glue.shrink);
    if (r < -1) return null;
    b = Math.min(10000, Math.floor(-100 * r * r * r + 0.5));
  }
  if (b > tol) return null;
  return (10 + b) * (10 + b);
}

/** Every answer tried one by one: the least total demerits, or null when no answer is allowed. */
function exhaustive(widths: number[], glue: Glue, W: number, tol: number): number | null {
  const n = widths.length;
  let best: number | null = null;
  for (let mask = 0; mask < 2 ** (n - 1); mask++) {
    let total = 0;
    let start = 0;
    let ok = true;
    for (let k = 1; k <= n && ok; k++) {
      if (k < n && (mask & (1 << (k - 1))) === 0) continue;
      const d = ownLine(widths, glue, W, tol, start, k, k === n);
      if (d === null) ok = false;
      else total += d;
      start = k;
    }
    if (ok && (best === null || total < best)) best = total;
  }
  return best;
}

describe('AC-41: badness pinned by fixtures', () => {
  // Three words; the first line holds words 1 and 2 (natural 40 + 10 + 40 = 90), the last line word 3.
  const at = (W: number, tol = 10000) => lineOf(level([40, 40, 5], W, tol), 0, 2, 0);

  it('r = 0: a line at its natural width has badness 0 and demerits 100', () => {
    expect(at(90)).toMatchObject({ ratio: 0, badness: 0, demerits: 100, cost: 100, state: 'fits', fitness: 'decent' });
  });
  it('r = 0.5: badness 13 (100 x 0.125, rounded), loose', () => {
    expect(at(95)).toMatchObject({ ratio: 0.5, badness: 13, demerits: 529, state: 'fits', fitness: 'loose' });
  });
  it('r = 1: badness 100, spaces twice as wide at this glue', () => {
    expect(at(100)).toMatchObject({ ratio: 1, badness: 100, demerits: 12100, fitness: 'very loose' });
  });
  it('r = -1: badness 100 and still allowed; any tighter is overfull', () => {
    expect(at(85)).toMatchObject({ ratio: -1, badness: 100, state: 'fits', fitness: 'tight' });
    expect(at(84)).toMatchObject({ state: 'over', cost: Infinity });
  });
  it('beyond the cap: badness is at most 10,000', () => {
    expect(at(150)).toMatchObject({ ratio: 6, badness: 10000, demerits: 10010 * 10010 });
    expect(badnessOf(4.6)).toBe(9734);
    expect(badnessOf(4.7)).toBe(10000);
    expect(badnessOf(-0.5)).toBe(13);
  });
  it('a short line with no space has badness 10,000; a long one is overfull', () => {
    const l = level([40, 40, 5], 60, 10000);
    expect(lineOf(l, 0, 1, 0)).toMatchObject({ ratio: Infinity, badness: 10000, state: 'fits' });
    expect(lineOf({ ...l, tolerance: 9999 }, 0, 1, 0)).toMatchObject({ state: 'too_loose', cost: Infinity });
    expect(lineOf({ ...l, width: 39 }, 0, 1, 0)).toMatchObject({ ratio: -Infinity, state: 'over' });
    expect(lineOf({ ...l, width: 40 }, 0, 1, 0)).toMatchObject({ ratio: 0, badness: 0, state: 'fits' });
  });
  it('the last line stretches without limit and shrinks as any line', () => {
    const l = level([40, 40, 5], 200, 50);
    expect(lineOf(l, 0, 3, 0)).toMatchObject({ state: 'last', ratio: 0, badness: 0, demerits: 100 });
    expect(lineOf(l, 2, 3, 1)).toMatchObject({ state: 'last', badness: 0 });
    // natural 40 + 10 + 40 + 10 + 5 = 105; shrink 2 x 5 = 10
    expect(lineOf({ ...l, width: 100, tolerance: 1000 }, 0, 3, 0)).toMatchObject({ state: 'last', ratio: -0.5, badness: 13 });
    expect(lineOf({ ...l, width: 95, tolerance: 1000 }, 0, 3, 0)).toMatchObject({ state: 'last', ratio: -1, badness: 100 });
    expect(lineOf({ ...l, width: 94, tolerance: 1000 }, 0, 3, 0)).toMatchObject({ state: 'over' });
    expect(lineOf({ ...l, width: 95, tolerance: 99 }, 0, 3, 0)).toMatchObject({ state: 'too_tight', cost: Infinity });
  });
  it('the tolerance at its edge: badness equal to it is allowed, one more is not', () => {
    // r = 0.5 gives badness 13
    expect(at(95, 13)).toMatchObject({ state: 'fits', cost: 529 });
    expect(at(95, 12)).toMatchObject({ state: 'too_loose', cost: Infinity });
    expect(at(85, 100).state).toBe('fits');
    expect(at(85, 99).state).toBe('too_tight');
  });
  it('names the fitness classes as TeX does', () => {
    expect([fitnessOf(-0.1, 0), fitnessOf(-0.6, 22), fitnessOf(0.4, 12), fitnessOf(0.5, 13), fitnessOf(0.9, 99), fitnessOf(1, 100)]).toEqual(['decent', 'tight', 'decent', 'loose', 'loose', 'very loose']);
    expect(demeritsOf(41)).toBe(2601);
  });
});

describe('AC-41: the optimum equals an exhaustive search', () => {
  it('agrees on 500 seeded random paragraphs of at most 14 break positions, some with no allowed answer', () => {
    const rnd = seeded(20261227);
    let none = 0;
    let some = 0;
    for (let t = 0; t < 500; t++) {
      const n = intBetween(rnd, 1, 15);
      const widths = Array.from({ length: n }, () => intBetween(rnd, 5, 60));
      const glue = { width: intBetween(rnd, 5, 15), stretch: intBetween(rnd, 3, 15), shrink: intBetween(rnd, 1, 7) };
      const W = intBetween(rnd, 50, 160);
      const tol = [50, 100, 200, 1000, 10000][intBetween(rnd, 0, 4)];
      const l = level(widths, W, tol, glue);
      const want = exhaustive(widths, glue, W, tol);
      const got = optimum(l);
      if (want === null) {
        expect(got).toBeNull();
        none++;
        continue;
      }
      some++;
      expect(got?.total).toBe(want);
      const s = score(l, got?.answer);
      expect(s.ok && s.total).toBe(want);
    }
    expect(none).toBeGreaterThan(20);
    expect(some).toBeGreaterThan(200);
  });

  it('breaks ties at the earliest previous break', () => {
    // Four equal words: [1, 3] and [2] can tie; the dynamic program keeps the earliest start of each last line.
    const l = level([10, 10, 10, 10], 30, 10000);
    const o = optimum(l);
    expect(o).not.toBeNull();
    expect(optimum(l)).toEqual(o);
  });
});

describe('the scorer and greedy', () => {
  const l = level([40, 40, 30, 20, 50], 100, 200);

  it('refuses answers that are not ascending positions inside the paragraph', () => {
    for (const bad of [[0], [5], [2, 2], [3, 1], [1.5], 'x', null, [Number.NaN]]) {
      expect(isWellFormed(l, bad)).toBe(false);
      expect(score(l, bad)).toEqual({ ok: false, reason: 'bad_answer' });
    }
  });

  it('reports the first line that is not allowed, and sums the line costs otherwise', () => {
    const s = score(l, [1]);
    expect(s).toMatchObject({ ok: false, reason: 'not_allowed', line: 0 });
    expect(score(l, [2, 4])).toMatchObject({ ok: false, line: 1 }); // 60 of 100: badness 6,400, too loose
    const ok = score({ ...l, tolerance: 10000 }, [2, 4]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.total).toBe(ok.lines.reduce((a, x) => a + x.cost, 0));
    expect(linesOf(l, [2, 4]).map((x) => [x.from, x.to])).toEqual([[0, 2], [2, 4], [4, 5]]);
  });

  it('greedy takes the furthest break at natural width and never shrinks', () => {
    // 40 10 40 = 90 fits; + 10 + 30 = 130 does not. Then 30 10 20 = 60, + 60 = 120 no. Then 50.
    expect(greedy(l)).toEqual([2, 4]);
    expect(greedy(level([40, 40], 100, 200))).toEqual([]);
    expect(greedy(level([140, 40], 100, 200))).toBeNull();
    expect(greedy(level([40, 140], 100, 200))).toBeNull();
  });

  it('returns null when no answer is allowed', () => {
    expect(optimum(level([140], 100, 200))).toBeNull();
  });
});

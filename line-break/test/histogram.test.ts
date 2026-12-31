/** AC-16: the pure binning function and "better than N%" (src/core/histogram.ts), against the criterion's own words. */
import { describe, expect, it } from 'vitest';
import { betterThan, binOf, binsOf, binWidth, rangeText } from '../src/core/histogram';
import { seeded } from './helpers/random';

/** The criterion, written out with no code shared with the module: which bins hold s. */
function binsHolding(o: number, g: number, s: number): number[] {
  const w = Math.ceil((Math.max(g, o + 8) - o) / 8);
  const out: number[] = [];
  if (s === o) out.push(0);
  for (let k = 1; k <= 8; k++) if (s > o + (k - 1) * w && s <= o + k * w) out.push(k);
  if (s > o + 8 * w) out.push(9);
  return out;
}

describe('AC-16: the bins', () => {
  it('uses w = ceil((max(g, o + 8) - o) / 8)', () => {
    expect(binWidth(85, 179)).toBe(12); // ceil(94 / 8)
    expect(binWidth(30, 32)).toBe(1); // greedy close to the optimum: max(g, o + 8) = 38
    expect(binWidth(0, 8)).toBe(1);
    expect(binWidth(0, 9)).toBe(2);
    expect(binWidth(10, 90)).toBe(10);
  });

  it('puts every score in exactly the bin the criterion names, on fixed and 2,000 seeded cases', () => {
    const cases: [number, number, number][] = [
      [85, 179, 85], [85, 179, 86], [85, 179, 97], [85, 179, 98], [85, 179, 181], [85, 179, 182], [85, 179, 10_000],
      [30, 32, 31], [30, 32, 38], [30, 32, 39], [0, 0, 0], [0, 0, 1], [0, 0, 9],
    ];
    const rnd = seeded(16);
    for (let t = 0; t < 2000; t++) {
      const o = Math.floor(rnd() * 300);
      const g = o + Math.floor(rnd() * 400);
      cases.push([o, g, o + Math.floor(rnd() * 900)]);
    }
    for (const [o, g, s] of cases) {
      const want = binsHolding(o, g, s);
      expect(want).toHaveLength(1);
      expect([o, g, s, binOf(o, g, s)]).toEqual([o, g, s, want[0]]);
    }
  });

  it('counts each score once, with each bin’s range', () => {
    const bins = binsOf(85, 179, [{ score: 85, count: 3 }, { score: 97, count: 1 }, { score: 98, count: 2 }, { score: 179, count: 4 }, { score: 400, count: 1 }]);
    expect(bins.map((b) => b.count)).toEqual([3, 1, 2, 0, 0, 0, 0, 0, 4, 1]); // 179 is in 170 to 181
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(11);
    expect(bins.map(rangeText)).toEqual(['85', '86 to 97', '98 to 109', '110 to 121', '122 to 133', '134 to 145', '146 to 157', '158 to 169', '170 to 181', 'over 181']);
    expect(bins.map((b) => b.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // with w = 1, bin k holds o + k alone
    expect(binsOf(30, 30, [{ score: 31, count: 1 }]).map(rangeText).slice(0, 3)).toEqual(['30', '31', '32']);
    expect(binsOf(30, 30, []).every((b) => b.count === 0)).toBe(true);
  });
});

describe('AC-16: better than N%', () => {
  it('is floor(100 * strictly higher scores / answers)', () => {
    const scores = [{ score: 85, count: 1 }, { score: 100, count: 2 }, { score: 179, count: 3 }];
    expect(betterThan(85, scores)).toBe(83); // 5 of 6
    expect(betterThan(100, scores)).toBe(50); // 3 of 6: the equal ones are not counted
    expect(betterThan(179, scores)).toBe(0);
    expect(betterThan(90, [{ score: 100, count: 2 }, { score: 80, count: 1 }])).toBe(66); // 2 of 3, rounded down
    expect(betterThan(50, [])).toBe(0);
    const rnd = seeded(17);
    for (let t = 0; t < 500; t++) {
      const list = Array.from({ length: 1 + Math.floor(rnd() * 20) }, () => ({ score: Math.floor(rnd() * 50), count: 1 + Math.floor(rnd() * 5) }));
      const s = Math.floor(rnd() * 50);
      const all = list.reduce((a, x) => a + x.count, 0);
      const higher = list.filter((x) => x.score > s).reduce((a, x) => a + x.count, 0);
      expect(betterThan(s, list)).toBe(Math.floor((100 * higher) / all));
    }
  });
});

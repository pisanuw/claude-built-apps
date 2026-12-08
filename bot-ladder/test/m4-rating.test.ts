/**
 * AC-49 (Elo in src/core/rating.ts) and AC-58 (the win rate's 95% Wilson interval). The Wilson pairs were computed
 * outside this code (Python, the score interval's formula with z = 1.96); 1 of 10 and 5 of 10 are Newcombe's (1998)
 * table values, 0.0179 to 0.4042 and 0.2366 to 0.7634.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { elo, ELO_K, ELO_START, expectedScore, rateRound, storedRating, wilson, type RatedGame } from '../src/core/index.ts';
import { rng } from './helpers.ts';

describe('AC-49: Elo with start 1000 and K 24', () => {
  it('starts at 1000 with K 24', () => {
    expect(ELO_START).toBe(1000);
    expect(ELO_K).toBe(24);
  });

  it('two equal ratings and a win become 1012 and 988; a draw between equals changes nothing', () => {
    expect(elo(1000, 1000, 1)).toEqual([1012, 988]);
    expect(elo(1000, 1000, 0)).toEqual([988, 1012]);
    expect(elo(1000, 1000, 0.5)).toEqual([1000, 1000]);
    expect(elo(1200, 1200, 0.5)).toEqual([1200, 1200]);
  });

  it('moves less for an expected win and more for an upset', () => {
    expect(expectedScore(1400, 1000)).toBeCloseTo(0.909, 3);
    const [fav] = elo(1400, 1000, 1);
    const [under] = elo(1000, 1400, 1);
    expect(fav - 1400).toBeCloseTo(24 * (1 - 0.909), 2);
    expect(under - 1000).toBeCloseTo(24 * 0.909, 2);
    // A draw moves the lower rating up.
    expect(elo(1000, 1400, 0.5)[0]).toBeGreaterThan(1000);
  });

  it('conserves the sum of a ladder\'s ratings, anchors included, to within rounding of 1, over random rounds', () => {
    const r = rng(42);
    for (let trial = 0; trial < 50; trial++) {
      const ids = Array.from({ length: 3 + Math.floor(r() * 17) }, (_, i) => (i < 3 ? `anchor-${i}` : `e${i}`));
      const start = new Map(ids.map((id) => [id, ELO_START + Math.floor(r() * 600) - 300]));
      const games: RatedGame[] = [];
      for (let g = 0; g < 300; g++) {
        const a = ids[Math.floor(r() * ids.length)];
        let b = ids[Math.floor(r() * ids.length)];
        if (b === a) b = ids[(ids.indexOf(a) + 1) % ids.length];
        games.push({ a, b, score: ([0, 0.5, 1] as const)[Math.floor(r() * 3)] });
      }
      const out = rateRound(start, games);
      const sum = (m: Map<string, number>) => [...m.values()].reduce((x, y) => x + y, 0);
      expect(Math.abs(sum(out) - sum(start))).toBeLessThan(1e-6);
      // As the database stores them (three decimals), still within rounding of 1.
      expect(Math.abs([...out.values()].map(storedRating).reduce((x, y) => x + y, 0) - sum(start))).toBeLessThanOrEqual(1);
      // The anchors' ratings move like any entry's.
      expect(ids.slice(0, 3).some((id) => out.get(id) !== start.get(id))).toBe(true);
    }
  });

  it('is pure: the same input gives the same output, the input is not changed, and it reads nothing else', () => {
    const start = new Map([['a', 1000], ['b', 1000], ['c', 1100]]);
    const games: RatedGame[] = [{ a: 'a', b: 'b', score: 1 }, { a: 'c', b: 'a', score: 0.5 }, { a: 'b', b: 'c', score: 0 }];
    const copy = new Map(start);
    const one = rateRound(start, games);
    const two = rateRound(start, games);
    expect(one).toEqual(two);
    expect(start).toEqual(copy);
    expect(one.get('a')).toBeCloseTo(1012 + 24 * (0.5 - expectedScore(1012, 1100)), 9);
    const src = fs.readFileSync('src/core/rating.ts', 'utf8');
    expect(src).not.toMatch(/^import /m);
    expect(src).not.toMatch(/Math\.random|Date|performance/);
  });

  it('refuses a game of an entry that is not rated, or of an entry against itself', () => {
    expect(() => rateRound(new Map([['a', 1000]]), [{ a: 'a', b: 'z', score: 1 }])).toThrow(/not rated/);
    expect(() => rateRound(new Map([['a', 1000]]), [{ a: 'a', b: 'a', score: 1 }])).toThrow(/itself/);
  });

  it('a rating is stored to three decimals, as numeric(9, 3)', () => {
    expect(storedRating(1012.34567)).toBe(1012.346);
    expect(storedRating(987.6543)).toBe(987.654);
  });
});

describe('AC-58: the 95% Wilson score interval', () => {
  const PAIRS: [number, number, number, number][] = [
    [0, 10, 0, 0.28],
    [1, 10, 0.02, 0.4],
    [5, 10, 0.24, 0.76],
    [9, 10, 0.6, 0.98],
    [10, 10, 0.72, 1],
    [3, 7, 0.16, 0.75],
    [50, 100, 0.4, 0.6],
    [0, 1, 0, 0.79],
    [1, 1, 0.21, 1],
    [37, 120, 0.23, 0.4],
  ];
  for (const [w, n, low, high] of PAIRS) {
    it(`${w} wins of ${n} games: ${low} to ${high}`, () => {
      const i = wilson(w, n)!;
      expect(Math.round(i.low * 100) / 100).toBe(low);
      expect(Math.round(i.high * 100) / 100).toBe(high);
    });
  }

  it('Newcombe\'s values to four decimals', () => {
    const one = wilson(1, 10)!;
    expect(one.low).toBeCloseTo(0.0179, 4);
    expect(one.high).toBeCloseTo(0.4042, 4);
    const five = wilson(5, 10)!;
    expect(five.low).toBeCloseTo(0.2366, 4);
    expect(five.high).toBeCloseTo(0.7634, 4);
  });

  it('games = 0 gives no interval; nonsense is refused', () => {
    expect(wilson(0, 0)).toBeNull();
    expect(() => wilson(3, 2)).toThrow();
    expect(() => wilson(-1, 2)).toThrow();
    expect(() => wilson(1.5, 2)).toThrow();
  });
});

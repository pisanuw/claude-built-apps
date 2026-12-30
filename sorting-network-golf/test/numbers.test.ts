import { describe, expect, it } from 'vitest';
import { randomList } from '../src/core/numbers';
import { seeded } from './helpers';

describe('the real numbers (AC-19)', () => {
  it('1,000 draws from a given random source: n distinct whole numbers from 1 to 99, never already in order', () => {
    const random = seeded(2026);
    for (let k = 0; k < 1000; k++) {
      const n = 2 + (k % 7);
      const list = randomList(n, random);
      expect(list).toHaveLength(n);
      expect(new Set(list).size).toBe(n);
      for (const v of list) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(99);
      }
      expect(list.every((v, i) => i === 0 || list[i - 1] < v)).toBe(false);
    }
  });

  it('ends and stays valid with sources at their edges', () => {
    for (const r of [() => 0, () => 0.9999999999, () => 1, () => -1, () => 0.5]) {
      for (let n = 2; n <= 8; n++) {
        const list = randomList(n, r);
        expect(new Set(list).size).toBe(n);
        expect(list.every((v) => v >= 1 && v <= 99)).toBe(true);
        expect(list.every((v, i) => i === 0 || list[i - 1] < v)).toBe(false);
      }
    }
    // A source that always gives 0 would draw 1, 2, 3 in order: the list is turned round.
    expect(randomList(3, () => 0)).toEqual([3, 2, 1]);
  });

  it('uses Math.random when no source is given', () => {
    expect(randomList(4)).toHaveLength(4);
  });
});

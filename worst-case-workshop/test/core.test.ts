/**
 * The engine (src/core/): AC-2 (the counts of section 4's table, sorting, purity), AC-3 (the adversary) and AC-4
 * (the most possible count, against every permutation up to 8 and every split up to 1,000).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runAdversary } from '../src/core/adversary';
import { isArrangement, maxComparisons, mulberry32, organPipe, reversedCards, sameCards, shuffled, sortedCards } from '../src/core/arrangements';
import { countComparisons, pivotIndex, quicksort } from '../src/core/sort';

const numbers = (s: string) => s.split(',').map(Number);

/** Every permutation of 1 to n, by Heap's algorithm. */
function* permutations(n: number): Generator<number[]> {
  const a = sortedCards(n);
  const c = new Array<number>(n).fill(0);
  yield [...a];
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const j = i % 2 === 0 ? 0 : c[i];
      [a[j], a[i]] = [a[i], a[j]];
      yield [...a];
      c[i]++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
}

describe('AC-2 the counts of section 4', () => {
  it('counts the table exactly', () => {
    expect(countComparisons(sortedCards())).toBe(68);
    expect(countComparisons(reversedCards())).toBe(75);
    expect(countComparisons(organPipe(20))).toBe(127);
    expect(countComparisons([...organPipe(20)].reverse())).toBe(127);
    expect(countComparisons(runAdversary(20).arrangement)).toBe(118);
    expect(countComparisons([...sortedCards().slice(1), 1])).toBe(82);
  });

  it('organ pipe is 1, 3, ..., 19, 20, 18, ..., 2', () => {
    expect(organPipe(20)).toEqual(numbers('1,3,5,7,9,11,13,15,17,19,20,18,16,14,12,10,8,6,4,2'));
    expect(organPipe(5)).toEqual([1, 3, 5, 4, 2]);
    expect(organPipe(1)).toEqual([1]);
  });

  it('10,000 seeded random arrangements come out sorted, and the sort leaves its input alone', () => {
    const r = mulberry32(1);
    for (let k = 0; k < 10_000; k++) {
      const a = shuffled(20, r);
      const copy = [...a];
      expect(quicksort(a, (x, y) => x < y)).toEqual(sortedCards());
      expect(a).toEqual(copy);
    }
  });

  it('sorts the short lists of rule 1 and 2: 0 and 1 items cost nothing, 2 items cost 1', () => {
    expect(countComparisons([])).toBe(0);
    expect(countComparisons([1])).toBe(0);
    expect(countComparisons([2, 1])).toBe(1);
    expect(quicksort([2, 1], (x, y) => x < y)).toEqual([1, 2]);
  });

  it('picks the pivot as section 4 writes it: second of 2, else the median of first, middle and last', () => {
    const lt = (x: number, y: number) => x < y;
    expect(pivotIndex([5, 9], lt)).toBe(1);
    // a < b < c, a < c < b, c < a < b, b < a < c, b < c < a, c < b < a: the middle index of 4 items is 1.
    expect(pivotIndex([1, 2, 0, 3], lt)).toBe(1);
    expect(pivotIndex([1, 3, 0, 2], lt)).toBe(3);
    expect(pivotIndex([2, 3, 0, 1], lt)).toBe(0);
    expect(pivotIndex([2, 1, 0, 3], lt)).toBe(0);
    expect(pivotIndex([3, 1, 0, 2], lt)).toBe(3);
    expect(pivotIndex([3, 2, 0, 1], lt)).toBe(1);
  });

  it('compares in the order section 4 writes: the pivot first, then each item in place order', () => {
    // [3, 1, 2]: 3<1 no, 3<2 no, 1<2 yes, so the pivot is the last, 2; then 3 and 1 go against it, in place order.
    const calls: string[] = [];
    quicksort([3, 1, 2], (x, y) => {
      calls.push(`${x}<${y}`);
      return x < y;
    });
    expect(calls).toEqual(['3<1', '3<2', '1<2', '3<2', '1<2']);
  });

  it('no file in src/core/ touches the DOM, Math.random or Date', () => {
    const dir = path.join('src', 'core');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(4);
    const banned = /\b(?:document|window|navigator|localStorage|sessionStorage|HTMLElement|Element|Node|crypto|performance)\b|Math\s*\.\s*random|\bDate\b/;
    for (const f of files) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      expect(text, f).not.toMatch(banned);
    }
  });

  it('isArrangement accepts exactly the permutations of 1 to n', () => {
    expect(isArrangement(sortedCards())).toBe(true);
    expect(isArrangement(sortedCards(19))).toBe(false);
    expect(isArrangement([...sortedCards(19), 19])).toBe(false);
    expect(isArrangement([...sortedCards(19), 21])).toBe(false);
    expect(isArrangement([...sortedCards(19), 0])).toBe(false);
    expect(isArrangement([...sortedCards(19), 1.5])).toBe(false);
    expect(isArrangement([...sortedCards(19), '20'])).toBe(false);
    expect(isArrangement('1,2,3')).toBe(false);
    expect(isArrangement(null)).toBe(false);
    expect(sameCards([1, 2], [1, 2])).toBe(true);
    expect(sameCards([1, 2], [2, 1])).toBe(false);
    expect(sameCards([1, 2], [1, 2, 3])).toBe(false);
  });

  it('shuffles as section 4 writes it: always taking 0 rotates the sorted list by one', () => {
    expect(shuffled(20, () => 0)).toEqual([...sortedCards().slice(1), 1]);
    expect(shuffled(20, mulberry32(1))).toEqual(numbers('4,7,14,12,19,8,3,2,20,15,11,6,18,9,5,16,17,10,1,13'));
  });
});

describe('AC-3 the adversary', () => {
  it('at 20 cards: 118 comparisons and the arrangement of AC-3, place 19 left blank to the end', () => {
    const run = runAdversary(20);
    expect(run.comparisons).toBe(118);
    expect(run.arrangement).toEqual(numbers('1,4,6,8,10,12,14,16,18,2,3,5,7,9,11,13,15,17,20,19'));
    expect(run.blankAtEnd).toEqual([19]);
  });

  it('writes a permutation that the plain sort counts the same, at every size of AC-3', () => {
    const expected: Record<number, number> = { 50: 673, 100: 2598, 200: 10198, 500: 62998, 1000: 250998 };
    for (const n of [2, 3, 4, 5, 20, 50, 100, 200, 500, 1000]) {
      const run = runAdversary(n);
      expect(isArrangement(run.arrangement, n), `n = ${n}`).toBe(true);
      expect(countComparisons(run.arrangement), `n = ${n}`).toBe(run.comparisons);
      if (expected[n]) expect(run.comparisons, `n = ${n}`).toBe(expected[n]);
    }
  });
});

describe('AC-4 the most possible', () => {
  it('equals the largest count over every permutation of n = 2 to 8', () => {
    const found: number[] = [];
    for (let n = 2; n <= 8; n++) {
      let most = 0;
      for (const p of permutations(n)) most = Math.max(most, countComparisons(p));
      found.push(most);
      expect(maxComparisons(n), `n = ${n}`).toBe(most);
    }
    expect(found).toEqual([1, 5, 7, 12, 15, 21, 25]);
  });

  it('the permutation generator makes n! distinct orders', () => {
    const seen = new Set<string>();
    for (const p of permutations(5)) seen.add(p.join());
    expect(seen.size).toBe(120);
  });

  it('organ pipe counts exactly the most for n = 1 to 300, 999 and 1000', () => {
    for (let n = 1; n <= 300; n++) expect(countComparisons(organPipe(n)), `n = ${n}`).toBe(maxComparisons(n));
    for (const n of [999, 1000]) expect(countComparisons(organPipe(n))).toBe(maxComparisons(n));
    expect(maxComparisons(1)).toBe(0);
    expect(maxComparisons(20)).toBe(127);
    expect(maxComparisons(1000)).toBe(251497);
  });

  it('no split does better than the lopsided one, for every n from 3 to 1,000', () => {
    const M = Array.from({ length: 1001 }, (_, n) => maxComparisons(n));
    for (let n = 3; n <= 1000; n++) {
      let best = -1;
      for (let a = 1; a <= n - 2; a++) best = Math.max(best, M[a] + M[n - 1 - a]);
      expect(M[n], `n = ${n}`).toBe(n + 2 + best);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { HOLES, MAX_COMPARATORS, holeByNumber } from '../src/core/course';

/**
 * The fewest comparators that sort n wires, found by searching every network
 * breadth first. Two networks that leave the same set of reachable outputs
 * (from all 2^n inputs of 0s and 1s) behave the same from then on, so the
 * search keeps one of each set. A network sorts when only the n + 1 sorted
 * outputs remain.
 */
function fewestThatSort(n: number): { size: number; sets: number } {
  const N = 1 << n;
  const comparators: [number, number][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) comparators.push([1 << (n - 1 - a), 1 << (n - 1 - b)]);
  const all = Array.from({ length: N }, (_, m) => m);
  const key = (set: number[]) => set.join(',');
  const seen = new Set([key(all)]);
  let frontier: number[][] = [all];
  for (let size = 1; frontier.length; size++) {
    const next: number[][] = [];
    for (const set of frontier) {
      for (const [ba, bb] of comparators) {
        const out = new Set<number>();
        for (const m of set) out.add(m & ba && !(m & bb) ? m ^ ba ^ bb : m);
        const sorted = [...out].sort((x, y) => x - y);
        const k = key(sorted);
        if (seen.has(k)) continue;
        seen.add(k);
        if (sorted.length === n + 1) return { size, sets: seen.size };
        next.push(sorted);
      }
    }
    frontier = next;
  }
  throw new Error('no network sorts');
}

describe('the course (AC-2)', () => {
  it('has holes 1 to 7 of 2 to 8 wires with pars 1, 3, 5, 9, 12, 16, 19', () => {
    expect(HOLES.map((h) => h.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(HOLES.map((h) => h.wires)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(HOLES.map((h) => h.par)).toEqual([1, 3, 5, 9, 12, 16, 19]);
    expect(MAX_COMPARATORS).toBe(40);
    expect(holeByNumber(3)?.wires).toBe(4);
    expect(holeByNumber(8)).toBeUndefined();
  });

  it('for 2 to 6 wires, a search of every network finds the fewest comparators that sort equal to par', () => {
    for (const hole of HOLES.filter((h) => h.wires <= 6)) {
      expect(fewestThatSort(hole.wires).size, `${hole.wires} wires`).toBe(hole.par);
    }
  });

  it('takes the pars for 7 and 8 wires from the literature: they are not searched here', () => {
    // 16 and 19 are proven results, cited (Knuth, The Art of Computer Programming, volume 3,
    // section 5.3.4), not re-proved; the fixtures of section 2 reach them (test/network.test.ts).
    const cited = HOLES.filter((h) => h.wires > 6);
    expect(cited.map((h) => [h.wires, h.par])).toEqual([
      [7, 16],
      [8, 19],
    ]);
  });
});

/**
 * The dispatcher over both models, and AC-46's table: on every level of Worlds 1 and 2, its values equal those the
 * scorer computes, and following "from" back from the end gives the optimal setting.
 */
import { describe, expect, it } from 'vitest';
import { advance, allowed, dpTable, endPosition, greedy, isWellFormed, lineOf, linesOf, naturalWidth, optimum, score, spaceWidth } from '../src/core/model';
import { monoLevel } from '../src/core/mono';
import { LEVELS } from '../src/levels';

describe('AC-46: the dynamic-programming table equals the scorer', () => {
  it.each(LEVELS.map((l) => [l.id, l] as const))('%s', (_id, level) => {
    const s = level.scoring;
    const n = endPosition(s);
    const t = dpTable(s);
    const o = optimum(s);
    expect(t).not.toBeNull();
    if (!t || !o) return;
    expect(t.total).toBe(o.total);
    expect(t.answer).toEqual(o.answer);
    const sc = score(s, t.answer);
    expect(sc.ok && sc.total).toBe(t.total);
    // Following "from" back from the end gives the shown optimal setting.
    const byPos = new Map(t.rows.map((r) => [r.position, r]));
    const back: number[] = [];
    for (let k = byPos.get(n)?.from ?? 0; k > 0; k = byPos.get(k)?.from ?? 0) back.unshift(k);
    expect(back).toEqual(o.answer);
    for (const r of t.rows) {
      expect(r.word).toBe(s.words[r.position - 1]);
      // The best total is the scorer's total of the path back from this position, its last line ending here.
      let sum = 0;
      let k = r.position;
      while (k > 0) {
        const from = byPos.get(k)?.from ?? 0;
        sum += lineOf(s, from, k, 0).cost;
        k = from;
      }
      expect(sum).toBe(r.total);
      expect(r.onPath).toBe(r.position === n || o.answer.includes(r.position));
      // Each candidate's cost is the scorer's cost of that line; the best is the least total, earliest start on a tie.
      for (const c of r.candidates) {
        expect(c.line.cost).toBe(lineOf(s, c.from, r.position, 0).cost);
        expect(allowed(c.line)).toBe(true);
        expect(c.total).toBe((c.from === 0 ? 0 : (byPos.get(c.from)?.total ?? NaN)) + c.line.cost);
      }
      const min = Math.min(...r.candidates.map((c) => c.total));
      const bests = r.candidates.filter((c) => c.best);
      expect(bests).toHaveLength(1);
      expect(bests[0].total).toBe(min);
      expect(bests[0].from).toBe(Math.min(...r.candidates.filter((c) => c.total === min).map((c) => c.from)));
      expect(bests[0].from).toBe(r.from);
    }
  });

  it('lists only reachable positions, and is null when nothing is allowed', () => {
    expect(dpTable(monoLevel(['aaaaaaaa', 'b'], 5))).toBeNull();
    const t = dpTable(monoLevel(['aa', 'bb', 'cc', 'dd'], 5));
    expect(t?.rows.map((r) => r.position)).toEqual([1, 2, 3, 4]);
    // World 2: a word alone on a short line is too loose (badness 10,000), so position 1 cannot be reached
    const glue = { width: 10, stretch: 10, shrink: 5 };
    const u = dpTable({ model: 'badness', width: 90, words: ['a', 'b', 'c'], widths: [40, 40, 40], glue, tolerance: 200, unitsPerEm: 1000 });
    expect(u?.rows.map((r) => r.position)).toEqual([2, 3]);
  });
});

describe('the dispatcher', () => {
  it('sends each call to the level’s own model', () => {
    const w1 = LEVELS[0].scoring;
    const w2 = LEVELS[8].scoring;
    expect(spaceWidth(w1)).toBe(1);
    expect(spaceWidth(w2)).toBe(232);
    expect(advance(w1, 0)).toBe([...w1.words[0]].length);
    expect(advance(w2, 0)).toBe(699);
    expect(naturalWidth(w2, 0, 2)).toBe(699 + 232 + advance(w2, 1));
    expect(isWellFormed(w2, [1, 2])).toBe(true);
    expect(isWellFormed(w2, [2, 1])).toBe(false);
    expect(linesOf(w2, [3])).toHaveLength(2);
    expect(greedy(w2)).not.toBeNull();
    expect(score(w1, 'x')).toEqual({ ok: false, reason: 'bad_answer' });
  });
});

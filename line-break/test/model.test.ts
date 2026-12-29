/**
 * The dispatcher over the three models, and AC-46's table (with AC-59's World 3 rows): on every level of Worlds 1 to
 * 3, its values equal those the scorer computes, and following "from" back from the end gives the optimal setting.
 */
import { describe, expect, it } from 'vitest';
import { advance, allowed, dpTable, endPosition, gapBefore, greedy, isHyphenPoint, isPenalties, isPenaltyLine, isWellFormed, lineOf, linesOf, naturalWidth, optimum, score, spaceWidth, type TableRow } from '../src/core/model';
import type { Fitness } from '../src/core/badness';
import { FITNESS_CLASS } from '../src/core/penalties';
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
    // A row is a position (in World 3, a position and the fitness class of the line ending there, AC-59).
    const w3 = isPenalties(s);
    const keyOf = (pos: number, fit?: Fitness) => (w3 ? `${pos}:${fit}` : `${pos}`);
    const START = keyOf(0, 'decent');
    const byKey = new Map(t.rows.map((r) => [keyOf(r.position, r.fitness), r]));
    const fromKey = (r: TableRow) => keyOf(r.from, r.fromFitness);
    // The end: the least total over its rows, the loosest class on a tie.
    const ends = t.rows.filter((r) => r.position === n);
    const endRow = ends.reduce((a, b) => (b.total < a.total ? b : a));
    expect(endRow.total).toBe(t.total);
    // Following "from" back from the end gives the shown optimal setting.
    const back: number[] = [];
    const path = new Set<string>([keyOf(n, endRow.fitness)]);
    for (let r: TableRow | undefined = endRow; r && r.from > 0; r = byKey.get(fromKey(r))) {
      back.unshift(r.from);
      path.add(fromKey(r));
    }
    expect(back).toEqual(o.answer);
    for (const r of t.rows) {
      expect(r.word).toBe(s.words[r.position - 1]);
      if (w3) {
        expect(r.hyphen).toBe(isHyphenPoint(s, r.position));
        expect(r.fitness).toBeDefined();
        expect(r.fromFitness).toBeDefined();
      } else expect(r.fitness).toBeUndefined();
      // The best total is the scorer's total of the path back from this row, its last line ending here, each line
      // after the one before it.
      const chain: TableRow[] = [];
      for (let x: TableRow | undefined = r; x; x = x.from > 0 ? byKey.get(fromKey(x)) : undefined) chain.unshift(x);
      expect(chain[0].from).toBe(0);
      let sum = 0;
      let prev: Fitness = 'decent';
      let last = lineOf(s, 0, r.position, 0);
      for (const x of chain) {
        last = lineOf(s, x.from, x.position, 0, prev);
        sum += last.cost;
        if (isPenaltyLine(last)) prev = last.fitness;
      }
      expect(sum).toBe(r.total);
      if (w3) expect(isPenaltyLine(last) && last.fitness).toBe(r.fitness);
      expect(r.onPath).toBe(path.has(keyOf(r.position, r.fitness)));
      // Each candidate's cost is the scorer's cost of that line after its line before; the best is the least total,
      // earliest start on a tie (then, in World 3, the loosest class before).
      for (const c of r.candidates) {
        expect(c.line.cost).toBe(lineOf(s, c.from, r.position, 0, c.fromFitness ?? 'decent').cost);
        expect(allowed(c.line)).toBe(true);
        const before = keyOf(c.from, c.fromFitness);
        expect(c.total).toBe((before === START || c.from === 0 ? 0 : (byKey.get(before)?.total ?? NaN)) + c.line.cost);
      }
      const min = Math.min(...r.candidates.map((c) => c.total));
      const bests = r.candidates.filter((c) => c.best);
      expect(bests).toHaveLength(1);
      expect(bests[0].total).toBe(min);
      const earliest = Math.min(...r.candidates.filter((c) => c.total === min).map((c) => c.from));
      expect(bests[0].from).toBe(earliest);
      if (w3) {
        const classes = r.candidates.filter((c) => c.total === min && c.from === earliest).map((c) => FITNESS_CLASS[c.fromFitness ?? 'decent']);
        expect(FITNESS_CLASS[bests[0].fromFitness ?? 'decent']).toBe(Math.min(...classes));
        expect(bests[0].fromFitness).toBe(r.fromFitness);
      }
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
    const w3 = LEVELS[16].scoring;
    expect(w3.model).toBe('penalties');
    expect(spaceWidth(w3)).toBe(232);
    // w3-01: "vul|ner|a|ble": position 6 (after "vul") is a hyphenation point, position 5 (after "more") a space.
    expect(w3.words.slice(4, 9)).toEqual(['more', 'vul', 'ner', 'a', 'ble']);
    expect([isHyphenPoint(w3, 5), isHyphenPoint(w3, 6), isHyphenPoint(w1, 1), isHyphenPoint(w2, 1)]).toEqual([false, true, false, false]);
    expect([gapBefore(w3, 5), gapBefore(w3, 6), gapBefore(w1, 1), gapBefore(w2, 1)]).toEqual([232, 0, 1, 232]);
    expect(naturalWidth(w3, 4, 6)).toBe(advance(w3, 4) + 232 + advance(w3, 5) + 393);
    expect(lineOf(w3, 4, 6, 0)).toMatchObject({ hyphen: true });
    expect(linesOf(w3, [6])).toHaveLength(2);
    expect(isWellFormed(w3, [6, 7])).toBe(true);
    expect(greedy(w3)).not.toBeNull();
    expect(optimum(w3)).not.toBeNull();
  });
});

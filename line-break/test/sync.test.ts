/** The merges of signed-in progress (src/core/sync.ts): AC-49's better score per level, with AC-14's old keys. */
import { describe, expect, it } from 'vitest';
import { betterBest, bestOfRow, mergeLocal, rowOf, rowsOf, rowsToWrite, withAccountRows, MAX_ROW_MOVES, type ProgressRow } from '../src/core/sync';
import { emptyProgress, withFirst, withLevelState, withSetting, type Best, type Progress } from '../src/core/progress';
import { levelById, solutionOf } from '../src/levels';

const L1 = levelById('w1-01')!;
const L2 = levelById('w1-02')!;
const S1 = solutionOf(L1);
const OLD_KEY = 'w1-01.00000000';
const best = (answer: readonly number[], key = L1.key, total = 0): Best => ({ key, answer, total });
const row = (answer: readonly number[], key = L1.key, moves: number | null = 5): ProgressRow => ({ level_id: key.split('.')[0], level_key: key, answer, moves });
/** An answer that is not allowed on w1-01 (a line over the edge). */
const NOT_ALLOWED = [S1.optimum.answer[S1.optimum.answer.length - 1]];

describe('betterBest (AC-14 for each side)', () => {
  it('keeps the lower total; a tie keeps the one already there', () => {
    const g = best(S1.greedyAnswer);
    const o = best(S1.optimum.answer);
    expect(betterBest(L1, g, o)).toBe(o);
    expect(betterBest(L1, o, g)).toBe(o);
    const o2 = best([...S1.optimum.answer]);
    expect(betterBest(L1, o, o2)).toBe(o);
    expect(betterBest(L1, undefined, o)).toBe(o);
    expect(betterBest(L1, o, undefined)).toBe(o);
  });
  it('scores an old key’s answer on the level now: allowed beats not allowed; two not allowed keep the first', () => {
    const oldGood = best(S1.optimum.answer, OLD_KEY);
    const oldBad = best(NOT_ALLOWED, OLD_KEY);
    const now = best(S1.greedyAnswer);
    expect(betterBest(L1, now, oldGood)).toBe(oldGood);
    expect(betterBest(L1, oldBad, now)).toBe(now);
    expect(betterBest(L1, now, oldBad)).toBe(now);
    const oldBad2 = best(NOT_ALLOWED, 'w1-01.11111111');
    expect(betterBest(L1, oldBad, oldBad2)).toBe(oldBad);
  });
});

describe('rows', () => {
  it('reads only rows of levels this app has, whose key names the level', () => {
    expect(rowsOf('x')).toEqual([]);
    const rows = rowsOf([
      row(S1.optimum.answer),
      { level_id: 'w9-01', level_key: 'w9-01.00000000', answer: [1], moves: 1 },
      { level_id: 'w1-02', level_key: L1.key, answer: [1], moves: 1 },
      { level_id: 'w1-01', level_key: L1.key, answer: ['x'], moves: 1 },
      { level_id: 'w1-01', level_key: L1.key, answer: [1], moves: 'x' },
      null,
    ]);
    expect(rows).toEqual([row(S1.optimum.answer), { level_id: 'w1-01', level_key: L1.key, answer: [1], moves: null }]);
  });
  it('turns rows into bests and back, the moves kept within the database’s bound', () => {
    expect(bestOfRow(L1, row(S1.optimum.answer, L1.key, 9))).toEqual({ key: L1.key, answer: S1.optimum.answer, total: S1.optimum.total, moves: 9 });
    expect(bestOfRow(L1, row(NOT_ALLOWED, OLD_KEY, null))).toEqual({ key: OLD_KEY, answer: NOT_ALLOWED, total: 0 });
    expect(rowOf('w1-01', { ...best(S1.optimum.answer), moves: 20_000 }).moves).toBe(MAX_ROW_MOVES);
    expect(rowOf('w1-01', best(S1.optimum.answer)).moves).toBeNull();
  });
});

describe('withAccountRows and rowsToWrite (AC-49)', () => {
  const greedyHere = withSetting(emptyProgress(), L1, S1.greedyAnswer, S1.greedyTotal, 4);
  it('takes a better row in, keeps a better best on the device, and adds a level the device lacks', () => {
    const p = withAccountRows(greedyHere, [row(S1.optimum.answer), row(solutionOf(L2).greedyAnswer, L2.key)]) as Progress;
    expect(p.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(p.levels['w1-02'].best?.answer).toEqual(solutionOf(L2).greedyAnswer);
    expect(p.levels['w1-02'].breaks).toEqual([]);
    expect(rowsToWrite(p, [row(S1.optimum.answer), row(solutionOf(L2).greedyAnswer, L2.key)])).toEqual([]);
    const better = withSetting(emptyProgress(), L1, S1.optimum.answer, S1.optimum.total, 6);
    expect(withAccountRows(better, [row(S1.greedyAnswer)])).toBeNull();
    expect(rowsToWrite(better, [row(S1.greedyAnswer)])).toEqual([row(S1.optimum.answer, L1.key, 6)]);
    expect(rowsToWrite(better, [])).toEqual([row(S1.optimum.answer, L1.key, 6)]);
  });
  it('changes nothing for an equal row, or rows of unknown levels; writes in level order', () => {
    expect(withAccountRows(greedyHere, [row([...S1.greedyAnswer])])).toBeNull();
    expect(withAccountRows(greedyHere, [{ level_id: 'w3-01', level_key: 'w3-01.00000000', answer: [1], moves: 1 }])).toBeNull();
    const two = withSetting(withSetting(emptyProgress(), L2, solutionOf(L2).greedyAnswer, solutionOf(L2).greedyTotal), L1, S1.greedyAnswer, S1.greedyTotal);
    expect(rowsToWrite(two, []).map((r) => r.level_id)).toEqual(['w1-01', 'w1-02']);
    const unknown: Progress = { ...two, levels: { ...two.levels, 'w9-01': two.levels['w1-01'] } };
    expect(rowsToWrite(unknown, []).map((r) => r.level_id)).toEqual(['w1-01', 'w1-02']);
  });
  it('treats an old key as AC-14 does: a row no longer allowed loses to an allowed best, and an allowed one is scored now', () => {
    expect(withAccountRows(greedyHere, [row(NOT_ALLOWED, OLD_KEY)])).toBeNull();
    expect(rowsToWrite(greedyHere, [row(NOT_ALLOWED, OLD_KEY)])).toHaveLength(1);
    const p = withAccountRows(greedyHere, [row(S1.optimum.answer, OLD_KEY)]) as Progress;
    expect(p.levels['w1-01'].best?.key).toBe(OLD_KEY);
    expect(p.levels['w1-01'].best?.total).toBe(S1.optimum.total);
  });
});

describe('mergeLocal (AC-49, AC-51)', () => {
  it('keeps the better best, the signed-out breaks when there are any, either first answer, and both tracked lists', () => {
    let person = withSetting(emptyProgress(), L1, S1.optimum.answer, S1.optimum.total);
    person = withLevelState(person, L2, { breaks: [3], moves: 1, history: [[]] });
    person = { ...person, tracked: ['level_start:w1-01'] };
    let out = withSetting(emptyProgress(), L1, S1.greedyAnswer, S1.greedyTotal);
    out = withLevelState(out, L1, { breaks: [2, 5], moves: 9, history: [[2]] });
    out = withFirst(out, L1, { key: L1.key, answer: S1.greedyAnswer, moves: 9, state: 'pending' });
    out = withLevelState(out, L2, { breaks: [], moves: 0, history: [] });
    out = { ...out, tracked: ['level_start:w1-01', 'level_solved:w1-01'], levels: { ...out.levels, 'w9-01': out.levels['w1-01'] } };
    const m = mergeLocal(person, out);
    expect(m.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(m.levels['w1-01'].breaks).toEqual([2, 5]);
    expect(m.levels['w1-01'].history).toEqual([[2]]);
    expect(m.levels['w1-01'].first?.state).toBe('pending');
    // The signed-out copy has no work on w1-02, so the person's breaks stay.
    expect(m.levels['w1-02'].breaks).toEqual([3]);
    expect(m.levels['w9-01']).toBeUndefined();
    expect(m.tracked).toEqual(['level_start:w1-01', 'level_solved:w1-01']);
  });
  it('takes a level only the signed-out copy has, and prefers the person’s first answer of the current key', () => {
    const out = withFirst(withLevelState(emptyProgress(), L1, { breaks: [], moves: 0, history: [] }), L1, { key: L1.key, answer: S1.greedyAnswer, moves: 3, state: 'pending' });
    const person = withFirst(emptyProgress(), L1, { key: L1.key, answer: S1.optimum.answer, moves: 5, state: 'pending' });
    const recorded = withFirst(person, L1, { key: L1.key, answer: S1.optimum.answer, moves: 5, state: 'recorded' });
    expect(mergeLocal(recorded, out).levels['w1-01'].first?.state).toBe('recorded');
    expect(mergeLocal(emptyProgress(), out).levels['w1-01'].first?.answer).toEqual(S1.greedyAnswer);
  });
});

/** The merges of signed-in progress (src/core/sync.ts): AC-49's better score per level, with AC-14's old keys. */
import { describe, expect, it } from 'vitest';
import { betterBest, bestOfRow, markSaved, mergeLocal, reconcile, rowOf, rowsOf, MAX_ROW_MOVES, type ProgressRow } from '../src/core/sync';
import { emptyProgress, parseProgress, savedKeyOf, withFirst, withLevelState, withSetting, type Best, type Progress } from '../src/core/progress';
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

/** The account's merge as a sync does it: reconcile, then mark what was written. */
const withAccountRows = (p: Progress, rows: ProgressRow[]) => reconcile(p, rows).progress;
const rowsToWrite = (p: Progress, rows: ProgressRow[]) => reconcile(p, rows).writes;

describe('reconcile (AC-49)', () => {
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
  it('marks an equal row as saved once, ignores rows of unknown levels, and writes in level order', () => {
    const marked = withAccountRows(greedyHere, [row([...S1.greedyAnswer])]) as Progress;
    expect(marked.levels['w1-01'].saved).toBe(savedKeyOf({ key: L1.key, answer: S1.greedyAnswer }));
    expect(marked.levels['w1-01'].best).toBe(greedyHere.levels['w1-01'].best);
    expect(withAccountRows(marked, [row([...S1.greedyAnswer])])).toBeNull();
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

describe('a delete from another browser (R3.1-1)', () => {
  const opt = withSetting(emptyProgress(), L1, S1.optimum.answer, S1.optimum.total, 5);
  const saved = markSaved(opt, [row(S1.optimum.answer, L1.key, 5)]) as Progress;
  it('marks a written level only while its best is still the one written', () => {
    expect(saved.levels['w1-01'].saved).toBe(savedKeyOf({ key: L1.key, answer: S1.optimum.answer }));
    expect(markSaved(saved, [row(S1.optimum.answer, L1.key, 5)])).toBeNull();
    expect(markSaved(opt, [row(S1.greedyAnswer)])).toBeNull();
    expect(markSaved(opt, [row(solutionOf(L2).optimum.answer, L2.key)])).toBeNull();
  });
  it('drops a best the account held and no longer has, keeping the level’s breaks, and writes nothing back', () => {
    const working = withLevelState(saved, L1, { breaks: [3], moves: 9, history: [[]] });
    const r = reconcile(working, []);
    expect(r.writes).toEqual([]);
    expect(r.progress?.levels['w1-01'].best).toBeUndefined();
    expect(r.progress?.levels['w1-01'].saved).toBeUndefined();
    expect(r.progress?.levels['w1-01'].breaks).toEqual([3]);
  });
  it('still writes a best that was never saved (a failed save, AC-52), and one solved after the delete', () => {
    expect(reconcile(opt, []).writes).toEqual([row(S1.optimum.answer, L1.key, 5)]);
    // Solved again after the delete, with another answer: no longer the marked one.
    const again = withSetting({ ...saved, levels: { 'w1-01': { ...saved.levels['w1-01'], best: undefined } } }, L1, S1.greedyAnswer, S1.greedyTotal, 3);
    expect(reconcile(again, []).writes).toEqual([row(S1.greedyAnswer, L1.key, 3)]);
  });
  it('takes a new row over a marked best, even a worse one: the account changed since (deleted and solved again there)', () => {
    const r = reconcile(saved, [row(S1.greedyAnswer, L1.key, 3)]);
    expect(r.writes).toEqual([]);
    expect(r.progress?.levels['w1-01'].best?.answer).toEqual(S1.greedyAnswer);
    expect(r.progress?.levels['w1-01'].saved).toBe(savedKeyOf({ key: L1.key, answer: S1.greedyAnswer }));
  });
  it('keeps a setting that did not beat a marked best as the latest, and writes it when the marked best was deleted (R3.2-1)', () => {
    const again = withSetting(saved, L1, S1.greedyAnswer, S1.greedyTotal, 3);
    expect(again.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(again.levels['w1-01'].latest).toEqual({ key: L1.key, answer: S1.greedyAnswer, total: S1.greedyTotal, moves: 3 });
    // Not beside a best the account does not hold.
    expect(withSetting(opt, L1, S1.greedyAnswer, S1.greedyTotal, 3).levels['w1-01'].latest).toBeUndefined();
    // A better setting replaces the best and leaves no latest.
    const greedySaved = markSaved(withSetting(emptyProgress(), L1, S1.greedyAnswer, S1.greedyTotal, 3), [row(S1.greedyAnswer, L1.key, 3)]) as Progress;
    const worse = withSetting(greedySaved, L1, S1.greedyAnswer, S1.greedyTotal, 4);
    expect(worse.levels['w1-01'].latest).toBeTruthy();
    expect(withSetting(worse, L1, S1.optimum.answer, S1.optimum.total, 2).levels['w1-01'].latest).toBeUndefined();
    const deleted = reconcile(again, []);
    expect(deleted.writes).toEqual([row(S1.greedyAnswer, L1.key, 3)]);
    expect(deleted.progress?.levels['w1-01'].best?.answer).toEqual(S1.greedyAnswer);
    expect(deleted.progress?.levels['w1-01'].saved).toBeUndefined();
    expect(markSaved(deleted.progress as Progress, deleted.writes)?.levels['w1-01'].saved).toBe(savedKeyOf({ key: L1.key, answer: S1.greedyAnswer }));
    // No delete: the row equals the best, nothing is written, and the latest goes.
    const kept = reconcile(again, [row(S1.optimum.answer, L1.key, 5)]);
    expect(kept.writes).toEqual([]);
    expect(kept.progress?.levels['w1-01'].latest).toBeUndefined();
    expect(kept.progress?.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    // Stored and read back; kept through a change of breaks and a merge of the signed-out copy.
    const read = parseProgress(JSON.stringify(withLevelState(again, L1, { breaks: [1], moves: 1, history: [] }))).progress;
    expect(read.levels['w1-01'].latest?.answer).toEqual(S1.greedyAnswer);
    expect(parseProgress(JSON.stringify({ ...again, levels: { 'w1-01': { ...again.levels['w1-01'], latest: { key: 1 } } } })).progress.levels['w1-01'].latest).toBeUndefined();
    expect(mergeLocal(again, emptyProgress()).levels['w1-01'].latest?.answer).toEqual(S1.greedyAnswer);
  });
  it('marks a written level and clears its latest only when the latest is what was written (markSaved, R3.3-2 c)', () => {
    const latestOf = (answer: readonly number[], total: number) => ({ ...saved, levels: { 'w1-01': { ...saved.levels['w1-01'], latest: { key: L1.key, answer: [...answer], total } } } });
    expect(markSaved(latestOf(S1.optimum.answer, S1.optimum.total), [row(S1.optimum.answer, L1.key, 5)])?.levels['w1-01'].latest).toBeUndefined();
    // Another tab marked the best before this tab's write came back, and a setting was made in between: it stays.
    const between = latestOf(S1.greedyAnswer, S1.greedyTotal);
    expect(markSaved(between, [row(S1.optimum.answer, L1.key, 5)])).toBeNull();
    const unmarked = { ...between, levels: { 'w1-01': { ...between.levels['w1-01'], saved: undefined } } };
    const marked = markSaved(unmarked, [row(S1.optimum.answer, L1.key, 5)]) as Progress;
    expect(marked.levels['w1-01'].saved).toBe(savedKeyOf({ key: L1.key, answer: S1.optimum.answer }));
    expect(marked.levels['w1-01'].latest?.answer).toEqual(S1.greedyAnswer);
  });
  it('compares the latest setting: with the row a marked best meets, and with a later setting (R3.3-2 a, b)', () => {
    // A worse row from elsewhere after a delete, and a better setting here since: the setting is written.
    const again = withSetting(saved, L1, S1.optimum.answer, S1.optimum.total, 2);
    expect(again.levels['w1-01'].latest?.moves).toBe(2);
    const r = reconcile(again, [row(S1.greedyAnswer, L1.key, 3)]);
    expect(r.writes).toEqual([row(S1.optimum.answer, L1.key, 2)]);
    expect(r.progress?.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(r.progress?.levels['w1-01'].saved).toBeUndefined();
    expect(r.progress?.levels['w1-01'].latest).toBeUndefined();
    // A worse latest gives way to the row.
    const worse = withSetting(saved, L1, S1.greedyAnswer, S1.greedyTotal, 3);
    expect(reconcile(worse, [row(S1.greedyAnswer, L1.key, 9)]).writes).toEqual([]);
    // A later and worse setting keeps the better latest; a later and better one replaces it.
    expect(withSetting(again, L1, S1.greedyAnswer, S1.greedyTotal, 3).levels['w1-01'].latest?.answer).toEqual(S1.optimum.answer);
    expect(withSetting(worse, L1, S1.optimum.answer, S1.optimum.total, 2).levels['w1-01'].latest?.answer).toEqual(S1.optimum.answer);
    // A tie keeps the earlier setting (R3.F1-2): same total, the earlier answer and moves stay.
    const tie = withSetting(worse, L1, [...S1.greedyAnswer], S1.greedyTotal, 9).levels['w1-01'].latest;
    expect(tie?.moves).toBe(3);
    // One on an older key gives way to the new setting.
    const old = { ...worse, levels: { 'w1-01': { ...worse.levels['w1-01'], latest: { key: 'w1-01.0', answer: [1], total: 0 } } } };
    expect(withSetting(old, L1, S1.greedyAnswer, S1.greedyTotal, 3).levels['w1-01'].latest?.key).toBe(L1.key);
  });
  it('keeps the mark through a stored copy and a change of the level’s breaks', () => {
    const read = parseProgress(JSON.stringify(withLevelState(saved, L1, { breaks: [2], moves: 1, history: [] }))).progress;
    expect(read.levels['w1-01'].saved).toBe(saved.levels['w1-01'].saved);
    expect(parseProgress(JSON.stringify({ ...saved, levels: { 'w1-01': { ...saved.levels['w1-01'], saved: 4 } } })).progress.levels['w1-01'].saved).toBeUndefined();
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

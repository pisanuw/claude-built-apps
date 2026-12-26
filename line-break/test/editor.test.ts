/** The editor's pure state (AC-3 to AC-6): toggling, moving, undo, clear, the move count, readiness and rows. */
import { describe, expect, it } from 'vitest';
import { clampMove, clear, HISTORY_LIMIT, moveBreak, newEditor, offsetInRow, readiness, rowsOf, toggle, undo, wordInNextRow } from '../src/core/editor';
import { monoLevel } from '../src/core/mono';

// "aaa bb cc dddd e ff" at width 7: positions 1..5, end 6
const level = monoLevel('aaa bb cc dddd e ff'.split(' '), 7);

describe('toggle, move, undo and clear', () => {
  it('adds and removes a break, counting each as a move, and ignores the end and outside positions', () => {
    let s = newEditor();
    s = toggle(s, level, 2);
    expect([s.breaks, s.moves]).toEqual([[2], 1]);
    s = toggle(s, level, 4);
    s = toggle(s, level, 3);
    expect(s.breaks).toEqual([2, 3, 4]);
    s = toggle(s, level, 3);
    expect([s.breaks, s.moves]).toEqual([[2, 4], 4]);
    for (const k of [0, 6, 7, -1, 2.5]) expect(toggle(s, level, k)).toBe(s);
  });

  it('moves a break and stops it before a neighbouring break', () => {
    const s = newEditor([2, 4]);
    expect(clampMove(s.breaks, 6, 2, 5)).toBe(3);
    expect(clampMove(s.breaks, 6, 4, 1)).toBe(3);
    expect(clampMove(s.breaks, 6, 4, 9)).toBe(5);
    expect(clampMove(s.breaks, 6, 2, -3)).toBe(1);
    expect(clampMove(s.breaks, 6, 3, 1)).toBe(3); // not a break
    const moved = moveBreak(s, level, 2, 5);
    expect([moved.breaks, moved.moves]).toEqual([[3, 4], 1]);
    expect(moveBreak(moved, level, 3, 4)).toBe(moved); // blocked: nothing happens, nothing counted
    expect(moveBreak(moved, level, 9, 1)).toBe(moved);
  });

  it('undoes every add, move and removal back to the unset paragraph, and counts each undo', () => {
    let s = newEditor();
    s = toggle(s, level, 2);
    s = moveBreak(s, level, 2, 3);
    s = toggle(s, level, 5);
    s = toggle(s, level, 3);
    expect([s.breaks, s.moves]).toEqual([[5], 4]);
    s = undo(s);
    expect(s.breaks).toEqual([3, 5]);
    s = undo(s);
    expect(s.breaks).toEqual([3]);
    s = undo(s);
    expect(s.breaks).toEqual([2]);
    s = undo(s);
    expect([s.breaks, s.moves]).toEqual([[], 8]);
    expect(undo(s)).toBe(s);
  });

  it('clears every break as one move that undo brings back', () => {
    let s = newEditor([1, 3, 5], 3);
    s = clear(s);
    expect([s.breaks, s.moves]).toEqual([[], 4]);
    expect(clear(s)).toBe(s);
    s = undo(s);
    expect([s.breaks, s.moves]).toEqual([[1, 3, 5], 5]);
  });

  it('keeps at most the last 300 states of history', () => {
    let s = newEditor();
    for (let i = 0; i < 400; i++) s = toggle(s, level, 1);
    expect(s.history).toHaveLength(HISTORY_LIMIT);
    expect(newEditor([], 0, Array.from({ length: 500 }, () => [1])).history).toHaveLength(HISTORY_LIMIT);
  });
});

describe('readiness (AC-5)', () => {
  it('asks for the first break, names an overfull line, and asks for a rest that fits', () => {
    expect(readiness(level, [])).toEqual({ ok: false, reason: 'Tap the word that should end the first line.' });
    expect(readiness(level, [3, 5])).toEqual({ ok: false, reason: 'Line 1 is 2 over the edge.' }); // "aaa bb cc" is 9
    expect(readiness(level, [2])).toEqual({ ok: false, reason: 'The words after the last break do not fit on one line yet.' });
    expect(readiness(level, [2, 4])).toEqual({ ok: true }); // "aaa bb" / "cc dddd" / "e ff"
  });
});

describe('rows and the keyboard', () => {
  it('draws set lines, then the rest as one last line when it fits or wrapped and unset when not', () => {
    expect(rowsOf(level, [2, 4]).map((r) => [r.kind, r.words])).toEqual([['set', [0, 1]], ['set', [2, 3]], ['last', [4, 5]]]);
    expect(rowsOf(level, [2]).map((r) => [r.kind, r.words])).toEqual([['set', [0, 1]], ['unset', [2, 3]], ['unset', [4, 5]]]);
    const wide = monoLevel(['a', 'toolongforit', 'b'], 5);
    expect(rowsOf(wide, []).map((r) => r.words)).toEqual([[0], [1], [2]]);
  });

  it('moves Up and Down to the word whose start is nearest in the next row', () => {
    const rows = rowsOf(level, [2, 4]);
    expect(offsetInRow(level, rows[1], 3)).toBe(3);
    expect(offsetInRow(level, rows[1], 0)).toBe(-1);
    expect(wordInNextRow(level, rows, 1, 1)).toBe(3); // "bb" starts at 4; "dddd" at 3
    expect(wordInNextRow(level, rows, 3, 1)).toBe(5);
    expect(wordInNextRow(level, rows, 2, -1)).toBe(0);
    expect(wordInNextRow(level, rows, 0, -1)).toBe(0);
    expect(wordInNextRow(level, rows, 5, 1)).toBe(5);
  });
});

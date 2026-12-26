import { describe, expect, it } from 'vitest';
import {
  INSTRUCTION,
  announcement,
  chosenHint,
  failingLine,
  golfWord,
  numbersMessage,
  parMessage,
  proofMessage,
  solvedMessage,
  sortedLine,
  stillWrong,
  traceMessage,
} from '../src/core/words';

describe('the words of the play screen', () => {
  it('the failing count (AC-3, AC-7)', () => {
    expect(failingLine(1, 4)).toBe('1 of 4 inputs of 0s and 1s comes out wrong');
    expect(failingLine(11, 16)).toBe('11 of 16 inputs of 0s and 1s come out wrong');
    expect(sortedLine(16)).toBe('All 16 inputs of 0s and 1s come out sorted');
  });

  it('the golf names (AC-7)', () => {
    expect([0, 1, 2, 3, 7].map(golfWord)).toEqual(['Par', 'Bogey (+1)', 'Double bogey (+2)', '+3', '+7']);
    expect(golfWord(-1)).toBe('1 under par');
    expect(solvedMessage(5, 5)).toBe('Sorted in 5 strokes. Par.');
    expect(solvedMessage(6, 5)).toBe('Sorted in 6 strokes. Bogey (+1).');
    expect(solvedMessage(1, 1)).toBe('Sorted in 1 stroke. Par.');
  });

  it('the traced input (AC-13), the instruction (AC-3) and the hint for a chosen wire', () => {
    expect(traceMessage([1, 0, 0, 0], [0, 1, 0, 0])).toBe('One of them: 1 0 0 0 comes out 0 1 0 0.');
    expect(INSTRUCTION).toBe('Click one wire, then another, to join them with a comparator.');
    expect(chosenHint(2)).toContain('Wire 3 chosen');
  });
});

describe('the live region (AC-22, S3-3 (d))', () => {
  const r = (failing: number, total = 16, strokes = 3, par = 5) => ({ failing, total, strokes, par });

  it('an add, and an add that sorts', () => {
    expect(announcement({ kind: 'added', a: 0, b: 2 }, r(9))).toBe('Comparator 1-3 added. 9 of 16 inputs still come out wrong.');
    expect(announcement({ kind: 'added', a: 0, b: 1 }, r(1, 4, 0, 1))).toBe('Comparator 1-2 added. 1 of 4 inputs still comes out wrong.');
    expect(announcement({ kind: 'added', a: 1, b: 2 }, r(0, 16, 5, 5))).toBe('Sorted in 5 strokes. Par.');
  });

  it('a removal (Undo of an add), Clear, and Undo after Clear', () => {
    expect(announcement({ kind: 'removed' }, r(10))).toBe('Comparator removed. 10 of 16 inputs still come out wrong.');
    expect(announcement({ kind: 'removed' }, r(0, 16, 5, 5))).toBe('Comparator removed. Sorted in 5 strokes. Par.');
    expect(announcement({ kind: 'cleared' }, r(11))).toBe('All comparators cleared. 11 of 16 inputs come out wrong.');
    expect(announcement({ kind: 'cleared' }, r(1, 4))).toBe('All comparators cleared. 1 of 4 inputs comes out wrong.');
    expect(announcement({ kind: 'restored' }, r(4))).toBe('Network put back. 4 of 16 inputs still come out wrong.');
    expect(announcement({ kind: 'restored' }, r(0, 16, 6, 5))).toBe('Network put back. Sorted in 6 strokes. Bogey (+1).');
    expect(stillWrong(2, 8)).toBe('2 of 8 inputs still come out wrong');
  });
});

describe('the solved hole (AC-19, AC-20)', () => {
  it('says the real numbers, the proof and the par', () => {
    expect(numbersMessage([42, 7, 88, 15], [7, 15, 42, 88])).toBe('Real numbers, same network: 42 7 88 15 comes out 7 15 42 88.');
    expect(proofMessage(4)).toBe('16 inputs of 0s and 1s are enough to prove this network sorts every list of 4 numbers.');
    expect(proofMessage(8)).toBe('256 inputs of 0s and 1s are enough to prove this network sorts every list of 8 numbers.');
    expect(parMessage(5)).toBe('Par 5 cannot be beaten: it is a proven minimum.');
  });
});

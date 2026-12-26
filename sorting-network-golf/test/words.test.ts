import { describe, expect, it } from 'vitest';
import { INSTRUCTION, chosenHint, failingLine, golfWord, solvedMessage, sortedLine, traceMessage } from '../src/core/words';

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

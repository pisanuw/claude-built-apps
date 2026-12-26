/**
 * src/data/cases.json in milestone 1: cases 01, 07 and 13 are the three fixtures of SPEC section 3, each with its
 * stored best equal to the solver's, and a "why it was false" sentence (AC-8). Milestone 3's validator (AC-19, AC-20)
 * grows from this file.
 */
import { describe, expect, it } from 'vitest';
import { BOOK, CASES, caseById, firstSentence, nextCase } from '../src/core/cases';
import { fewest } from '../src/core/solver';
import { FIXTURES } from './fixtures';

describe('the cases of milestone 1', () => {
  it('are 01, 07 and 13, in id order, in the chapters 1 to 3', () => {
    expect(CASES.map((c) => c.id)).toEqual(['01', '07', '13']);
    expect(CASES.map((c) => c.chapter)).toEqual([1, 2, 3]);
    expect(BOOK.chapters.map((c) => c.title)).toEqual(['One bad vote', 'Outvoted', 'One lie hides another', 'Big notebooks']);
  });

  it.each(Object.entries(FIXTURES))('case %s is the fixture as the spec writes it', (id, f) => {
    const c = caseById(id)!;
    expect(c.start).toBe(f.start);
    expect(c.lines).toEqual(f.lines);
    expect(firstSentence(c)).toBe(f.first);
    expect(c.best).toBe(f.best);
    expect(fewest(c.lines, c.start)).toEqual({ best: c.best, sets: f.sets });
  });

  it('each has a non-empty "why it was false" sentence; case 01\'s is "Penguins cannot fly."', () => {
    expect(caseById('01')!.why).toBe('Penguins cannot fly.');
    for (const c of CASES) expect(c.why.trim().length, c.id).toBeGreaterThan(0);
  });

  it('"Next case" opens the next case in id order that exists, and after the last one case 01', () => {
    expect(nextCase('01').id).toBe('07');
    expect(nextCase('07').id).toBe('13');
    expect(nextCase('13').id).toBe('01');
    expect(caseById('02')).toBeUndefined();
  });
});

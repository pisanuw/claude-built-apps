/**
 * Milestone 3's engine: the adversary's run one comparison at a time (AC-25, AC-26) and the numbers AC-27 claims for
 * its arrangement. The page's tests are in test/m3-page.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { adversarySteps, runAdversary } from '../src/core/adversary';
import { countComparisons } from '../src/core/sort';
import { neverGiven, stepSaid } from '../src/ui/states';

const AC3 = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
const swapped = (cards: number[], i: number, j: number) => {
  const c = [...cards];
  [c[i - 1], c[j - 1]] = [c[j - 1], c[i - 1]];
  return c;
};

describe('AC-25 and AC-26 the run, one comparison at a time', () => {
  const run = adversarySteps(20);

  it('has one step per comparison, 118 at 20 cards, and ends on the arrangement of AC-3 with place 19 blank', () => {
    expect(run.steps).toHaveLength(118);
    expect(run.comparisons).toBe(118);
    expect(run.arrangement).toEqual(AC3);
    expect(run.blankAtEnd).toEqual([19]);
    // The plain run, with no listener, is the same run.
    expect(runAdversary(20)).toEqual({ comparisons: 118, arrangement: AC3, blankAtEnd: [19] });
  });

  it('the first two comparisons are those AC-25 writes out', () => {
    expect(stepSaid(run.steps[0])).toBe('Place 1 or place 10? Both blank: place 1 gets 1, so place 1 is smaller.');
    expect(stepSaid(run.steps[1])).toBe('Place 10 or place 20? Both blank: place 10 gets 2, so place 10 is smaller.');
  });

  it('gives a number only when both places are blank, in order 1, 2, 3, ...; the place given it is the smaller', () => {
    let next = 1;
    for (const s of run.steps) {
      const bothBlank = s.before[0] === 0 && s.before[1] === 0;
      expect(s.given !== null).toBe(bothBlank);
      if (s.given) {
        expect(s.given.number).toBe(next++);
        expect([s.a, s.b]).toContain(s.given.place);
        expect(s.smaller).toBe(s.given.place);
      }
      expect(s.a).not.toBe(s.b);
    }
    // 19 numbers given during the sort; the 20th goes to the place left blank.
    expect(next).toBe(20);
  });

  it('every answer fits the arrangement it ends on, so sorting that arrangement asks the same questions (the same 118)', () => {
    for (const n of [2, 3, 5, 20, 50, 200]) {
      const r = adversarySteps(n);
      expect(r.steps).toHaveLength(r.comparisons);
      for (const s of r.steps) expect(r.arrangement[s.a - 1] < r.arrangement[s.b - 1], `n = ${n}`).toBe(s.smaller === s.a);
      expect(countComparisons(r.arrangement)).toBe(r.comparisons);
    }
  });

  it('replaying the steps gives each place the number of the arrangement, except the places blank at the end', () => {
    const values = new Array<number>(20).fill(0);
    for (const s of run.steps) {
      // A numbered place keeps its number.
      expect(s.before).toEqual([values[s.a - 1], values[s.b - 1]]);
      if (s.given) values[s.given.place - 1] = s.given.number;
    }
    expect(values.map((v, i) => (v === 0 ? i + 1 : null)).filter((p) => p !== null)).toEqual(run.blankAtEnd);
    values.forEach((v, i) => v !== 0 && expect(v).toBe(AC3[i]));
  });

  it('says each of the three kinds of comparison in AC-25\'s words, and the run has all three', () => {
    const kinds = new Set<string>();
    for (const s of run.steps) {
      const t = stepSaid(s);
      if (s.given) {
        kinds.add('both blank');
        expect(t).toBe(`Place ${s.a} or place ${s.b}? Both blank: place ${s.given.place} gets ${s.given.number}, so place ${s.given.place} is smaller.`);
      } else if (s.before.includes(0)) {
        kinds.add('one blank');
        const blank = s.before[0] === 0 ? s.a : s.b;
        expect(s.smaller).not.toBe(blank);
        expect(t).toBe(`Place ${s.a} or place ${s.b}? Place ${blank} is blank, so it counts as larger: place ${s.smaller} is smaller.`);
      } else {
        kinds.add('two numbers');
        expect(t).toBe(`Place ${s.a} or place ${s.b}? ${s.before[0]} and ${s.before[1]}: place ${s.smaller} is smaller.`);
      }
    }
    expect([...kinds].sort()).toEqual(['both blank', 'one blank', 'two numbers']);
    // The three forms with the blank on either side and the smaller on either side.
    expect(stepSaid({ a: 3, b: 7, before: [0, 5], given: null, smaller: 7 })).toBe('Place 3 or place 7? Place 3 is blank, so it counts as larger: place 7 is smaller.');
    expect(stepSaid({ a: 3, b: 7, before: [5, 0], given: null, smaller: 3 })).toBe('Place 3 or place 7? Place 7 is blank, so it counts as larger: place 3 is smaller.');
    expect(stepSaid({ a: 3, b: 7, before: [9, 5], given: null, smaller: 7 })).toBe('Place 3 or place 7? 9 and 5: place 7 is smaller.');
    expect(stepSaid({ a: 3, b: 7, before: [0, 0], given: { place: 7, number: 4 }, smaller: 7 })).toBe('Place 3 or place 7? Both blank: place 7 gets 4, so place 7 is smaller.');
  });

  it('names the place left blank: the last number, 20 (or the next number, when more than one is left)', () => {
    expect(neverGiven(20, 20)).toBe('Never given a number during the sort: it gets the last number, 20.');
    expect(neverGiven(19, 20)).toBe('Never given a number during the sort: it gets the next number, 19.');
  });
});

describe('AC-27 one swap beats the adversary', () => {
  it('swapping places 1 and 19 counts 127, places 1 and 2 count 103, and 36 of the 190 single swaps count more than 118', () => {
    expect(countComparisons(AC3)).toBe(118);
    expect(countComparisons(swapped(AC3, 1, 19))).toBe(127);
    expect(countComparisons(swapped(AC3, 1, 2))).toBe(103);
    let swaps = 0;
    let more = 0;
    for (let i = 1; i <= 20; i++)
      for (let j = i + 1; j <= 20; j++) {
        swaps++;
        if (countComparisons(swapped(AC3, i, j)) > 118) more++;
      }
    expect(swaps).toBe(190);
    expect(more).toBe(36);
  });
});

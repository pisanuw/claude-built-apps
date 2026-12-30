/**
 * Milestone 4's engine: the size table of AC-28 (seed 1, 200 shuffles a size) and the shape of the adversary's
 * arrangement that AC-29's dot plot describes. The page's tests are in test/m4-page.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { runAdversary } from '../src/core/adversary';
import { mulberry32, shuffled } from '../src/core/arrangements';
import { costRatio, describedArrangement, scaleRow, SHUFFLES, SIZES } from '../src/core/scale';
import { countComparisons } from '../src/core/sort';

describe('AC-28 the size table', () => {
  const expected: Record<number, [number, number, number, number]> = {
    20: [68, 81, 118, 127],
    50: [229, 273, 673, 697],
    100: [552, 660, 2598, 2647],
    200: [1297, 1549, 10198, 10297],
    500: [3986, 4617, 62998, 63247],
    1000: [8963, 10479, 250998, 251497],
  };

  it('has the six stops of the slider', () => {
    expect([...SIZES]).toEqual([20, 50, 100, 200, 500, 1000]);
    expect(SHUFFLES).toBe(200);
  });

  it.each(SIZES.map((n) => [n]))('at %i cards: sorted, the average of 200 shuffles (rounded), the adversary, the most possible', (n) => {
    const row = scaleRow(n);
    expect([row.sorted, Math.round(row.average), row.adversary, row.most]).toEqual(expected[n]);
  });

  it('the average is of 200 shuffles from section 4\'s generator, seeded with 1 for each size', () => {
    const r = mulberry32(1);
    let total = 0;
    for (let k = 0; k < 200; k++) total += countComparisons(shuffled(50, r));
    expect(scaleRow(50).average).toBe(total / 200);
    // Seeded once per size: the size before does not move the generator on.
    expect(scaleRow(50).average).toBe(scaleRow(50).average);
  });

  it('says how many times as much the adversary costs: 1.7 at 20 and 28.0 at 1000', () => {
    expect(costRatio(scaleRow(20))).toBe('1.7');
    expect(costRatio(scaleRow(1000))).toBe('28.0');
  });
});

describe('AC-29 the adversary\'s arrangement has the shape the dot plot describes', () => {
  it.each(SIZES.map((n) => [n]))('at %i cards', (n) => {
    expect(describedArrangement(n)).toEqual(runAdversary(n).arrangement);
  });
});

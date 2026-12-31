/**
 * The size page's numbers (AC-28, AC-29, milestone 4): for each stop of the slider, the count of sorted order, the
 * average of 200 seeded shuffles, the adversary's count and the most possible. The shuffles use section 4's generator,
 * seeded with 1 once per size, so the table is the same on every visit.
 */
import { runAdversary } from './adversary';
import { maxComparisons, mulberry32, shuffled, sortedCards } from './arrangements';
import { countComparisons } from './sort';

export const SIZES = [20, 50, 100, 200, 500, 1000] as const;
export const SHUFFLES = 200;

export interface ScaleRow {
  n: number;
  sorted: number;
  /** The mean of SHUFFLES shuffles, not rounded. */
  average: number;
  adversary: number;
  most: number;
}

export function scaleRow(n: number): ScaleRow {
  const r = mulberry32(1);
  let total = 0;
  for (let k = 0; k < SHUFFLES; k++) total += countComparisons(shuffled(n, r));
  return {
    n,
    sorted: countComparisons(sortedCards(n)),
    average: total / SHUFFLES,
    adversary: runAdversary(n).comparisons,
    most: maxComparisons(n),
  };
}

/** How many times as much the adversary costs as sorted order, to one decimal. */
export const costRatio = (row: ScaleRow): string => (row.adversary / row.sorted).toFixed(1);

/**
 * The arrangement AC-29's sentence describes for an even n >= 6: place 1 holds 1, places 2 to n/2 - 1 the even numbers
 * 4 to n - 2, place n/2 holds 2, places n/2 + 1 to n - 2 hold 3 and the odd numbers to n - 3, the last two n and n - 1.
 */
export function describedArrangement(n: number): number[] {
  const evens: number[] = [];
  for (let v = 4; v <= n - 2; v += 2) evens.push(v);
  const odds: number[] = [];
  for (let v = 3; v <= n - 3; v += 2) odds.push(v);
  return [1, ...evens, 2, ...odds, n, n - 1];
}

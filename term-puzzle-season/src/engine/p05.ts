/**
 * p05, Stepping Stones (level 3): one line of 40 to 200 costs from 1 to 99, one per stone across a stream.
 * Stage 1: the lowest total of the costs of the stones stood on to cross from the first stone to the last, stepping
 * 1, 2 or 3 stones forward at a time (the first and the last stone count).
 * Stage 2: the number of different ways to cross that never stand on a stone costing more than 90, modulo 1,000,007.
 *
 * The generator's rule (spec review S2-2): the first and the last stone cost at most 90, and no three stones in a row
 * cost more than 90, so every input has a way across that avoids them and stage 2 is never 0 for a whole class of
 * inputs. The counts and the range live in src/core/limits.json (`puzzles.p05`).
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p05;
const MOD = 1_000_007;

function parse(input: string): number[] {
  const values = input
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => (/^[0-9]+$/.test(t) ? Number(t) : Number.NaN));
  if (values.length < 2 || values.some((v) => !Number.isSafeInteger(v))) throw new Error('Stepping Stones: the input is not a line of costs');
  return values;
}

/** Bottom-up from the first stone: the cheapest total to stand on each stone, and the ways to reach it safely. */
function answersOf(costs: readonly number[]): string[] {
  const n = costs.length;
  const cheapest = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  const ways = new Array<number>(n).fill(0);
  cheapest[0] = costs[0];
  ways[0] = costs[0] <= L.safeMax ? 1 : 0;
  for (let i = 1; i < n; i++) {
    let best = Number.POSITIVE_INFINITY;
    let count = 0;
    for (let step = 1; step <= 3 && i - step >= 0; step++) {
      best = Math.min(best, cheapest[i - step]);
      count += ways[i - step];
    }
    cheapest[i] = best + costs[i];
    ways[i] = costs[i] <= L.safeMax ? count % MOD : 0;
  }
  return [String(cheapest[n - 1]), String(ways[n - 1])];
}

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const n = rng.int(L.minCount, L.maxCount);
  const costs: number[] = [];
  for (let i = 0; i < n; i++) {
    let c = rng.int(L.min, L.max);
    // A costly stone is drawn again as a safe one where it would block every way across (S2-2).
    const blocks = i === 0 || i === n - 1 || (i >= 2 && costs[i - 1] > L.safeMax && costs[i - 2] > L.safeMax);
    if (c > L.safeMax && blocks) c = rng.int(L.min, L.safeMax);
    costs.push(c);
  }
  return { input: `${costs.join(' ')}\n`, answers: answersOf(costs) };
}

const EXAMPLE = '4 7 1 95 3 2\n';

export const p05: LibraryPuzzle = {
  id: 'p05',
  title: 'Stepping Stones',
  level: 3,
  blurb: 'Cross a stream on stepping stones as cheaply as you can, then count every safe way across.',
  concepts: ['recursion', 'dynamic programming'],
  stages: [
    {
      statement: [
        'A line of stepping stones crosses a stream. Your input is one line of numbers: the cost of standing on each stone, from the first stone to the last, each from 1 to 99.',
        'You start standing on the first stone and must finish standing on the last one. Each step moves you forward 1, 2 or 3 stones; you never step back. The cost of a crossing is the total of the costs of every stone you stand on, the first and the last included.',
        'What is the lowest cost of a crossing?',
        'Example: for the stones 4 7 1 95 3 2, the cheapest crossing stands on the first stone (4), the third (1) and the sixth (2): a step of 2 and then a step of 3. Its cost is 4 + 1 + 2 = 7.',
      ].join('\n\n'),
    },
    {
      statement: [
        'Stones that cost more than 90 are wobbly. Count the different crossings that never stand on a wobbly stone. Two crossings are different when they stand on a different set of stones. In your input the first and the last stone are never wobbly, and no three wobbly stones are next to each other, so there is always at least one such crossing.',
        'The count can be very large, so give it modulo 1000007: the remainder after dividing it by 1000007.',
        'Example: for the same stones 4 7 1 95 3 2, the fourth stone (95) is wobbly. The crossings that avoid it are 1-2-3-5-6, 1-3-5-6, 1-2-5-6, 1-2-3-6 and 1-3-6, counting the stones from 1, so the count is 5. It is smaller than 1000007, so the answer is 5.',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['7', '5'] },
  originality: {
    what: 'A line of costs crossed in steps of one to three: the cheapest total of the stones stood on, then the number of crossings that avoid the costly stones, modulo a fixed number.',
    nearest: 'The classic "climbing stairs" counting exercise and the "minimum cost to climb stairs" or "frog jump" dynamic-programming exercises.',
    differs: 'Steps go up to three stones, both ends count towards the cost, the count must skip the stones above a threshold, which a plain stairs formula cannot do, the count is taken modulo 1000007 so it cannot be guessed from a formula, and every player gets their own line of 40 to 200 stones.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

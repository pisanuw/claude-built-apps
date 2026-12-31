/**
 * p01, Lantern Row (level 1): one line of numbers, the brightness of lanterns in a row.
 * Stage 1: the total brightness of every lantern brighter than the one before it.
 * Stage 2: the largest total of any three lanterns side by side.
 * The count and the range live in src/core/limits.json (`puzzles.p01`).
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p01;

function parse(input: string): number[] {
  const values = input
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => Number.parseInt(t, 10));
  if (values.length < 3 || values.some((v) => !Number.isSafeInteger(v))) throw new Error('Lantern Row: the input is not a line of numbers');
  return values;
}

function answersOf(values: number[]): string[] {
  let brighter = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[i - 1]) brighter += values[i];
  let best = -1;
  for (let i = 0; i + 2 < values.length; i++) best = Math.max(best, values[i] + values[i + 1] + values[i + 2]);
  return [String(brighter), String(best)];
}

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const values: number[] = [];
  for (let i = 0; i < L.count; i++) values.push(rng.int(L.min, L.max));
  return { input: `${values.join(' ')}\n`, answers: answersOf(values) };
}

const EXAMPLE = '300 120 450 450 610 205 980\n';

export const p01: LibraryPuzzle = {
  id: 'p01',
  title: 'Lantern Row',
  level: 1,
  blurb: 'Walk along a row of lanterns and add up brightness, comparing each lantern with its neighbours.',
  concepts: ['loops', 'comparing neighbours', 'windows'],
  stages: [
    {
      statement: [
        'A row of paper lanterns hangs along the river path. Your input is one line of numbers: the brightness of each lantern, from the first lantern to the last.',
        'Walk along the row. Every lantern that is brighter than the lantern just before it lights up the path. The first lantern has no lantern before it, so it never counts.',
        'What is the total brightness of the lanterns that are brighter than the one before them?',
        'Example: for the row 300 120 450 450 610 205 980, the lanterns 450 (after 120), 610 (after 450) and 980 (after 205) are brighter than the one before them. The second 450 is not, because it only equals the one before it. The total is 450 + 610 + 980 = 2040.',
      ].join('\n\n'),
    },
    {
      statement: [
        'A photographer wants one picture with three lanterns side by side in it, and the brightest picture possible.',
        'Using the same row, what is the largest total brightness of any three lanterns that hang next to each other?',
        'Example: in the row 300 120 450 450 610 205 980, the three side by side with the largest total are 610 205 980, for a total of 1795. The dim lantern in the middle still counts.',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['2040', '1795'] },
  originality: {
    what: 'A one-line list of numbers: sum the values that rise above their left neighbour, then find the best sliding window of three.',
    nearest: 'Classic beginner exercises that count increases in a list of readings, and maximum-sum sliding windows.',
    differs: 'It sums the rising values instead of counting them, uses a fixed window of three on a short row, and every player gets their own row of twelve lanterns.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

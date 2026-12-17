/**
 * p06, Vault Clock (level 3): one line `a c m x0`; the dial's next value is `(a * x + c) mod m`, with `m` up to 100,000.
 * Stage 1: the value after 1,000 steps.
 * Stage 2: the value after 1,000,000,000,000,000 steps (10^15, change request CR-5), so the cycle must be found.
 * The ranges live in src/core/limits.json (`puzzles.p06`). Every product stays below 2^53 (m is at most 100,000), and so
 * does 10^15, the largest power of ten below 2^53, so plain numbers are exact.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p06;
const SHORT = 1_000;
const LONG = 1_000_000_000_000_000;

interface Dial {
  a: number;
  c: number;
  m: number;
  x0: number;
}

function parse(input: string): Dial {
  const t = input.trim().split(/\s+/);
  const n = t.map((s) => (/^[0-9]+$/.test(s) ? Number(s) : Number.NaN));
  if (n.length !== 4 || n.some((v) => !Number.isSafeInteger(v)) || n[2] < 1 || n[2] > L.mMax) throw new Error('Vault Clock: the input is not the four numbers a c m x0');
  const [a, c, m, x0] = n;
  return { a: a % m, c: c % m, m, x0: x0 % m };
}

/**
 * The values after 1,000 and after 1,000,000,000,000,000 steps (10^15), from one walk: note the step at which each value is first
 * seen; at the first value seen twice the walk has entered its loop, and any later step is taken modulo the loop's
 * length. The walk is at most m + 1 steps (at most 100,001), and most loops are a few thousand steps long.
 */
function answersOf(d: Dial): string[] {
  // The step at which each value was first seen, plus one (0: not seen yet).
  const seenAt = new Int32Array(d.m);
  const order: number[] = [];
  let x = d.x0;
  while (seenAt[x] === 0) {
    order.push(x);
    seenAt[x] = order.length;
    x = (d.a * x + d.c) % d.m;
  }
  const start = seenAt[x] - 1;
  const length = order.length - start;
  const at = (steps: number) => (steps < order.length ? order[steps] : order[start + ((steps - start) % length)]);
  return [String(at(SHORT)), String(at(LONG))];
}

/**
 * A dial whose loop length divides 999,999,999,999,000 shows the same number after 1,000 and after 10^15 ticks, so its
 * stage 1 answer would be right at stage 2 too (about 1 input in 4: 4,542 of seeds 1 to 20,000; review R4.1-1, R4.F2-1). Such a dial is drawn again from
 * the same generator, up to `L.redraws` times (all of them equal: about 1 seed in 10^13); a dial with different answers
 * draws nothing more, so every input that had them is unchanged.
 */
function generate(seed: number): Generated {
  const rng = makeRng(seed);
  let d: Dial;
  let answers: string[];
  let tries = 0;
  do {
    const m = rng.int(L.mMin, L.mMax);
    d = { a: rng.int(2, m - 1), c: rng.int(1, m - 1), m, x0: rng.int(0, m - 1) };
    answers = answersOf(d);
    tries += 1;
  } while (answers[0] === answers[1] && tries < L.redraws);
  return { input: `${d.a} ${d.c} ${d.m} ${d.x0}\n`, answers };
}

const EXAMPLE = '5 3 16 1\n';

export const p06: LibraryPuzzle = {
  id: 'p06',
  title: 'Vault Clock',
  level: 3,
  blurb: 'Turn the dial of an old vault clock a thousand times, then a thousand million million times, and say where it stops.',
  concepts: ['simulation', 'cycles', 'modular arithmetic'],
  stages: [
    {
      statement: [
        'An old vault has a clock with a dial that shows a whole number. Your input is one line of four numbers: a, c, m and the number the dial shows at the start.',
        'Each tick, the dial moves from the number x it shows to the remainder of a times x plus c, divided by m. So the dial always shows a number from 0 to m - 1, and m is at most 100000.',
        'What number does the dial show after 1000 ticks?',
        'Example: for the line 5 3 16 1, the dial starts at 1. The first tick gives (5 x 1 + 3) mod 16 = 8, the next (5 x 8 + 3) mod 16 = 11, then 10, 5, 12, 15, 14 and 9. After 1000 ticks it shows 9.',
      ].join('\n\n'),
    },
    {
      statement: [
        'The vault opens only after 1000000000000000 ticks (a thousand million million). Nobody can wait that long, and a program that makes every tick one at a time would take months, or years.',
        'The dial can show only m different numbers, so sooner or later it shows a number it has shown before, and from then on it repeats the same numbers in the same order. It may take some ticks before that loop begins, and the loop need not pass through the start.',
        'What number does the dial show after 1000000000000000 ticks?',
        'Example: for the same line 5 3 16 1, the dial shows all 16 numbers and is back at 1 after 16 ticks, so it repeats every 16 ticks. 1000000000000000 is a multiple of 16, so the dial shows 1. (That also explains stage 1: 1000 is 62 times 16 plus 8, and the eighth tick shows 9.)',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['9', '1'] },
  originality: {
    what: 'A linear congruential sequence from four given numbers: its value after a thousand steps by direct simulation, then after a thousand million million steps, which needs its tail and cycle to be found.',
    nearest: 'Cycle-detection exercises (the tortoise and the hare) and textbook questions on the period of a linear congruential random number generator.',
    differs: 'It asks for one value far down the sequence rather than the cycle length, the sequence may have a tail before its loop, a thousand ticks can be simulated directly while a thousand million million cannot, and every player gets their own a, c, m and start.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

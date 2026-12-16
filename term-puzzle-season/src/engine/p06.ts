/**
 * p06, Vault Clock (level 3): one line `a c m x0`; the dial's next value is `(a * x + c) mod m`, with `m` up to 100,000.
 * Stage 1: the value after 1,000 steps.
 * Stage 2: the value after 1,000,000,000,000 steps, so the cycle must be found.
 * The ranges live in src/core/limits.json (`puzzles.p06`). Every product stays below 2^53 (m is at most 100,000), so
 * plain numbers are exact.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p06;
const SHORT = 1_000;
const LONG = 1_000_000_000_000;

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
 * The value after `steps` steps: walk the dial, noting the step at which each value was first seen; at the first value
 * seen twice the walk has entered its cycle, and the rest of the steps are taken modulo the cycle's length.
 */
function after(d: Dial, steps: number): number {
  const firstSeen = new Int32Array(d.m).fill(-1);
  const order: number[] = [];
  let x = d.x0;
  for (let i = 0; i < steps; i++) {
    if (firstSeen[x] >= 0) {
      const start = firstSeen[x];
      const length = i - start;
      return order[start + ((steps - start) % length)];
    }
    firstSeen[x] = i;
    order.push(x);
    x = (d.a * x + d.c) % d.m;
  }
  return x;
}

const answersOf = (d: Dial): string[] => [String(after(d, SHORT)), String(after(d, LONG))];

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const m = rng.int(L.mMin, L.mMax);
  const d: Dial = { a: rng.int(2, m - 1), c: rng.int(1, m - 1), m, x0: rng.int(0, m - 1) };
  return { input: `${d.a} ${d.c} ${d.m} ${d.x0}\n`, answers: answersOf(d) };
}

const EXAMPLE = '5 3 16 1\n';

export const p06: LibraryPuzzle = {
  id: 'p06',
  title: 'Vault Clock',
  level: 3,
  blurb: 'Turn the dial of an old vault clock a thousand times, then a million million times, and say where it stops.',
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
        'The vault opens only after 1000000000000 ticks (a million million). Nobody can wait that long, and a program that makes every tick one at a time will not finish either.',
        'The dial can show only m different numbers, so sooner or later it shows a number it has shown before, and from then on it repeats the same numbers in the same order. It may take some ticks before that loop begins, and the loop need not pass through the start.',
        'What number does the dial show after 1000000000000 ticks?',
        'Example: for the same line 5 3 16 1, the dial shows all 16 numbers and is back at 1 after 16 ticks, so it repeats every 16 ticks. 1000000000000 is a multiple of 16, so the dial shows 1. (That also explains stage 1: 1000 is 62 times 16 plus 8, and the eighth tick shows 9.)',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['9', '1'] },
  originality: {
    what: 'A linear congruential sequence from four given numbers: its value after a thousand steps by direct simulation, then after a million million steps, which needs its tail and cycle to be found.',
    nearest: 'Cycle-detection exercises (the tortoise and the hare) and textbook questions on the period of a linear congruential random number generator.',
    differs: 'It asks for one value far down the sequence rather than the cycle length, the sequence may have a tail before its loop, a thousand ticks can be simulated directly while a million million cannot, and every player gets their own a, c, m and start.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

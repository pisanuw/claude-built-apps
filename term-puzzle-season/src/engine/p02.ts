/**
 * p02, Bakery Queue (level 1): up to ten lines `name minutes`, the customers of a bakery in the order they arrived and
 * how long each one's order takes.
 * Stage 1: the total of the minutes every customer waited before their turn, served in the order given.
 * Stage 2: the same total when the shortest orders are served first (equal orders in the order of arrival).
 * The counts and the range live in src/core/limits.json (`puzzles.p02`).
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p02;

/** Short names, distinct within one queue; each is letters only, so a line is `name minutes`. */
const NAMES = [
  'Ada', 'Ben', 'Cleo', 'Dev', 'Eli', 'Femi', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kai', 'Lena', 'Milo', 'Nia', 'Omar',
  'Pia', 'Quin', 'Rosa', 'Sam', 'Tao', 'Uma', 'Vik', 'Wren', 'Xia', 'Yara', 'Zed', 'Ari', 'Bea', 'Cy', 'Dee',
];

interface Customer {
  name: string;
  minutes: number;
}

function parse(input: string): Customer[] {
  const lines = input.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const out = lines.map((line) => {
    const m = /^(\S+)\s+(\d{1,3})$/.exec(line);
    if (!m) throw new Error('Bakery Queue: each line must be a name and a number of minutes');
    return { name: m[1], minutes: Number(m[2]) };
  });
  if (out.length === 0) throw new Error('Bakery Queue: the queue is empty');
  return out;
}

/** The total of the waits when the customers are served in the order of the list. */
function totalWait(minutes: readonly number[]): number {
  let clock = 0;
  let total = 0;
  for (const m of minutes) {
    total += clock;
    clock += m;
  }
  return total;
}

function answersOf(queue: Customer[]): string[] {
  const given = totalWait(queue.map((c) => c.minutes));
  // A stable sort keeps equal orders in the order of arrival.
  const shortest = totalWait(queue.map((c, i) => ({ m: c.minutes, i })).sort((a, b) => a.m - b.m || a.i - b.i).map((x) => x.m));
  return [String(given), String(shortest)];
}

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const count = rng.int(L.minCount, L.maxCount);
  const names = [...NAMES];
  const queue: Customer[] = [];
  for (let i = 0; i < count; i++) {
    const pick = rng.int(i, names.length - 1);
    [names[i], names[pick]] = [names[pick], names[i]];
    queue.push({ name: names[i], minutes: rng.int(L.min, L.max) });
  }
  return { input: queue.map((c) => `${c.name} ${c.minutes}\n`).join(''), answers: answersOf(queue) };
}

const EXAMPLE = 'Ada 5\nBen 2\nCleo 8\nDev 1\n';

export const p02: LibraryPuzzle = {
  id: 'p02',
  title: 'Bakery Queue',
  level: 1,
  blurb: 'Read a short queue of bakery orders and add up how long everyone waits, then try a fairer order.',
  concepts: ['parsing lines', 'running totals', 'sorting'],
  stages: [
    {
      statement: [
        'A small bakery has one baker, who makes one order at a time. Your input is the queue for the morning: each line is a customer\'s name and the number of minutes their order takes, in the order the customers arrived.',
        'The baker serves the queue in that order. A customer waits from the moment the bakery opens until the baker starts their order, so the first customer waits 0 minutes and every later customer waits for all the orders before theirs.',
        'What is the total of the minutes all the customers wait before their turn?',
        'Example: for the queue Ada 5, Ben 2, Cleo 8 and Dev 1, Ada waits 0 minutes, Ben 5, Cleo 5 + 2 = 7 and Dev 5 + 2 + 8 = 15. The total is 0 + 5 + 7 + 15 = 27.',
      ].join('\n\n'),
    },
    {
      statement: [
        'The baker wonders whether the queue could wait less. Tomorrow the baker will make the shortest orders first. When two orders take the same time, the customer who arrived first goes first.',
        'Using the same queue, what is the total of the minutes all the customers wait when the shortest orders are served first?',
        'Example: for the same queue the order becomes Dev 1, Ben 2, Ada 5, Cleo 8. Dev waits 0 minutes, Ben 1, Ada 1 + 2 = 3 and Cleo 1 + 2 + 5 = 8. The total is 0 + 1 + 3 + 8 = 12.',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['27', '12'] },
  originality: {
    what: 'A queue of named orders read line by line: add up the waiting times in the given order, then again with the shortest orders first.',
    nearest: 'The textbook comparison of first-come-first-served and shortest-job-first scheduling in operating systems courses.',
    differs: 'It asks for the plain total of the waits in minutes rather than an average, frames it as a bakery queue with names to parse, fixes the tie rule to the order of arrival, and gives every player their own queue of six to ten customers.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

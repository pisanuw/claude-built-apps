/**
 * p04, Postcard Swaps (level 2): lines `pA pB`, two pen pals who swapped postcards, 40 to 80 lines, names `p1` to `p99`.
 * Stage 1: the sum of the numbers k of the people `pk` who swapped with exactly one other person.
 * Stage 2: the sum of the numbers of the people in the largest cluster of people connected through swaps (a tie goes to
 * the cluster whose smallest number is lower).
 * The counts live in src/core/limits.json (`puzzles.p04`). Every line is a different pair and nobody swaps with
 * themselves, so "exactly one other person" is a person on exactly one line.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p04;

function parse(input: string): [number, number][] {
  const lines = input.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length === 0) throw new Error('Postcard Swaps: the input has no swaps');
  return lines.map((line) => {
    const m = /^p([1-9][0-9]*)\s+p([1-9][0-9]*)$/.exec(line);
    if (!m) throw new Error('Postcard Swaps: each line must be two names like p4 p17');
    return [Number(m[1]), Number(m[2])];
  });
}

/** The partners of each person, as sets, so a pair written twice counts once. */
function partners(pairs: readonly [number, number][]): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  const add = (a: number, b: number) => {
    let s = out.get(a);
    if (!s) out.set(a, (s = new Set()));
    if (a !== b) s.add(b);
  };
  for (const [a, b] of pairs) {
    add(a, b);
    add(b, a);
  }
  return out;
}

function stage1(pairs: readonly [number, number][]): number {
  let total = 0;
  for (const [k, s] of partners(pairs)) if (s.size === 1) total += k;
  return total;
}

/** Clusters by union-find; the largest one's numbers summed, a tie to the one with the lower smallest number. */
function stage2(pairs: readonly [number, number][]): number {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    // At most 99 people: a plain walk to the root is enough.
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r) as number;
    return r;
  };
  for (const [a, b] of pairs) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  }
  const clusters = new Map<number, { size: number; sum: number; least: number }>();
  for (const k of parent.keys()) {
    const r = find(k);
    const c = clusters.get(r) ?? { size: 0, sum: 0, least: k };
    c.size += 1;
    c.sum += k;
    c.least = Math.min(c.least, k);
    clusters.set(r, c);
  }
  let best: { size: number; sum: number; least: number } | null = null;
  for (const c of clusters.values()) if (!best || c.size > best.size || (c.size === best.size && c.least < best.least)) best = c;
  return best ? best.sum : 0;
}

const answersOf = (pairs: [number, number][]): string[] => [String(stage1(pairs)), String(stage2(pairs))];

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const count = rng.int(L.minLines, L.maxLines);
  const seen = new Set<string>();
  const pairs: [number, number][] = [];
  while (pairs.length < count) {
    const a = rng.int(1, L.people);
    const b = rng.int(1, L.people);
    if (a === b) continue;
    const key = a < b ? `${a} ${b}` : `${b} ${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push([a, b]);
  }
  return { input: pairs.map(([a, b]) => `p${a} p${b}\n`).join(''), answers: answersOf(pairs) };
}

const EXAMPLE = 'p3 p7\np7 p12\np5 p9\np12 p3\np2 p5\np30 p31\n';

export const p04: LibraryPuzzle = {
  id: 'p04',
  title: 'Postcard Swaps',
  level: 2,
  blurb: 'Follow a list of postcard swaps between pen pals to find who wrote to only one friend and the biggest circle of friends.',
  concepts: ['maps', 'graphs', 'grouping'],
  stages: [
    {
      statement: [
        'A pen-pal club writes down every swap of postcards between two of its members. Members are named p1 to p99. Your input has one line per swap: the two names, separated by a space, such as p3 p7. No line is repeated and nobody swaps with themselves.',
        'Some members swapped with exactly one other member: their name appears on exactly one line. Each name pk has the number k.',
        'What is the sum of the numbers of the members who swapped with exactly one other member?',
        'Example: for the six swaps p3 p7, p7 p12, p5 p9, p12 p3, p2 p5 and p30 p31, the members p9, p2, p30 and p31 each appear on exactly one line. Everyone else appears on two. The sum is 9 + 2 + 30 + 31 = 72.',
      ].join('\n\n'),
    },
    {
      statement: [
        'Postcards get passed on. Two members are in the same circle when they swapped with each other, or when a chain of swaps links them: if p3 swapped with p7 and p7 with p12, then p3, p7 and p12 are one circle. Only members who appear in the input belong to a circle.',
        'Find the circle with the most members. If two or more circles have that many members, take the one whose smallest number is lowest. What is the sum of the numbers of its members?',
        'Example: in the same six swaps the circles are p3, p7 and p12 (three members), p2, p5 and p9 (three members), and p30 and p31 (two). The first two tie with three members each; the smallest number of p2, p5 and p9 is 2, lower than 3, so that circle wins. The sum is 2 + 5 + 9 = 16.',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['72', '16'] },
  originality: {
    what: 'A list of pairs read as the edges of a graph: count the people with exactly one neighbour, then find the largest connected group with a fixed tie rule.',
    nearest: 'Degree counting and "how many friend circles" or "number of connected components" exercises on undirected graphs.',
    differs: 'The answer is a sum of the people\'s numbers rather than a count, so a cluster must be found exactly and not only sized; ties between the largest clusters are settled by their smallest member; names must be parsed from text; and every player gets their own list of 40 to 80 swaps.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};

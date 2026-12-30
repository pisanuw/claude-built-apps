/**
 * The levels the app ships (no level is in the database: a new or tuned level needs no migration). The page and the
 * function read the same list, so a key and a score are the same numbers on both sides.
 */
import { levelKey } from '../core/key';
import { monoLevel } from '../core/mono';
import { greedy, optimum, score, type Optimum, type Scoring } from '../core/model';
import type { LevelSource } from './types';
import { WORLD1 } from './world1';
import { badnessLevelOf, WORLD2_DATA } from './world2';
import { hyphenPositions, penaltyLevelOf, WORLD3_DATA } from './world3';
import { TERM_ORDER } from '../core/penalties';

export type { LevelSource } from './types';

export interface Level {
  readonly id: string;
  readonly world: number;
  /** 1-based number within the world. */
  readonly number: number;
  readonly title: string;
  readonly text: string;
  readonly edition: number;
  readonly source: LevelSource;
  readonly scoring: Scoring;
  readonly key: string;
}

export interface World {
  readonly number: number;
  readonly name: string;
  readonly blurb: string;
  readonly levels: readonly Level[];
  readonly built: boolean;
}

const WORLD1_LEVELS: readonly Level[] = WORLD1.map((d, i) => {
  const words = d.text.split(/\s+/);
  const scoring = monoLevel(words, d.width);
  return {
    id: d.id,
    world: 1,
    number: i + 1,
    title: d.title,
    text: d.text,
    edition: d.edition,
    source: d.source,
    scoring,
    key: levelKey(d.id, { model: 'mono', width: d.width, words }, d.edition),
  };
});

const WORLD2_LEVELS: readonly Level[] = WORLD2_DATA.levels.map((d, i) => {
  const scoring = badnessLevelOf(d);
  const { glue } = scoring;
  return {
    id: d.id,
    world: 2,
    number: i + 1,
    title: d.title,
    text: d.text,
    edition: d.edition,
    source: d.source,
    scoring,
    key: levelKey(d.id, { model: 'badness', width: d.width, words: scoring.words, numbers: [scoring.widths, [glue.width, glue.stretch, glue.shrink], d.tolerance] }, d.edition),
  };
});

const WORLD3_LEVELS: readonly Level[] = WORLD3_DATA.levels.map((d, i) => {
  const scoring = penaltyLevelOf(d);
  const { glue } = scoring;
  return {
    id: d.id,
    world: 3,
    number: i + 1,
    title: d.title,
    text: d.text,
    edition: d.edition,
    source: d.source,
    scoring,
    // The parts and widths, where the hyphenation points are, the hyphen, the glue, the tolerance and the five terms.
    key: levelKey(
      d.id,
      {
        model: 'penalties',
        width: d.width,
        words: scoring.words,
        numbers: [scoring.widths, hyphenPositions(scoring), scoring.hyphenWidth, [glue.width, glue.stretch, glue.shrink], d.tolerance, TERM_ORDER.map((t) => scoring.terms[t])],
      },
      d.edition,
    ),
  };
});

export const LEVELS: readonly Level[] = [...WORLD1_LEVELS, ...WORLD2_LEVELS, ...WORLD3_LEVELS];

export const WORLDS: readonly World[] = [
  { number: 1, name: 'Monospace', blurb: 'Every letter is as wide as every other. A line costs the square of its empty space.', levels: WORLD1_LEVELS, built: true },
  { number: 2, name: 'Stretch and shrink', blurb: 'A real typeface, whose spaces stretch and shrink, scored by badness.', levels: WORLD2_LEVELS, built: true },
  { number: 3, name: 'Hyphens and penalties', blurb: 'Break inside words, at a price, and pay for uneven neighbours.', levels: WORLD3_LEVELS, built: true },
  // World 4 is the rule's screen, `#/rules`, and its ten paragraphs (src/levels/world4.ts), loaded only there.
  { number: 4, name: 'Write the rule', blurb: 'Write the small program that sets ten paragraphs on its own.', levels: [], built: true },
];

const BY_ID = new Map(LEVELS.map((l) => [l.id, l]));

export const levelById = (id: string): Level | undefined => BY_ID.get(id);

/** The level after this one in its world, or null on the world's last level. */
export function nextLevel(level: Level): Level | null {
  const world = WORLDS.find((w) => w.number === level.world);
  const list = world ? world.levels : [];
  const i = list.findIndex((l) => l.id === level.id);
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
}

export interface Solution {
  readonly optimum: Optimum;
  readonly greedyAnswer: readonly number[];
  readonly greedyTotal: number;
}

const SOLUTIONS = new Map<string, Solution>();

/**
 * The optimum and the greedy setting of a level, computed when first asked (the reveal) and kept. Nothing calls it
 * before "Set it", so neither is on the page before then (AC-13).
 */
export function solutionOf(level: Level): Solution {
  let s = SOLUTIONS.get(level.id);
  if (!s) {
    const best = optimum(level.scoring);
    const g = greedy(level.scoring);
    const gs = g ? score(level.scoring, g) : null;
    if (!best || !g || !gs || !gs.ok) throw new Error(`level ${level.id} has no allowed setting`);
    s = { optimum: best, greedyAnswer: g, greedyTotal: gs.total };
    SOLUTIONS.set(level.id, s);
  }
  return s;
}

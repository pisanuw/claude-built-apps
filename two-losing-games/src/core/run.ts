/**
 * A run (SPEC section 3): 1,000 seeded players, each playing 1,000 turns of a pattern from 100 chips, averaged turn
 * by turn. The players draw from one seeded stream in turn (player 1's 1,000 tosses, then player 2's, ...), so a
 * pattern and a seed always give the same numbers.
 */
import { patternStrategy, SEEING_PLAYER, type Strategy } from './drift';
import { seeded } from './random';
import { PLAYERS, START_CHIPS, TURNS, winProbability, type RandomSource } from './rules';

/** How many single players a run keeps whole, for AC-18's thin lines: the first five of the run. */
export const SINGLES = 5;
/** The name a run of the player who sees the dial carries in place of a pattern. */
export const SEEING = 'seeing';

export interface RunOptions {
  players?: number;
  turns?: number;
  /** Replaces the seeded generator (tests). */
  random?: RandomSource;
}

export interface Run {
  pattern: string;
  seed: number;
  players: number;
  turns: number;
  /** The players' average chips after each turn, from turn 0 (100) to the last. */
  average: number[];
  /** The chips of the run's first five players after each turn (AC-18), from the same draws as the average. */
  singles: number[][];
}

export function simulate(pattern: string, seed: number, options: RunOptions = {}): Run {
  if (!/^[AB]{1,20}$/.test(pattern)) throw new Error(`not a pattern: ${pattern}`);
  return simulateStrategy(patternStrategy(pattern), pattern, seed, options);
}

/** A run of the player who sees the dial (AC-14): A on a multiple of 3, B otherwise. */
export function simulateSeeing(seed: number, options: RunOptions = {}): Run {
  return simulateStrategy(SEEING_PLAYER, SEEING, seed, options);
}

/**
 * A run of any strategy. The odds of each place and remainder are read from the rules once, into a table, so the loop
 * cannot disagree with `winProbability` (AC-4).
 */
export function simulateStrategy(strategy: Strategy, name: string, seed: number, options: RunOptions = {}): Run {
  const players = options.players ?? PLAYERS;
  const turns = options.turns ?? TURNS;
  const random = options.random ?? seeded(seed);
  const len = strategy.period;
  const odds = Array.from({ length: len }, (_, place) => ([0, 1, 2] as const).map((r) => winProbability(strategy.choose(place, r), r)));
  const sums = new Float64Array(turns + 1);
  const singles: number[][] = [];
  const r0 = START_CHIPS % 3;
  for (let p = 0; p < players; p++) {
    let chips = START_CHIPS;
    let r = r0;
    let place = 0;
    const keep = p < SINGLES ? [chips] : null;
    sums[0] += chips;
    for (let t = 1; t <= turns; t++) {
      if (random() < odds[place][r]) {
        chips++;
        r = r === 2 ? 0 : r + 1;
      } else {
        chips--;
        r = r === 0 ? 2 : r - 1;
      }
      sums[t] += chips;
      if (keep) keep.push(chips);
      place = place + 1 === len ? 0 : place + 1;
    }
    if (keep) singles.push(keep);
  }
  const average = Array.from(sums, (s) => s / players);
  return { pattern: name, seed, players, turns, average, singles };
}

/** The run's average after its last turn. */
export function finalAverage(run: Run): number {
  return run.average[run.average.length - 1];
}

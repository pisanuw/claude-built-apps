/**
 * A run (SPEC section 3): 1,000 seeded players, each playing 1,000 turns of a pattern from 100 chips, averaged turn
 * by turn. The players draw from one seeded stream in turn (player 1's 1,000 tosses, then player 2's, ...), so a
 * pattern and a seed always give the same numbers.
 */
import { seeded } from './random';
import { PLAYERS, START_CHIPS, TURNS, winProbability, type Game, type RandomSource } from './rules';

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
}

/** The win probability of each game at each remainder, read from the rules once. */
function oddsTable(): Record<Game, [number, number, number]> {
  const row = (g: Game): [number, number, number] => [winProbability(g, 0), winProbability(g, 1), winProbability(g, 2)];
  return { A: row('A'), B: row('B') };
}

export function simulate(pattern: string, seed: number, options: RunOptions = {}): Run {
  if (!/^[AB]{1,20}$/.test(pattern)) throw new Error(`not a pattern: ${pattern}`);
  const players = options.players ?? PLAYERS;
  const turns = options.turns ?? TURNS;
  const random = options.random ?? seeded(seed);
  const odds = oddsTable();
  const games = [...pattern].map((g) => odds[g as Game]);
  const len = games.length;
  const sums = new Float64Array(turns + 1);
  const r0 = START_CHIPS % 3;
  for (let p = 0; p < players; p++) {
    let chips = START_CHIPS;
    let r = r0;
    let place = 0;
    sums[0] += chips;
    for (let t = 1; t <= turns; t++) {
      if (random() < games[place][r]) {
        chips++;
        r = r === 2 ? 0 : r + 1;
      } else {
        chips--;
        r = r === 0 ? 2 : r - 1;
      }
      sums[t] += chips;
      place = place + 1 === len ? 0 : place + 1;
    }
  }
  const average = Array.from(sums, (s) => s / players);
  return { pattern, seed, players, turns, average };
}

/** The run's average after its last turn. */
export function finalAverage(run: Run): number {
  return run.average[run.average.length - 1];
}

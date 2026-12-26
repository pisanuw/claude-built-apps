/**
 * The game's fixed rules (SPEC section 3). Every other module takes its odds from here, so the exact drift, the
 * seeded runs and the words on screen cannot disagree.
 */

export type Game = 'A' | 'B';

/** Game A's one coin. */
export const P_A = 0.495;
/** Game B's bad coin, used when the chips are a multiple of 3. */
export const P_B_BAD = 0.095;
/** Game B's good coin, used otherwise. */
export const P_B_GOOD = 0.745;

export const START_CHIPS = 100;
export const PLAYERS = 1000;
export const TURNS = 1000;
export const DEFAULT_SEED = 1;
export const MAX_PATTERN = 20;

/** The mathematical remainder of `n` divided by 3: -1 gives 2, -3 gives 0 (section 3: there is no floor). */
export function mod3(n: number): 0 | 1 | 2 {
  return (((n % 3) + 3) % 3) as 0 | 1 | 2;
}

/** The probability that `game` wins a toss when the player holds `chips`. */
export function winProbability(game: Game, chips: number): number {
  if (game === 'A') return P_A;
  return mod3(chips) === 0 ? P_B_BAD : P_B_GOOD;
}

/** Which coin a toss uses: A's coin, or B's bad or good coin. */
export type Coin = 'A' | 'B-bad' | 'B-good';

export function coinFor(game: Game, chips: number): Coin {
  if (game === 'A') return 'A';
  return mod3(chips) === 0 ? 'B-bad' : 'B-good';
}

/** A source of numbers in [0, 1): a seeded generator in a run, a fake in a test. */
export type RandomSource = () => number;

export interface Toss {
  game: Game;
  coin: Coin;
  probability: number;
  win: boolean;
  /** The chip count after the toss. */
  chips: number;
}

/** One toss: a win adds a chip and a loss takes one; the count may go below 0 and play goes on. */
export function toss(game: Game, chips: number, random: RandomSource): Toss {
  const probability = winProbability(game, chips);
  const win = random() < probability;
  return { game, coin: coinFor(game, chips), probability, win, chips: chips + (win ? 1 : -1) };
}

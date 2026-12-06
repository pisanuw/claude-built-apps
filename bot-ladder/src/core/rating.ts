/**
 * Ratings (AC-49) and the win rate's interval (AC-58). Pure functions: the hub computes a round's ratings with
 * `rateRound` and stores what it gives through `finish_round_with_key`; the database computes nothing. The page
 * shows `wilson` beside each win rate (M5).
 */

/** Every entry starts at this rating, anchors included. */
export const ELO_START = 1000;
/** How far one game moves a rating. */
export const ELO_K = 24;

/** The expected score of a player rated `ra` against one rated `rb`. */
export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + 10 ** ((rb - ra) / 400));
}

/**
 * One game: `score` is A's (1 a win, 0.5 a draw, 0 a loss). Returns both new ratings; what A gains B loses, so the
 * sum of the two is unchanged.
 */
export function elo(ra: number, rb: number, score: 0 | 0.5 | 1, k: number = ELO_K): [number, number] {
  const delta = k * (score - expectedScore(ra, rb));
  return [ra + delta, rb - delta];
}

export interface RatedGame {
  a: string;
  b: string;
  /** A's score. */
  score: 0 | 0.5 | 1;
}

/**
 * A round's games, one after the other in the order given (the round plan's order, so the same round gives the same
 * ratings), each moving the two ratings by `elo`. Entries not in `ratings` are refused; the input is not changed.
 */
export function rateRound(ratings: ReadonlyMap<string, number>, games: readonly RatedGame[], k: number = ELO_K): Map<string, number> {
  const out = new Map(ratings);
  for (const g of games) {
    const ra = out.get(g.a);
    const rb = out.get(g.b);
    if (ra === undefined || rb === undefined) throw new Error(`a game of an entry that is not rated: ${g.a} against ${g.b}`);
    if (g.a === g.b) throw new Error(`an entry cannot play itself: ${g.a}`);
    const [na, nb] = elo(ra, rb, g.score, k);
    out.set(g.a, na);
    out.set(g.b, nb);
  }
  return out;
}

/** A rating as the database keeps it, numeric(9, 3): rounded to three decimals. */
export function storedRating(r: number): number {
  return Math.round(r * 1000) / 1000;
}

/**
 * The 95% Wilson score interval of a win rate, `wins` of `games` (AC-58), as fractions from 0 to 1; null for no
 * games. Draws count as games that are not wins.
 */
export function wilson(wins: number, games: number, z = 1.959963984540054): { low: number; high: number } | null {
  if (!Number.isInteger(wins) || !Number.isInteger(games) || wins < 0 || games < 0 || wins > games) throw new Error(`wilson: ${wins} of ${games}`);
  if (games === 0) return null;
  const p = wins / games;
  const z2 = z * z;
  const denom = 1 + z2 / games;
  const centre = (p + z2 / (2 * games)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games * games))) / denom;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

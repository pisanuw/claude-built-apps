/**
 * The score of a tiling (AC-45; SPEC section 4, "Improve"): a tuple of
 * integers compared in order, lower is better, and an earlier part outweighs
 * every later one whatever its size:
 *
 *   (floating bricks, hung bricks, pieces - 1, weak joins,
 *    wCount x bricks + wSeam x stacked seams)
 *
 * So no search can trade a worse verdict for fewer bricks. The first four
 * parts are `checkModel`'s numbers (AC-35) and the last is made from
 * `metrics` (AC-7). Integers only (AC-4).
 */
import { LIMITS, type Limits } from './limits';
import type { Model } from './model';
import { checkModel } from './stability';
import type { Brick } from './tiling';

/** [floating, hung, pieces - 1, weak, wCount x bricks + wSeam x stacked seams]. */
export type Score = readonly [number, number, number, number, number];

/** The parts' names, in order, for words and tests. */
export const SCORE_PARTS = ['floating', 'hung', 'pieces', 'weak', 'size'] as const;

export function score(model: Model, bricks: readonly Brick[], limits: Pick<Limits, 'wCount' | 'wSeam' | 'weakMinArea'> = LIMITS): Score {
  const c = checkModel(model, bricks, limits);
  // A tiling with no brick has no piece; "pieces - 1" is never below 0.
  const pieces = c.pieces > 0 ? c.pieces - 1 : 0;
  return [c.floating.length, c.hung.length, pieces, c.weak.length, limits.wCount * bricks.length + limits.wSeam * c.alignedSeams];
}

/** Negative when `a` is better than `b`, positive when worse, 0 when equal: the first part that differs decides. */
export function compareScore(a: Score, b: Score): number {
  for (let i = 0; i < 5; i += 1) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

/** True when none of the first four parts of `a` is larger than in `b` (AC-47: the search never makes one of them worse). */
export function noPartWorse(a: Score, b: Score): boolean {
  return a[0] <= b[0] && a[1] <= b[1] && a[2] <= b[2] && a[3] <= b[3];
}

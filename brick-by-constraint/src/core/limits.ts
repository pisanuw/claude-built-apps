/**
 * The tunable numbers (SPEC section 3: "Tunable numbers live in
 * `src/core/limits.json` and the check reads them from there"). Milestone 1
 * has the two that bound a model; later milestones add theirs.
 */
import raw from './limits.json';

export interface Limits {
  /** The most cells along any side: width, depth and the number of layers. */
  readonly maxSide: number;
  /** The most filled cells in one model. */
  readonly maxCells: number;
}

export const LIMITS: Limits = raw;

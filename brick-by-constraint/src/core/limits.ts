/**
 * The tunable numbers (SPEC section 3: "Tunable numbers live in
 * `src/core/limits.json` and the check reads them from there"). Milestone 1
 * has the two that bound a model; milestone 2 adds the files' (AC-24, AC-25,
 * AC-31), the picture's levels, the draft's size (AC-29) and the undo depth
 * (AC-28); milestone 3 the build steps' size (AC-38) and the weak join's
 * smallest brick (SPEC section 4, "Status of a brick").
 */
import raw from './limits.json';

export interface Limits {
  /** The most cells along any side: width, depth and the number of layers. */
  readonly maxSide: number;
  /** The most filled cells in one model. */
  readonly maxCells: number;
  /** The largest file the page reads, in bytes (2 MB). */
  readonly maxFileBytes: number;
  /** The most pixels a picture may have on a side before it is decoded. */
  readonly maxPictureSide: number;
  /** A `.vox` model larger than this on a side is not scaled down but refused. */
  readonly maxVoxSide: number;
  /** A `.vox` model with more voxels than this is not scaled down but refused. */
  readonly maxVoxVoxels: number;
  /** The most height levels a picture may have (AC-25: 1 to 32). */
  readonly maxLevels: number;
  /** The picture's height levels at first (AC-26: 8). */
  readonly defaultLevels: number;
  /** The largest draft kept in the browser, in characters (AC-29). */
  readonly maxDraftChars: number;
  /** How many changes Undo can go back (AC-28). */
  readonly maxHistory: number;
  /** The most bricks in one build step (AC-38: 12). */
  readonly stepSize: number;
  /** The smallest brick area that can be a weak join (section 4: 4). */
  readonly weakMinArea: number;
}

export const LIMITS: Limits = raw;

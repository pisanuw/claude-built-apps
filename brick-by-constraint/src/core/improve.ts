/**
 * "Improve the layout" (AC-47, AC-48, AC-51; SPEC section 4, "Improve"): a
 * seeded search over the three moves (`layout.ts`), integers only.
 *
 * - The generator is a 32-bit integer generator seeded by the seed.
 * - A move that makes any of the first four parts of the score worse
 *   (floating, hung, pieces, weak) is never taken; one that makes one of them
 *   better is taken; one that keeps them is taken when the last part grows by
 *   at most a threshold that falls in a straight line from `threshold` to 0
 *   over the moves, in integers (threshold accepting; no `Math.exp`).
 * - The best layout seen, by the whole score, is the result, so it never
 *   scores worse than the start; and since the first four parts never grow
 *   from one taken move to the next, no part of them is ever above the
 *   start's.
 * - The number of moves is fixed by the effort and the brick count, not by
 *   the clock (AC-51), so the same model, tiling, seed and effort give the
 *   same bricks on every machine and in every engine.
 *
 * `Search` runs a few moves at a time, so the Web Worker can report progress
 * and hear "Cancel" between them; `improve` runs it to the end.
 */
import { Layout, Random, type Gate } from './layout';
import { LIMITS, type Limits } from './limits';
import type { Model } from './model';
import { compareScore, type Score } from './score';
import type { Brick } from './tiling';

export type Effort = 'quick' | 'normal' | 'thorough';
export const EFFORTS: readonly Effort[] = ['quick', 'normal', 'thorough'];

/** The search's version, kept with a saved layout's settings (AC-54): a change to the moves or the rule makes it 2. */
export const ENGINE_VERSION = 1;

type SearchLimits = Pick<Limits, 'movesPerBrick' | 'minMoves' | 'maxMoves' | 'threshold' | 'wCount' | 'wSeam' | 'weakMinArea'>;

/** The moves a search makes (AC-51): 20, 100 or 400 a brick, at least 1,000 and at most 400,000. */
export function movesFor(effort: Effort, bricks: number, limits: Pick<Limits, 'movesPerBrick' | 'minMoves' | 'maxMoves'> = LIMITS): number {
  const n = limits.movesPerBrick[effort] * bricks;
  return n < limits.minMoves ? limits.minMoves : n > limits.maxMoves ? limits.maxMoves : n;
}

/** a / b rounded down, for whole numbers a >= 0 and b > 0, without floating-point division. */
function divDown(a: number, b: number): number {
  return (a - (a % b)) / b;
}

/** The threshold before move `done` of `total`: `start` at the first move, falling in a straight line to 0, in integers (AC-47). */
export function thresholdAt(start: number, done: number, total: number): number {
  return divDown(start * (total - done), total);
}

export interface ImproveResult {
  readonly bricks: Brick[];
  readonly start: Score;
  readonly best: Score;
  /** Moves made, and moves planned. */
  readonly moves: number;
  readonly total: number;
  /** How many moves were taken. */
  readonly accepted: number;
  /** True when it stopped before the planned moves ("Cancel"). */
  readonly stopped: boolean;
}

export class Search {
  readonly total: number;
  readonly start: Score;
  private readonly layout: Layout;
  private readonly rand: Random;
  private readonly t0: number;
  private done = 0;
  private accepted = 0;
  private bestScore: Score;
  /** The best layout's bricks, or null while the current layout is the best. */
  private bestBricks: Brick[] | null = null;

  constructor(model: Model, bricks: readonly Brick[], seed: number, effort: Effort, limits: SearchLimits = LIMITS) {
    this.layout = new Layout(model, bricks, limits);
    this.rand = new Random(seed);
    this.total = movesFor(effort, this.layout.size(), limits);
    this.t0 = limits.threshold;
    this.start = this.layout.score();
    this.bestScore = this.start;
  }

  /** Moves made so far. */
  moves(): number {
    return this.done;
  }

  finished(): boolean {
    return this.done >= this.total;
  }

  /** Makes up to n more moves; true when all the planned moves are made. */
  step(n: number): boolean {
    const end = Math.min(this.total, this.done + n);
    while (this.done < end) {
      const threshold = thresholdAt(this.t0, this.done, this.total);
      const gate: Gate = {
        threshold,
        beforeAccept: (next) => {
          // Leaving the best layout for one that is not better: keep the best first.
          if (this.bestBricks === null && compareScore(next, this.bestScore) >= 0) this.bestBricks = this.layout.bricks();
        },
      };
      const { result } = this.layout.move(this.rand, gate);
      if (result === 'accepted') {
        this.accepted += 1;
        const s = this.layout.score();
        if (compareScore(s, this.bestScore) < 0) {
          this.bestScore = s;
          this.bestBricks = null;
        }
      }
      this.done += 1;
    }
    return this.finished();
  }

  /** The best layout found so far and its score. */
  result(): ImproveResult {
    return {
      bricks: this.bestBricks ?? this.layout.bricks(),
      start: this.start,
      best: this.bestScore,
      moves: this.done,
      total: this.total,
      accepted: this.accepted,
      stopped: !this.finished(),
    };
  }
}

/** The whole search: the best layout found from `bricks` with this seed and effort. */
export function improve(model: Model, bricks: readonly Brick[], seed: number, effort: Effort, limits: SearchLimits = LIMITS): ImproveResult {
  const s = new Search(model, bricks, seed, effort, limits);
  s.step(s.total);
  return s.result();
}

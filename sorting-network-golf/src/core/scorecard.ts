// AC-25: the scorecard, from each hole's best network. M4's card link reads the same totals.
import { HOLES } from './course';
import type { Network } from './network';

export interface ScoreRow {
  readonly hole: number;
  readonly wires: number;
  readonly par: number;
  /** Your best: the fewest strokes with which you have sorted the hole, or null. */
  readonly best: number | null;
  /** Strokes over par of that best, or null. */
  readonly over: number | null;
}

export interface Scorecard {
  readonly rows: readonly ScoreRow[];
  /** How many holes have a best. */
  readonly solved: number;
  /** The sum of strokes over par of those holes. */
  readonly over: number;
}

export function scorecard(bestOf: (hole: number) => Network | null): Scorecard {
  const rows = HOLES.map((h) => {
    const best = bestOf(h.number)?.length ?? null;
    return { hole: h.number, wires: h.wires, par: h.par, best, over: best === null ? null : best - h.par };
  });
  const solved = rows.filter((r) => r.best !== null);
  return { rows, solved: solved.length, over: solved.reduce((sum, r) => sum + (r.over as number), 0) };
}

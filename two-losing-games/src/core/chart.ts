/**
 * The chart's arithmetic (AC-10), kept apart from the drawing so it can be tested without a page: which lines are
 * drawn, the vertical range, the ticks and the table's turns.
 */
import { START_CHIPS } from './rules';

/** The four kinds of pattern line, each with its own colour, dash and label. */
export type LineRole = 'A' | 'B' | 'current' | 'previous' | 'seeing';

export interface LineSource {
  pattern: string;
  average: number[];
}

export interface ChartLine extends LineSource {
  role: LineRole;
}

export interface ChartRuns {
  A?: LineSource;
  B?: LineSource;
  current?: LineSource;
  previous?: LineSource;
  /** The player who sees the dial (AC-14), while it is switched on. */
  seeing?: LineSource;
}

/**
 * The lines to draw: game A's run and game B's run when they have been run, the current pattern and the pattern run
 * before it, each pattern once (so at most four), and last the player who sees the dial while it is on. A current or
 * previous pattern that is A or B is drawn as that game's line.
 */
export function chartLines(runs: ChartRuns): ChartLine[] {
  const lines: ChartLine[] = [];
  if (runs.A) lines.push({ ...runs.A, role: 'A' });
  if (runs.B) lines.push({ ...runs.B, role: 'B' });
  const taken = (p: string) => lines.some((l) => l.pattern === p);
  if (runs.previous && !taken(runs.previous.pattern) && runs.previous.pattern !== runs.current?.pattern) lines.push({ ...runs.previous, role: 'previous' });
  if (runs.current && !taken(runs.current.pattern)) lines.push({ ...runs.current, role: 'current' });
  if (runs.seeing) lines.push({ ...runs.seeing, role: 'seeing' });
  return lines;
}

/** From 10 below the lowest drawn point (or 100) to 10 above the highest (or 100). */
export function verticalRange(series: number[][]): { low: number; high: number } {
  let low = START_CHIPS;
  let high = START_CHIPS;
  for (const s of series)
    for (const v of s) {
      if (v < low) low = v;
      if (v > high) high = v;
    }
  return { low: low - 10, high: high + 10 };
}

/** Round tick values inside [low, high], fewer than seven of them (100 is one whenever the step is 100 or less). */
export function ticks(low: number, high: number): number[] {
  const span = high - low;
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  const step = steps.find((s) => span / s < 6) ?? 1000;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) out.push(v);
  return out;
}

/** The turns the table gives (AC-10). */
export const TABLE_TURNS = [0, 250, 500, 750, 1000] as const;

/** The value of a line at a turn, to one decimal, as the table writes it. */
export function tableValue(average: number[], turn: number): string {
  return average[turn].toFixed(1);
}

/**
 * Progress kept in the browser (AC-22): for each solved case, the fewest lines crossed out and, for those lines, the
 * fewest tries, as `record_solve` keeps them on the server (section 5, D-14). Pure functions: reading and writing the
 * browser's storage is `src/ui/progress-store.ts`.
 *
 * The key `nobody-said-that.progress` holds `{"solves": {"01": {"lines": 1, "tries": 3}}}`. Milestone 5 adds the
 * owner's user id beside `solves` (AC-32); a record is kept only when it could be sent to `record_solve` as it is.
 */
import type { Case } from './cases';

export const PROGRESS_KEY = 'nobody-said-that.progress';

/** One solved case: how many lines were crossed out and how many tries it took (at most 999, `triesKept`). */
export interface Solve {
  lines: number;
  tries: number;
}

/** Solved cases by id. */
export type Progress = Readonly<Record<string, Solve>>;

const isWhole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** A record `record_solve` would accept: two digits, lines 1 to 16, tries 1 to 999 (section 5's checks). */
export function validSolve(id: string, value: unknown): value is Solve {
  if (!/^[0-9]{2}$/.test(id) || typeof value !== 'object' || value === null) return false;
  const { lines, tries } = value as Record<string, unknown>;
  return isWhole(lines, 1, 16) && isWhole(tries, 1, 999);
}

/**
 * Reads the stored text. Anything that is not the shape above, and each record that is not valid or names a case that
 * does not exist, is left out, so a damaged key never stops the game.
 */
export function parseProgress(raw: string | null, ids: ReadonlySet<string>): Progress {
  if (raw === null) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  const solves = typeof data === 'object' && data !== null ? (data as Record<string, unknown>).solves : undefined;
  if (typeof solves !== 'object' || solves === null || Array.isArray(solves)) return {};
  const out: Record<string, Solve> = {};
  for (const [id, value] of Object.entries(solves)) {
    if (ids.has(id) && validSolve(id, value)) out[id] = { lines: value.lines, tries: value.tries };
  }
  return out;
}

/** The stored text for some progress, records in id order. */
export function serialiseProgress(progress: Progress): string {
  const solves: Record<string, Solve> = {};
  for (const id of Object.keys(progress).sort()) solves[id] = { lines: progress[id].lines, tries: progress[id].tries };
  return JSON.stringify({ solves });
}

/** True when `a` is a better record than `b`: fewer lines, or as many lines and fewer tries (as `record_solve`). */
export function better(a: Solve, b: Solve | undefined): boolean {
  return b === undefined || a.lines < b.lines || (a.lines === b.lines && a.tries < b.tries);
}

/** The progress with one more solve: kept only when it is better than the record already there. */
export function withSolve(progress: Progress, id: string, solve: Solve): Progress {
  return better(solve, progress[id]) ? { ...progress, [id]: { lines: solve.lines, tries: solve.tries } } : progress;
}

/** For each case, the better of the two records. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  let out = a;
  for (const [id, solve] of Object.entries(b)) out = withSolve(out, id, solve);
  return out;
}

export type Mark = 'unsolved' | 'solved' | 'perfect';

/** A case as the list marks it: "Perfect" when its record crossed out the case's best number of lines (AC-15). */
export function markOf(progress: Progress, c: Pick<Case, 'id' | 'best'>): Mark {
  const solve = progress[c.id];
  if (!solve) return 'unsolved';
  return solve.lines === c.best ? 'perfect' : 'solved';
}

/** The first case in id order with no record, or undefined when every case is solved. */
export function firstUnsolved<C extends Pick<Case, 'id'>>(cases: readonly C[], progress: Progress): C | undefined {
  return cases.find((c) => !progress[c.id]);
}

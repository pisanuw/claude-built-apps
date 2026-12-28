/**
 * Signed-in progress (AC-49, AC-50, AC-52), pure: the account's rows in and out, and the merges. The account keeps one
 * row per level, the best answer under the key it was set on (SPEC section 5, `progress`); the device keeps the full
 * progress (src/core/progress.ts) for each person apart, and src/lib/cloud.ts moves it between the two.
 *
 * Which of two bests wins follows AC-14: each is scored again on the level as it is now; one that is still allowed
 * beats one that is not ("This level has changed"), and between two allowed ones the lower total wins. A tie keeps
 * the one already there, so a merge that changes nothing writes nothing.
 */
import { score } from './model';
import { firstOf, type Best, type LevelProgress, type Progress } from './progress';
import { levelById, type Level } from '../levels';

/** One row of `app_line_break.progress`, as the page reads and writes it (user_id and updated_at are the API's). */
export interface ProgressRow {
  readonly level_id: string;
  readonly level_key: string;
  readonly answer: readonly number[];
  readonly moves: number | null;
}

/** The database's bound on `moves` (0001, progress_moves_check). */
export const MAX_ROW_MOVES = 10_000;

const isIntArray = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => Number.isInteger(n));

/** Reads rows from the account; anything that is not a row of a level this app has is left out. */
export function rowsOf(data: unknown): ProgressRow[] {
  if (!Array.isArray(data)) return [];
  const out: ProgressRow[] = [];
  for (const r of data as Record<string, unknown>[]) {
    if (!r || typeof r.level_id !== 'string' || typeof r.level_key !== 'string' || !isIntArray(r.answer)) continue;
    if (!levelById(r.level_id) || r.level_key.split('.')[0] !== r.level_id) continue;
    const moves = Number.isInteger(r.moves) ? (r.moves as number) : null;
    out.push({ level_id: r.level_id, level_key: r.level_key, answer: r.answer, moves });
  }
  return out;
}

/** The score of a best on the level as it is now, or null when its answer is not allowed there (AC-14). */
const totalNow = (level: Level, best: Best): number | null => {
  const s = score(level.scoring, best.answer);
  return s.ok ? s.total : null;
};

/** The better of two bests for a level (AC-14's rules); a tie, or two that are both no longer allowed, keeps `kept`. */
export function betterBest(level: Level, kept: Best | undefined, other: Best | undefined): Best | undefined {
  if (!other) return kept;
  if (!kept) return other;
  const a = totalNow(level, kept);
  const b = totalNow(level, other);
  if (b === null) return kept;
  if (a === null) return other;
  return b < a ? other : kept;
}

/** A row as a best: its total is the answer's score on the level now (0 when it is no longer allowed there). */
export function bestOfRow(level: Level, row: ProgressRow): Best {
  const s = score(level.scoring, row.answer);
  return { key: row.level_key, answer: [...row.answer], total: s.ok ? s.total : 0, ...(row.moves === null ? {} : { moves: row.moves }) };
}

/** A best as the row that saves it. */
export function rowOf(levelId: string, best: Best): ProgressRow {
  const moves = best.moves === undefined ? null : Math.min(Math.max(best.moves, 0), MAX_ROW_MOVES);
  return { level_id: levelId, level_key: best.key, answer: [...best.answer], moves };
}

const sameAnswer = (a: Best | undefined, b: Best | undefined) =>
  a === b || (!!a && !!b && a.key === b.key && a.answer.length === b.answer.length && a.answer.every((x, i) => x === b.answer[i]));

/**
 * The device's progress with the account's rows taken in: each level keeps the better best (AC-49). Returns null when
 * nothing changes. Rows of levels the app no longer has are left in the account and out of the device's copy.
 */
export function withAccountRows(progress: Progress, rows: readonly ProgressRow[]): Progress | null {
  let levels: Record<string, LevelProgress> | null = null;
  for (const row of rows) {
    const level = levelById(row.level_id);
    if (!level) continue;
    const old = progress.levels[row.level_id];
    const best = betterBest(level, old?.best, bestOfRow(level, row));
    if (!best || sameAnswer(best, old?.best)) continue;
    const base: LevelProgress = old ?? { key: level.key, breaks: [], moves: 0, history: [] };
    levels ??= { ...progress.levels };
    levels[row.level_id] = { ...base, best };
  }
  return levels ? { ...progress, levels } : null;
}

/** The rows the account needs: each level whose best on the device is better than the account's, or that it lacks. */
export function rowsToWrite(progress: Progress, rows: readonly ProgressRow[]): ProgressRow[] {
  const byId = new Map(rows.map((r) => [r.level_id, r]));
  const out: ProgressRow[] = [];
  for (const [id, p] of Object.entries(progress.levels)) {
    const level = levelById(id);
    if (!level || !p.best) continue;
    const row = byId.get(id);
    if (!row) {
      out.push(rowOf(id, p.best));
      continue;
    }
    const theirs = bestOfRow(level, row);
    if (betterBest(level, theirs, p.best) !== theirs) out.push(rowOf(id, p.best));
  }
  return out.sort((a, b) => (a.level_id < b.level_id ? -1 : a.level_id > b.level_id ? 1 : 0));
}

const hasWork = (p: LevelProgress | undefined) => !!p && (p.breaks.length > 0 || p.history.length > 0 || p.moves > 0);

/**
 * The signed-out copy taken into a person's copy at sign-in (AC-49, AC-51): the better best of each level; the
 * breaks, moves and undo steps of the signed-out copy when it has any (the level the sign-in started on), else the
 * person's; the first answer of the level's current key from either (both were posted from this device); and the
 * tracked events of both.
 */
export function mergeLocal(person: Progress, signedOut: Progress): Progress {
  const levels: Record<string, LevelProgress> = { ...person.levels };
  for (const [id, mine] of Object.entries(signedOut.levels)) {
    const level = levelById(id);
    if (!level) continue;
    const theirs = person.levels[id];
    const work = hasWork(mine) || !theirs ? mine : theirs;
    const best = betterBest(level, theirs?.best, mine.best);
    const first = firstOf(level, theirs) ?? firstOf(level, mine) ?? theirs?.first ?? mine.first;
    levels[id] = {
      key: work.key,
      breaks: [...work.breaks],
      moves: work.moves,
      history: work.history.map((h) => [...h]),
      ...(best ? { best } : {}),
      ...(first ? { first } : {}),
    };
  }
  const tracked = [...person.tracked, ...signedOut.tracked.filter((t) => !person.tracked.includes(t))];
  return { v: 1, levels, tracked };
}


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
import { firstOf, savedKeyOf, type Best, type LevelProgress, type Progress } from './progress';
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

/**
 * The device's copy against the account's rows (AC-49, R3.1-1, D-81), level by level:
 * - a best the account is known to hold (its `saved` mark equals it):
 *   - no row now: it was deleted from another browser ("Delete my data"), so the best and its mark go, and nothing is
 *     written back;
 *   - another row: the account changed since (another device's better best, or a delete and a new solve there), so
 *     the row is taken;
 *   - with a setting made here since that did not beat it (`latest`): when there is no row, or the setting beats the
 *     row, the setting becomes the best and is written (R3.2-1, R3.3-2);
 * - a best not known to be there (a solve whose save failed, AC-52, or one made signed out): the better of it and the
 *   row is kept, AC-14's way; it is written when it beats the row or there is none;
 * - no best on the device: the row is taken.
 * A row taken marks its level saved. Returns the new copy (null when nothing changes) and the rows to write; once a
 * write has succeeded, `markSaved` marks those levels.
 */
export function reconcile(progress: Progress, rows: readonly ProgressRow[]): { progress: Progress | null; writes: ProgressRow[] } {
  const byId = new Map(rows.map((r) => [r.level_id, r]));
  const ids = [...new Set([...Object.keys(progress.levels), ...byId.keys()])].sort();
  let levels: Record<string, LevelProgress> | null = null;
  const writes: ProgressRow[] = [];
  const put = (id: string, entry: LevelProgress) => {
    levels ??= { ...progress.levels };
    levels[id] = entry;
  };
  for (const id of ids) {
    const level = levelById(id);
    if (!level) continue;
    const p = progress.levels[id];
    const row = byId.get(id);
    const best = p?.best;
    const take = (r: ProgressRow) => {
      const theirs = bestOfRow(level, r);
      const base = without(p ?? { key: level.key, breaks: [], moves: 0, history: [] }, 'latest');
      if (best && savedKeyOf(best) === savedKeyOf(theirs) && p?.saved === savedKeyOf(theirs) && !p.latest) return;
      put(id, { ...base, best: best && savedKeyOf(best) === savedKeyOf(theirs) ? best : theirs, saved: savedKeyOf(theirs) });
    };
    if (!best) {
      if (row) take(row);
      continue;
    }
    if (p.saved === savedKeyOf(best)) {
      if (row && p.latest && betterBest(level, bestOfRow(level, row), p.latest) === p.latest) {
        // The account changed since (a delete and a worse solve elsewhere, or D-63's window), and the setting made here
        // since is better than its row: that setting is what the account gets (R3.3-2 a, D-96).
        put(id, { ...without(without(p, 'latest'), 'saved'), best: p.latest });
        writes.push(rowOf(id, p.latest));
      } else if (row) take(row);
      else if (p.latest) {
        // Deleted elsewhere, and solved again here since (R3.2-1): the new solve is what the account gets, also when
        // it is no better than the deleted best.
        const again = p.latest;
        put(id, { ...without(without(p, 'latest'), 'saved'), best: again });
        writes.push(rowOf(id, again));
      } else put(id, without(without(p, 'best'), 'saved'));
      continue;
    }
    if (!row) {
      writes.push(rowOf(id, best));
      continue;
    }
    const theirs = bestOfRow(level, row);
    if (betterBest(level, theirs, best) === theirs) take(row);
    else writes.push(rowOf(id, best));
  }
  return { progress: levels ? { ...progress, levels } : null, writes };
}

/** Marks the levels whose rows were written, where the device's best is still the one written. Null: no change. */
export function markSaved(progress: Progress, written: readonly ProgressRow[]): Progress | null {
  let levels: Record<string, LevelProgress> | null = null;
  for (const r of written) {
    const p = progress.levels[r.level_id];
    const mark = savedKeyOf({ key: r.level_key, answer: r.answer });
    if (!p?.best || savedKeyOf(p.best) !== mark) continue;
    // A setting made after this write went out is not what was written: it stays (R3.3-2 c, D-96).
    const keepLatest = !!p.latest && savedKeyOf(p.latest) !== mark;
    if (p.saved === mark && (!p.latest || keepLatest)) continue;
    levels ??= { ...progress.levels };
    levels[r.level_id] = { ...(keepLatest ? p : without(p, 'latest')), saved: mark };
  }
  return levels ? { ...progress, levels } : null;
}

/** A level's entry without one of its optional fields. */
function without(p: LevelProgress, field: 'best' | 'saved' | 'latest'): LevelProgress {
  const copy: Partial<Record<string, unknown>> & LevelProgress = { ...p };
  delete copy[field];
  return copy;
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
      // The account's mark stays with the person's own best; a signed-out best that won is not in the account yet.
      ...(theirs?.saved ? { saved: theirs.saved } : {}),
      ...(theirs?.latest && best === theirs.best ? { latest: theirs.latest } : {}),
    };
  }
  const tracked = [...person.tracked, ...signedOut.tracked.filter((t) => !person.tracked.includes(t))];
  return { v: 1, levels, tracked };
}


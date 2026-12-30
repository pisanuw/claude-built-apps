/**
 * Progress on this device (AC-7, AC-14, AC-36): for each level, the breaks in progress, the moves, the undo history and
 * the best answer with the key it was set on; and which events were already tracked. Pure: it reads and returns plain
 * objects; src/lib/store.ts keeps them in localStorage.
 */
import { isWellFormed, markOf, score, type Mark } from './model';
import { HISTORY_LIMIT } from './editor';
import { solutionOf, type Level, type World } from '../levels';

export interface Best {
  readonly key: string;
  readonly answer: readonly number[];
  readonly total: number;
  /** The moves it took (from milestone 3, sent with the account's copy; older bests have none). */
  readonly moves?: number;
}

/**
 * The first answer set on this device for a level key (AC-15): the one posted to `/api/answers`, kept `pending`
 * until the server records it (`recorded`) or refuses it for good (`refused`, with 400, 409, `full` or `limit`).
 * Answers after the first are never posted.
 */
export interface FirstAnswer {
  readonly key: string;
  readonly answer: readonly number[];
  readonly moves: number;
  readonly state: 'pending' | 'recorded' | 'refused';
  /** Why it was refused: 'bad', 'changed', 'full' or 'limit'. */
  readonly code?: string;
}

export interface LevelProgress {
  readonly key: string;
  readonly breaks: readonly number[];
  readonly moves: number;
  readonly history: readonly (readonly number[])[];
  readonly best?: Best;
  readonly first?: FirstAnswer;
  /**
   * Signed in only (R3.1-1, D-81): the best known to be in the person's account (`savedKeyOf`), set when a row for it is
   * read or written. A best that equals it and has no row any more was deleted from another browser.
   */
  readonly saved?: string;
  /**
   * Signed in only (R3.2-1, D-89): the latest setting, when it did not replace a best the account is known to hold. If
   * that best was deleted from another browser, this setting is what the account gets (the new solve, not the deleted
   * best). Cleared when the account's row is read or written.
   */
  readonly latest?: Best;
}

export interface Progress {
  readonly v: 1;
  readonly levels: Readonly<Record<string, LevelProgress>>;
  /** Event names already sent, as "level_start:w1-01", "level_solved:w1-01", "world_done:1". */
  readonly tracked: readonly string[];
}

export const emptyProgress = (): Progress => ({ v: 1, levels: {}, tracked: [] });

/** A best as the mark `LevelProgress.saved` holds: its key and its answer. */
export const savedKeyOf = (b: Pick<Best, 'key' | 'answer'>): string => `${b.key}:${b.answer.join(',')}`;

const isIntArray = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => Number.isInteger(n));

/** A stored best, or undefined when it is not one. */
function bestOf(b: Partial<Best> | undefined): Best | undefined {
  return b && typeof b.key === 'string' && isIntArray(b.answer) && typeof b.total === 'number' && Number.isFinite(b.total)
    ? { key: b.key, answer: b.answer, total: b.total, ...(Number.isInteger(b.moves) && (b.moves as number) >= 0 ? { moves: b.moves } : {}) }
    : undefined;
}

/** Reads stored text. Anything unreadable gives a fresh start and says so (section 4, Home's error state). */
export function parseProgress(text: string | null): { progress: Progress; unreadable: boolean } {
  if (text === null) return { progress: emptyProgress(), unreadable: false };
  try {
    const raw = JSON.parse(text) as Partial<Progress>;
    if (!raw || raw.v !== 1 || typeof raw.levels !== 'object' || raw.levels === null || !Array.isArray(raw.tracked)) throw new Error('shape');
    const levels: Record<string, LevelProgress> = {};
    for (const [id, p] of Object.entries(raw.levels)) {
      if (!p || typeof p.key !== 'string' || !isIntArray(p.breaks) || !Number.isInteger(p.moves) || p.moves < 0) continue;
      const history = Array.isArray(p.history) ? p.history.filter(isIntArray).slice(-HISTORY_LIMIT) : [];
      const best = bestOf(p.best);
      const latest = bestOf(p.latest);
      const f = p.first;
      const first =
        f && typeof f.key === 'string' && isIntArray(f.answer) && Number.isInteger(f.moves) && ['pending', 'recorded', 'refused'].includes(f.state)
          ? { key: f.key, answer: f.answer, moves: f.moves, state: f.state, ...(typeof f.code === 'string' ? { code: f.code } : {}) }
          : undefined;
      const saved = typeof p.saved === 'string' ? { saved: p.saved } : {};
      levels[id] = { key: p.key, breaks: p.breaks, moves: p.moves, history, ...(best ? { best } : {}), ...(first ? { first } : {}), ...saved, ...(latest ? { latest } : {}) };
    }
    return { progress: { v: 1, levels, tracked: raw.tracked.filter((t): t is string => typeof t === 'string') }, unreadable: false };
  } catch {
    return { progress: emptyProgress(), unreadable: true };
  }
}

/**
 * The state a level opens in: its stored breaks if they still fit the level (an old key's breaks are kept only when
 * they are still well formed there), else none. Moves count from the level's first opening on this device.
 */
export function openState(level: Level, p: LevelProgress | undefined): { breaks: number[]; moves: number; history: number[][] } {
  if (!p) return { breaks: [], moves: 0, history: [] };
  const fits = (b: readonly number[]) => isWellFormed(level.scoring, b);
  const same = p.key === level.key;
  return {
    breaks: fits(p.breaks) ? [...p.breaks] : [],
    moves: p.moves,
    history: same ? p.history.filter(fits).map((h) => [...h]) : [],
  };
}

export type Standing =
  | { readonly kind: 'none' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'solved'; readonly total: number; readonly mark: Mark };

/**
 * AC-14: a level's best on the home screen. A best saved under the level's key shows its mark and score; one saved
 * under an old key is scored again on the current level if its answer is still allowed there, and otherwise the level
 * "has changed" and shows no mark.
 */
export function standingOf(level: Level, p: LevelProgress | undefined): Standing {
  if (!p?.best) return { kind: 'none' };
  const s = score(level.scoring, p.best.answer);
  if (!s.ok) return { kind: 'changed' };
  const sol = solutionOf(level);
  return { kind: 'solved', total: s.total, mark: markOf(s.total, sol.optimum.total, sol.greedyTotal) };
}

/** The first level not yet solved, in the order of the worlds, or null when every built level is solved. */
export function firstUnsolved(worlds: readonly World[], progress: Progress): Level | null {
  for (const w of worlds) for (const l of w.levels) if (standingOf(l, progress.levels[l.id]).kind !== 'solved') return l;
  return null;
}

/** The progress after a level's state changed (breaks, moves, history), under the level's current key. */
export function withLevelState(progress: Progress, level: Level, state: { breaks: readonly number[]; moves: number; history: readonly (readonly number[])[] }): Progress {
  const old = progress.levels[level.id];
  const entry: LevelProgress = {
    key: level.key,
    breaks: [...state.breaks],
    moves: state.moves,
    history: state.history.slice(-HISTORY_LIMIT).map((h) => [...h]),
    ...(old?.best ? { best: old.best } : {}),
    ...(old?.first ? { first: old.first } : {}),
    ...(old?.saved ? { saved: old.saved } : {}),
    ...(old?.latest ? { latest: old.latest } : {}),
  };
  return { ...progress, levels: { ...progress.levels, [level.id]: entry } };
}

/**
 * The progress after "Set it" with an allowed answer: the best is kept unless this one is lower, or the old one is
 * stale. `moves` is kept with a new best, for the account's copy (AC-49).
 */
export function withSetting(progress: Progress, level: Level, answer: readonly number[], total: number, moves?: number): Progress {
  const old = progress.levels[level.id];
  const standing = standingOf(level, old);
  const keep = old?.best && standing.kind === 'solved' && standing.total <= total;
  const setting: Best = { key: level.key, answer: [...answer], total, ...(moves === undefined ? {} : { moves }) };
  const best: Best = keep && old?.best ? old.best : setting;
  const base: LevelProgress = old ?? { key: level.key, breaks: [...answer], moves: 0, history: [] };
  // A setting that does not replace a best the account holds is kept beside it, as the latest (R3.2-1).
  const marked = keep && old?.best && old.saved === savedKeyOf(old.best);
  // Of two such settings the better one is kept, so a later and worse one does not replace it (R3.3-2 b, D-96); a tie,
  // keeps the earlier one, and one set on an older key gives way to the new setting.
  const prior = old?.latest;
  const latest = prior && prior.key === level.key && prior.total <= total ? prior : setting;
  const { latest: _old, ...rest } = base;
  void _old;
  return { ...progress, levels: { ...progress.levels, [level.id]: marked ? { ...rest, best, latest } : { ...rest, best } } };
}

/** Marks an event as tracked; returns null when it was already. */
export function markTracked(progress: Progress, event: string): Progress | null {
  if (progress.tracked.includes(event)) return null;
  return { ...progress, tracked: [...progress.tracked, event] };
}

/** The first answer of the level's current key on this device, if one was set (one under an old key does not count). */
export function firstOf(level: Level, p: LevelProgress | undefined): FirstAnswer | undefined {
  return p?.first?.key === level.key ? p.first : undefined;
}

/**
 * The progress with a first answer for the level's current key: a new one only when there is none yet (another tab's
 * first stays first), or the state of the one stored when `update` names the same answer.
 *
 * Only a pending first answer (from "Set it") is ever created. A state from the server (recorded, refused) changes a
 * first answer that is stored with the same answer, and nothing else: when the stored progress was removed while the
 * request was out, its answer writes nothing back (R1b.1-2, AC-15's CR-6 clause).
 */
export function withFirst(progress: Progress, level: Level, first: FirstAnswer): Progress {
  const old = progress.levels[level.id];
  const have = firstOf(level, old);
  if (!have && first.state !== 'pending') return progress;
  if (have && (have.answer.length !== first.answer.length || have.answer.some((x, i) => x !== first.answer[i]) || have.moves !== first.moves)) return progress;
  if (have && have.state !== 'pending' && first.state === 'pending') return progress;
  const base: LevelProgress = old ?? { key: level.key, breaks: [...first.answer], moves: first.moves, history: [] };
  const entry: FirstAnswer = { key: level.key, answer: [...first.answer], moves: first.moves, state: first.state, ...(first.code ? { code: first.code } : {}) };
  return { ...progress, levels: { ...progress.levels, [level.id]: { ...base, first: entry } } };
}

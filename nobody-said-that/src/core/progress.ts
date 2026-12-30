/**
 * Progress kept in the browser (AC-22): for each solved case, the fewest lines crossed out and, for those lines, the
 * fewest tries, as `record_solve` keeps them on the server (section 5, D-14). Pure functions: reading and writing the
 * browser's storage is `src/ui/progress-store.ts`.
 *
 * The key `nobody-said-that.progress` holds `{"solves": {"01": {"lines": 1, "tries": 3}}}`: the cases solved in this
 * browser while nobody was signed in. From milestone 5 it may also hold `"pending": {"user": <id>, "solves": {...}}`,
 * records that a signed-in person's merge has claimed and not yet saved (AC-32), and `"declined": {<tag>: [case ids]}`,
 * the guest records a person said No to adding (S3-2), under a tag made from the person's id that does not reveal it
 * (`declinedTag`, R5.1-5). A record is kept only when it could be sent to `record_solve` as
 * it is.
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
  return parseKey(raw, ids).solves;
}

/** A person's records that a merge has claimed and not yet saved (AC-32): sent only while that person is signed in. */
export interface Pending {
  user: string;
  solves: Progress;
}

/** Everything the key holds. */
export interface StoredKey {
  /** Solved while nobody was signed in: this browser's own progress. */
  solves: Progress;
  pending: Pending | null;
  /** For each person who said No to adding the guest records (by `declinedTag`), the ids they were asked about (S3-2). */
  declined: Readonly<Record<string, readonly string[]>>;
}

export const EMPTY_KEY: StoredKey = { solves: {}, pending: null, declined: {} };

/** A Supabase user id. */
export const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A tag of `declinedTag`: 16 hex digits. */
export const TAG = /^[0-9a-f]{16}$/;

/**
 * The tag a person's No is kept under (S3-2): 64 bits of two 32-bit hashes of the user id. It tells the page whether
 * the person signed in now said No, without leaving their id in the key for the next person (AC-34; R5.1-5, D-71).
 * Nothing can be read back from it; only someone who already holds an id can test it against the tag.
 */
export function declinedTag(userId: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < userId.length; i++) {
    const c = userId.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return hex(h2) + hex(h1);
}

function solvesOf(value: unknown, ids: ReadonlySet<string>): Progress | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const out: Record<string, Solve> = {};
  for (const [id, v] of Object.entries(value)) {
    if (ids.has(id) && validSolve(id, v)) out[id] = { lines: v.lines, tries: v.tries };
  }
  return out;
}

/** Reads the whole key; a part that is damaged is left out, and so is each invalid record (AC-32). */
export function parseKey(raw: string | null, ids: ReadonlySet<string>): StoredKey {
  if (raw === null) return EMPTY_KEY;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return EMPTY_KEY;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return EMPTY_KEY;
  const d = data as Record<string, unknown>;
  const solves = solvesOf(d.solves, ids) ?? {};
  let pending: Pending | null = null;
  const p = d.pending as Record<string, unknown> | null | undefined;
  if (typeof p === 'object' && p !== null && typeof p.user === 'string' && USER_ID.test(p.user)) {
    const mine = solvesOf(p.solves, ids);
    if (mine && Object.keys(mine).length > 0) pending = { user: p.user, solves: mine };
  }
  const declined: Record<string, string[]> = {};
  if (typeof d.declined === 'object' && d.declined !== null && !Array.isArray(d.declined)) {
    for (const [tag, list] of Object.entries(d.declined)) {
      if (TAG.test(tag) && Array.isArray(list)) declined[tag] = list.filter((id): id is string => typeof id === 'string' && ids.has(id)).sort();
    }
  }
  return { solves, pending, declined };
}

const sortedSolves = (progress: Progress) => {
  const out: Record<string, Solve> = {};
  for (const id of Object.keys(progress).sort()) out[id] = { lines: progress[id].lines, tries: progress[id].tries };
  return out;
};

/**
 * The stored text for the key, or null when there is nothing left to keep (the key is then removed: "The key is
 * cleared once every other record is saved", AC-32). A No is kept only while there are guest records it is about.
 */
export function serialiseKey(key: StoredKey): string | null {
  const hasSolves = Object.keys(key.solves).length > 0;
  const pending = key.pending && Object.keys(key.pending.solves).length > 0 ? key.pending : null;
  if (!hasSolves && !pending) return null;
  const out: Record<string, unknown> = { solves: sortedSolves(key.solves) };
  if (pending) out.pending = { user: pending.user, solves: sortedSolves(pending.solves) };
  const declined = Object.entries(key.declined).filter(([, list]) => list.length > 0);
  if (hasSolves && declined.length > 0) out.declined = Object.fromEntries(declined.map(([user, list]) => [user, [...list].sort()]));
  return JSON.stringify(out);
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

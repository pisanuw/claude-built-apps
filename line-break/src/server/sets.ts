/**
 * World 4's submissions to `/api/answers` (AC-67): the server's check of a rule's ten answers and World 4's histogram,
 * computed from break positions with the paragraphs the function was deployed with. The rule itself is never sent.
 *
 * - `POST` with a set key takes exactly `{ key, answer, steps, hash }`: the set key, the ten answers (one list of
 *   break positions a paragraph), the steps the browser counted for the run, and the player hash. The server scores
 *   each answer with the same scorer as the page and refuses the submission (400) if any is not allowed. Otherwise it
 *   asks the database to record it (`record_answer` with the steps, `moves` null) and, whether or not it was recorded,
 *   reads the set key's rows (`set_answers`: each player's 3 newest) and returns the histogram.
 * - `GET ?level=<set key>` returns the histogram alone.
 *
 * The histogram: each player's best of their listed rows (the lowest total demerits, then the fewest steps), binned
 * as AC-16 with the ten optima and the ten greedy totals summed; and, among players whose best is optimal, their
 * steps. A row that is not ten allowed answers (written straight to the database) is left out.
 */
import { score } from '../core/penalties';
import { binsOf, type Bin, type ScoreCount } from '../core/histogram';
import { LIMITS } from '../core/limits';
import { RULE_PARAGRAPHS, SET_GREEDY, SET_KEY, SET_OPTIMUM } from '../levels/world4';
import type { ClassCode } from './classes';

/** The rows `set_answers` is asked for: its own cap. */
export const SET_MAX_ROWS = LIMITS.rowsPerSetKey;

export const SET_FIELDS = ['answer', 'hash', 'key', 'steps'];

export type RecordSetResult = { readonly ok: true; readonly added: boolean } | { readonly ok: false; readonly error: string };

export interface SetAnswers {
  readonly ok: true;
  readonly omitted: number;
  readonly rows: readonly { readonly player: number; readonly answer: unknown; readonly steps: number | null }[];
}
export type SetAnswersResult = SetAnswers | { readonly ok: false; readonly error: string };

/** A player's best: a total and the steps of that run. */
export interface SetResult {
  readonly total: number;
  readonly steps: number;
}

export interface SetHistogram {
  readonly kind: 'set';
  readonly optimum: number;
  readonly greedy: number;
  readonly bins: readonly Bin[];
  /** Each player's best total with how many players have it (for the bins and "better than"). */
  readonly scores: readonly ScoreCount[];
  /**
   * Each player's best (total and steps) with how many players have it: as sent, only at the total the request names
   * (its place) and below the optimum, by `trimResults`; the optimal ones are `optimalSteps` (`withOptimal`).
   */
  readonly results: readonly (SetResult & { readonly count: number })[];
  /** The players counted. */
  readonly count: number;
  /** Among players whose best is optimal: their steps, with how many have each. */
  readonly optimalSteps: readonly { readonly steps: number; readonly count: number }[];
  /** Rows the database left out of its list (its byte bound and its cap). */
  readonly omitted: number;
  /** The rows listed: "Drawn from the newest N results." */
  readonly drawn: number;
  /** A GET with `class=<code>` (AC-70): the class's histogram, or null with `class_code: 'not_found'`. */
  readonly class?: SetHistogram | null;
  readonly class_code?: ClassCode | 'not_found';
}

export interface SetPostAnswer extends SetHistogram {
  /** A class member's submission (AC-70): whether the class recorded it (S3-2). */
  readonly class_recorded?: boolean;
  readonly recorded: boolean;
  /**
   * Why it was not recorded: the database's `busy`, `full` or `limit`, or `same` when this hash already holds these
   * very answers (with the steps first sent): the database keeps one row for an answer (R5.1-4).
   */
  readonly code?: 'busy' | 'full' | 'limit' | 'same';
  /** The total the server computed, and the steps sent. */
  readonly score: number;
  readonly steps: number;
  readonly betterThan: number;
  /** 1 + the players whose best is better (lower total, or the same total with fewer steps); null when not recorded. */
  readonly place: number | null;
}

/**
 * A paragraph's answer without a last `p.n` (AC-62: an answer may end with it or not). The page ends some of the ten
 * with `p.n` to send the same settings again as a different answer, so that fewer steps can be recorded (R5.1-4).
 */
export function withoutEnd(answer: unknown, n: number): unknown {
  return Array.isArray(answer) && answer.length > 0 && answer[answer.length - 1] === n ? answer.slice(0, -1) : answer;
}

/** The ten answers' total, or null when they are not ten allowed answers to the ten paragraphs. */
export function setTotal(answer: unknown): number | null {
  if (!Array.isArray(answer) || answer.length !== RULE_PARAGRAPHS.length) return null;
  let total = 0;
  for (let i = 0; i < RULE_PARAGRAPHS.length; i++) {
    const level = RULE_PARAGRAPHS[i].scoring;
    const s = score(level, withoutEnd(answer[i], level.words.length));
    if (!s.ok) return null;
    total += s.total;
  }
  return total;
}

const better = (a: SetResult, b: SetResult) => a.total < b.total || (a.total === b.total && a.steps < b.steps);

/** The place of a result among the players' bests: 1 + the players whose best is better. */
export function placeOf(mine: SetResult, results: readonly (SetResult & { count: number })[]): number {
  let ahead = 0;
  for (const r of results) if (better(r, mine)) ahead += r.count;
  return ahead + 1;
}

/**
 * The place of a result from the bests by total (`scores`) and the bests at its own total (`results`): 1 + the players
 * with a lower total + those with the same total and fewer steps. Exact when `results` holds every best at that total,
 * which `trimResults` keeps (R5.1-11).
 */
export function placeAmong(mine: SetResult, scores: readonly ScoreCount[], results: readonly (SetResult & { count: number })[]): number {
  let ahead = 0;
  for (const s of scores) if (s.score < mine.total) ahead += s.count;
  for (const r of results) if (r.total === mine.total && r.steps < mine.steps) ahead += r.count;
  return ahead + 1;
}

/**
 * The histogram as sent (R5.1-11, R7.1-2): `results` holds one entry for each player's different (total, steps), about
 * one a player (216 KB of the 245 KB response at the set key's cap). The page needs them only for the place of one
 * result, its own (`keep`: the total just submitted, or the device's recorded best a GET names), and for the steps
 * chart, whose optimal bests `optimalSteps` already holds. So only the bests at `keep` below the optimum are kept; the
 * page takes the optimal ones from `optimalSteps` (`withOptimal`). `scores`, `bins` and `count` still count every player.
 */
export function trimResults<T extends SetHistogram>(h: T, keep: number | null): T {
  return { ...h, results: h.results.filter((r) => r.total === keep && r.total !== h.optimum) };
}

/**
 * The bests a histogram's place and steps chart use: the optimal ones from `optimalSteps`, the others from `results`
 * (a trimmed answer has no optimal entries in `results`; a whole one, such as a class's, has them twice).
 */
export function withOptimal(h: Pick<SetHistogram, 'optimum' | 'results' | 'optimalSteps'>): (SetResult & { count: number })[] {
  return [...h.optimalSteps.map((s) => ({ total: h.optimum, steps: s.steps, count: s.count })), ...h.results.filter((r) => r.total !== h.optimum)];
}

/** The histogram of the rows `set_answers` listed. */
export function setHistogramOf(read: SetAnswers): SetHistogram {
  const totals = new Map<string, number | null>();
  const best = new Map<number, SetResult>();
  for (const row of read.rows) {
    if (!Number.isInteger(row.player) || typeof row.steps !== 'number' || !Number.isInteger(row.steps) || row.steps < 0) continue;
    // Many players send the same answers (the optimum); each distinct one is scored once.
    const text = JSON.stringify(row.answer);
    let total = totals.get(text);
    if (total === undefined) {
      total = setTotal(row.answer);
      totals.set(text, total);
    }
    if (total === null) continue;
    const mine = { total, steps: row.steps };
    const old = best.get(row.player);
    if (!old || better(mine, old)) best.set(row.player, mine);
  }
  const byTotal = new Map<number, number>();
  const byResult = new Map<string, SetResult & { count: number }>();
  const steps = new Map<number, number>();
  for (const r of best.values()) {
    byTotal.set(r.total, (byTotal.get(r.total) ?? 0) + 1);
    const k = `${r.total}:${r.steps}`;
    const g = byResult.get(k) ?? { total: r.total, steps: r.steps, count: 0 };
    g.count++;
    byResult.set(k, g);
    if (r.total === SET_OPTIMUM) steps.set(r.steps, (steps.get(r.steps) ?? 0) + 1);
  }
  const scores = [...byTotal].map(([s, count]) => ({ score: s, count })).sort((a, b) => a.score - b.score);
  return {
    kind: 'set',
    optimum: SET_OPTIMUM,
    greedy: SET_GREEDY,
    bins: binsOf(SET_OPTIMUM, SET_GREEDY, scores),
    scores,
    results: [...byResult.values()].sort((a, b) => a.total - b.total || a.steps - b.steps),
    count: best.size,
    optimalSteps: [...steps].map(([s, count]) => ({ steps: s, count })).sort((a, b) => a.steps - b.steps),
    omitted: read.omitted,
    drawn: read.rows.length,
  };
}

/** Whether a key names World 4's set (of any version): the deployed one is checked by the caller. */
export const isSetKey = (key: unknown): key is string => typeof key === 'string' && /^w4-set\.[0-9a-f]{8}$/.test(key);

export const isCurrentSetKey = (key: string): boolean => key === SET_KEY;

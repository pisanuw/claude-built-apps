/**
 * `/api/answers` (AC-19, AC-20): the server's check of a first answer and the histogram of a level, computed from
 * break positions with the levels the function was deployed with, by the same scorer as the page. The database is
 * reached only through an `AnswerStore` (src/server/store.ts calls the schema's functions through the Data API); a
 * store that cannot reach it throws `StoreUnavailable`, which is the only way to a 503.
 *
 * - `POST` takes exactly `{ key, answer, moves, hash }`: the level key, the break positions, the move count and the
 *   player hash (SHA-256 of the device id and the key, made in the browser). Any other field, a `score` among them,
 *   is refused with 400, as are an unknown level id, an answer the level's model does not allow, a move count below
 *   the answer's number of breaks or above 10,000, and a body over 4 KB. A key that is not the deployed one gets 409.
 *   Otherwise the answer is recorded if it can be, and whether it was or not the level's answers are read and the
 *   histogram returned with `recorded` (and, when false, the database's code: `busy`, `full` or `limit`) and the score
 *   the server computed.
 * - `GET ?level=<key>` returns the histogram alone.
 * - World 4's set key (AC-67) has its own body and histogram: src/server/sets.ts.
 *
 * Stored rows that are not an allowed setting (written straight to the database) count in no score bin, in `count`
 * and in "better than"; the moves chart, which browsers report, counts every stored first answer.
 */
import { score } from '../core/model';
import { betterThan, binsOf, type Bin, type ScoreCount } from '../core/histogram';
import { idOfKey, LEVEL_KEY_PATTERN } from '../core/key';
import { levelById, solutionOf, type Level } from '../levels';
import { isCurrentSetKey, isSetKey, placeOf, SET_FIELDS, SET_MAX_ROWS, setHistogramOf, setTotal, trimResults, type RecordSetResult, type SetAnswersResult, type SetHistogram, type SetPostAnswer } from './sets';
import { LIMITS } from '../core/limits';
import { CLASS_CODE, classOutcome, classPartOf, type ClassCode, type ClassPart, type RecordClassResult } from './classes';

export const MAX_BODY_BYTES = 4096;
export const MAX_MOVES = 10_000;
/** `level_answers`' own cap for a level key: null asks for all it allows. */
const MAX_ENTRIES: number | null = null;

export type RecordResult = { readonly ok: true; readonly added: boolean } | { readonly ok: false; readonly error: string };

export interface LevelAnswers {
  readonly ok: true;
  readonly total: number;
  readonly omitted: number;
  readonly answers: readonly { readonly answer: unknown; readonly count: number }[];
  readonly moves: readonly { readonly moves: number | null; readonly count: number }[];
}
export type LevelAnswersResult = LevelAnswers | { readonly ok: false; readonly error: string };

export interface AnswerStore {
  record(levelKey: string, playerHash: string, answer: readonly number[], moves: number): Promise<RecordResult>;
  levelAnswers(levelKey: string, maxEntries: number | null): Promise<LevelAnswersResult>;
  /** World 4 (AC-67): `record_answer` with the set key, the ten answers and the steps (moves null). */
  recordSet(setKey: string, playerHash: string, answers: readonly (readonly number[])[], steps: number): Promise<RecordSetResult>;
  /** World 4: `set_answers`. */
  setAnswers(setKey: string, maxRows: number | null): Promise<SetAnswersResult>;
  /** A class member's answer (AC-70): `record_class_answer` (moves for a level key, steps for the set key). */
  recordClass(code: string, memberHash: string, levelKey: string, answer: unknown, moves: number | null, steps: number | null): Promise<RecordClassResult>;
  /** `class_level_answers` for a level key: `level_answers`' fields over each member's earliest row (`not_found`: no such class). */
  classLevelAnswers(code: string, levelKey: string, maxEntries: number | null): Promise<LevelAnswersResult>;
  /** `class_level_answers` for the set key: `set_answers`' fields over each member's 3 newest rows. */
  classSetAnswers(code: string, setKey: string, maxRows: number | null): Promise<SetAnswersResult>;
}

/** The database could not be reached (or answered something that is not the contract). */
export class StoreUnavailable extends Error {
  constructor(message = 'store unavailable') {
    super(message);
    this.name = 'StoreUnavailable';
  }
}

/** The histogram part of every 200 answer. */
export interface Histogram {
  readonly optimum: number;
  readonly greedy: number;
  readonly bins: readonly Bin[];
  /** Every counted answer's score with how many have it, so the page can find its own answer's bin and rank. */
  readonly scores: readonly ScoreCount[];
  /** The number of counted answers: stored first answers that are allowed settings, among those listed. */
  readonly count: number;
  readonly moves: readonly { readonly moves: number; readonly count: number }[];
  /** Stored first answers the database left out of its list (its byte bound). */
  readonly omitted: number;
  /** The number of distinct settings listed (drawn), shown as "Drawn from the N most common settings." when omitted > 0. */
  readonly drawn: number;
}

/**
 * What a class adds to an answer (AC-70): whether the class recorded it (S3-2), the code when it did not, and the
 * class's histogram (null when the member was removed or the class is gone). A GET with `class=<code>` adds `class`,
 * and `class_code: 'not_found'` when the class is gone.
 */
export interface ClassReply<H> {
  readonly class_recorded?: boolean;
  readonly class_code?: ClassCode | 'not_found';
  readonly class?: H | null;
}

export interface PostAnswer extends Histogram, ClassReply<Histogram> {
  /** False with no code for a `class_only` request, which posts nothing for everyone. */
  readonly recorded: boolean;
  readonly code?: 'busy' | 'full' | 'limit';
  readonly score: number;
  readonly betterThan: number;
}

/** A GET's answer for a level: everyone's histogram, and the class's when asked for. */
export type LevelReply = Histogram & ClassReply<Histogram>;

export type AnswersOutcome =
  | { readonly status: 200; readonly body: LevelReply | PostAnswer | SetHistogram | SetPostAnswer }
  | { readonly status: 400 | 409 | 503; readonly body: { readonly error: string } };

const FIELDS = ['answer', 'hash', 'key', 'moves'];
const HASH = /^[0-9a-f]{64}$/;

const bad = (error: string): AnswersOutcome => ({ status: 400, body: { error } });

/** The level a key names: 400 for a key of the wrong form or an unknown id, 409 for a key that is not the deployed one. */
function levelOfKey(key: unknown): Level | AnswersOutcome {
  if (typeof key !== 'string' || !LEVEL_KEY_PATTERN.test(key)) return bad('bad_key');
  const level = levelById(idOfKey(key));
  if (!level) return bad('unknown_level');
  if (level.key !== key) return { status: 409, body: { error: 'level_changed' } };
  return level;
}

/** Reads the level's answers and scores each distinct one; rows that are not allowed settings are left out. */
async function histogramOf(store: AnswerStore, level: Level): Promise<Histogram> {
  const read = await store.levelAnswers(level.key, MAX_ENTRIES);
  if (!read.ok) throw new StoreUnavailable(`level_answers: ${read.error}`);
  return histogramFrom(read, level);
}

/** The class's histogram of a level, scored as everyone's (AC-70); null when the class is gone. */
async function classHistogramOf(store: AnswerStore, code: string, level: Level): Promise<Histogram | null> {
  const read = await store.classLevelAnswers(code, level.key, MAX_ENTRIES);
  if (!read.ok) {
    if (read.error === 'not_found') return null;
    throw new StoreUnavailable(`class_level_answers: ${read.error}`);
  }
  return histogramFrom(read, level);
}

function histogramFrom(read: LevelAnswers, level: Level): Histogram {
  const byScore = new Map<number, number>();
  let count = 0;
  for (const { answer, count: n } of read.answers) {
    const s = score(level.scoring, answer);
    if (!s.ok || !Number.isInteger(n) || n <= 0) continue;
    byScore.set(s.total, (byScore.get(s.total) ?? 0) + n);
    count += n;
  }
  const scores = [...byScore].map(([s, n]) => ({ score: s, count: n })).sort((a, b) => a.score - b.score);
  const sol = solutionOf(level);
  const moves = read.moves
    .filter((m): m is { moves: number; count: number } => Number.isInteger(m.moves) && Number.isInteger(m.count))
    .map((m) => ({ moves: m.moves, count: m.count }));
  return {
    optimum: sol.optimum.total,
    greedy: sol.greedyTotal,
    bins: binsOf(sol.optimum.total, sol.greedyTotal, scores),
    scores,
    count,
    moves,
    omitted: read.omitted,
    drawn: read.answers.length,
  };
}

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** `POST /api/answers`. */
export async function postAnswer(body: string, store: AnswerStore): Promise<AnswersOutcome> {
  if (byteLength(body) > MAX_BODY_BYTES) return bad('too_large');
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return bad('not_json');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('not_an_object');
  const all = Object.keys(raw).sort();
  if (all.includes('score')) return bad('score_not_allowed');
  const split = classPartOf(raw as Record<string, unknown>, all);
  if ('error' in split) return bad(split.error);
  const { part: cls, rest: fields } = split;
  if (isSetKey((raw as Record<string, unknown>).key)) return postSet(raw as Record<string, unknown>, fields, cls, store);
  if (fields.length !== FIELDS.length || fields.some((f, i) => f !== FIELDS[i])) return bad('fields');
  const { key, answer, moves, hash } = raw as Record<string, unknown>;
  const level = levelOfKey(key);
  if ('status' in level) return level;
  if (typeof hash !== 'string' || !HASH.test(hash)) return bad('bad_hash');
  const s = score(level.scoring, answer);
  if (!s.ok) return bad('not_allowed');
  const breaks = answer as number[];
  if (typeof moves !== 'number' || !Number.isInteger(moves) || moves < breaks.length || moves > MAX_MOVES) return bad('bad_moves');
  let recorded = false;
  let code: PostAnswer['code'];
  if (!cls?.only) {
    const rec = await store.record(level.key, hash, breaks, moves);
    if (rec.ok) recorded = true;
    else if (rec.error === 'busy' || rec.error === 'full' || rec.error === 'limit') code = rec.error;
    else if (rec.error === 'bad_input') return bad('bad_input');
    else throw new StoreUnavailable(`record_answer: ${rec.error}`);
  }
  const forClass = cls ? await recordForClass(store, cls, level.key, breaks, moves, null) : null;
  if (forClass === 'bad') return bad('bad_input');
  const h = await histogramOf(store, level);
  const out: PostAnswer = {
    ...h,
    recorded,
    ...(code ? { code } : {}),
    score: s.total,
    betterThan: betterThan(s.total, h.scores),
    ...(cls && forClass ? { ...forClass, class: forClass.class_code === 'not_member' ? null : await classHistogramOf(store, cls.code, level) } : {}),
  };
  return { status: 200, body: out };
}

/** Records a class member's answer; 'bad' for the database's `bad_input` (a 400). */
async function recordForClass(store: AnswerStore, cls: ClassPart, key: string, answer: unknown, moves: number | null, steps: number | null, set = false): Promise<{ class_recorded: boolean; class_code?: ClassCode } | 'bad'> {
  const r = classOutcome(await store.recordClass(cls.code, cls.member, key, answer, moves, steps), set);
  if (r === null) return 'bad';
  if (r === 'unknown') throw new StoreUnavailable('record_class_answer: not the contract');
  return { class_recorded: r.recorded, ...(r.code ? { class_code: r.code } : {}) };
}

/** World 4's histogram from `set_answers`. */
async function setHistogram(store: AnswerStore, key: string): Promise<SetHistogram> {
  const read = await store.setAnswers(key, SET_MAX_ROWS);
  if (!read.ok) throw new StoreUnavailable(`set_answers: ${read.error}`);
  return setHistogramOf(read);
}

/** The class's World 4 histogram; null when the class is gone. */
async function classSetHistogram(store: AnswerStore, code: string, key: string): Promise<SetHistogram | null> {
  const read = await store.classSetAnswers(code, key, SET_MAX_ROWS);
  if (!read.ok) {
    if (read.error === 'not_found') return null;
    throw new StoreUnavailable(`class_level_answers: ${read.error}`);
  }
  return setHistogramOf(read);
}

/** `POST /api/answers` with World 4's set key (AC-67): exactly `{ key, answer, steps, hash }`, never the rule. */
async function postSet(raw: Record<string, unknown>, fields: string[], cls: ClassPart | null, store: AnswerStore): Promise<AnswersOutcome> {
  if (fields.length !== SET_FIELDS.length || fields.some((f, i) => f !== SET_FIELDS[i])) return bad('fields');
  const { key, answer, steps, hash } = raw;
  if (!isCurrentSetKey(key as string)) return { status: 409, body: { error: 'level_changed' } };
  if (typeof hash !== 'string' || !HASH.test(hash)) return bad('bad_hash');
  const total = setTotal(answer);
  if (total === null) return bad('not_allowed');
  if (typeof steps !== 'number' || !Number.isInteger(steps) || steps < 0 || steps > LIMITS.maxSteps) return bad('bad_steps');
  let recorded = false;
  let code: SetPostAnswer['code'];
  if (!cls?.only) {
    const rec = await store.recordSet(key as string, hash, answer as number[][], steps);
    // The database answers `added: false` for answers this hash already holds, and keeps the steps first sent: the new
    // steps are not stored, so they are not called recorded (R5.1-4).
    if (rec.ok && rec.added) recorded = true;
    else if (rec.ok) code = 'same';
    else if (rec.error === 'busy' || rec.error === 'full' || rec.error === 'limit') code = rec.error;
    else if (rec.error === 'bad_input') return bad('bad_input');
    else throw new StoreUnavailable(`record_answer: ${rec.error}`);
  }
  // The class keeps one row for each (member, key, answer) too: the same ten settings it holds are `same` (D-154).
  const forClass = cls ? await recordForClass(store, cls, key as string, answer, null, steps, true) : null;
  if (forClass === 'bad') return bad('bad_input');
  const h = await setHistogram(store, key as string);
  const mine = { total, steps };
  const out: SetPostAnswer = {
    // Only the bests the page uses: the optimal ones and those at this total (R5.1-11).
    ...trimResults(h, total),
    recorded,
    ...(code ? { code } : {}),
    score: total,
    steps,
    betterThan: betterThan(total, h.scores),
    place: recorded ? placeOf(mine, h.results) : null,
    ...(cls && forClass ? { ...forClass, class: forClass.class_code === 'not_member' ? null : await classSetHistogram(store, cls.code, key as string) } : {}),
  };
  return { status: 200, body: out };
}

/** `GET /api/answers?level=<key>`, and with `&class=<code>` the class's histogram too (AC-70). */
export async function getAnswers(query: URLSearchParams, store: AnswerStore): Promise<AnswersOutcome> {
  const extra = [...query.keys()].filter((k) => k !== 'level' && k !== 'class' && k !== 'best');
  if (extra.length || query.getAll('level').length !== 1 || query.getAll('class').length > 1 || query.getAll('best').length > 1) return bad('fields');
  const code = query.get('class');
  if (code !== null && !CLASS_CODE.test(code)) return bad('bad_class');
  // World 4 only: the total of this device's recorded best, whose place the page shows without posting (R5.1-11).
  const bestText = query.get('best');
  if (bestText !== null && !/^[0-9]{1,15}$/.test(bestText)) return bad('bad_best');
  const asked = query.get('level');
  if (bestText !== null && !isSetKey(asked)) return bad('fields');
  if (isSetKey(asked)) {
    if (!isCurrentSetKey(asked)) return { status: 409, body: { error: 'level_changed' } };
    const h = trimResults(await setHistogram(store, asked), bestText === null ? null : Number(bestText));
    if (code === null) return { status: 200, body: h };
    const c = await classSetHistogram(store, code, asked);
    return { status: 200, body: { ...h, class: c, ...(c ? {} : { class_code: 'not_found' as const }) } };
  }
  const level = levelOfKey(query.get('level'));
  if ('status' in level) return level;
  const h = await histogramOf(store, level);
  if (code === null) return { status: 200, body: h };
  const c = await classHistogramOf(store, code, level);
  return { status: 200, body: { ...h, class: c, ...(c ? {} : { class_code: 'not_found' as const }) } };
}

/**
 * An organiser's own puzzle (SPEC US-10, AC-45 to AC-48): the CSV file of input and answer pairs, read in the page, and
 * the pool rows made from it in the page, so no plain answer ever leaves the browser (AC-46).
 *
 * The file must be UTF-8 (CR-6): a text holding U+FFFD, which a decoder leaves for bytes that are not UTF-8, is refused
 * first, at the line of the first one, and a header written with semicolons or tabs is refused next, naming the
 * separator. The page never guesses an encoding or a separator: answers are hashed as read (D-101).
 *
 * `parseUpload(text)` reads RFC 4180 with the header `input,answer1` or `input,answer1,answer2`: fields in double quotes
 * when they hold a comma, a quote (doubled) or a line break. It is one pass over the text, so its time is linear in the
 * file's size, and the size is checked before anything else (2 MB). Line breaks may be `\n` or `\r\n`; a `\r\n` inside a
 * quoted field is read as `\n` too, so a file saved on Windows hands out the same inputs (D-95). A byte order mark is
 * ignored. A row with the same input and the same answers as an earlier row is left out (counted in `repeats`), and the
 * same input with a different answer is refused with both line numbers (AC-48).
 *
 * `uploadRows` makes each pair's pool row: the input text, the sha256 of its UTF-8 bytes (`input_hash`, which 0001's
 * check recomputes and its unique key compares), a random 16-byte salt and the stage hashes of section 4 through
 * `answerHash` (`normalise` and `crypto.subtle.digest`). `insertUpload` sends them in batches of at most 50 rows and
 * 256 KB of input text, in file order, and stops at the first failure, so the rows stored are always the first ones.
 */
import limits from './limits.json' with { type: 'json' };
import { answerHash, newSalt, sha256Hex, type Digest } from './answers';
import { uploadErrorSentence } from './messages';
import { normalise } from './normalise';

export interface UploadPair {
  /** The line of the file where the pair's row starts (1 is the header). */
  line: number;
  input: string;
  /** The answers as written in the file, one per stage. */
  answers: string[];
}

export type UploadErrorCode =
  | 'empty_file'
  | 'file_too_big'
  | 'bad_header'
  | 'empty_columns'
  | 'not_utf8'
  | 'semicolons'
  | 'tabs'
  | 'open_quote'
  | 'after_quote'
  | 'field_count'
  | 'empty_input'
  | 'bad_character'
  | 'input_too_big'
  | 'empty_answer'
  | 'answer_too_long'
  | 'same_input'
  | 'too_many_pairs'
  | 'no_pairs';

export interface UploadError {
  ok: false;
  code: UploadErrorCode;
  /** The line the error is on, where there is one. */
  line: number | null;
  /** For `same_input`, the earlier line; for `field_count`, the fields expected; for an answer, its stage. */
  detail?: number;
  /** For `field_count`, the fields found. */
  found?: number;
  /** The plain sentence, "Line 4: the answer is empty" (src/core/messages.ts). */
  message: string;
}

export type UploadResult = { ok: true; stages: 1 | 2; pairs: UploadPair[]; repeats: number } | UploadError;

/** UTF-8 length of a string, in one pass (a lone surrogate counts 3, as TextEncoder writes U+FFFD). */
export function utf8Length(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** A character Postgres text cannot hold (U+0000) or a lone surrogate, which no file decoded as UTF-8 holds. */
/**
 * A character Postgres text cannot hold (U+0000), or a lone surrogate, which no file decoded as UTF-8 holds. A loop over
 * code units, not a regular expression: a lookbehind is a syntax error in Safari before 16.4, which would stop the whole
 * page (review R5.1-8).
 */
export function hasBadCharacter(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0) return true;
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

/** Spaces and tabs off both ends, by two index loops (a regular expression `[ \t]+$` is quadratic on a long run: R5.1-9). */
function trimSpaceTab(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && (s.charCodeAt(a) === 32 || s.charCodeAt(a) === 9)) a++;
  while (b > a && (s.charCodeAt(b - 1) === 32 || s.charCodeAt(b - 1) === 9)) b--;
  return s.slice(a, b);
}

/**
 * The two headers, as their names are read (case and spaces around them ignored). A Map, not an object literal, so a
 * first line `constructor` or `__proto__` finds nothing on Object.prototype (review R5.2-1).
 */
const HEADERS: ReadonlyMap<string, 2 | 3> = new Map([
  ['input,answer1', 2],
  ['input,answer1,answer2', 3],
]);
const headerOf = (names: readonly string[]) => names.map((n) => trimSpaceTab(n).toLowerCase()).join(',');
/** A header followed by empty names only (Excel's used range a column wider than the data: Manager's R2-1 at m5). */
function emptyColumnsAfterHeader(names: readonly string[]): boolean {
  let end = names.length;
  while (end > 0 && trimSpaceTab(names[end - 1]) === '') end--;
  return end < names.length && HEADERS.has(headerOf(names.slice(0, end)));
}
/** Section 4's white space: an input of nothing else is empty. */
const ONLY_SPACE = /^[ \t\r\n]*$/;

function fail(code: UploadErrorCode, line: number | null, extra: { detail?: number; found?: number } = {}): UploadError {
  const e = { ok: false as const, code, line, ...extra };
  return { ...e, message: uploadErrorSentence(e) };
}

type Row = { line: number; fields: string[] } | UploadError;

/** Reads the record that starts at `at.i`, moving `at` past it. */
function readRecord(text: string, at: { i: number; line: number }): Row {
  const n = text.length;
  const start = at.line;
  const fields: string[] = [];
  for (;;) {
    let value: string;
    if (text.charCodeAt(at.i) === 34) {
      // A quoted field: "" is one quote, and commas and line breaks are part of it.
      const fieldLine = at.line;
      const parts: string[] = [];
      let seg = ++at.i;
      for (;;) {
        if (at.i >= n) return fail('open_quote', fieldLine);
        const c = text.charCodeAt(at.i);
        if (c === 34) {
          if (text.charCodeAt(at.i + 1) === 34) {
            parts.push(text.slice(seg, at.i + 1));
            at.i += 2;
            seg = at.i;
            continue;
          }
          parts.push(text.slice(seg, at.i));
          at.i++;
          break;
        }
        if (c === 10) at.line++;
        at.i++;
      }
      value = parts.join('');
      if (at.i < n && text.charCodeAt(at.i) !== 44 && text.charCodeAt(at.i) !== 10) return fail('after_quote', at.line);
    } else {
      // An unquoted field runs to the next comma or line break; a quote inside it is an ordinary character.
      const seg = at.i;
      while (at.i < n && text.charCodeAt(at.i) !== 44 && text.charCodeAt(at.i) !== 10) at.i++;
      value = text.slice(seg, at.i);
    }
    fields.push(value);
    if (at.i < n && text.charCodeAt(at.i) === 44) {
      at.i++;
      continue;
    }
    if (at.i < n) {
      at.i++; // the line break
      at.line++;
    }
    return { line: start, fields };
  }
}

/** AC-45: the pairs of an upload file, or a named error with its line. Never throws; linear in the text's length. */
export function parseUpload(raw: string): UploadResult {
  // The size first, before any parsing: a string of n UTF-16 units is at most 3n bytes.
  if (raw.length * 3 > limits.uploadFileBytesMax && utf8Length(raw) > limits.uploadFileBytesMax) return fail('file_too_big', null);
  const text = (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).replace(/\r\n/g, '\n');
  // CR-6, first: a file that is not UTF-8 reaches the page with U+FFFD for its bytes (the page reads every file as
  // UTF-8 and never guesses); its answers would be hashed damaged, so it is refused at the line of the first one.
  const bad = text.indexOf('\uFFFD');
  if (bad >= 0) {
    let line = 1;
    for (let i = text.indexOf('\n'); i >= 0 && i < bad; i = text.indexOf('\n', i + 1)) line++;
    return fail('not_utf8', line);
  }
  // CR-6, then: a first line that is a header with semicolons or tabs between its names (Excel where the list separator
  // is ";"), refused with the separator named. Quotes around the names are allowed, as Excel may write them.
  {
    let start = 0;
    let line = 1;
    while (text.charCodeAt(start) === 10) {
      start++;
      line++;
    }
    const end = text.indexOf('\n', start);
    const first = text.slice(start, end < 0 ? text.length : end);
    if (!first.includes(',') && first.length <= 200)
      for (const [sep, code] of [[';', 'semicolons'], ['\t', 'tabs']] as const)
        if (first.includes(sep)) {
          const names = first.split(sep).map((n) => trimSpaceTab(n).replace(/^"(.*)"$/, '$1'));
          if (HEADERS.has(headerOf(names)) || emptyColumnsAfterHeader(names)) return fail(code, line);
        }
  }
  const at = { i: 0, line: 1 };
  let cols = 0;
  const pairs: UploadPair[] = [];
  const seen = new Map<string, { line: number; key: string }>();
  let repeats = 0;
  while (at.i < text.length) {
    const row = readRecord(text, at);
    if ('ok' in row) return row;
    // A blank line (one empty field) is skipped, wherever it is.
    if (row.fields.length === 1 && row.fields[0] === '') continue;
    if (cols === 0) {
      const found = HEADERS.get(headerOf(row.fields));
      if (!found) return fail(emptyColumnsAfterHeader(row.fields) ? 'empty_columns' : 'bad_header', row.line);
      cols = found;
      continue;
    }
    if (row.fields.length !== cols) return fail('field_count', row.line, { detail: cols, found: row.fields.length });
    const [input, ...answers] = row.fields;
    if (ONLY_SPACE.test(input)) return fail('empty_input', row.line);
    if (row.fields.some(hasBadCharacter)) return fail('bad_character', row.line);
    if (utf8Length(input) > limits.uploadInputBytesMax) return fail('input_too_big', row.line);
    const normal: string[] = [];
    for (const [k, a] of answers.entries()) {
      const v = normalise(a);
      if (v === '') return fail('empty_answer', row.line, { detail: k + 1 });
      if ([...v].length > limits.uploadAnswerMax) return fail('answer_too_long', row.line, { detail: k + 1 });
      normal.push(v);
    }
    // U+0000 is refused above, so it can join the answers into one key.
    const key = normal.join('\u0000');
    const earlier = seen.get(input);
    if (earlier) {
      if (earlier.key !== key) return fail('same_input', row.line, { detail: earlier.line });
      repeats += 1;
      continue;
    }
    if (pairs.length >= limits.uploadPairsMax) return fail('too_many_pairs', row.line);
    seen.set(input, { line: row.line, key });
    pairs.push({ line: row.line, input, answers });
  }
  if (cols === 0) return fail('empty_file', null);
  if (pairs.length === 0) return fail('no_pairs', null);
  return { ok: true, stages: cols === 3 ? 2 : 1, pairs, repeats };
}

/** A pool row of an upload (SPEC section 5, `pool`): input text and its hash, no seed. */
export interface UploadPoolRow {
  season_puzzle_id: string;
  idx: number;
  input_text: string;
  input_hash: string;
  salt: string;
  hash1: string;
  hash2: string | null;
}

/** The sha256 of an input's UTF-8 bytes, as 0001's `pool_input_hash_matches_check` computes it. */
export const inputHash = (text: string, digest?: Digest): Promise<string> => sha256Hex(text, digest);

/** AC-46: one pool row a pair, numbered from `firstIdx`, each with its own salt; the plain answers stay in the page. */
export async function uploadRows(seasonPuzzleId: string, pairs: readonly UploadPair[], stages: 1 | 2, firstIdx: number, random?: (a: Uint8Array) => Uint8Array): Promise<UploadPoolRow[]> {
  const rows: UploadPoolRow[] = [];
  for (const [i, p] of pairs.entries()) {
    const salt = newSalt(random);
    rows.push({
      season_puzzle_id: seasonPuzzleId,
      idx: firstIdx + i,
      input_text: p.input,
      input_hash: await inputHash(p.input),
      salt,
      hash1: await answerHash(salt, 1, p.answers[0]),
      hash2: stages === 2 ? await answerHash(salt, 2, p.answers[1]) : null,
    });
  }
  return rows;
}

/** The rows in file order, cut into batches of at most `poolBatch` rows and `uploadBatchBytes` of input text. */
export function uploadBatches<R extends { input_text: string }>(rows: readonly R[]): R[][] {
  const out: R[][] = [];
  let cur: R[] = [];
  let bytes = 0;
  for (const r of rows) {
    const b = utf8Length(r.input_text);
    if (cur.length > 0 && (cur.length >= limits.poolBatch || bytes + b > limits.uploadBatchBytes)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(r);
    bytes += b;
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

export type InsertUploadResult = { ok: true; inserted: number } | { ok: false; inserted: number; reason: 'stopped' | 'failed'; error?: unknown };

/**
 * Sends the rows batch by batch, asking `stillCurrent` before each (a change of person stops it, S2-5). The first
 * failure stops it, so what is stored is always the first `inserted` rows of the file.
 */
export async function insertUpload<R extends { input_text: string }>(rows: readonly R[], insert: (batch: R[]) => Promise<void>, stillCurrent: () => boolean = () => true): Promise<InsertUploadResult> {
  let inserted = 0;
  for (const batch of uploadBatches(rows)) {
    if (!stillCurrent()) return { ok: false, inserted, reason: 'stopped' };
    try {
      await insert(batch);
    } catch (error) {
      return { ok: false, inserted, reason: 'failed', error };
    }
    inserted += batch.length;
  }
  return { ok: true, inserted };
}

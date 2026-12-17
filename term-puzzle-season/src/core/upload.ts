/**
 * An organiser's own puzzle (SPEC US-10, AC-45 to AC-48): the CSV file of input and answer pairs, read in the page, and
 * the pool rows made from it in the page, so no plain answer ever leaves the browser (AC-46).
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
// eslint-disable-next-line no-control-regex -- U+0000 is the character Postgres refuses
const BAD_CHARACTER = /\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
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
      const head = row.fields.map((f) => f.replace(/^[ \t]+|[ \t]+$/g, '').toLowerCase()).join(',');
      if (head === 'input,answer1') cols = 2;
      else if (head === 'input,answer1,answer2') cols = 3;
      else return fail('bad_header', row.line);
      continue;
    }
    if (row.fields.length !== cols) return fail('field_count', row.line, { detail: cols, found: row.fields.length });
    const [input, ...answers] = row.fields;
    if (ONLY_SPACE.test(input)) return fail('empty_input', row.line);
    if (row.fields.some((f) => BAD_CHARACTER.test(f))) return fail('bad_character', row.line);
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

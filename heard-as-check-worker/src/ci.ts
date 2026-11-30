/**
 * The CI routes' own parts (AC-65 to AC-70): the API key as the CI step
 * sends it, the document name and `failOn`, and the two `ci_*` functions of
 * migration 0001, called through Supabase's Data API with the app's public
 * anon key and the person's key (the mount holds no secret, and no
 * service-role key). The functions hash the key themselves, refuse a wrong,
 * revoked or empty one with one error (28000), and touch only the key
 * owner's rows.
 *
 * The key is never put in a URL, a log line or an error's words; the jobs map
 * knows a CI job only by the sha256 of its key.
 */
import { createHash } from 'node:crypto';
import { AuthUnavailable } from './auth.ts';

/** `hac_` and 32 letters or digits (AC-65), as the page makes it and `ci_key_owner` checks it. */
export const KEY = /^hac_[A-Za-z0-9]{32}$/;
/** An `Authorization` header that carries an API key, well formed or not. */
const KEY_HEADER = /^Bearer\s+(hac_\S*)$/;

/** The API key in an Authorization header, or null; `looksLikeKey` is true for any `Bearer hac_…`, well formed or not. */
export function apiKey(header: string | string[] | undefined): { key: string | null; looksLikeKey: boolean } {
  if (typeof header !== 'string') return { key: null, looksLikeKey: false };
  const m = KEY_HEADER.exec(header.trim());
  if (!m) return { key: null, looksLikeKey: false };
  return { key: KEY.test(m[1]) ? m[1] : null, looksLikeKey: true };
}

/** What a CI job is known by in the jobs map: never the key itself. */
export const ciOwner = (key: string) => `ci:${createHash('sha256').update(key, 'utf8').digest('hex')}`;

/** A document name (AC-67): 1 to 80 letters, digits, spaces, `.`, `_`, `-` and `/`. The database checks it again. */
export const DOCUMENT_NAME = /^[\p{L}\p{N} ._/-]{1,80}$/u;
export const validDocument = (name: string | null): name is string => name !== null && [...name].length <= 80 && DOCUMENT_NAME.test(name);

export type FailOn = 'error' | 'warning';
export function failOnOf(v: string | null): FailOn | null {
  if (v === null || v === '' || v === 'error') return 'error';
  return v === 'warning' ? 'warning' : null;
}

/** The baseline `ci_baseline` returns (heard-as-check/src/core/ci.ts reads it). */
export interface Baseline {
  id: string;
  created_at: string;
  source: string;
  file_sha256: string;
  pdfjs_version: string;
  chromium_version: string;
  verdict: string;
  transcript_sha256: string;
  faults: unknown[] | null;
}

/** A wrong, revoked, unknown or empty key (28000): every case gets the same 401 (AC-66). */
export class KeyRefused extends Error {
  override name = 'KeyRefused';
}

/** The database refused the call for a reason of its own, in words for the person (a cap, a name). */
export class DbRefused extends Error {
  override name = 'DbRefused';
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

export interface CiDb {
  /** The key's owner and the document's baseline (null for a new document). Throws KeyRefused, DbRefused or AuthUnavailable. */
  baseline(key: string, document: string): Promise<{ owner: string; baseline: Baseline | null }>;
  /** Saves the run (the document created on first use). */
  record(key: string, document: string, run: unknown): Promise<{ runId: string; documentId: string; isBaseline: boolean }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An answer from the Data API is read only up to this (a baseline holds at most 200 kB of faults). */
export const DB_ANSWER_BYTES = 512 * 1024;

/** The words the database's own refusals carry to the CI step: the caps' messages, which say what to do. */
const SAID = new Set(['You can keep up to 20 documents.']);
/** Whether the database's words may be passed on to the CI step as they are (D-133; R6.1-5). */
export const saidByDb = (message: string): boolean => SAID.has(message);

/** The answer's text, read to `limit` bytes at most with a running count: a chunked answer is never held in full (R6.1-7). */
export async function readCapped(res: Response, limit: number): Promise<string> {
  if (!res.body) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw new AuthUnavailable('the database answered too much');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function supabaseCi(supabaseUrl: string, anonKey: string, fetchFn: typeof fetch = fetch): CiDb {
  const rpc = async (fn: string, body: Record<string, unknown>): Promise<unknown> => {
    let res: Response;
    try {
      res = await fetchFn(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${anonKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
          // The app's schema, as the page's client sets it.
          'content-profile': 'app_heard_as_check',
          'accept-profile': 'app_heard_as_check',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new AuthUnavailable('the database is unreachable');
    }
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > DB_ANSWER_BYTES) throw new AuthUnavailable('the database answered too much');
    let text: string;
    try {
      text = await readCapped(res, DB_ANSWER_BYTES);
    } catch (e) {
      if (e instanceof AuthUnavailable) throw e;
      throw new AuthUnavailable('the database answer was cut off');
    }
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new AuthUnavailable('the database answered with no JSON');
    }
    if (res.ok) return data;
    const e = (data ?? {}) as { code?: unknown; message?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    if (code === '28000') throw new KeyRefused('invalid key');
    if (code === '22023') throw new DbRefused('invalid input', code);
    if (code === 'P0001' && typeof e.message === 'string' && SAID.has(e.message)) throw new DbRefused(e.message, code);
    if (res.status >= 500 || res.status === 0) throw new AuthUnavailable(`the database answered ${res.status}`);
    throw new DbRefused('refused', code || String(res.status));
  };
  return {
    async baseline(key, document) {
      const d = (await rpc('ci_baseline', { p_key: key, p_document: document })) as { user_id?: unknown; baseline?: unknown } | null;
      if (!d || typeof d.user_id !== 'string' || !UUID.test(d.user_id)) throw new AuthUnavailable('the database answered no owner');
      const b = d.baseline as Baseline | null | undefined;
      return { owner: d.user_id, baseline: b && typeof b === 'object' && typeof b.id === 'string' ? b : null };
    },
    async record(key, document, run) {
      const d = (await rpc('ci_record_run', { p_key: key, p_document: document, p_run: run })) as { run_id?: unknown; document_id?: unknown; is_baseline?: unknown } | null;
      if (!d || typeof d.run_id !== 'string') throw new AuthUnavailable('the database answered no run');
      return { runId: d.run_id, documentId: String(d.document_id), isBaseline: d.is_baseline === true };
    },
  };
}

/** The engine's answer line read for the CI step: the result and the run, or null when it said it could not read the capture. */
export function engineAnswer(line: Buffer): { result: Record<string, unknown>; run: unknown } | null {
  try {
    const e = JSON.parse(line.toString('utf8')) as { ok?: unknown; result?: unknown; run?: unknown };
    if (e.ok !== true || !e.result || typeof e.result !== 'object' || !e.run || typeof e.run !== 'object') return null;
    return { result: e.result as Record<string, unknown>, run: e.run };
  } catch {
    return null;
  }
}

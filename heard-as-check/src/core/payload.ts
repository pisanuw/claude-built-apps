/**
 * The capture's result as the mount returns it (payloadVersion 1, frozen by
 * milestone 2's hub release; DECISIONS.md D-37, D-54), and a reader that
 * checks its shape before the engine uses it. Pure: no DOM.
 *
 * - `heard`: one record per accessibility node, `p` page, `i` id (unique on
 *   its page only: each page is read in a fresh page view), `r` role, `n`
 *   name, `d` description, `v` value, `g` ignored, `c` child ids, `pr`
 *   { level, url }, `owns` (pdf.js's aria-owns, CR-4);
 * - `structTrees`: per page the structure tree from getStructTree (`r` role,
 *   `alt`, `lang`, table attributes, `k` kids; content as `{ t, id }`);
 * - `runs`: the show-text strings in content-stream order (`p`, `mcid`,
 *   `tag`, `tags`, `text` in storage order).
 */

/** The payload version this page reads (AC-13): the upload shows only when the mount's health says the same. */
export const PAYLOAD_VERSION = 1;

/** A result larger than this is refused before it is parsed: the mount's own cap is 20 MB of output (section 3) plus its head. */
export const MAX_RESULT_CHARS = 21 * 1024 * 1024;

export interface HeardRecord {
  p: number;
  i: string;
  r: string | null;
  n?: string;
  d?: string;
  v?: string;
  g?: 1;
  c: string[];
  pr?: { level?: number | string; url?: string };
  owns?: string[];
}

export interface ContentRef {
  t: string;
  id: string;
}

export interface StructNode {
  r: string;
  alt?: string;
  lang?: string;
  rowSpan?: number;
  colSpan?: number;
  headers?: unknown;
  scope?: string;
  structId?: string;
  summary?: string;
  k: (StructNode | ContentRef | null)[];
}

export interface StructPage {
  p: number;
  tree: StructNode | null;
}

export interface Run {
  p: number;
  mcid: number | null;
  tag: string | null;
  tags: string[];
  text: string;
}

export interface VeraPdf {
  profile: string;
  version: string;
  compliant: boolean;
  failedRules: number;
  clauses: { specification: string; clause: string; testNumber: number; failedChecks: number; description: string }[];
  declared: boolean;
}

export interface Payload {
  payloadVersion: 1;
  viewer: { pdfjs: string; chromium: string };
  file: { bytes: number; sha256: string; pages: number; pagesRead: number };
  tagged: boolean;
  structCut: boolean;
  declaredUa: number | null;
  notes: string[];
  verapdf: VeraPdf | null;
  verapdfError: 'timeout' | 'failed' | null;
  heard: HeardRecord[];
  structTrees: StructPage[];
  runs: Run[];
}

/** The words the page shows when a result cannot be used. */
export const UNREADABLE_RESULT = 'This result could not be read. Try the check again.';

export class PayloadError extends Error {
  override name = 'PayloadError';
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function need(ok: boolean, what: string): void {
  if (!ok) throw new PayloadError(`result: ${what}`);
}

/** Checks one heard record's shape (the fields the engine reads). */
function heardOk(h: unknown): h is HeardRecord {
  if (!isObj(h) || !isNum(h.p) || !isStr(h.i) || !(h.r === null || isStr(h.r)) || !Array.isArray(h.c) || !h.c.every(isStr)) return false;
  if (h.n !== undefined && !isStr(h.n)) return false;
  if (h.owns !== undefined && !(Array.isArray(h.owns) && h.owns.every(isStr))) return false;
  if (h.pr !== undefined && !isObj(h.pr)) return false;
  return true;
}

/**
 * Reads the mount's result text. Throws PayloadError when it is too large,
 * not JSON, another payload version, or not the shape above. Linear in the
 * size of the text; the structure trees are walked without recursion.
 */
export function parsePayload(text: string): Payload {
  need(text.length <= MAX_RESULT_CHARS, 'too large');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PayloadError('result: not JSON');
  }
  return checkPayload(data);
}

/** Checks a parsed result (also the recorded samples, which are committed as parsed JSON). */
export function checkPayload(data: unknown): Payload {
  need(isObj(data), 'not an object');
  const d = data as Record<string, unknown>;
  need(d.payloadVersion === PAYLOAD_VERSION, 'another payload version');
  need(isObj(d.viewer) && isStr(d.viewer.pdfjs) && isStr(d.viewer.chromium), 'viewer');
  need(isObj(d.file) && isNum(d.file.bytes) && isStr(d.file.sha256) && isNum(d.file.pages) && isNum(d.file.pagesRead), 'file');
  need(typeof d.tagged === 'boolean' && typeof d.structCut === 'boolean', 'flags');
  need(Array.isArray(d.notes) && d.notes.every(isStr), 'notes');
  need(Array.isArray(d.heard) && d.heard.every(heardOk), 'heard');
  need(Array.isArray(d.runs) && d.runs.every((r) => isObj(r) && isNum(r.p) && (r.mcid === null || isNum(r.mcid)) && isStr(r.text) && Array.isArray(r.tags)), 'runs');
  need(Array.isArray(d.structTrees) && d.structTrees.every((s) => isObj(s) && isNum(s.p) && (s.tree === null || isObj(s.tree))), 'structTrees');
  // Every element of every structure tree has a role and a list of kids.
  const stack: unknown[] = (d.structTrees as StructPage[]).map((s) => s.tree).filter((t) => t !== null);
  while (stack.length) {
    const n = stack.pop();
    if (n === null) continue;
    need(isObj(n), 'structure node');
    const node = n as Record<string, unknown>;
    if (isStr(node.t)) continue;
    need(isStr(node.r) && Array.isArray(node.k), 'structure element');
    if (node.lang !== undefined) need(isStr(node.lang), 'lang');
    for (const k of node.k as unknown[]) stack.push(k);
  }
  need(d.verapdf === null || d.verapdf === undefined || isObj(d.verapdf), 'verapdf');
  return {
    payloadVersion: 1,
    viewer: { pdfjs: String((d.viewer as Record<string, unknown>).pdfjs), chromium: String((d.viewer as Record<string, unknown>).chromium) },
    file: d.file as Payload['file'],
    tagged: d.tagged as boolean,
    structCut: d.structCut as boolean,
    declaredUa: isNum(d.declaredUa) ? d.declaredUa : null,
    notes: d.notes as string[],
    verapdf: (d.verapdf ?? null) as VeraPdf | null,
    verapdfError: d.verapdfError === 'timeout' || d.verapdfError === 'failed' ? d.verapdfError : null,
    heard: d.heard as HeardRecord[],
    structTrees: d.structTrees as StructPage[],
    runs: d.runs as Run[],
  };
}

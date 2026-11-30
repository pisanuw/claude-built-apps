/**
 * A document's history (AC-57 to AC-60), the pure half: what a saved run
 * holds, how a list of runs is described, and what a comparison of two runs
 * says. The database half is src/lib/history.ts. Pure: no DOM, no network.
 *
 * A saved run holds the file's sha256 and size, its pages and pages read, the
 * pdf.js, Chromium and veraPDF versions, the verdict, the counts of errors,
 * warnings and quirks, the transcript's sha256 and line count, and the
 * counted faults (class, kind, key, severity, page, and heard and intended
 * text of at most 60 characters each). It holds no file and no transcript
 * text (AC-57). DECISIONS.md D-125.
 */
import { compareFaults, type FaultClass, type FaultKind, type Severity } from './faults';
import type { ResultObject } from './report';
import { transcriptText } from './transcript';
import type { Verdict } from './verdict';
import { viewerLabel } from './viewer';
import { clip } from './words';

/** A document name: 1 to 80 characters (AC-57; the table's check). */
export const MAX_NAME = 80;
/** Lists are paged by 20 (AC-58). */
export const PAGE_SIZE = 20;
/** No request carries more than 50 ids in one `in` filter (AC-58). */
export const MAX_IN_IDS = 50;
/** The faults column holds at most 200 kB (section 5); the page keeps its JSON under this, with room for Postgres's own spacing. */
export const FAULTS_BUDGET = 180 * 1024;
/** A kept transcript's text is 1 MB at most (section 5; the column's check). */
export const MAX_TEXT_BYTES = 1024 * 1024;
/** Text is kept for a document's latest 5 runs at most (AC-61). */
export const KEPT_RUNS = 5;

/** The UTF-8 size of a text, as Postgres's octet_length counts it. */
export const textBytes = (text: string) => new TextEncoder().encode(text).length;

export interface SavedFault {
  class: FaultClass;
  kind: FaultKind;
  key: string;
  severity: Severity;
  page: number;
  heard: string;
  intended: string;
}

/** The columns a run is inserted with (the database fills id, user_id, seq, created_at and is_baseline). */
export interface RunInput {
  document_id: string;
  source: 'web';
  file_sha256: string;
  file_bytes: number;
  pages: number;
  pages_read: number;
  pdfjs_version: string;
  chromium_version: string;
  verapdf_profile: string | null;
  verapdf_version: string | null;
  verapdf_compliant: boolean | null;
  verdict: Verdict;
  error_count: number;
  warning_count: number;
  quirk_count: number;
  transcript_sha256: string;
  transcript_lines: number;
  faults: SavedFault[];
  /** The transcript's text, only when the document keeps it (AC-61) and it is 1 MB at most; the database drops it otherwise. */
  transcript?: string | null;
}

/** A run as the page reads it back: a list read leaves out its faults and its transcript text, which only a comparison fetches (AC-59, R5.1-7). */
export interface RunRow extends Omit<RunInput, 'source' | 'document_id' | 'faults' | 'transcript'> {
  faults?: SavedFault[];
  id: string;
  document_id: string;
  created_at: string;
  source: 'web' | 'ci';
  is_baseline: boolean;
}

export interface DocumentRow {
  id: string;
  name: string;
  created_at: string;
  /** "Keep transcript text" (AC-61). */
  keep_text?: boolean;
}

/** The name the person typed, whitespace collapsed, or the reason it cannot be used. */
export function checkName(raw: string): { name: string } | { error: string } {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Give the document a name.' };
  if ([...name].length > MAX_NAME) return { error: `A document name has at most ${MAX_NAME} characters.` };
  return { name };
}

/** The text a run's transcript sha256 is taken of: the transcript as its golden files hold it. */
export const transcriptBody = (r: Pick<ResultObject, 'transcript'>) => transcriptText(r.transcript.lines);

/** The counted faults as a run keeps them, cut to fit the column's budget; `kept` says how many of how many. */
export function savedFaults(r: Pick<ResultObject, 'faults'>): { faults: SavedFault[]; kept: number; of: number } {
  const all = (r.faults ?? []).filter((f) => !f.quirk);
  const out: SavedFault[] = [];
  let bytes = 2;
  const enc = new TextEncoder();
  for (const f of all) {
    const s: SavedFault = { class: f.class, kind: f.kind, key: clip(f.key, 200), severity: f.severity, page: f.page, heard: clip(f.heard), intended: clip(f.intended) };
    // jsonb's text puts a space after each colon and comma: counted as a tenth more.
    const size = Math.ceil(enc.encode(JSON.stringify(s)).length * 1.1) + 2;
    if (bytes + size > FAULTS_BUDGET) break;
    bytes += size;
    out.push(s);
  }
  return { faults: out, kept: out.length, of: all.length };
}

/** The run to insert for a result (AC-57). */
export function runInput(r: ResultObject, documentId: string, transcriptSha256: string): RunInput {
  const v = r.verapdf;
  return {
    document_id: documentId,
    source: 'web',
    file_sha256: r.file.sha256,
    file_bytes: r.file.bytes,
    pages: r.file.pages,
    pages_read: r.file.pagesRead,
    pdfjs_version: r.viewer.pdfjs,
    chromium_version: r.viewer.chromium,
    verapdf_profile: v ? clip(v.profile, 40) : null,
    verapdf_version: v ? clip(v.version, 40) : null,
    verapdf_compliant: v ? v.compliant : null,
    verdict: r.verdict,
    error_count: r.counts.errors,
    warning_count: r.counts.warnings,
    quirk_count: r.counts.quirks,
    transcript_sha256: transcriptSha256,
    transcript_lines: r.transcript.lines.length,
    faults: savedFaults(r).faults,
  };
}

const pairOf = (r: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>) => ({ pdfjs: r.pdfjs_version, chromium: r.chromium_version });
const samePair = (a: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>, b: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>) =>
  a.pdfjs_version === b.pdfjs_version && a.chromium_version === b.chromium_version;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2 errors, 1 warning, 0 quirks" (AC-58: counts by severity). */
export const countsText = (r: Pick<RunRow, 'error_count' | 'warning_count' | 'quirk_count'>) =>
  `${plural(r.error_count, 'error', 'errors')}, ${plural(r.warning_count, 'warning', 'warnings')}, ${plural(r.quirk_count, 'viewer quirk', 'viewer quirks')}`;

/** "Viewer changed from X to Y" (AC-58). */
export const viewerChangedText = (from: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>, to: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>) =>
  `Viewer changed from ${viewerLabel(pairOf(from))} to ${viewerLabel(pairOf(to))}`;

/** One line of a document's run list (AC-58): newest first; `before` is the run saved before it, if known. */
export interface RunLine {
  run: RunRow;
  date: string;
  source: string;
  hash: string;
  counts: string;
  transcriptChanged: boolean;
  viewerChanged: string | null;
}

export function describeRuns(newestFirst: readonly RunRow[], olderThanLast: RunRow | null): RunLine[] {
  return newestFirst.map((run, i) => {
    const before = i + 1 < newestFirst.length ? newestFirst[i + 1] : olderThanLast;
    return {
      run,
      date: run.created_at.slice(0, 16).replace('T', ' ') + ' UTC',
      source: run.source === 'ci' ? 'CI' : 'web',
      hash: run.file_sha256.slice(0, 12),
      counts: countsText(run),
      transcriptChanged: before !== null && before.transcript_sha256 !== run.transcript_sha256,
      viewerChanged: before !== null && !samePair(before, run) ? viewerChangedText(before, run) : null,
    };
  });
}

/**
 * The Documents page's notice (AC-58), for a document whose latest run was
 * read by another pair than the pinned one: the pin only moves forward, by a
 * reviewed change (SPEC question 10), so another pair is an older one.
 */
export function viewerNotice(latest: Pick<RunRow, 'pdfjs_version' | 'chromium_version'>, pinned: { pdfjs: string; chromium: string }, since: string): string | null {
  if (latest.pdfjs_version === pinned.pdfjs && latest.chromium_version === pinned.chromium) return null;
  return `The viewer changed from ${viewerLabel(pairOf(latest))} to ${viewerLabel(pinned)} on ${since}. Check your files again to see what a reader is given now.`;
}

export interface Comparison {
  older: RunRow;
  newer: RunRow;
  new: SavedFault[];
  fixed: SavedFault[];
  unchanged: SavedFault[];
  /** "The file is the same. The reading changed because the viewer changed from X to Y." when it applies (AC-59). */
  sameFileNote: string | null;
}

/** Two runs compared (AC-59): the faults as multisets by key, the older run as the base. */
export function compareRuns(a: RunRow, b: RunRow): Comparison {
  const [older, newer] = a.created_at <= b.created_at ? [a, b] : [b, a];
  const c = compareFaults(older.faults ?? [], newer.faults ?? []);
  const sameFileNote = older.file_sha256 === newer.file_sha256 && !samePair(older, newer)
    ? `The file is the same. The reading changed because the viewer changed from ${viewerLabel(pairOf(older))} to ${viewerLabel(pairOf(newer))}.`
    : null;
  return { older, newer, new: c.new, fixed: c.fixed, unchanged: c.unchanged, sameFileNote };
}

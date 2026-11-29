/**
 * The result object (SPEC section 4, `schema: 1`) and the two downloads of
 * AC-34: the JSON file holds the result object, the Markdown file the same
 * facts, each named `<file name>.heard-as.<json|md>`. Both carry the viewer
 * as "pdf.js <version> in Chromium <version>" and the AC-33 sentence.
 *
 * Milestone 3 builds the transcript; the intended reading (M4), the faults
 * and quirks (M4, M5), the verdict and the "Not covered" list (M5) are not
 * built yet and are null, never an empty list that would read as "none found"
 * (DECISIONS.md D-65). Pure: no DOM.
 */
import type { Payload, VeraPdf } from './payload';
import { NO_TAG_TEXT_NOTE, SIMULATED_LABEL, VERAPDF_NOT_RUN } from './text';
import { unplacedNote, type Line, type Transcript } from './transcript';
import { viewerLabel } from './viewer';

export const RESULT_SCHEMA = 1;

export interface ResultObject {
  schema: 1;
  viewer: { pdfjs: string; chromium: string; label: string };
  file: { name: string; sha256: string; bytes: number; pages: number; pagesRead: number };
  /** The sentences the job returned for this file (pages read, no tags, a cut tree; AC-17, AC-18, AC-21), then the engine's (language changes not placed, R3.1-2). */
  notes: string[];
  transcript: { lines: Line[]; note: string | null };
  intended: null;
  faults: null;
  quirks: null;
  verapdf: Omit<VeraPdf, 'declared'> | null;
  /** Why `verapdf` is null when the job tried it: 'timeout' or 'failed' (R3.1-7). */
  verapdfError: 'timeout' | 'failed' | null;
  verdict: null;
  label: string;
  notCovered: null;
  /** Set for a recorded example: the date it was recorded (AC-27). */
  recordedAt?: string;
}

export function buildResult(payload: Payload, transcript: Transcript, fileName: string, recordedAt?: string): ResultObject {
  const v = payload.verapdf;
  const r: ResultObject = {
    schema: RESULT_SCHEMA,
    viewer: { pdfjs: payload.viewer.pdfjs, chromium: payload.viewer.chromium, label: viewerLabel(payload.viewer) },
    file: { name: fileName, sha256: payload.file.sha256, bytes: payload.file.bytes, pages: payload.file.pages, pagesRead: payload.file.pagesRead },
    notes: [...payload.notes, ...[unplacedNote(transcript.languagesUnplaced)].filter((n): n is string => n !== null)],
    transcript: { lines: transcript.lines, note: transcript.noTagText ? NO_TAG_TEXT_NOTE : null },
    intended: null,
    faults: null,
    quirks: null,
    verapdf: v ? { profile: v.profile, version: v.version, compliant: v.compliant, failedRules: v.failedRules, clauses: v.clauses } : null,
    verapdfError: v ? null : payload.verapdfError,
    verdict: null,
    label: SIMULATED_LABEL,
    notCovered: null,
  };
  if (recordedAt) r.recordedAt = recordedAt;
  return r;
}

/** The download's base name: the file's name without its folder, control characters or a trailing ".pdf" (D-65). */
export function reportBase(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"*:<>?|]/g, '').replace(/\.pdf$/i, '').trim();
  return clean || 'result';
}

export function reportName(fileName: string, ext: 'json' | 'md'): string {
  return `${reportBase(fileName)}.heard-as.${ext}`;
}

export function toJson(r: ResultObject): string {
  return `${JSON.stringify(r, null, 2)}\n`;
}

/** A Markdown code fence longer than any run of backticks in the text, so the transcript cannot end it. */
function fence(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  return '`'.repeat(longest + 1);
}

/** Text for a Markdown line outside a code block: one line, with Markdown's own characters escaped. */
function md(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>#|])/g, '\\$1');
}

/**
 * veraPDF's result for the Markdown report (R3.1-5), every fact of the JSON's
 * `verapdf`, in words that claim no compliance of the file (AC-52).
 */
function verapdfLines(r: ResultObject): string[] {
  const out = ['## veraPDF', ''];
  const v = r.verapdf;
  if (!v) {
    const why = r.verapdfError === 'timeout' ? ' (it ran out of time)' : r.verapdfError === 'failed' ? ' (it failed)' : '';
    out.push(r.verapdfError ? `${VERAPDF_NOT_RUN.replace('could not run.', `could not run${why}.`)}` : "veraPDF's result is not in this result.");
    return out;
  }
  out.push(`- Validator: ${md(v.version)}`, `- Profile: ${md(v.profile)}`);
  out.push(`- Result: ${v.compliant ? 'passes' : 'does not pass'} the profile's rules, ${v.failedRules} ${v.failedRules === 1 ? 'rule' : 'rules'} failed`);
  if (v.clauses.length) {
    out.push('- Most frequent failed clauses:');
    for (const c of v.clauses) out.push(`  - ${md(c.specification)} clause ${md(c.clause)}, test ${c.testNumber}, ${c.failedChecks} failed ${c.failedChecks === 1 ? 'check' : 'checks'}: ${md(c.description)}`);
  }
  return out;
}

export function toMarkdown(r: ResultObject): string {
  const out: string[] = [];
  out.push(`# Heard-As Check: ${md(r.file.name)}`, '');
  out.push(`- Viewer: ${md(r.viewer.label)}`);
  out.push(`- ${md(r.label)}`);
  if (r.recordedAt) out.push(`- Recorded on ${r.recordedAt}`);
  out.push(`- File: ${md(r.file.name)}, ${r.file.bytes} bytes, sha256 ${r.file.sha256}`);
  out.push(`- Pages: ${r.file.pages}, read ${r.file.pagesRead}`);
  for (const n of r.notes) out.push(`- ${md(n)}`);
  out.push('', ...verapdfLines(r), '', '## Transcript', '');
  if (r.transcript.note) out.push(md(r.transcript.note), '');
  const body = r.transcript.lines.map((l) => `p. ${l.page}  ${l.text}`).join('\n');
  const f = fence(body);
  out.push(f, body, f, '');
  return `${out.join('\n')}`;
}

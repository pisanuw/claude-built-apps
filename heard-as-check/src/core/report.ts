/**
 * The result object (SPEC section 4, `schema: 1`) and the two downloads of
 * AC-34: the JSON file holds the result object, the Markdown file the same
 * facts, each named `<file name>.heard-as.<json|md>`. Both carry the viewer
 * as "pdf.js <version> in Chromium <version>" and the AC-33 sentence.
 *
 * Milestone 3 built the transcript, milestone 4 the intended reading and the
 * faults, milestone 5 the viewer quirks (AC-55), the verdict (AC-52) and the
 * "Not covered" list (AC-56). What is not built is null, never an empty list
 * that would read as "none found" (DECISIONS.md D-65). Pure: no DOM.
 */
import { FAULT_CLASSES, findFaults, MARKED_CONTENT_READ, NO_TAGS_TO_COMPARE, type Fault, type Findings } from './faults';
import type { Payload, VeraPdf } from './payload';
import { applyQuirks, quirkCount, QUIRKS_HEADING, type QuirkEntry, type QuirkListing, QUIRKS } from './quirks';
import { NO_DIFFERENCES, NO_TAG_TEXT_NOTE, SIMULATED_LABEL, VERAPDF_NOT_RUN, VERAPDF_UNDECLARED } from './text';
import { unplacedNote, type Line, type Transcript } from './transcript';
import { countsOf, notCoveredOf, verdictOf, type Verdict } from './verdict';
import { viewerLabel } from './viewer';

export const RESULT_SCHEMA = 1;

export interface ResultObject {
  schema: 1;
  viewer: { pdfjs: string; chromium: string; label: string };
  file: { name: string; sha256: string; bytes: number; pages: number; pagesRead: number };
  /** The sentences the job returned for this file (pages read, no tags, a cut tree; AC-17, AC-18, AC-21), then the engine's (language changes not placed, R3.1-2). */
  notes: string[];
  transcript: { lines: Line[]; note: string | null };
  /** The intended reading, joined (AC-37); null for a PDF with no tags (R4.1-4). */
  intended: Line[] | null;
  /** Every fault found, by page (AC-39 to AC-49); a reading difference that matches a viewer quirk has `quirk: true` and is not counted (AC-55); null for a PDF with no tags (R4.1-4). */
  faults: Fault[] | null;
  /** The viewer quirks that apply to this file, each listed once (AC-55). */
  quirks: QuirkListing[];
  /** veraPDF's result; `declared` false when the file declares no PDF/UA part and PDF/UA-1 was used (AC-51). */
  verapdf: VeraPdf | null;
  /** Why `verapdf` is null when the job tried it: 'timeout' or 'failed' (R3.1-7). */
  verapdfError: 'timeout' | 'failed' | null;
  /** One of AC-52's six sentences. */
  verdict: Verdict;
  /** The counted faults by severity, and the number of quirk entries listed (AC-57). */
  counts: { errors: number; warnings: number; quirks: number };
  label: string;
  /** What this result does not cover (AC-56). */
  notCovered: string[];
  /** Set for a recorded example: the date it was recorded (AC-27). */
  recordedAt?: string;
}

export function buildResult(payload: Payload, transcript: Transcript, fileName: string, recordedAt?: string, findings: Findings = findFaults(payload), entries: readonly QuirkEntry[] = QUIRKS.entries): ResultObject {
  const v = payload.verapdf;
  const q = applyQuirks(payload, findings, entries);
  const r: ResultObject = {
    schema: RESULT_SCHEMA,
    viewer: { pdfjs: payload.viewer.pdfjs, chromium: payload.viewer.chromium, label: viewerLabel(payload.viewer) },
    file: { name: fileName, sha256: payload.file.sha256, bytes: payload.file.bytes, pages: payload.file.pages, pagesRead: payload.file.pagesRead },
    notes: [...payload.notes, ...[unplacedNote(transcript.languagesUnplaced), q.note].filter((n): n is string => n !== null), ...findings.notes],
    transcript: { lines: transcript.lines, note: transcript.noTagText ? NO_TAG_TEXT_NOTE : null },
    intended: findings.faults === null ? null : findings.intended.lines,
    faults: q.faults,
    quirks: q.quirks,
    verapdf: v ? { profile: v.profile, version: v.version, compliant: v.compliant, failedRules: v.failedRules, clauses: v.clauses.slice(0, 10), declared: v.declared !== false } : null,
    verapdfError: v ? null : payload.verapdfError,
    verdict: verdictOf(payload, q.faults),
    counts: countsOf(q.faults, q.quirks.length),
    label: SIMULATED_LABEL,
    notCovered: notCoveredOf(payload, payload.tagged ? findings : null, MARKED_CONTENT_READ),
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

/** veraPDF's result in words that claim nothing about the file (AC-51, AC-52). */
export function verapdfSummary(v: Pick<VeraPdf, 'compliant' | 'failedRules'>): string {
  if (v.compliant) return 'no rule of the profile failed';
  return `${v.failedRules} ${v.failedRules === 1 ? 'rule' : 'rules'} of the profile failed`;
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
    // A null result never reads as "no veraPDF faults" (acceptance/m2.md): it says veraPDF did not run.
    out.push(why ? VERAPDF_NOT_RUN.replace('could not run.', `could not run${why}.`) : VERAPDF_NOT_RUN);
    return out;
  }
  out.push(`- Validator: ${md(v.version)}`, `- Profile: ${md(v.profile)}`);
  if (!v.declared) out.push(`- ${md(VERAPDF_UNDECLARED)}`);
  out.push(`- Result: ${verapdfSummary(v)}`);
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
  out.push(`- Verdict: ${md(r.verdict)}`);
  out.push(`- Counted: ${r.counts.errors} ${r.counts.errors === 1 ? 'error' : 'errors'}, ${r.counts.warnings} ${r.counts.warnings === 1 ? 'warning' : 'warnings'}; viewer quirks listed: ${r.counts.quirks}`);
  out.push(`- File: ${md(r.file.name)}, ${r.file.bytes} bytes, sha256 ${r.file.sha256}`);
  out.push(`- Pages: ${r.file.pages}, read ${r.file.pagesRead}`);
  for (const n of r.notes) out.push(`- ${md(n)}`);
  out.push('', ...verapdfLines(r), '', '## Transcript', '');
  if (r.transcript.note) out.push(md(r.transcript.note), '');
  const body = r.transcript.lines.map((l) => `p. ${l.page}  ${l.text}`).join('\n');
  const f = fence(body);
  out.push(f, body, f, '');
  out.push('## Differences', '');
  const faults = r.faults ?? [];
  // The same facts as the Differences tab: the empty state and the groups follow the counted faults (R5.1-5).
  const countedFaults = faults.filter((x) => !x.quirk);
  if (r.faults === null) out.push(md(NO_TAGS_TO_COMPARE), '');
  else if (!countedFaults.length) out.push(md(NO_DIFFERENCES), '');
  for (const [title, kind] of [['File faults', 'file'], ['Reading differences', 'reading']] as const) {
    const list = countedFaults.filter((x) => x.kind === kind);
    if (!countedFaults.length) continue;
    out.push(`### ${title}`, '');
    if (!list.length) out.push('None found.', '');
    for (const x of list) {
      const c = FAULT_CLASSES[x.class];
      const q = (t: string) => (t ? `"${md(t)}"` : 'nothing');
      out.push(`- p. ${x.page}, ${md(c.title)} (${x.severity}): ${x.drawn ? `drawn "${md(x.drawn)}"; ` : ''}heard ${q(x.heard)}; intended ${q(x.intended)}. ${md(c.why)}`);
    }
    if (list.length) out.push('');
  }
  if (r.quirks.length) {
    out.push(`### ${QUIRKS_HEADING}`, '');
    for (const qk of r.quirks) {
      out.push(`- ${md(qk.title)}: ${quirkCount(qk)}. ${md(qk.pattern)}`);
      for (const x of faults.filter((f) => f.quirk && f.quirkId === qk.id)) out.push(`  - p. ${x.page}: heard ${x.heard ? `"${md(x.heard)}"` : 'nothing'}; intended ${x.intended ? `"${md(x.intended)}"` : 'nothing'}`);
    }
    out.push('');
  }
  out.push('## Not covered', '');
  for (const n of r.notCovered) out.push(`- ${md(n)}`);
  return `${out.join('\n')}`;
}


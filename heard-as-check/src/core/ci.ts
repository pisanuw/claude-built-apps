/**
 * A CI check (AC-66, AC-67): the capture's payload read by the same engine
 * the page runs, the counted faults compared with the document's baseline as
 * multisets by key, and the answer the CI step reads. Pure: no DOM, no
 * network, no clock. The page never imports this file; the capture mount runs
 * it on the hub in a process of its own (heard-as-check-worker/src/engine.ts,
 * DECISIONS.md D-132), with the hash function passed in.
 *
 * - The first run of a document is its baseline: `pass`, "Baseline created".
 * - Later: `fail` if and only if a counted fault of severity error (and of
 *   severity warning with `failOn: 'warning'`) is present more times than in
 *   the baseline for its key. A viewer quirk is never counted (AC-55).
 * - A result read by another viewer pair than the baseline's says so in
 *   `viewerChanged` and on the first line of `summary`.
 */
import { compareFaults, FAULT_CLASSES } from './faults';
import { runInput, savedFaults, transcriptBody, type RunInput, type SavedFault } from './history';
import { parsePayload } from './payload';
import { quirkCount, type QuirkListing } from './quirks';
import { buildResult, type ResultObject } from './report';
import { SIMULATED_LABEL } from './text';
import { buildTranscript } from './transcript';
import type { Verdict } from './verdict';
import { viewerLabel } from './viewer';

/** The baseline as `ci_baseline` returns it (migration 0001). */
export interface CiBaseline {
  id: string;
  created_at: string;
  source: string;
  file_sha256: string;
  pdfjs_version: string;
  chromium_version: string;
  verdict: string;
  transcript_sha256: string;
  faults: SavedFault[] | null;
}

export type FailOn = 'error' | 'warning';

export interface CiInput {
  /** The document's name (AC-67), checked by the mount and by `ci_check_name`. */
  document: string;
  failOn: FailOn;
  /** null for the document's first run. */
  baseline: CiBaseline | null;
}

/** What `GET .../ci/runs/<id>` returns once the check is done (AC-66). */
export interface CiResult {
  schema: 1;
  document: string;
  status: 'pass' | 'fail';
  baselineCreated: boolean;
  viewerChanged: boolean;
  failOn: FailOn;
  verdict: Verdict;
  counts: { errors: number; warnings: number; quirks: number };
  /** Counted faults present more times than in the baseline (all counted faults for the first run's record, none reported). */
  newFaults: SavedFault[];
  /** How many of the baseline's faults are gone. */
  fixed: number;
  quirks: QuirkListing[];
  summary: string;
  versions: { pdfjs: string; chromium: string; verapdf: string | null };
  viewer: string;
  label: string;
  file: { sha256: string; bytes: number; pages: number; pagesRead: number };
  baseline: { id: string; createdAt: string; viewer: string; fileSha256: string } | null;
  notes: string[];
}

/** The run `ci_record_run` saves (no transcript text, AC-70; `source` is set by the function). */
export type CiRun = Omit<RunInput, 'document_id' | 'source'>;

export interface CiOutcome {
  result: CiResult;
  run: CiRun;
}

/** At most this many new faults are written out in the summary; the JSON has them all. */
export const SUMMARY_FAULTS = 50;
/** The summary's "intended" for a figure with no description. */
export const MISSING_ALT_INTENDED = 'a description (Alt text or ActualText)';
export const BASELINE_CREATED = 'Baseline created';

/** Text for a Markdown line: one line, Markdown's own characters escaped (as the report's). */
function md(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/([\\`*_[\]<>#|])/g, '\\$1');
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "The viewer changed from X to Y since the baseline." (AC-67: the summary's first line). */
export function viewerChangedLine(from: { pdfjs: string; chromium: string }, to: { pdfjs: string; chromium: string }): string {
  return `The viewer changed from ${viewerLabel(from)} to ${viewerLabel(to)} since the baseline: some differences may come from the viewer, not the file.`;
}

/** Whether a new fault fails the build (AC-67). */
export const fails = (f: Pick<SavedFault, 'severity'>, failOn: FailOn) => f.severity === 'error' || (failOn === 'warning' && f.severity === 'warning');

/** The CI answer for a result and a baseline. Pure. */
export function ciAnswer(r: ResultObject, input: CiInput): CiResult {
  const saved = savedFaults(r);
  const b = input.baseline;
  const from = b ? { pdfjs: b.pdfjs_version, chromium: b.chromium_version } : null;
  const viewerChanged = from !== null && (from.pdfjs !== r.viewer.pdfjs || from.chromium !== r.viewer.chromium);
  // Both sides as a run keeps them (the same cut), so an unchanged file compares equal (D-132).
  const c = b ? compareFaults(b.faults ?? [], saved.faults) : { new: [] as SavedFault[], fixed: [] as SavedFault[] };
  const status = b && c.new.some((f) => fails(f, input.failOn)) ? 'fail' : 'pass';
  const lines: string[] = [];
  if (viewerChanged && from) lines.push(viewerChangedLine(from, r.viewer));
  lines.push(`### Heard-As Check: ${md(input.document)}: ${status === 'pass' ? 'pass' : 'fail'}`, '');
  lines.push(`- Verdict: ${md(r.verdict)}`);
  lines.push(`- Counted: ${plural(r.counts.errors, 'error', 'errors')}, ${plural(r.counts.warnings, 'warning', 'warnings')}; viewer quirks listed (not counted): ${r.counts.quirks}`);
  if (!b) lines.push(`- ${BASELINE_CREATED}: this run is the document's baseline, and later runs are compared with it.`);
  else {
    lines.push(`- Compared with the baseline of ${b.created_at.slice(0, 16).replace('T', ' ')} UTC (file ${b.file_sha256.slice(0, 12)}): ${plural(c.new.length, 'new fault', 'new faults')}, ${c.fixed.length} fixed.`);
    lines.push(`- The build fails on a new ${input.failOn === 'warning' ? 'error or warning' : 'error'}.`);
  }
  const listed = c.new.slice(0, SUMMARY_FAULTS);
  if (listed.length) {
    lines.push('', '#### New faults', '');
    for (const f of listed) {
      const q = (t: string) => (t ? `"${md(t)}"` : 'nothing');
      // A figure with no description: what is intended is a description, not the words heard (Manager's M6 note 3).
      const intended = f.class === 'missing-alt' ? MISSING_ALT_INTENDED : q(f.intended);
      lines.push(`- p. ${f.page}, ${md(FAULT_CLASSES[f.class]?.title ?? f.class)} (${f.severity}): heard ${q(f.heard)}; intended ${intended}`);
    }
    if (c.new.length > listed.length) lines.push(`- and ${c.new.length - listed.length} more (see the JSON answer).`);
  }
  if (r.quirks.length) {
    lines.push('', '#### Viewer quirks (not counted)', '');
    for (const qk of r.quirks) lines.push(`- ${md(qk.title)}: ${quirkCount(qk)}.`);
  }
  if (saved.kept < saved.of) lines.push('', `Only the first ${saved.kept} of ${saved.of} faults are kept and compared.`);
  lines.push('', `Viewer: ${md(r.viewer.label)}; validator: ${r.verapdf ? md(r.verapdf.version) : 'not run'}.`, '', `_${md(SIMULATED_LABEL)}_`);
  return {
    schema: 1,
    document: input.document,
    status,
    baselineCreated: !b,
    viewerChanged,
    failOn: input.failOn,
    verdict: r.verdict,
    counts: r.counts,
    newFaults: c.new,
    fixed: c.fixed.length,
    quirks: r.quirks,
    summary: `${lines.join('\n')}\n`,
    versions: { pdfjs: r.viewer.pdfjs, chromium: r.viewer.chromium, verapdf: r.verapdf?.version ?? null },
    viewer: r.viewer.label,
    label: SIMULATED_LABEL,
    file: { sha256: r.file.sha256, bytes: r.file.bytes, pages: r.file.pages, pagesRead: r.file.pagesRead },
    baseline: b ? { id: b.id, createdAt: b.created_at, viewer: viewerLabel(from!), fileSha256: b.file_sha256 } : null,
    notes: r.notes,
  };
}

/**
 * One CI check from the capture's bytes as text: the engine with the caps of
 * section 3 (the 5000-line cut, the bounded diff), the answer, and the run to
 * save. Throws PayloadError on a result it cannot read.
 */
export function ciCheck(payloadText: string, input: CiInput, sha256: (text: string) => string): CiOutcome {
  const payload = parsePayload(payloadText);
  const result = buildResult(payload, buildTranscript(payload), `${input.document}.pdf`);
  const answer = ciAnswer(result, input);
  const run: Partial<RunInput> = runInput(result, '', sha256(transcriptBody(result)));
  delete run.document_id;
  delete run.source;
  return { result: answer, run: run as CiRun };
}

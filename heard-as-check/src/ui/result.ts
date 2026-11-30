/**
 * The result screen (SPEC section 4, Result): the file, the viewer pair
 * ("pdf.js <version> in Chromium <version>", AC-13, AC-33), the "Simulated"
 * sentence, the verdict with the counted faults and the warnings listed
 * (AC-52, AC-53), the job's notes, "Download report" (AC-34), "Save to
 * history" when the person may save (AC-57), and four tabs: Transcript (AC-35,
 * with the note of section 4 when the viewer joined no tag to its text),
 * Differences (AC-49, with the viewer quirks, AC-55), veraPDF (AC-51, AC-54)
 * and Not covered (AC-56). The tabs follow the ARIA tabs pattern: arrow keys,
 * Home and End move between them, and only the selected tab is in the tab order.
 */
import { FAULT_CLASSES } from '../core/faults';
import { buildResult, reportName, toJson, toMarkdown, verapdfSummary, type ResultObject } from '../core/report';
import { counted } from '../core/verdict';
import { cutNote, SHOWN_LINES, VERAPDF_NOT_RUN, VERAPDF_UNDECLARED } from '../core/text';
import type { Payload, StructPage } from '../core/payload';
import { buildTranscript, topLanguage, type Line } from '../core/transcript';
import { differencesPanel } from './differences';

export interface ResultInput {
  payload: Payload;
  fileName: string;
  /** A recorded example: the date it was recorded (AC-27). */
  recordedAt?: string;
  /** The heading's words, for example "Example: a table read as tagged". */
  title?: string;
}

export interface ResultDeps {
  /** Writes text to the clipboard (navigator.clipboard.writeText in the page). */
  copy?: (text: string) => Promise<void>;
  /** Makes an address for a download (URL.createObjectURL in the page). */
  objectUrl?: (blob: Blob) => string;
  /** Frees it (URL.revokeObjectURL in the page). */
  revokeUrl?: (url: string) => void;
  /** "Save to history" for this result, when the person may save it (a signed-in person's own check, AC-57). */
  saveForm?: (result: ResultObject) => HTMLElement | null;
}

/** The verdict line, and below it the counted faults by severity with each warning listed (AC-52, AC-53). */
export function verdictBlock(doc: Document, result: ResultObject): HTMLElement {
  const box = el(doc, 'div', { class: 'verdict-box' });
  const line = el(doc, 'p', { class: 'verdict' });
  line.append(el(doc, 'strong', {}, 'Verdict: '), doc.createTextNode(result.verdict));
  box.append(line);
  if (!result.verapdf) box.append(el(doc, 'p', { class: 'notice' }, VERAPDF_NOT_RUN));
  if (result.faults !== null) {
    const c = result.counts;
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    box.append(el(doc, 'p', { class: 'muted' }, `Counted against the file: ${plural(c.errors, 'error', 'errors')} and ${plural(c.warnings, 'warning', 'warnings')}. Viewer quirks listed apart: ${c.quirks}.`));
    const warnings = counted(result.faults).filter((f) => f.severity === 'warning');
    if (warnings.length) {
      const ul = el(doc, 'ul', { class: 'warnings', 'aria-label': 'Warnings' });
      for (const w of warnings.slice(0, 20)) ul.append(el(doc, 'li', {}, `Warning: ${FAULT_CLASSES[w.class].title}, page ${w.page}`));
      if (warnings.length > 20) ul.append(el(doc, 'li', {}, `and ${warnings.length - 20} more in Differences`));
      box.append(ul);
    }
  }
  return box;
}

/** The veraPDF tab (AC-51, AC-54): never "no faults" for a result veraPDF did not give (D-123). */
export function verapdfPanel(doc: Document, result: ResultObject): DocumentFragment {
  const frag = doc.createDocumentFragment();
  const v = result.verapdf;
  if (!v) {
    frag.append(el(doc, 'p', { class: 'notice' }, VERAPDF_NOT_RUN));
    return frag;
  }
  if (!v.declared) frag.append(el(doc, 'p', { class: 'notice' }, VERAPDF_UNDECLARED));
  const dl = el(doc, 'dl', { class: 'fault-detail verapdf' });
  const row = (term: string, value: string) => dl.append(el(doc, 'dt', {}, term), el(doc, 'dd', {}, value));
  row('Validator', v.version);
  row('Profile', v.profile);
  row('Result', verapdfSummary(v));
  row('Failed rules', String(v.failedRules));
  frag.append(dl);
  if (v.clauses.length) {
    const n = Math.min(10, v.clauses.length);
    frag.append(el(doc, 'h3', { class: 'small-heading' }, n === 1 ? 'The failed clause' : `The ${n} most frequent failed clauses`));
    const ol = el(doc, 'ol', { class: 'clauses' });
    for (const c of v.clauses.slice(0, 10)) ol.append(el(doc, 'li', {}, `${c.specification} clause ${c.clause}, test ${c.testNumber}: ${c.description} (${c.failedChecks} failed ${c.failedChecks === 1 ? 'check' : 'checks'})`));
    frag.append(ol);
  }
  frag.append(el(doc, 'p', { class: 'muted' }, 'veraPDF checks the file against the rules of its profile. The verdict above puts its result beside the reading; neither is a certification.'));
  return frag;
}

/** The Not covered tab (AC-56). */
export function notCoveredPanel(doc: Document, result: ResultObject): HTMLElement {
  const ul = el(doc, 'ul', { class: 'not-covered' });
  for (const n of result.notCovered) ul.append(el(doc, 'li', {}, n));
  return ul;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const LANG_CODE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

/**
 * Each page's language in force, as the transcript takes it (`core/transcript.ts`, buildTranscript): the page's
 * own tree's top language, else page 1's. Built from the payload with the engine's exported `topLanguage`, so the
 * page labels a line with the language the transcript itself read (R7.1-1 a).
 */
export function pageLanguages(payload: Pick<Payload, 'structTrees'>): (page: number) => string | null {
  const trees = new Map<number, StructPage['tree']>();
  for (const s of payload.structTrees) if (!trees.has(s.p)) trees.set(s.p, s.tree);
  const docLang = topLanguage(trees.get(1) ?? payload.structTrees[0]?.tree ?? null);
  return (page) => topLanguage(trees.get(page) ?? null) ?? docLang;
}

/**
 * The language and direction a screen reader should read each transcript line in (Manager, acceptance/m3.md,
 * "For M7"): the page is English, so a Hebrew or Arabic line would be read in its voice. Only the lines of a
 * page's "Text:" section, which are the file's words, take a language: the page's language in force (from
 * `langOf`, else the Start line's), and inside a span the "[language: <code>]" marker's. A page starts where the
 * page number changes, with its "Structure:" line; its first "Text:" after that opens its text, and a later line
 * reading "Structure:" or "Text:" is the file's own words (R7.1-1 b). A file line that reads exactly
 * "[language: xx]" cannot be told from the grammar's marker without a field on the line (core/), and is taken as
 * one (D-156). Every text line reads its own direction (`dir="auto"`). The words of the lines are not changed.
 */
export function lineLanguages(lines: readonly Pick<Line, 'text' | 'page'>[], langOf?: (page: number) => string | null): ({ lang: string | null; dir: 'auto' } | null)[] {
  const code = (c: string | null | undefined) => (c && LANG_CODE.test(c) ? c : null);
  let start: string | null = null;
  let page: number | null = null;
  let phase: 'start' | 'structure' | 'text' = 'start';
  let current: string | null = null;
  return lines.map((l, i) => {
    if (i === 0) {
      const m = /^Language in the structure tree: (.+)$/.exec(l.text);
      if (m) {
        start = code(m[1]);
        return null;
      }
    }
    if (page === null || l.page !== page) {
      // A new page: its structure section first.
      page = l.page;
      phase = 'structure';
      current = langOf ? code(langOf(l.page)) : start;
      if (l.text === 'Structure:') return null;
    }
    if (phase === 'structure') {
      if (l.text === 'Text:') phase = 'text';
      return null;
    }
    const marker = /^\[language: (.+)\]$/.exec(l.text);
    if (marker) {
      current = code(marker[1]);
      return null;
    }
    return { lang: current, dir: 'auto' };
  });
}

/** The text "Copy transcript" puts on the clipboard: the shown lines as shown, with their pages (D-66). */
export function shownText(lines: Line[], total: number): string {
  const cut = cutNote(total);
  return `${lines.map((l) => `p. ${l.page}  ${l.text}`).join('\n')}${cut ? `\n${cut}` : ''}\n`;
}

/** Draws the result for `input`; returns the element, the result object it shows, and `dispose`, which frees its download addresses (R3.1-10). */
export function resultView(doc: Document, input: ResultInput, deps: ResultDeps = {}): { el: HTMLElement; result: ResultObject; dispose: () => void } {
  const transcript = buildTranscript(input.payload);
  const result = buildResult(input.payload, transcript, input.fileName, input.recordedAt);
  const section = el(doc, 'section', { class: input.recordedAt ? 'card result example' : 'card result', 'aria-labelledby': 'result-heading' });
  const heading = el(doc, 'h2', { id: 'result-heading', tabindex: '-1' }, input.title ?? `Reading of ${input.fileName}`);
  const viewer = el(doc, 'p', { class: 'viewer' }, input.recordedAt ? `Recorded on ${input.recordedAt} with ${result.viewer.label}` : result.viewer.label);
  section.append(heading, viewer, el(doc, 'p', { class: 'label' }, result.label), verdictBlock(doc, result));
  if (result.notes.length) {
    const ul = el(doc, 'ul', { class: 'notes' });
    for (const n of result.notes) ul.append(el(doc, 'li', {}, n));
    section.append(ul);
  }

  // Download report (AC-34): the JSON file and the Markdown file, each a link of its own (D-66).
  const dl = el(doc, 'details', { class: 'downloads' });
  dl.append(el(doc, 'summary', {}, 'Download report'));
  const links = el(doc, 'p', {});
  const objectUrl = deps.objectUrl ?? ((b: Blob) => URL.createObjectURL(b));
  const files: [string, string, string, string][] = [
    ['JSON file', reportName(input.fileName, 'json'), toJson(result), 'application/json'],
    ['Markdown file', reportName(input.fileName, 'md'), toMarkdown(result), 'text/markdown'],
  ];
  const made: string[] = [];
  let disposed = false;
  dl.addEventListener('toggle', () => {
    if (!dl.open || links.childElementCount || disposed) return;
    for (const [what, name, body, type] of files) {
      const href = objectUrl(new Blob([body], { type }));
      made.push(href);
      const a = el(doc, 'a', { href, download: name, class: 'button-link' }, `${what}: ${name}`);
      links.append(a, doc.createTextNode(' '));
    }
  });
  dl.append(links);
  section.append(dl);
  const save = deps.saveForm?.(result);
  if (save) section.append(save);

  // The tabs: Transcript, Differences, veraPDF and Not covered.
  const tabs = el(doc, 'div', { role: 'tablist', 'aria-label': 'Result' });
  const mkTab = (id: string, words: string, selected: boolean) =>
    el(doc, 'button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(selected), 'aria-controls': `panel-${id}`, tabindex: selected ? '0' : '-1' }, words);
  const mkPanel = (id: string, hidden: boolean) => {
    const p = el(doc, 'div', { role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}`, tabindex: '0' });
    p.hidden = hidden;
    return p;
  };
  const tab = mkTab('transcript', 'Transcript', true);
  const shownCount = counted(result.faults).length;
  const diffTab = mkTab('differences', shownCount ? `Differences (${shownCount})` : 'Differences', false);
  const veraTab = mkTab('verapdf', 'veraPDF', false);
  const ncTab = mkTab('not-covered', 'Not covered', false);
  tabs.append(tab, diffTab, veraTab, ncTab);
  const panel = mkPanel('transcript', false);
  const diffPanel = mkPanel('differences', true);
  diffPanel.append(differencesPanel(doc, result));
  const veraPanel = mkPanel('verapdf', true);
  veraPanel.append(verapdfPanel(doc, result));
  const ncPanel = mkPanel('not-covered', true);
  ncPanel.append(notCoveredPanel(doc, result));
  const pairs: [HTMLButtonElement, HTMLElement][] = [
    [tab, panel],
    [diffTab, diffPanel],
    [veraTab, veraPanel],
    [ncTab, ncPanel],
  ];
  const select = (i: number, focus: boolean) => {
    pairs.forEach(([t, p], k) => {
      t.setAttribute('aria-selected', String(k === i));
      t.tabIndex = k === i ? 0 : -1;
      p.hidden = k !== i;
    });
    if (focus) pairs[i][0].focus();
  };
  pairs.forEach(([t], i) => {
    t.addEventListener('click', () => select(i, false));
    t.addEventListener('keydown', (e) => {
      const to = e.key === 'ArrowRight' ? (i + 1) % pairs.length : e.key === 'ArrowLeft' ? (i - 1 + pairs.length) % pairs.length : e.key === 'Home' ? 0 : e.key === 'End' ? pairs.length - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      select(to, true);
    });
  });
  if (result.transcript.note) panel.append(el(doc, 'p', { class: 'notice transcript-note' }, result.transcript.note));
  const total = transcript.lines.length;
  const shown = transcript.lines.slice(0, SHOWN_LINES);
  const cut = cutNote(total);
  if (cut) panel.append(el(doc, 'p', { class: 'cut' }, cut));
  const copyStatus = el(doc, 'span', { class: 'muted copy-status', role: 'status' });
  const copyBtn = el(doc, 'button', { type: 'button', class: 'secondary' }, 'Copy transcript');
  const copy = deps.copy ?? ((t: string) => navigator.clipboard.writeText(t));
  copyBtn.addEventListener('click', () => {
    copy(shownText(shown, total)).then(
      () => (copyStatus.textContent = 'Copied.'),
      () => (copyStatus.textContent = 'Could not copy. Select the transcript and copy it instead.'),
    );
  });
  const bar = el(doc, 'p', { class: 'actions' });
  bar.append(copyBtn, doc.createTextNode(' '), copyStatus);
  panel.append(bar);
  const list = el(doc, 'ol', { class: 'transcript', 'aria-label': 'Transcript' });
  const frag = doc.createDocumentFragment();
  const langs = lineLanguages(shown, pageLanguages(input.payload));
  shown.forEach((l, i) => {
    const li = el(doc, 'li', {});
    const line = el(doc, 'span', { class: 'line' }, l.text);
    const ll = langs[i];
    if (ll) {
      line.dir = ll.dir;
      if (ll.lang) line.lang = ll.lang;
    }
    li.append(el(doc, 'span', { class: 'page' }, `p. ${l.page}`), line);
    frag.append(li);
  });
  list.append(frag);
  panel.append(list);
  section.append(tabs, panel, diffPanel, veraPanel, ncPanel);
  const revoke = deps.revokeUrl ?? ((u: string) => URL.revokeObjectURL(u));
  const dispose = () => {
    disposed = true;
    for (const u of made.splice(0)) revoke(u);
  };
  return { el: section, result, dispose };
}

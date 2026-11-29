/**
 * The result screen as milestone 3 builds it (SPEC section 4, Result): the
 * file, the viewer pair ("pdf.js <version> in Chromium <version>", AC-13,
 * AC-33), the "Simulated" sentence, the job's notes, "Download report"
 * (AC-34), the Transcript tab (AC-35, with the note of section 4 when the
 * viewer joined no tag to its text) and the Differences tab (AC-49). The
 * veraPDF and Not covered tabs, the verdict and "Save to history" come in
 * milestone 5. The tabs follow the ARIA tabs pattern: arrow keys, Home and
 * End move between them, and only the selected tab is in the tab order.
 */
import { buildResult, reportName, toJson, toMarkdown, type ResultObject } from '../core/report';
import { cutNote, SHOWN_LINES } from '../core/text';
import type { Payload } from '../core/payload';
import { buildTranscript, type Line } from '../core/transcript';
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
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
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
  section.append(heading, viewer, el(doc, 'p', { class: 'label' }, result.label));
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

  // The tabs (Transcript and Differences; milestone 5 adds veraPDF and Not covered).
  const tabs = el(doc, 'div', { role: 'tablist', 'aria-label': 'Result' });
  const tab = el(doc, 'button', { type: 'button', role: 'tab', id: 'tab-transcript', 'aria-selected': 'true', 'aria-controls': 'panel-transcript', tabindex: '0' }, 'Transcript');
  const counted = result.faults.length;
  const diffTab = el(doc, 'button', { type: 'button', role: 'tab', id: 'tab-differences', 'aria-selected': 'false', 'aria-controls': 'panel-differences', tabindex: '-1' }, counted ? `Differences (${counted})` : 'Differences');
  tabs.append(tab, diffTab);
  const panel = el(doc, 'div', { role: 'tabpanel', id: 'panel-transcript', 'aria-labelledby': 'tab-transcript', tabindex: '0' });
  const diffPanel = el(doc, 'div', { role: 'tabpanel', id: 'panel-differences', 'aria-labelledby': 'tab-differences', tabindex: '0', hidden: '' });
  diffPanel.append(differencesPanel(doc, result, !input.payload.tagged));
  const pairs: [HTMLButtonElement, HTMLElement][] = [
    [tab, panel],
    [diffTab, diffPanel],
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
  for (const l of shown) {
    const li = el(doc, 'li', {});
    li.append(el(doc, 'span', { class: 'page' }, `p. ${l.page}`), el(doc, 'span', { class: 'line' }, l.text));
    frag.append(li);
  }
  list.append(frag);
  panel.append(list);
  section.append(tabs, panel, diffPanel);
  const revoke = deps.revokeUrl ?? ((u: string) => URL.revokeObjectURL(u));
  const dispose = () => {
    disposed = true;
    for (const u of made.splice(0)) revoke(u);
  };
  return { el: section, result, dispose };
}

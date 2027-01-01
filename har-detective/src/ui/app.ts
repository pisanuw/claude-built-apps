/**
 * DOM layer: wires the drop zone, findings list, waterfall, and export
 * buttons to the pure core modules. Deliberately free of analysis logic so
 * everything interesting stays unit-testable in src/core.
 */

import { parseHar, HarParseError } from '../core/har';
import { analyze } from '../core/analyze';
import { toMarkdown } from '../core/report';
import { waterfallSvg, evidenceStrip, omittedRows, PHASES, phaseClass, typeClass, AXIS_HEIGHT } from '../core/waterfall';
import { sampleHarText } from '../core/sample';
import { formatBytes, formatMs } from '../core/format';
import type { Analysis, Finding, ParsedHar, ResourceType } from '../core/types';

interface State {
  parsed: ParsedHar | null;
  analysis: Analysis | null;
  sourceName: string;
  hiddenTypes: Set<ResourceType>;
  highlight: Set<number> | null;
}

const state: State = {
  parsed: null,
  analysis: null,
  sourceName: '',
  hiddenTypes: new Set(),
  highlight: null,
};

const ALL_TYPES: ResourceType[] = ['document', 'script', 'stylesheet', 'image', 'font', 'xhr', 'media', 'other'];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function el<T extends HTMLElement>(sel: string): T {
  return document.querySelector(sel) as T;
}

/** Text from the rules, which writes header values and code between backticks. */
function rich(s: string): string {
  return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** A chain of addresses in an explanation, shortened on the page past a dozen; the Markdown report keeps them all. */
function shorten(s: string): string {
  const links = s.split(' → ');
  return links.length <= 12 ? s : [...links.slice(0, 8), `… ${links.length - 9} more …`, links.at(-1)].join(' → ');
}

/** The mark: a magnifier over three requests, the middle one marked. Flat, and decorative beside the name. */
export const MARK = `<svg class="mark" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false">
  <circle cx="14" cy="14" r="11.5" class="mark-lens"/><path d="m22.5 22.5 7 7" class="mark-handle"/>
  <rect x="7" y="8.5" width="7" height="3" class="mark-bar"/><rect x="10" y="12.5" width="9" height="3" class="mark-hit"/><rect x="15" y="16.5" width="6" height="3" class="mark-bar"/>
</svg>`;

/** The chevron that says a finding opens. */
const CHEVRON =
  '<svg class="chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>';

export function initApp(root: HTMLElement): void {
  state.parsed = null;
  state.analysis = null;
  root.innerHTML = `
    <header>
      <div class="title-row"><h1>${MARK}HAR Detective</h1><hw-theme-toggle></hw-theme-toggle></div>
      <p class="tagline">See what slowed a page down, and how to fix it</p>
    </header>
    <main>
      <div class="intake">
        <div class="pick">
          <p class="intro">A HAR file is your browser’s own record of every request a page made. Drop one here and get
          a waterfall plus a ranked, plain-English performance report.</p>
          <div class="dropzone" id="dropzone" role="button" tabindex="0">
            <p><span class="short">Choose a .har file</span> <span class="full"><strong>Drop a .har file here</strong> or click to choose one</span></p>
            <p class="hint">To get one: DevTools&nbsp;→ Network&nbsp;→ right-click&nbsp;→ “Save&nbsp;all&nbsp;as&nbsp;HAR”</p>
          </div>
          <div class="said">
            <p class="note" id="reading" role="status"></p>
            <div id="error" role="alert"></div>
          </div>
          <div class="actions">
            <button class="primary" id="sample-btn">Try the sample session</button>
            <span class="note" data-sample>A synthetic e-commerce session that trips every detector.</span>
          </div>
          <input type="file" id="file-input" accept=".har,application/json" hidden />
          <p class="how">To get a HAR file, on a computer: DevTools&nbsp;→ Network&nbsp;→ right-click&nbsp;→ “Save&nbsp;all&nbsp;as&nbsp;HAR”</p>
          <p class="privacy">Fully client-side: the HAR file is parsed in your browser and never uploaded anywhere.
          Every finding comes from deterministic rules, so the same file always yields the same report.</p>
        </div>
        <figure class="preview" id="preview"></figure>
      </div>
      <div id="results"></div>
    </main>
    <footer>
      Built as a deterministic, offline take on “AI-powered HAR analysis”: the pattern detectors are
      hand-written rules, so no API keys and none of your HAR data leaves the page.
      <a href="https://github.com/pisanuw/Claude-capstone/tree/main/har-detective">Source on GitHub</a>.
    </footer>
  `;

  const dropzone = el<HTMLDivElement>('#dropzone');
  const fileInput = el<HTMLInputElement>('#file-input');

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // Space would also scroll the page, which a real button does not do; a held key opens one chooser.
    e.preventDefault();
    if (!e.repeat) fileInput.click();
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) void loadFile(file);
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void loadFile(file);
    fileInput.value = '';
  });
  el<HTMLButtonElement>('#sample-btn').addEventListener('click', () => {
    latest++;
    el<HTMLElement>('#reading').textContent = '';
    loadText(sampleHarText(), 'sample-session.har');
  });

  renderPreview();
  // Both drawings are made for the width they have. A phone also sends this event when its address bar folds away,
  // and a drawing made again then would lose its sideways scroll.
  let width = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    renderPreview();
    renderWaterfall();
  });
}

/**
 * The first screen's example: the sample session run through the same parser,
 * rules and waterfall as a dropped file, with one finding marked on it. Nothing
 * in it is written by hand.
 */
function renderPreview(): void {
  const box = el<HTMLElement>('#preview');
  const { entries } = parseHar(sampleHarText());
  const { findings, stats } = analyze(entries);
  const rank = findings.findIndex((f) => f.detector === 'repeated-calls');
  const f = findings[rank];
  const room = box.clientWidth || 640;
  // On a phone the whole session, its marked finding included, fits the first screen.
  const rowHeight = room < 480 ? 9 : 12;
  const svg = waterfallSvg(entries, {
    width: Math.max(240, room),
    rowHeight,
    labelWidth: 0,
    highlight: new Set(f.entries),
  });
  const key = (['connect', 'wait', 'receive'] as const)
    .map((k) => `<span class="key"><span class="swatch ${phaseClass(k)}"></span>${k}</span>`)
    .join(' ');
  box.innerHTML = `
    <figcaption>
      <strong>Sample session: ${stats.requestCount} requests, ${findings.length} findings</strong>
      <span><span class="key-intro">Each bar is one request:</span> ${key}</span>
    </figcaption>
    <div class="preview-chart">
      <div aria-hidden="true">${svg}</div>
      <div class="preview-note">
        <p>${esc(f.title.replace(entries[f.entries[0]].origin, ''))}</p>
        <p class="note"><span class="count">Finding ${rank + 1} of ${findings.length},</span> ${impactText(f)}</p>
      </div>
    </div>
    <p class="preview-fix"><strong>Fix:</strong> ${rich(f.remediation)}</p>`;
  // The note sits on the marked rows, in the part of them that is still empty when they start.
  const note = box.querySelector<HTMLElement>('.preview-note')!;
  note.style.top = `${AXIS_HEIGHT + f.entries[0] * rowHeight}px`;
  note.style.height = `${f.entries.length * rowHeight}px`;
  fitNote();
  noteSize?.disconnect();
  for (const p of note.children) noteSize?.observe(p);
}

/**
 * The note lies on the marker while it clears the marked bars and the marker's edges. With a wide system font, or
 * the reader's own text size or spacing, it may not: then it is said shorter, and if that does not fit either, it
 * goes above the chart on a marker of its own.
 */
function fitNote(): void {
  const note = el<HTMLElement>('.preview-note');
  // Measured with the note on the marker: above the chart it moves the bars down.
  note.classList.remove('short', 'apart');
  const bars = [...document.querySelectorAll('#preview .wf-marked g rect')].map((r) => r.getBoundingClientRect());
  const fits = (): boolean => {
    const band = note.getBoundingClientRect();
    return [...note.children].every((p) => {
      const t = p.getBoundingClientRect();
      return (
        t.top >= band.top - 1 &&
        t.bottom <= band.bottom + 1 &&
        bars.every((b) => t.right + 4 < b.left || t.left > b.right || t.bottom <= b.top || t.top >= b.bottom)
      );
    });
  };
  if (fits()) return;
  note.classList.add('short');
  if (!fits()) note.classList.replace('short', 'apart');
}

/** Sees the reader change the text's size or spacing after the page is drawn. */
const noteSize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitNote);

/** What fixing a finding could save, as the rules estimate it. */
function impactText(f: Finding): string {
  const parts: string[] = [];
  if (f.wastedBytes) parts.push(`~${formatBytes(f.wastedBytes)}`);
  if (f.wastedMs) parts.push(`~${formatMs(f.wastedMs)}`);
  return parts.length > 0 ? `${parts.join(' · ')} avoidable` : '';
}

/** Counts the files opened, so that a slow one cannot replace, or speak over, one chosen after it. */
let latest = 0;

async function loadFile(file: File): Promise<void> {
  const mine = ++latest;
  const reading = el<HTMLElement>('#reading');
  // A large file takes a moment; the line says which one and how large.
  reading.textContent = `Reading ${file.name} (${formatBytes(file.size)})…`;
  let text: string | null = null;
  try {
    text = await file.text();
  } catch {
    // A folder, a file moved or locked since it was chosen, or one too large for the browser to hold as text.
  }
  if (mine !== latest) return;
  reading.textContent = '';
  if (text !== null) return loadText(text, file.name);
  showError(
    file.name,
    file.size > LARGE_FILE
      ? `The browser could not open it. At ${formatBytes(file.size)} it may be too large: record a shorter session.`
      : 'The browser could not open it. Choose the .har file itself, not a folder.',
  );
}

/** From here a file that fails may simply be too large (a browser's own limit for one text is about 512 MB). */
const LARGE_FILE = 200 * 1024 * 1024;
/** And so may a session of this many requests. */
const LARGE_SESSION = 50_000;

/** What to say when reading fails for a reason of ours, not of the file's. */
function unexpected(text: string): string {
  const count = state.parsed?.entries.length ?? 0;
  if (count < LARGE_SESSION && text.length < LARGE_FILE) return 'Unexpected error while reading this file.';
  const size = count > 0 ? `${count} requests (${formatBytes(text.length)})` : formatBytes(text.length);
  return `This session may be too large for the page: ${size}. Record a shorter one and try again.`;
}

/** The page's length changes with a report or an error: on a phone the new thing could end up off the screen. */
function bringIntoView(node: HTMLElement): void {
  const { top, bottom } = node.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight) node.scrollIntoView({ block: 'start' });
}

/** Back to the first screen, with what went wrong beside the way in. */
function showError(name: string, message: string): void {
  state.parsed = null;
  state.analysis = null;
  el<HTMLDivElement>('#results').innerHTML = '';
  const app = el<HTMLElement>('#app');
  app.classList.remove('has-report');
  renderPreview();
  el<HTMLDivElement>('#error').innerHTML =
    `<div class="error"><p><strong>${esc(name)} was not read.</strong></p><p>${esc(message)}</p></div>`;
  bringIntoView(el('#error'));
}

function loadText(text: string, name: string): void {
  el<HTMLDivElement>('#error').innerHTML = '';
  state.parsed = null;
  try {
    state.parsed = parseHar(text);
    state.analysis = analyze(state.parsed.entries);
    state.sourceName = name;
    state.hiddenTypes = new Set();
    state.highlight = null;
    el<HTMLElement>('#app').classList.add('has-report');
    renderResults();
    bringIntoView(el('.report-title'));
  } catch (err) {
    showError(name, err instanceof HarParseError ? err.message : unexpected(text));
  }
}

function renderResults(): void {
  const { parsed, analysis } = state;
  if (!parsed || !analysis) return;
  const { stats, findings } = analysis;

  const warnings =
    parsed.warnings.length > 0
      ? `<p class="note">${parsed.warnings.length} malformed entr${parsed.warnings.length === 1 ? 'y was' : 'ies were'} skipped.</p>`
      : '';

  const statCards = [
    [String(stats.requestCount), 'requests'],
    [String(stats.originCount), 'origins'],
    [formatBytes(stats.totalTransfer), 'transferred'],
    [formatMs(stats.duration), 'duration'],
    [String(stats.errorCount), 'failed'],
    [String(findings.length), 'findings'],
  ]
    .map(([v, l]) => `<div class="stat"><div class="value">${esc(v)}</div><div class="label">${l}</div></div>`)
    .join('');

  const findingCards =
    findings.length === 0
      ? `<div class="panel clean"><p><strong>No issues detected.</strong> This is a clean session: no rule marked any of its requests.</p>
          ${evidenceStrip(parsed.entries, stats.duration, false)}</div>`
      : findings
          .map((f, i) => {
            const requests = f.entries
              .slice(0, 6)
              .map((idx) => {
                const e = parsed.entries[idx];
                return `<li><span class="req">${esc(`${e.method} ${e.url}`)}</span> <span class="num">${e.status || 'no response'}</span> <span class="num">${formatBytes(e.transferSize)}</span> <span class="num">${formatMs(e.time)}</span></li>`;
              })
              .join('');
            const more = f.entries.length > 6 ? `<li>…and ${f.entries.length - 6} more</li>` : '';
            return `
              <details class="finding" ${i === 0 ? 'open' : ''}>
                <summary>
                  <span class="rank">${i + 1}</span>
                  <span class="badge ${f.severity}">${f.severity}</span>
                  <span class="finding-title">${esc(f.title)}</span>
                  <span class="impact">${impactText(f)}</span>
                  ${evidenceStrip(f.entries.map((idx) => parsed.entries[idx]), stats.duration)}
                  ${CHEVRON}
                </summary>
                <div class="body">
                  <p>${rich(shorten(f.explanation))}</p>
                  <div class="fix"><strong>Fix:</strong> ${rich(f.remediation)}</div>
                  <button data-highlight="${i}">Show in waterfall</button>
                  <ul class="requests">${requests}${more}</ul>
                </div>
              </details>`;
          })
          .join('');

  const typeFilters = ALL_TYPES.filter((t) => parsed.entries.some((e) => e.type === t))
    .map(
      (t) => `
        <label><input type="checkbox" data-type="${t}" ${state.hiddenTypes.has(t) ? '' : 'checked'} />
        <span class="swatch ${typeClass(t)}"></span>${t}</label>`,
    )
    .join('');

  const legend = PHASES.map((k) => `<span><span class="swatch ${phaseClass(k)}"></span>${k}</span>`).join('');

  el<HTMLDivElement>('#results').innerHTML = `
    <h2 class="report-title">Report on ${esc(state.sourceName)}</h2>
    <p class="narrative">${esc(analysis.narrative)}</p>
    ${warnings}
    <div class="stat-grid">${statCards}</div>
    <div class="actions">
      <button class="primary" id="copy-md">Copy Markdown report</button>
      <button id="download-md">Download report.md</button>
      <span class="note" id="copy-status" role="status"></span>
    </div>
    <h2>Findings</h2>
    ${findings.length > 0 ? `<p class="note">Most severe first. The marks show when in the ${formatMs(stats.duration)} session each one’s requests ran.</p>` : ''}
    <div id="findings">${findingCards}</div>
    <h2>Waterfall</h2>
    <div class="filters" id="type-filters">${typeFilters}
      <button id="clear-highlight" hidden>Clear highlight</button>
    </div>
    <div class="legend">${legend}</div>
    <p class="note" id="omitted"></p>
    <div class="waterfall-scroll" id="waterfall" tabindex="0" role="region" aria-label="Waterfall"></div>
  `;

  el<HTMLDivElement>('#type-filters').addEventListener('change', (e) => {
    const cb = e.target as HTMLInputElement;
    const t = cb.dataset.type as ResourceType | undefined;
    if (!t) return;
    if (cb.checked) state.hiddenTypes.delete(t);
    else state.hiddenTypes.add(t);
    renderWaterfall();
  });
  el<HTMLDivElement>('#findings').addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-highlight]') as HTMLButtonElement | null;
    if (!btn) return;
    const f = findings[Number(btn.dataset.highlight)];
    state.highlight = new Set(f.entries);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    renderWaterfall();
    const box = el<HTMLDivElement>('#waterfall');
    const marked = [...box.querySelectorAll('.wf-marked')];
    // In a long session the marked rows can be far below the waterfall's top: then go to the first of them.
    const below = (marked.at(-1)?.getBoundingClientRect().bottom ?? 0) - box.getBoundingClientRect().top > window.innerHeight;
    (below ? marked[0] : box).scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: below ? 'center' : 'start' });
  });
  el<HTMLButtonElement>('#clear-highlight').addEventListener('click', () => {
    state.highlight = null;
    renderWaterfall();
  });
  el<HTMLButtonElement>('#copy-md').addEventListener('click', () => {
    const say = (text: string): void => {
      el<HTMLSpanElement>('#copy-status').textContent = text;
    };
    navigator.clipboard.writeText(markdown()).then(
      () => say('Copied'),
      () => say('The browser did not allow copying. Use “Download report.md” instead.'),
    );
  });
  el<HTMLButtonElement>('#download-md').addEventListener('click', () => {
    const blob = new Blob([markdown()], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'har-detective-report.md';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  renderWaterfall();
}

function markdown(): string {
  return toMarkdown(state.analysis!, state.parsed!.entries, state.sourceName);
}

function renderWaterfall(): void {
  const { parsed } = state;
  if (!parsed) return;
  const types = new Set(ALL_TYPES.filter((t) => !state.hiddenTypes.has(t)));
  const box = el<HTMLDivElement>('#waterfall');
  // It fills its panel; a narrow screen gets a shorter names' column and scrolls sideways for the rest.
  const room = box.clientWidth || 960;
  const narrow = room < 700;
  const opts = {
    types,
    highlight: state.highlight ?? undefined,
    rowHeight: 24,
    width: Math.max(narrow ? 640 : 960, room),
    ...(narrow ? { labelWidth: 196, labelChars: 20 } : {}),
  };
  const none = !parsed.entries.some((e) => types.has(e.type));
  box.innerHTML = none ? '<p class="note">Nothing to draw: no request type is ticked.</p>' : waterfallSvg(parsed.entries, opts);
  const omitted = omittedRows(parsed.entries, opts);
  const notes = [];
  if (omitted > 0) notes.push(`${omitted} additional rows are not drawn (400-row cap); the report still covers them.`);
  if (state.highlight && !none && !box.querySelector('.wf-marked')) notes.push('None of this finding’s requests is among the rows drawn.');
  el<HTMLParagraphElement>('#omitted').textContent = notes.join(' ');
  el<HTMLButtonElement>('#clear-highlight').hidden = state.highlight === null;
}

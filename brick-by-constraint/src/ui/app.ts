/**
 * The page, milestone 1 (AC-11 to AC-16): "Start from" the samples, the layer
 * text box, "Make bricks", and the result: the brick count, the layer view,
 * the parts list and the two downloads. No sign-in is needed; the sign-in
 * controls sit at the right of the top bar after the theme switch.
 *
 * The page holds a pair (SPEC section 4, "The page's pair"): the model and
 * its tiling, or no tiling. Any change to the model (typing, another sample)
 * clears the tiling and everything made from it, and a "Make bricks" still
 * on its way when the model changes is dropped.
 */
import { parseLayerText, type ParseError } from '../core/layer-text';
import { toLDraw, safeFileName } from '../core/ldraw';
import { formatCount, sizeText, type Model } from '../core/model';
import { partsCsv, partsList, partsTotal } from '../core/parts';
import { PALETTE } from '../core/palette';
import { tileGreedy, validateTiling, type Brick } from '../core/tiling';
import { SAMPLES, type Sample } from '../samples';
import { el } from './dom';
import { mountLayerView, type LayerView } from './layer-view';
import { madeText, STATES } from './states';

export const APP_NAME = 'Brick by Constraint';
export const PROMISE =
  'Turn a shape made of cubes into standard bricks you can buy and snap together. See it layer by layer, and get a parts list and a file for LDraw programs. No sign-in needed.';
export const MAKE_BRICKS = 'Make bricks';
export const LDRAW_BUTTON = 'LDraw file';
export const CSV_BUTTON = 'Parts list (CSV)';
/** The name of a model typed from scratch. */
export const DEFAULT_NAME = 'Model';

export interface AppOptions {
  /** Draws the sign-in controls into the element; null or absent when the build has no Supabase values. */
  readonly mountSignIn?: ((el: HTMLElement) => void) | null;
  /** Saves a file for the visitor; default a link with `download`. */
  readonly download?: (fileName: string, type: string, text: string) => void;
  /** Lets the page paint "Making bricks..." before the work; default one task later. */
  readonly yieldToPage?: () => Promise<void>;
  /** The tiler; default `tileGreedy` (tests pass one that fails). */
  readonly tile?: (m: Model) => Brick[];
}

export interface AppHandle {
  /** The model and its bricks as the page holds them (tests). */
  state(): { model: Model | null; bricks: Brick[] | null; name: string };
  /** Resolves when the last "Make bricks" has finished (tests). */
  settled(): Promise<void>;
}

/** Saves text as a file through a temporary link. */
export function downloadText(fileName: string, type: string, text: string, doc: Document = document): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function errorText(e: ParseError): string {
  return `Line ${e.line}: ${e.message} ${STATES.workspace.unchanged}`;
}

export function mountApp(root: HTMLElement, opts: AppOptions = {}): AppHandle {
  const download = opts.download ?? ((f: string, t: string, s: string) => downloadText(f, t, s));
  const yieldToPage = opts.yieldToPage ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
  const tile = opts.tile ?? tileGreedy;

  // ---- The top bar: the name, the theme switch, then sign-in at the right.
  const signin = el('div', { id: 'signin', role: 'region', 'aria-label': 'Account' });
  const header = el('header', { class: 'top-bar' }, el('h1', { text: APP_NAME }), el('div', { class: 'top-actions' }, el('hw-theme-toggle' as 'div'), signin));

  // ---- Start from: the samples.
  const sampleList = el('ul', { class: 'samples', 'aria-labelledby': 'start-heading' });
  for (const s of SAMPLES) {
    const b = el('button', { type: 'button', class: 'sample', 'data-sample': s.id, 'aria-describedby': `sample-${s.id}` }, s.name);
    sampleList.append(el('li', {}, b, el('span', { id: `sample-${s.id}`, class: 'sample-note', text: s.description })));
    b.addEventListener('click', () => pickSample(s));
  }
  const start = el('section', { class: 'start', 'aria-labelledby': 'start-heading' }, el('h2', { id: 'start-heading', text: 'Start from' }), sampleList);

  // ---- The model: its words, the layer text and "Make bricks".
  const modelStatus = el('p', { id: 'model-status', class: 'model-status', role: 'status', text: STATES.workspace.empty });
  const hint = el('p', {
    id: 'layer-text-hint',
    class: 'hint',
    text: 'A "layer 0" line starts the bottom layer, then its rows, the north row first. Use . for an empty cell, and 1 to 9 or a to g for the 16 colours.',
  });
  const textBox = el('textarea', { id: 'layer-text', class: 'layer-text', rows: 12, spellcheck: 'false', autocomplete: 'off', 'aria-describedby': 'layer-text-hint model-status' });
  const make = el('button', { type: 'button', id: 'make', class: 'primary', disabled: true, text: MAKE_BRICKS });
  const editor = el(
    'section',
    { class: 'editor', 'aria-labelledby': 'model-heading' },
    el('h2', { id: 'model-heading', text: 'Your model' }),
    modelStatus,
    el('label', { for: 'layer-text', text: 'Layer text' }),
    hint,
    textBox,
    el('p', { class: 'actions' }, make),
  );

  // ---- The result.
  const resultsStatus = el('p', { id: 'results-status', class: 'results-status', role: 'status', text: STATES.results.empty });
  const result = el('div', { id: 'result', class: 'result', hidden: true });
  const results = el('section', { class: 'results', 'aria-labelledby': 'results-heading' }, el('h2', { id: 'results-heading', text: 'Bricks' }), resultsStatus, result);

  const main = el('main', {}, el('p', { class: 'promise', text: PROMISE }), el('div', { class: 'workspace' }, el('div', { class: 'side' }, start, editor), results));
  root.replaceChildren(header, main);
  opts.mountSignIn?.(signin);

  // ---- The pair.
  let model: Model | null = null;
  let bricks: Brick[] | null = null;
  let name = DEFAULT_NAME;
  /** Moves on every change of the model, so a late "Make bricks" can tell it is stale. */
  let generation = 0;
  let view: LayerView | null = null;
  let pending: Promise<void> = Promise.resolve();

  const clearBricks = (): void => {
    generation += 1;
    bricks = null;
    view?.destroy();
    view = null;
    result.replaceChildren();
    result.hidden = true;
    resultsStatus.textContent = STATES.results.empty;
  };

  /** Reads the text box; a valid text becomes the model, an invalid one leaves the model as it was. */
  const readText = (): void => {
    clearBricks();
    const text = textBox.value;
    if (text.trim() === '') {
      model = null;
      name = DEFAULT_NAME;
      modelStatus.textContent = STATES.workspace.empty;
      modelStatus.classList.remove('error');
      make.disabled = true;
      return;
    }
    const r = parseLayerText(text);
    if (r.ok) {
      model = r.model;
      modelStatus.textContent = sizeText(r.model);
      modelStatus.classList.remove('error');
      make.disabled = false;
    } else {
      modelStatus.textContent = errorText(r.error);
      modelStatus.classList.add('error');
      // What the box holds is not a model, so there is nothing to make bricks of.
      make.disabled = true;
    }
  };

  function pickSample(s: Sample): void {
    textBox.value = s.text;
    name = s.name;
    readText();
  }

  textBox.addEventListener('input', readText);

  const showResult = (m: Model, list: Brick[]): void => {
    const rows = partsList(list);
    view = mountLayerView(list, m);
    const table = el(
      'table',
      { class: 'parts' },
      el('caption', { class: 'visually-hidden', text: 'Parts list' }),
      el('thead', {}, el('tr', {}, ...['Part', 'Description', 'Colour', 'Colour code', 'Count'].map((h) => el('th', { scope: 'col', text: h })))),
      el(
        'tbody',
        {},
        ...rows.map((r) => {
          const swatch = el('span', { class: 'swatch', 'aria-hidden': 'true' });
          swatch.style.background = PALETTE.find((p) => p.code === r.colourCode)?.hex ?? 'transparent';
          return el(
            'tr',
            {},
            el('td', { text: r.part }),
            el('td', { text: r.description }),
            el('td', {}, swatch, r.colour),
            el('td', { class: 'num', text: r.colourCode }),
            el('td', { class: 'num', text: r.count }),
          );
        }),
      ),
      el('tfoot', {}, el('tr', {}, el('th', { scope: 'row', colspan: 4, text: 'Total' }), el('td', { class: 'num', text: partsTotal(rows) }))),
    );
    const fileBase = safeFileName(name);
    const ldraw = el('button', { type: 'button', class: 'download', text: LDRAW_BUTTON });
    const csv = el('button', { type: 'button', class: 'download', text: CSV_BUTTON });
    ldraw.addEventListener('click', () => download(`${fileBase}.ldr`, 'application/octet-stream', toLDraw(list, name)));
    csv.addEventListener('click', () => download(`${fileBase}-parts.csv`, 'text/csv', partsCsv(rows)));
    result.replaceChildren(
      el('h3', { text: 'Layers' }),
      view.element,
      el('h3', { text: 'Parts list' }),
      el('div', { class: 'table-wrap' }, table),
      el('h3', { text: 'Downloads' }),
      el('p', { class: 'downloads' }, ldraw, csv),
    );
    result.hidden = false;
    view.redraw();
    resultsStatus.textContent = madeText(list.length, formatCount);
  };

  const makeBricks = async (): Promise<void> => {
    const m = model;
    if (!m) return;
    const gen = generation;
    resultsStatus.textContent = STATES.results.loading;
    make.disabled = true;
    await yieldToPage();
    if (gen !== generation || m !== model) return;
    make.disabled = false;
    let list: Brick[];
    try {
      list = tile(m);
      if (!validateTiling(m, list).ok) throw new Error('not a tiling');
    } catch {
      resultsStatus.textContent = STATES.results.error;
      return;
    }
    bricks = list;
    showResult(m, list);
  };
  make.addEventListener('click', () => {
    pending = makeBricks();
  });

  return {
    state: () => ({ model, bricks, name }),
    settled: () => pending,
  };
}

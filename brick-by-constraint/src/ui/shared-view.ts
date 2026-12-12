/**
 * A shared model, `#/s/<code>` (AC-60, AC-61, AC-62): what anyone with the link sees, signed in or not. The page
 * reads the model through `shared_model`, checks every field of the answer (`readSharedPayload`) and shows the
 * check, the flags, the steps, the parts and the downloads computed from the shared tiling, never from the stored
 * `metrics`. It shows no author. "Open a copy" puts the model and its tiling in the editor as a new model; "I built
 * this" counts once for the page view. Every text from the database goes in with `textContent`.
 */
import { parseLayerText } from '../core/layer-text';
import { toLDraw, safeFileName } from '../core/ldraw';
import type { Model } from '../core/model';
import { partsCsv, partsList } from '../core/parts';
import { checkModel } from '../core/stability';
import { buildSteps } from '../core/steps';
import { readBrickText, tileGreedy, type Brick } from '../core/tiling';
import { fieldsProblem, type SharedReader, type SharedRow } from '../lib/models';
import { el } from './dom';
import { mountIsoView, type IsoViewHandle } from './iso';
import { flagsContent, partsTable, summaryContent } from './result-parts';
import { BUILT_THANKS, STATES } from './states';
import { mountStepsView, type StepsView } from './steps-view';

export const OPEN_COPY = 'Open a copy';
export const MAKE_YOUR_OWN = 'Make your own';
export const I_BUILT_THIS = 'I built this';

/** A share code: 16 hexadecimal characters (AC-21). Anything else is not asked for. */
export const isShareCode = (code: string): boolean => /^[0-9a-f]{16}$/.test(code);

/** What the page shows of a shared model, once every field has passed its check. */
export interface SharedPayload {
  readonly name: string;
  readonly text: string;
  readonly model: Model;
  readonly bricks: Brick[];
  readonly settings: unknown;
}

const isObject = (x: unknown): boolean => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * The checks of AC-61 on what a link returns: the types, the name's and the texts' limits (AC-20), the layer text
 * (at most 48 a side and 8,000 cells, `parseLayerText`) and the tiling against it (in the grid, known kinds, no
 * overlap, no gap, `readBrickText`). Null when any fails. A model shared without bricks gets the greedy tiling
 * (D-82). Never throws.
 */
export function readSharedPayload(row: SharedRow | unknown): SharedPayload | null {
  try {
    if (!isObject(row)) return null;
    const r = row as Record<string, unknown>;
    const { name, voxels, bricks } = r;
    if (typeof name !== 'string' || typeof voxels !== 'string' || typeof bricks !== 'string') return null;
    if (!isObject(r.metrics) || !isObject(r.settings)) return null;
    if (fieldsProblem({ name, voxels, bricks })) return null;
    const m = parseLayerText(voxels);
    if (!m.ok) return null;
    let list: Brick[];
    if (bricks === '') list = tileGreedy(m.model);
    else {
      const b = readBrickText(bricks, m.model);
      if (!b.ok) return null;
      list = b.bricks;
    }
    return { name, text: voxels, model: m.model, bricks: list, settings: r.settings };
  } catch {
    return null;
  }
}

export interface SharedViewDeps {
  /** The reader of shared models; null in a build without the Supabase values. */
  reader(): SharedReader | null;
  /** "Open a copy": the model and its tiling into the editor as a new model. */
  openCopy(p: SharedPayload): void;
  download(fileName: string, type: string, text: string): void;
  track(name: string, props: Record<string, string>): void;
  /** The document's title for the model shown (null: the app's own). */
  setTitle(name: string | null): void;
}

export interface SharedView {
  readonly element: HTMLElement;
  /** Shows the model of this code; loads it only when it is not the one shown. */
  show(code: string): void;
  /** Leaves the page: the views are taken down and the title goes back. */
  clear(): void;
  /** Resolves when the last read has finished (tests). */
  settled(): Promise<void>;
}

export function mountSharedView(deps: SharedViewDeps): SharedView {
  const heading = el('h2', { id: 'shared-heading', text: 'A shared model', tabindex: -1 });
  const status = el('p', { id: 'shared-status', class: 'shared-status', role: 'status' });
  const retry = el('button', { type: 'button', text: 'Try again', hidden: true });
  const body = el('div', { class: 'shared-body', hidden: true });
  const element = el('section', { id: 'shared', class: 'shared-screen', 'aria-labelledby': 'shared-heading', hidden: true }, heading, status, retry, body);
  let code: string | null = null;
  let seq = 0;
  let pending: Promise<void> = Promise.resolve();
  let iso: IsoViewHandle | null = null;
  let steps: StepsView | null = null;

  const takeDown = (): void => {
    iso?.destroy();
    steps?.destroy();
    iso = null;
    steps = null;
    body.replaceChildren();
    body.hidden = true;
  };

  const say = (text: string, canRetry = false): void => {
    takeDown();
    heading.textContent = 'A shared model';
    deps.setTitle(null);
    status.textContent = text;
    retry.hidden = !canRetry;
  };

  const draw = (p: SharedPayload): void => {
    takeDown();
    heading.textContent = p.name;
    deps.setTitle(p.name);
    status.textContent = '';
    retry.hidden = true;
    const check = checkModel(p.model, p.bricks);
    const st = buildSteps(p.bricks);
    const rows = partsList(p.bricks);
    const flags = check.statuses.status.map((s, i) => (s === 'floating' ? 'floating' : s === 'hung' ? 'hung' : check.statuses.weak[i] ? 'weak' : null));
    // "I built this": once for this page view, nothing stored (AC-62).
    const built = el('button', { type: 'button', class: 'built', text: I_BUILT_THIS });
    built.addEventListener('click', () => {
      deps.track('built', { from: 'shared' });
      built.textContent = BUILT_THANKS;
      built.disabled = true;
    });
    const copy = el('button', { type: 'button', class: 'primary', text: OPEN_COPY });
    copy.addEventListener('click', () => deps.openCopy(p));
    const own = el('a', { href: '#/', class: 'button-link', text: MAKE_YOUR_OWN });
    iso = mountIsoView(p.bricks, p.model, { flags });
    const ldraw = el('button', { type: 'button', class: 'download', text: 'LDraw file' });
    const csv = el('button', { type: 'button', class: 'download', text: 'Parts list (CSV)' });
    ldraw.addEventListener('click', () => {
      deps.download(`${safeFileName(p.name)}.ldr`, 'application/octet-stream', toLDraw(p.bricks, p.name));
      deps.track('ldraw_downloaded', { from: 'shared' });
    });
    csv.addEventListener('click', () => {
      deps.download(`${safeFileName(p.name)}-parts.csv`, 'text/csv', partsCsv(rows));
      deps.track('csv_downloaded', { from: 'shared' });
    });
    let stepsBox: HTMLElement;
    if (st.ok) {
      steps = mountStepsView(st.steps, p.model);
      stepsBox = steps.element;
    } else stepsBox = el('p', { class: 'steps-error', text: STATES.steps.error });
    body.append(
      el('p', { class: 'actions shared-actions' }, copy, own, built),
      el('div', { class: 'summary-card', role: 'group', 'aria-label': 'Check' }, ...summaryContent(check, p.bricks.length)),
      el('div', { class: 'checks' }, ...flagsContent(check)),
      el('h3', { text: '3D' }),
      iso.element,
      el('h3', { class: 'shared-steps-heading', text: 'Steps' }),
      stepsBox,
      el('h3', { text: 'Parts' }),
      el('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Parts list' }, partsTable(rows)),
      el('div', { class: 'downloads-box' }, el('h3', { text: 'Downloads' }), el('p', { class: 'downloads' }, ldraw, csv)),
    );
    body.hidden = false;
    iso.redraw();
    steps?.redraw();
  };

  const load = (c: string): void => {
    code = c;
    seq += 1;
    const mine = seq;
    takeDown();
    retry.hidden = true;
    const reader = deps.reader();
    // A code that is not a code is not sent anywhere: the same words as an unknown one.
    if (!isShareCode(c)) return say(STATES.shared.empty);
    if (!reader) return say(STATES.shared.error, true);
    heading.textContent = 'A shared model';
    status.textContent = STATES.shared.loading;
    pending = reader.shared(c).then(
      (row) => {
        if (mine !== seq) return;
        if (row === null) return say(STATES.shared.empty);
        const p = readSharedPayload(row);
        if (!p) return say(STATES.shared.unreadable);
        draw(p);
      },
      () => {
        if (mine === seq) say(STATES.shared.error, true);
      },
    );
  };

  retry.addEventListener('click', () => {
    if (code !== null) load(code);
  });

  return {
    element,
    show: (c) => {
      if (c !== code) load(c);
    },
    clear: () => {
      seq += 1;
      code = null;
      takeDown();
      status.textContent = '';
      heading.textContent = 'A shared model';
      deps.setTitle(null);
    },
    settled: () => pending,
  };
}

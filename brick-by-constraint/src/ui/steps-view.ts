/**
 * The "Steps" tab (AC-40, AC-41): "Step 14 of 52", Previous and Next, a step
 * list, the step's layer drawing (its new bricks bold and numbered, the
 * bricks placed before them in the layer light, the layer below dimmed) and
 * the isometric view of the model as built up to and including the step,
 * the new bricks outlined bold. Left and Right change the step, Home and End
 * go to the first and the last, and a polite live region says "Step 14 of 52:
 * Layer 5. Add 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red.".
 *
 * For print, every step is listed one after another with its number, its
 * parts and its layer drawing, with a page break before each new layer. The
 * drawings are made when the page is about to print (`beforeprint`, or the
 * print media query starting to match), in the light tokens print uses, and
 * kept as pictures until the steps change.
 */
import type { Step } from '../core/steps';
import { stepAddText, stepSentence, stepTitle } from '../core/steps';
import type { Brick } from '../core/tiling';
import { el } from './dom';
import { mountIsoView, type IsoViewHandle } from './iso';
import { LIGHT_THEME, paint, readThemeColours, stepDrawList, type Dims, type ThemeColours } from './layer-view';
import { STATES } from './states';
import { keyIndex } from './keys';

export const PREVIOUS = 'Previous';
export const NEXT = 'Next';

/** "Step 14 of 52". */
export function stepCount(index: number, total: number): string {
  return `Step ${index + 1} of ${total}`;
}

/** True when step `index` starts a new layer in print (the layer, or hanging or not, differs from the step before). */
export function startsLayer(steps: readonly Step[], index: number): boolean {
  if (index === 0) return false;
  const a = steps[index - 1];
  const b = steps[index];
  return a.layer !== b.layer || a.hanging !== b.hanging;
}

/** The size of a cell in a step drawing that fits `avail` pixels across. */
export function stepCell(dims: Dims, avail: number): number {
  return Math.max(6, Math.min(32, Math.floor((avail - 8) / dims.w)));
}

/** Draws step `index`'s layer on a canvas; false when the canvas gives no context. */
export function drawStep(canvas: HTMLCanvasElement, steps: readonly Step[], index: number, dims: Dims, cell: number, theme: ThemeColours): boolean {
  const pad = 4;
  canvas.width = dims.w * cell + 2 * pad;
  canvas.height = dims.d * cell + 2 * pad;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  paint(ctx, stepDrawList(steps, index, dims, theme), theme, cell, pad);
  return true;
}

export interface StepsView {
  readonly element: HTMLElement;
  /** 0-based step shown. */
  step(): number;
  setStep(index: number): void;
  redraw(): void;
  /** Makes the print list's drawings (done on `beforeprint`; tests call it). */
  preparePrint(): void;
  destroy(): void;
}

let stepViews = 0;

export interface StepsViewOptions {
  readonly maxWidth?: number;
  /** The step it opens at (0-based): the one the builder was on before another tab (R3.1-2). */
  readonly start?: number;
  /** Told each step shown, so the page can open the tab there again. */
  readonly onStep?: (index: number) => void;
}

export function mountStepsView(steps: readonly Step[], dims: Dims, opts: StepsViewOptions = {}): StepsView {
  stepViews += 1;
  const id = `steps-${stepViews}`;
  const doc = document;
  const win = doc.defaultView;
  const total = steps.length;
  const count = el('h3', { class: 'step-count', id: `${id}-count` });
  const title = el('p', { class: 'step-title' });
  const add = el('p', { class: 'step-add' });
  const live = el('p', { class: 'visually-hidden step-live', role: 'status', 'aria-live': 'polite' });
  const prev = el('button', { type: 'button', text: PREVIOUS });
  const next = el('button', { type: 'button', text: NEXT });
  const nav = el('p', { class: 'step-nav actions' }, prev, next);
  const canvas = el('canvas', { class: 'step-canvas', tabindex: 0, role: 'img' });
  const failed = el('p', { class: 'canvas-error', hidden: true, text: STATES.canvas.error });
  const list = el('ol', { class: 'step-list', 'aria-label': 'All steps' });
  const items: HTMLButtonElement[] = [];
  steps.forEach((s, i) => {
    const b = el('button', { type: 'button', class: 'step-item', text: `${stepCount(i, total)}: ${stepTitle(s)}` });
    b.addEventListener('click', () => setStep(i));
    items.push(b);
    list.append(el('li', {}, b));
  });

  // The bricks placed up to and including each step, for the isometric view.
  const placedUpTo = (index: number): { bricks: Brick[]; highlight: boolean[] } => {
    const bricks: Brick[] = [];
    const highlight: boolean[] = [];
    for (let k = 0; k <= index; k += 1) {
      for (const b of steps[k].bricks) {
        bricks.push(b);
        highlight.push(k === index);
      }
    }
    return { bricks, highlight };
  };
  let current = 0;
  const first = placedUpTo(0);
  const iso: IsoViewHandle = mountIsoView(first.bricks, dims, {
    prefix: 'step-iso',
    highlight: first.highlight,
    fullBox: true,
    maxWidth: opts.maxWidth,
    name: (from, layers) => `The model as built up to step ${current + 1}, in 3D, seen from ${from}${layers}`,
  });

  // The print list: every step, its number, its parts and its drawing.
  const printImages: HTMLImageElement[] = [];
  const printList = el('div', { class: 'print-steps' });
  steps.forEach((s, i) => {
    const img = el('img', { class: 'print-drawing', alt: `${stepCount(i, total)}: the layer from above, the new bricks numbered` });
    printImages.push(img);
    printList.append(el('div', { class: startsLayer(steps, i) ? 'print-step new-layer' : 'print-step' }, el('h3', { text: stepCount(i, total) }), el('p', { text: stepTitle(s) }), el('p', { text: stepAddText(s) }), img));
  });
  let printed = false;
  const preparePrint = (): void => {
    if (printed) return;
    printed = true;
    const c = doc.createElement('canvas');
    const cell = stepCell(dims, 640);
    steps.forEach((_, i) => {
      if (drawStep(c, steps, i, dims, cell, LIGHT_THEME)) printImages[i].src = c.toDataURL('image/png');
    });
  };

  const screen = el('div', { class: 'steps-screen' }, count, title, add, live, nav, canvas, failed, iso.element, el('h4', { text: 'All steps' }), list);
  const element = el('div', { class: 'steps-view', role: 'group', 'aria-labelledby': `${id}-count` }, screen, printList);

  const cellSize = (): number => stepCell(dims, opts.maxWidth ?? (element.parentElement?.clientWidth || 480));
  const draw = (): void => {
    // Hidden when the drawing worked; the lists still work when it did not.
    failed.hidden = drawStep(canvas, steps, current, dims, cellSize(), readThemeColours(doc));
  };

  function setStep(index: number): void {
    current = Math.max(0, Math.min(total - 1, index));
    const s = steps[current];
    count.textContent = stepCount(current, total);
    title.textContent = stepTitle(s);
    add.textContent = stepAddText(s);
    live.textContent = stepSentence(steps, current);
    // The drawing is named by the new step before it can take the focus, so it is read with that name.
    canvas.setAttribute('aria-label', `${stepCount(current, total)}: ${stepTitle(s).toLowerCase()} seen from above with north at the top, the new bricks numbered`);
    // A button that disables itself while it has the focus hands the focus to the step drawing, which is named by
    // the step and takes the arrow keys, Home and End, and on which a further Enter does nothing (R3.1-4, R3.2-1).
    const focused = doc.activeElement;
    prev.disabled = current === 0;
    next.disabled = current === total - 1;
    if ((focused === prev && prev.disabled) || (focused === next && next.disabled)) canvas.focus();
    items.forEach((b, i) => {
      if (i === current) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    const placed = placedUpTo(current);
    iso.update(placed.bricks, placed.highlight);
    draw();
    opts.onStep?.(current);
  }

  prev.addEventListener('click', () => setStep(current - 1));
  next.addEventListener('click', () => setStep(current + 1));
  element.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'SELECT' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const move = keyIndex('stepsMove', e.key);
    const end = keyIndex('stepsEnds', e.key);
    const to = move === 0 ? current - 1 : move === 1 ? current + 1 : end === 0 ? 0 : end === 1 ? total - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setStep(to);
  });
  const onTheme = (): void => draw();
  doc.addEventListener('hw-themechange', onTheme);
  const print = win?.matchMedia?.('print');
  const onPrint = (): void => {
    if (print?.matches) preparePrint();
    draw();
  };
  print?.addEventListener?.('change', onPrint);
  win?.addEventListener('beforeprint', preparePrint);

  setStep(opts.start ?? 0);
  return {
    element,
    step: () => current,
    setStep,
    redraw: () => {
      draw();
      iso.redraw();
    },
    preparePrint,
    destroy: () => {
      iso.destroy();
      doc.removeEventListener('hw-themechange', onTheme);
      print?.removeEventListener?.('change', onPrint);
      win?.removeEventListener('beforeprint', preparePrint);
    },
  };
}

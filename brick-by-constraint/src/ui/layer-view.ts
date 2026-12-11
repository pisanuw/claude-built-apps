/**
 * The layer view (AC-12): a canvas that draws one layer seen from above, north
 * at the top, each brick a filled rectangle in its colour with a clear outline
 * and its studs, and the layer below dimmed. A pure draw list is what the unit
 * tests check; `paint` turns it into canvas calls with the theme's colours,
 * which it reads from the CSS tokens and reads again on `hw-themechange` and
 * on the way into and out of print.
 */
import { kindOfBrick, type Brick } from '../core/tiling';
import { colour } from '../core/palette';
import { formatCount } from '../core/model';
import { el } from './dom';
import { STATES } from './states';

export interface Dims {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

/** A rectangle in cell units on the screen: x to the right, y down from the north row. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface BrickItem extends Rect {
  readonly kind: string;
  /** The brick's colour index (1 to 16) and its fill. */
  readonly colour: number;
  readonly fill: string;
  /** One stud per cell, at the cell's centre, in cell units. */
  readonly studs: readonly { readonly x: number; readonly y: number }[];
}

export interface DrawList {
  /** The grid in cells: the model's width and depth. */
  readonly width: number;
  readonly height: number;
  /** 0-based layer drawn. */
  readonly layer: number;
  /** The cells of the layer below, dimmed (empty on layer 0). */
  readonly below: readonly Rect[];
  /** The layer's own bricks, drawn over the layer below. */
  readonly bricks: readonly BrickItem[];
}

/** Cell (x, y) of the model is drawn at row D - 1 - y: the north row at the top. */
export function layerDrawList(bricks: readonly Brick[], dims: Dims, layer: number): DrawList {
  const below: Rect[] = [];
  const items: BrickItem[] = [];
  for (const b of bricks) {
    if (b.z === layer - 1) {
      for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) below.push({ x, y: dims.d - 1 - y, w: 1, h: 1 });
    } else if (b.z === layer) {
      const top = dims.d - (b.y + b.d);
      const studs: { x: number; y: number }[] = [];
      for (let r = 0; r < b.d; r += 1) for (let c = 0; c < b.w; c += 1) studs.push({ x: b.x + c + 0.5, y: top + r + 0.5 });
      items.push({ x: b.x, y: top, w: b.w, h: b.d, kind: kindOfBrick(b)?.name ?? '?', colour: b.c, fill: colour(b.c).hex, studs });
    }
  }
  return { width: dims.w, height: dims.d, layer, below, bricks: items };
}

export interface ThemeColours {
  readonly canvas: string;
  readonly outline: string;
  readonly below: string;
}

export const TOKENS = { canvas: '--canvas-bg', outline: '--brick-outline', below: '--layer-below' } as const;

/** The view's colours from the CSS tokens on <html>. */
export function readThemeColours(doc: Document = document): ThemeColours {
  const css = doc.defaultView?.getComputedStyle(doc.documentElement);
  const get = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  return { canvas: get(TOKENS.canvas, '#ffffff'), outline: get(TOKENS.outline, '#1f2937'), below: get(TOKENS.below, '#7c8592') };
}

/** The canvas calls for a draw list; `cell` is the size of a cell in pixels and `pad` the margin. */
export function paint(ctx: CanvasRenderingContext2D, list: DrawList, colours: ThemeColours, cell: number, pad: number): void {
  const { canvas } = ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = colours.canvas;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const px = (v: number) => pad + v * cell;
  ctx.fillStyle = colours.below;
  for (const r of list.below) ctx.fillRect(px(r.x) + 1, px(r.y) + 1, cell - 2, cell - 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = colours.outline;
  for (const b of list.bricks) {
    ctx.fillStyle = b.fill;
    ctx.fillRect(px(b.x), px(b.y), b.w * cell, b.h * cell);
    ctx.strokeRect(px(b.x) + 1, px(b.y) + 1, b.w * cell - 2, b.h * cell - 2);
    ctx.lineWidth = 1;
    for (const s of b.studs) {
      ctx.beginPath();
      ctx.arc(px(s.x), px(s.y), cell * 0.3, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.lineWidth = 2;
  }
}

export interface LayerViewOptions {
  /** The width the canvas may take, in CSS pixels; default the container's, else 480. */
  readonly maxWidth?: number;
}

export interface LayerView {
  readonly element: HTMLElement;
  /** 0-based layer shown. */
  layer(): number;
  setLayer(layer: number): void;
  redraw(): void;
  destroy(): void;
}

export const LAYER_UP = 'Layer up';
export const LAYER_DOWN = 'Layer down';

/** "Layer 3 of 8: 12 bricks" (layers counted from 1 for people). */
export function layerLine(layer: number, h: number, count: number): string {
  return `Layer ${layer + 1} of ${h}: ${formatCount(count)} ${count === 1 ? 'brick' : 'bricks'}`;
}

let views = 0;

export function mountLayerView(bricks: readonly Brick[], dims: Dims, opts: LayerViewOptions = {}): LayerView {
  views += 1;
  const id = `layer-view-${views}`;
  const doc = document;
  const canvas = el('canvas', { class: 'layer-canvas', tabindex: 0, role: 'img', 'aria-describedby': `${id}-line` });
  const line = el('p', { id: `${id}-line`, class: 'layer-line' });
  const down = el('button', { type: 'button', text: LAYER_DOWN });
  const up = el('button', { type: 'button', text: LAYER_UP });
  const slider = el('input', { type: 'range', id: `${id}-slider`, min: 1, max: dims.h, step: 1, value: 1 });
  const sliderLabel = el('label', { for: `${id}-slider`, text: 'Layer' });
  const failed = el('p', { class: 'canvas-error', hidden: true, text: STATES.canvas.error });
  const controls = el('div', { class: 'layer-controls' }, down, sliderLabel, slider, up);
  const element = el('div', { class: 'layer-view' }, canvas, failed, line, controls);
  let current = 0;
  const counts = new Array<number>(dims.h).fill(0);
  for (const b of bricks) counts[b.z] += 1;

  const cellSize = (): number => {
    const avail = opts.maxWidth ?? (element.parentElement?.clientWidth || 480);
    const fit = Math.floor((avail - 8) / dims.w);
    return Math.max(6, Math.min(32, fit));
  };

  const draw = (): void => {
    const cell = cellSize();
    const pad = 4;
    canvas.width = dims.w * cell + 2 * pad;
    canvas.height = dims.d * cell + 2 * pad;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      failed.hidden = false;
      return;
    }
    failed.hidden = true;
    paint(ctx, layerDrawList(bricks, dims, current), readThemeColours(doc), cell, pad);
  };

  const show = (layer: number): void => {
    current = Math.max(0, Math.min(dims.h - 1, layer));
    slider.value = String(current + 1);
    down.disabled = current === 0;
    up.disabled = current === dims.h - 1;
    line.textContent = layerLine(current, dims.h, counts[current]);
    canvas.setAttribute('aria-label', `Layer ${current + 1} of ${dims.h}, seen from above with north at the top`);
    draw();
  };

  down.addEventListener('click', () => show(current - 1));
  up.addEventListener('click', () => show(current + 1));
  slider.addEventListener('input', () => show(Number(slider.value) - 1));
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'PageUp') {
      e.preventDefault();
      show(current + 1);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      show(current - 1);
    }
  });
  const onTheme = (): void => draw();
  doc.addEventListener('hw-themechange', onTheme);
  // Print takes the light set; a canvas keeps its pixels, so draw again on the way in and out.
  const print = doc.defaultView?.matchMedia?.('print');
  print?.addEventListener?.('change', onTheme);

  show(0);
  return {
    element,
    layer: () => current,
    setLayer: show,
    redraw: draw,
    destroy: () => {
      doc.removeEventListener('hw-themechange', onTheme);
      print?.removeEventListener?.('change', onTheme);
    },
  };
}

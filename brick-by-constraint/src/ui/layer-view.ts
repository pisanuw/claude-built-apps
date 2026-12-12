/**
 * The layer view (AC-12): a canvas that draws one layer seen from above, north
 * at the top, each brick a filled rectangle in its colour with a clear outline
 * and its studs, and the layer below dimmed. A pure draw list is what the unit
 * tests check; `paint` turns it into canvas calls. The theme's colours come
 * from the CSS tokens, read again on `hw-themechange` and on the way into and
 * out of print; the colour of each brick's outline, studs and flag marks is
 * `edgeColour` of its fill (AC-82), carried in the draw list. From M3 a
 * checked tiling's flags are drawn too (AC-36): a floating brick has a red
 * hatch, a hung brick a dashed outline and a weak join a dot. The steps' layer
 * drawing (AC-40) is a draw list of the same shape (`stepDrawList`).
 */
import { kindOfBrick, type Brick } from '../core/tiling';
import { colour } from '../core/palette';
import { metrics, stackedSeamEdges } from '../core/metrics';
import { formatCount } from '../core/model';
import type { Step } from '../core/steps';
import { edgeColour, FLAG_RED, INK_DARK, INK_LIGHT, mix, type ThemeColours } from './contrast';
import { el } from './dom';
import { STATES } from './states';
import { isKey } from './keys';

export type { ThemeColours } from './contrast';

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

/** A flag on a checked brick (AC-36). */
export type Flag = 'floating' | 'hung' | 'weak';

/** How a step drawing shows a brick (AC-40): as usual, placed in an earlier step (light), or new in this step (bold, numbered). */
export type BrickStyle = 'normal' | 'placed' | 'new';

export interface BrickItem extends Rect {
  readonly kind: string;
  /** The brick's colour index (1 to 16) and the fill it is drawn with (its palette colour, or a light mix of it). */
  readonly colour: number;
  readonly fill: string;
  /** The colour of its outline, studs and flag marks: `edgeColour(fill)` (AC-82). */
  readonly edge: string;
  /** One stud per cell, at the cell's centre, in cell units. */
  readonly studs: readonly { readonly x: number; readonly y: number }[];
  /** Its flag, or null. */
  readonly flag: Flag | null;
  /** A weak join's dot, at the brick's centre, in cell units. */
  readonly dot: { readonly x: number; readonly y: number } | null;
  readonly style: BrickStyle;
  /** Its place in the step, 1 to n, for a new brick of a step drawing. */
  readonly number: number | null;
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
  /** With "Show stacked seams" on (AC-52): the layer's edges that are seams here and in the layer above, in cell units on the screen. */
  readonly stacked: readonly Segment[];
}

/** A line in cell units on the screen. */
export interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** The light tokens, for a draw list made without a theme (tests; the page always passes its own). */
export const LIGHT_THEME: ThemeColours = { canvas: '#ffffff', outline: '#1b1d21', below: '#7a828f' };

/** How far a placed brick's fill is mixed toward the canvas in a step drawing. */
export const PLACED_MIX = 0.6;

function belowCells(b: Brick, dims: Dims, out: Rect[]): void {
  for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) out.push({ x, y: dims.d - 1 - y, w: 1, h: 1 });
}

function item(b: Brick, dims: Dims, theme: ThemeColours, flag: Flag | null, style: BrickStyle, number: number | null): BrickItem {
  const top = dims.d - (b.y + b.d);
  const studs: { x: number; y: number }[] = [];
  for (let r = 0; r < b.d; r += 1) for (let c = 0; c < b.w; c += 1) studs.push({ x: b.x + c + 0.5, y: top + r + 0.5 });
  const own = colour(b.c).hex;
  const fill = style === 'placed' ? mix(own, theme.canvas, PLACED_MIX) : own;
  return {
    x: b.x,
    y: top,
    w: b.w,
    h: b.d,
    kind: kindOfBrick(b)?.name ?? '?',
    colour: b.c,
    fill,
    edge: edgeColour(fill, theme),
    studs,
    flag,
    dot: flag === 'weak' ? { x: b.x + b.w / 2, y: top + b.d / 2 } : null,
    style,
    number,
  };
}

export interface LayerListOptions {
  /** The theme's colours; default the light tokens. */
  readonly theme?: ThemeColours;
  /** Each brick's flag, by its index in the list given (AC-36). */
  readonly flags?: readonly (Flag | null)[];
  /** "Show stacked seams" (AC-52). */
  readonly seams?: boolean;
}

/** The stacked seams of a layer as lines on the screen: an east edge is upright at x + 1, a north edge level at the top of its row. */
export function seamSegments(bricks: readonly Brick[], dims: Dims, layer: number): Segment[] {
  return stackedSeamEdges(bricks, layer).map((e) => {
    const row = dims.d - 1 - e.y;
    return e.side === 'east' ? { x1: e.x + 1, y1: row, x2: e.x + 1, y2: row + 1 } : { x1: e.x, y1: row, x2: e.x + 1, y2: row };
  });
}

/** Cell (x, y) of the model is drawn at row D - 1 - y: the north row at the top. */
export function layerDrawList(bricks: readonly Brick[], dims: Dims, layer: number, opts: LayerListOptions = {}): DrawList {
  const theme = opts.theme ?? LIGHT_THEME;
  const below: Rect[] = [];
  const items: BrickItem[] = [];
  bricks.forEach((b, i) => {
    if (b.z === layer - 1) belowCells(b, dims, below);
    else if (b.z === layer) items.push(item(b, dims, theme, opts.flags?.[i] ?? null, 'normal', null));
  });
  return { width: dims.w, height: dims.d, layer, below, bricks: items, stacked: opts.seams ? seamSegments(bricks, dims, layer) : [] };
}

/**
 * The layer drawing of step `index` (AC-40): the step's layer, its new bricks
 * bold and numbered 1 to n in placement order, the bricks of that layer
 * placed in earlier steps light, and the bricks placed so far in the layer
 * below dimmed.
 */
export function stepDrawList(steps: readonly Step[], index: number, dims: Dims, theme: ThemeColours = LIGHT_THEME): DrawList {
  const step = steps[index];
  const layer = step.layer;
  const below: Rect[] = [];
  const items: BrickItem[] = [];
  for (let k = 0; k < index; k += 1) {
    for (const b of steps[k].bricks) {
      if (b.z === layer - 1) belowCells(b, dims, below);
      else if (b.z === layer) items.push(item(b, dims, theme, null, 'placed', null));
    }
  }
  step.bricks.forEach((b, n) => items.push(item(b, dims, theme, null, 'new', n + 1)));
  return { width: dims.w, height: dims.d, layer, below, bricks: items, stacked: [] };
}

export const TOKENS = { canvas: '--canvas-bg', outline: '--brick-outline', below: '--layer-below' } as const;

/** The view's colours from the CSS tokens on <html>. */
export function readThemeColours(doc: Document = document): ThemeColours {
  const css = doc.defaultView?.getComputedStyle(doc.documentElement);
  const get = (name: string, fallback: string) => css?.getPropertyValue(name).trim() || fallback;
  return { canvas: get(TOKENS.canvas, '#ffffff'), outline: get(TOKENS.outline, '#1f2937'), below: get(TOKENS.below, '#7c8592') };
}

/** The lines of a floating brick's hatch (AC-36): two-tone, `edge` outside (on the fill) and `FLAG_RED` inside. */
export const HATCH = { outer: 3, inner: 1.25, spacing: 0.5 } as const;

/** Draws a two-tone diagonal hatch over the rectangle (x, y, w, h) in pixels. */
export function hatch(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, step: number, edge: string, red: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (const [width, ink] of [
    [HATCH.outer, edge],
    [HATCH.inner, red],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = ink;
    for (let s = -h; s < w; s += step) {
      ctx.beginPath();
      ctx.moveTo(x + s, y + h);
      ctx.lineTo(x + s + h, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * A stacked seam's line (AC-52): two-tone, a wide dark line with a light
 * core, so it shows on bricks of any colour (one of the two inks reaches
 * 4.3:1 against any fill, D-40) and differs from an ordinary seam (two thin
 * outlines in one colour).
 */
export const SEAM_LINE = { outer: 6, inner: 2, outerInk: INK_DARK, innerInk: INK_LIGHT } as const;

/** The canvas calls for a draw list; `cell` is the size of a cell in pixels and `pad` the margin. */
export function paint(ctx: CanvasRenderingContext2D, list: DrawList, colours: ThemeColours, cell: number, pad: number): void {
  const { canvas } = ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = colours.canvas;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const px = (v: number) => pad + v * cell;
  ctx.fillStyle = colours.below;
  for (const r of list.below) ctx.fillRect(px(r.x) + 1, px(r.y) + 1, cell - 2, cell - 2);
  for (const b of list.bricks) {
    const x = px(b.x);
    const y = px(b.y);
    const w = b.w * cell;
    const h = b.h * cell;
    ctx.fillStyle = b.fill;
    ctx.fillRect(x, y, w, h);
    if (b.flag === 'floating') hatch(ctx, x, y, w, h, Math.max(4, cell * HATCH.spacing), b.edge, FLAG_RED);
    // The outline, inside the brick so it touches only its fill: 2 px, 4 px for a step's new brick, dashed for a hung one.
    const lw = b.style === 'new' ? 4 : 2;
    ctx.lineWidth = lw;
    ctx.strokeStyle = b.edge;
    if (b.flag === 'hung') ctx.setLineDash?.([Math.max(3, cell * 0.3), Math.max(2, cell * 0.2)]);
    ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
    if (b.flag === 'hung') ctx.setLineDash?.([]);
    ctx.lineWidth = 1;
    for (const s of b.studs) {
      ctx.beginPath();
      ctx.arc(px(s.x), px(s.y), cell * 0.3, 0, 2 * Math.PI);
      ctx.stroke();
    }
    if (b.dot) {
      ctx.fillStyle = b.edge;
      ctx.beginPath();
      ctx.arc(px(b.dot.x), px(b.dot.y), Math.max(2, cell * 0.2), 0, 2 * Math.PI);
      ctx.fill();
    }
    if (b.number !== null) {
      ctx.fillStyle = b.edge;
      ctx.font = `bold ${Math.max(9, Math.round(cell * 0.55))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.number), x + w / 2, y + h / 2);
    }
  }
  for (const [width, ink] of [
    [SEAM_LINE.outer, SEAM_LINE.outerInk],
    [SEAM_LINE.inner, SEAM_LINE.innerInk],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = ink;
    ctx.lineCap = 'butt';
    for (const seg of list.stacked) {
      ctx.beginPath();
      ctx.moveTo(px(seg.x1), px(seg.y1));
      ctx.lineTo(px(seg.x2), px(seg.y2));
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
}

export interface LayerViewOptions {
  /** The width the canvas may take, in CSS pixels; default the container's, else 480. */
  readonly maxWidth?: number;
  /** Each brick's flag, by its index (AC-36). */
  readonly flags?: readonly (Flag | null)[];
  /** "Show stacked seams" at first, and where its changes go, so the page keeps it from one result to the next (AC-52). */
  readonly seams?: boolean;
  readonly onSeams?: (on: boolean) => void;
}

export const SHOW_SEAMS = 'Show stacked seams';

/** "37 stacked seams in this layer, 112 in all" (AC-52). */
export function seamLine(inLayer: number, all: number): string {
  return `${formatCount(inLayer)} stacked ${inLayer === 1 ? 'seam' : 'seams'} in this layer, ${formatCount(all)} in all`;
}

export interface LayerView {
  readonly element: HTMLElement;
  /** 0-based layer shown. */
  layer(): number;
  setLayer(layer: number): void;
  redraw(): void;
  /** Focuses the canvas (a flag's "Show", AC-36). */
  focus(): void;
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
  const seamsBox = el('input', { type: 'checkbox', id: `${id}-seams`, class: 'seams-toggle' });
  seamsBox.checked = opts.seams ?? false;
  const seamsText = el('p', { id: `${id}-seams-line`, class: 'seam-line', hidden: true });
  const controls = el('div', { class: 'layer-controls' }, down, sliderLabel, slider, up);
  const seamsControl = el('p', { class: 'check seams-control' }, seamsBox, el('label', { for: `${id}-seams`, text: SHOW_SEAMS }));
  const element = el('div', { class: 'layer-view' }, canvas, failed, line, seamsText, controls, seamsControl);
  const allStacked = metrics(bricks).alignedSeams;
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
    const theme = readThemeColours(doc);
    const list = layerDrawList(bricks, dims, current, { theme, flags: opts.flags, seams: seamsBox.checked });
    paint(ctx, list, theme, cell, pad);
  };

  const showSeams = (): void => {
    seamsText.hidden = !seamsBox.checked;
    seamsText.textContent = seamsBox.checked ? seamLine(stackedSeamEdges(bricks, current).length, allStacked) : '';
    canvas.setAttribute('aria-describedby', seamsBox.checked ? `${id}-line ${id}-seams-line` : `${id}-line`);
  };
  seamsBox.addEventListener('change', () => {
    showSeams();
    draw();
    opts.onSeams?.(seamsBox.checked);
  });

  const show = (layer: number): void => {
    current = Math.max(0, Math.min(dims.h - 1, layer));
    slider.value = String(current + 1);
    down.disabled = current === 0;
    up.disabled = current === dims.h - 1;
    line.textContent = layerLine(current, dims.h, counts[current]);
    canvas.setAttribute('aria-label', `Layer ${current + 1} of ${dims.h}, seen from above with north at the top`);
    showSeams();
    draw();
  };

  down.addEventListener('click', () => show(current - 1));
  up.addEventListener('click', () => show(current + 1));
  slider.addEventListener('input', () => show(Number(slider.value) - 1));
  canvas.addEventListener('keydown', (e) => {
    if (isKey('layerUp', e)) {
      e.preventDefault();
      show(current + 1);
    } else if (isKey('layerDown', e)) {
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
    focus: () => canvas.focus(),
    destroy: () => {
      doc.removeEventListener('hw-themechange', onTheme);
      print?.removeEventListener?.('change', onTheme);
    },
  };
}

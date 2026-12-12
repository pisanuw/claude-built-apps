/**
 * A picture as a heightmap (AC-25). The browser decodes the picture (the
 * page's job, tested in Playwright); everything from its pixels on is here, in
 * integers: grey values, box averaging, the heights, the colours and the fit
 * within the limits. `readImageSize` reads a PNG's or a JPEG's pixel size from
 * its header, without decoding it, so a picture too large to decode is refused
 * first.
 *
 * The picture's top row becomes the north row (y = D - 1), its left column
 * x = 0, so the model reads as the picture does, seen from above.
 */
import { LIMITS, type Limits } from './limits';
import { formatCount, emptyModel, cellIndex, type Model } from './model';
import { limitMessage } from './layer-text';
import { nearestColour } from './palette';

/** A grid of grey values 0 to 255, row by row from the top, with the pixels' colours and coverage. */
export interface GreyGrid {
  readonly w: number;
  readonly h: number;
  readonly grey: Uint8Array;
  /** Red, green and blue of each pixel, three bytes each (for "Colour: from the picture"). */
  readonly rgb?: Uint8Array;
  /** Each pixel's coverage, 0 (transparent) to 255; absent means opaque. */
  readonly alpha?: Uint8Array;
}

/** One palette colour (1 to 16), or each pixel's nearest palette colour. */
export type PictureColour = number | 'picture';

export interface HeightOptions {
  /** Height levels, 1 to 32 (AC-25): white is this many cells. */
  readonly levels: number;
  /** "Dark is tall": the grey g counts as 255 - g. */
  readonly invert: boolean;
  readonly colour: PictureColour;
}

/** `a div b` for non-negative integers. */
const div = (a: number, b: number): number => (a - (a % b)) / b;

/** Grey from red, green and blue in integers (the Rec. 601 weights, rounded). */
export function greyOf(r: number, g: number, b: number): number {
  return div(299 * r + 587 * g + 114 * b + 500, 1000);
}

/** The grid of a decoded picture's RGBA bytes (as `getImageData` gives them). */
export function gridFromRgba(w: number, h: number, rgba: Uint8Array | Uint8ClampedArray): GreyGrid {
  const n = w * h;
  if (rgba.length !== 4 * n) throw new RangeError('The pixels do not match the size.');
  const grey = new Uint8Array(n);
  const rgb = new Uint8Array(3 * n);
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const r = rgba[4 * i];
    const g = rgba[4 * i + 1];
    const b = rgba[4 * i + 2];
    rgb[3 * i] = r;
    rgb[3 * i + 1] = g;
    rgb[3 * i + 2] = b;
    alpha[i] = rgba[4 * i + 3];
    grey[i] = greyOf(r, g, b);
  }
  return { w, h, grey, rgb, alpha };
}

/**
 * Box averaging in integers: each target cell is the rounded mean of the
 * source pixels it covers. With coverage, grey and colour are weighted by it
 * (`sum(g * a) / sum(a)`) and the coverage is its plain mean, so a cell's
 * height, `(g or 255 - g) * a / 255`, is the mean of its pixels' and a
 * transparent pixel's hidden grey (a browser gives 0, 0, 0, 0) adds nothing,
 * inverted or not (R2.1-3).
 */
export function resampleGrid(src: GreyGrid, w: number, h: number): GreyGrid {
  if (w === src.w && h === src.h) return src;
  const grey = new Uint8Array(w * h);
  const rgb = src.rgb ? new Uint8Array(3 * w * h) : undefined;
  const alpha = src.alpha ? new Uint8Array(w * h) : undefined;
  for (let ty = 0; ty < h; ty += 1) {
    const sy0 = div(ty * src.h, h);
    const sy1 = Math.max(sy0 + 1, div((ty + 1) * src.h, h));
    for (let tx = 0; tx < w; tx += 1) {
      const sx0 = div(tx * src.w, w);
      const sx1 = Math.max(sx0 + 1, div((tx + 1) * src.w, w));
      let n = 0;
      // The weights: each pixel's coverage, or 1 each without coverage.
      let sw = 0;
      let sg = 0;
      let sr = 0;
      let sgg = 0;
      let sb = 0;
      let sa = 0;
      for (let y = sy0; y < sy1; y += 1) {
        for (let x = sx0; x < sx1; x += 1) {
          const i = y * src.w + x;
          const a = src.alpha ? src.alpha[i] : 1;
          n += 1;
          sw += a;
          sg += src.grey[i] * a;
          if (src.rgb) {
            sr += src.rgb[3 * i] * a;
            sgg += src.rgb[3 * i + 1] * a;
            sb += src.rgb[3 * i + 2] * a;
          }
          if (src.alpha) sa += a;
        }
      }
      const t = ty * w + tx;
      if (sw > 0) {
        const half = div(sw, 2);
        grey[t] = div(sg + half, sw);
        if (rgb) {
          rgb[3 * t] = div(sr + half, sw);
          rgb[3 * t + 1] = div(sgg + half, sw);
          rgb[3 * t + 2] = div(sb + half, sw);
        }
      }
      if (alpha) alpha[t] = div(sa + div(n, 2), n);
    }
  }
  return { w, h, grey, rgb, alpha };
}

/** The size that keeps the aspect with the given width: 96 x 48 at width 48 is 48 x 24. */
export function sizeAtWidth(srcW: number, srcH: number, w: number): { w: number; h: number } {
  return { w, h: Math.max(1, div(srcH * w + div(srcW, 2), srcW)) };
}

/** The largest size within `max` on both sides that keeps the aspect; the size itself when it fits. */
export function fitWithin(srcW: number, srcH: number, max: number): { w: number; h: number } {
  if (srcW <= max && srcH <= max) return { w: srcW, h: srcH };
  if (srcW >= srcH) return sizeAtWidth(srcW, srcH, max);
  const s = sizeAtWidth(srcH, srcW, max);
  return { w: s.h, h: s.w };
}

/** A column's height: `(g * L + 254) div 255`, so black is empty and white is L cells. */
export function columnHeight(g: number, levels: number): number {
  return div(g * levels + 254, 255);
}

function heightAt(grid: GreyGrid, i: number, opts: HeightOptions): number {
  let g = opts.invert ? 255 - grid.grey[i] : grid.grey[i];
  // A transparent pixel is empty either way: its grey counts only as much as it covers.
  if (grid.alpha) g = div(g * grid.alpha[i] + 127, 255);
  return columnHeight(g, opts.levels);
}

/**
 * The model of a heightmap: one column per pixel, as tall as its grey says,
 * the picture's top row the north row. The model is as high as its tallest
 * column. Returns null when every column is empty.
 */
export function heightmapToModel(grid: GreyGrid, opts: HeightOptions): Model | null {
  const heights = new Uint8Array(grid.w * grid.h);
  let top = 0;
  for (let i = 0; i < heights.length; i += 1) {
    heights[i] = heightAt(grid, i, opts);
    if (heights[i] > top) top = heights[i];
  }
  if (top === 0) return null;
  const m = emptyModel(grid.w, grid.h, top);
  for (let py = 0; py < grid.h; py += 1) {
    for (let px = 0; px < grid.w; px += 1) {
      const i = py * grid.w + px;
      if (heights[i] === 0) continue;
      let c: number;
      if (opts.colour === 'picture') {
        c = grid.rgb ? nearestColour(grid.rgb[3 * i], grid.rgb[3 * i + 1], grid.rgb[3 * i + 2]).index : nearestColour(grid.grey[i], grid.grey[i], grid.grey[i]).index;
      } else c = opts.colour;
      const y = grid.h - 1 - py;
      for (let z = 0; z < heights[i]; z += 1) m.cells[cellIndex(m, px, y, z)] = c;
    }
  }
  return m;
}

/** The number of cells a heightmap gives, without making the model. */
export function heightmapCells(grid: GreyGrid, opts: HeightOptions): number {
  let n = 0;
  for (let i = 0; i < grid.w * grid.h; i += 1) n += heightAt(grid, i, opts);
  return n;
}

export const PICTURE_SENTENCES = {
  notPicture: 'This picture is not a PNG or a JPEG.',
  unreadable: 'This picture could not be read.',
  empty: 'This picture makes no cells: every column is empty. Try "Dark is tall".',
  /** The same, when "Dark is tall" is ticked and made the columns empty (R2.1-6). */
  emptyInverted: 'This picture makes no cells: every column is empty. Try without "Dark is tall".',
} as const;

/** "Scaled to 30 wide to stay within 8,000 cells." */
export function scaledToCellsNote(w: number, limits: Limits = LIMITS): string {
  return `Scaled to ${formatCount(w)} wide to stay within ${formatCount(limits.maxCells)} cells.`;
}

/** "Scaled to 48 wide and 24 deep to stay within 48 cells a side." */
export function scaledToSideNote(w: number, d: number, limits: Limits = LIMITS): string {
  return `Scaled to ${formatCount(w)} wide and ${formatCount(d)} deep to stay within ${formatCount(limits.maxSide)} cells a side.`;
}

export type FitResult = { readonly ok: true; readonly model: Model; readonly notes: readonly string[] } | { readonly ok: false; readonly error: string };

/**
 * The picture's model within the limits (AC-25): a grid over 48 on a side is
 * box-averaged to fit within 48, keeping the aspect; then the largest width
 * (at most that) whose model has at most 8,000 filled cells at the chosen
 * levels is taken. A large picture is first box-averaged once to at most four
 * times 48 on its longer side, and every candidate is averaged from that grid,
 * so the search is quick on a 4,096-pixel picture (D-24).
 */
export function fitPicture(grid: GreyGrid, opts: HeightOptions, limits: Limits = LIMITS): FitResult {
  return fitPictureBase(pictureBase(grid, limits), opts, limits);
}

/**
 * What a picture's settings need of it (R2.1-5): the grid box-averaged once to at most four times 48 on its longer
 * side, and the picture's own size. The page keeps this, not the full-size grid (5 bytes a pixel, 84 MB for a
 * 4,096-pixel square), in its state and in every Undo step.
 */
export interface PictureBase {
  readonly base: GreyGrid;
  readonly srcW: number;
  readonly srcH: number;
}

export function pictureBase(grid: GreyGrid, limits: Limits = LIMITS): PictureBase {
  const base0 = fitWithin(grid.w, grid.h, 4 * limits.maxSide);
  return { base: resampleGrid(grid, base0.w, base0.h), srcW: grid.w, srcH: grid.h };
}

/** `fitPicture` from a picture's base: the same model and notes as from the full-size grid. */
export function fitPictureBase(pb: PictureBase, opts: HeightOptions, limits: Limits = LIMITS): FitResult {
  const { base, srcW, srcH } = pb;
  const first = fitWithin(srcW, srcH, limits.maxSide);
  let chosen = resampleGrid(base, first.w, first.h);
  const notes: string[] = [];
  if (first.w !== srcW || first.h !== srcH) notes.push(scaledToSideNote(first.w, first.h, limits));
  if (heightmapCells(chosen, opts) > limits.maxCells) {
    for (let w = first.w - 1; w >= 1; w -= 1) {
      const s = sizeAtWidth(srcW, srcH, w);
      chosen = resampleGrid(base, w, Math.min(s.h, limits.maxSide));
      if (heightmapCells(chosen, opts) <= limits.maxCells) break;
    }
    if (heightmapCells(chosen, opts) > limits.maxCells) return { ok: false, error: limitMessage('cells', heightmapCells(chosen, opts), limits) };
    notes.length = 0;
    notes.push(scaledToCellsNote(chosen.w, limits));
  }
  const model = heightmapToModel(chosen, opts);
  if (!model) return { ok: false, error: opts.invert ? PICTURE_SENTENCES.emptyInverted : PICTURE_SENTENCES.empty };
  return { ok: true, model, notes };
}

export type ImageSize = { readonly ok: true; readonly type: 'png' | 'jpeg'; readonly w: number; readonly h: number } | { readonly ok: false; readonly error: string };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** True when the bytes start like a PNG or a JPEG. */
export function looksLikePicture(b: Uint8Array): boolean {
  return PNG_MAGIC.every((v, i) => b[i] === v) || (b[0] === 0xff && b[1] === 0xd8);
}

/**
 * The pixel size from a PNG's IHDR or a JPEG's start-of-frame segment,
 * without decoding: one pass over the markers, never past the end.
 */
export function readImageSize(b: Uint8Array): ImageSize {
  if (PNG_MAGIC.every((v, i) => b[i] === v)) {
    if (b.length < 24 || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return { ok: false, error: PICTURE_SENTENCES.unreadable };
    const w = ((b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19]) >>> 0;
    const h = ((b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23]) >>> 0;
    if (w === 0 || h === 0) return { ok: false, error: PICTURE_SENTENCES.unreadable };
    return { ok: true, type: 'png', w, h };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 4 <= b.length) {
      if (b[at] !== 0xff) return { ok: false, error: PICTURE_SENTENCES.unreadable };
      const marker = b[at + 1];
      if (marker === 0xff) {
        at += 1; // fill byte
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        at += 2; // markers without a length
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break; // the end, or the scan before any frame
      const len = (b[at + 2] << 8) | b[at + 3];
      if (len < 2) return { ok: false, error: PICTURE_SENTENCES.unreadable };
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) {
        if (at + 9 > b.length) break;
        const h = (b[at + 5] << 8) | b[at + 6];
        const w = (b[at + 7] << 8) | b[at + 8];
        if (w === 0 || h === 0) return { ok: false, error: PICTURE_SENTENCES.unreadable };
        return { ok: true, type: 'jpeg', w, h };
      }
      at += 2 + len;
    }
    return { ok: false, error: PICTURE_SENTENCES.unreadable };
  }
  return { ok: false, error: PICTURE_SENTENCES.notPicture };
}

/** The checks before a picture is decoded (AC-25): its type, its size in bytes and its pixel size. */
export function checkPicture(b: Uint8Array, limits: Limits = LIMITS): ImageSize {
  if (b.length > limits.maxFileBytes) return { ok: false, error: limitMessage('file', b.length, limits) };
  const s = readImageSize(b);
  if (!s.ok) return s;
  const side = Math.max(s.w, s.h);
  if (side > limits.maxPictureSide) return { ok: false, error: limitMessage('picture', side, limits) };
  return s;
}

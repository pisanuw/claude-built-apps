/**
 * Bricks and tilings (SPEC section 4, "Bricks", "Tiling", "The greedy tiler").
 *
 * A brick is written `x,y,z,w,d,c`: its first cell (the corner with the
 * lowest x and y), its footprint along x and along y, its layer and its
 * colour. The canonical brick text sorts the bricks by layer, then y, then x,
 * and joins them with `;`.
 */
import { KINDS, kindOf, type Kind } from './kinds';
import { cellIndex, type Model } from './model';

export interface Brick {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Footprint along x. */
  readonly w: number;
  /** Footprint along y. */
  readonly d: number;
  /** Colour 1 to 16. */
  readonly c: number;
  /**
   * Height in layers. Absent means 1, the only height there is; present so
   * that `validateTiling` can refuse a brick from outside the tiler (a saved
   * or shared row, M5) that claims to span two layers.
   */
  readonly h?: number;
}

/** Bricks by layer, then y, then x (the canonical and the tiling order). */
export function compareBricks(a: Brick, b: Brick): number {
  return a.z - b.z || a.y - b.y || a.x - b.x;
}

export function sortBricks(bricks: readonly Brick[]): Brick[] {
  return [...bricks].sort(compareBricks);
}

/** The canonical brick text (section 4): compared by SHA-256 across runs, machines and browsers. */
export function brickText(bricks: readonly Brick[]): string {
  return sortBricks(bricks)
    .map((b) => `${b.x},${b.y},${b.z},${b.w},${b.d},${b.c}`)
    .join(';');
}

export function kindOfBrick(b: Brick): Kind | undefined {
  return kindOf(b.w, b.d);
}

export type Validation = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n);
const at = (b: Brick) => `(${b.x}, ${b.y}, ${b.z})`;

/**
 * Decides whether `bricks` is a tiling of `model` (AC-3): every filled cell is
 * covered exactly once, no brick covers an empty cell, all cells of a brick
 * have one colour (the brick's), every brick is one of the eleven kinds and
 * lies in one layer. The first problem found is the reason.
 */
export function validateTiling(model: Model, bricks: readonly Brick[]): Validation {
  const owner = new Int32Array(model.cells.length);
  for (let i = 0; i < bricks.length; i += 1) {
    const b = bricks[i];
    if (![b.x, b.y, b.z, b.w, b.d, b.c].every(isInt)) return { ok: false, reason: `Brick ${i + 1} has a value that is not a whole number.` };
    if (b.h !== undefined && b.h !== 1) return { ok: false, reason: `The brick at ${at(b)} spans ${b.h} layers; a brick lies in one layer.` };
    if (!kindOfBrick(b)) return { ok: false, reason: `The brick at ${at(b)} is ${b.w} by ${b.d}, which is not one of the eleven kinds.` };
    if (b.c < 1 || b.c > 16) return { ok: false, reason: `The brick at ${at(b)} has colour ${b.c}, which is not in the palette.` };
    if (b.x < 0 || b.y < 0 || b.z < 0 || b.x + b.w > model.w || b.y + b.d > model.d || b.z >= model.h) {
      return { ok: false, reason: `The brick at ${at(b)} reaches outside the model.` };
    }
    let colours = 0;
    for (let y = b.y; y < b.y + b.d; y += 1) {
      for (let x = b.x; x < b.x + b.w; x += 1) {
        const k = cellIndex(model, x, y, b.z);
        const c = model.cells[k];
        if (c === 0) return { ok: false, reason: `The brick at ${at(b)} covers the empty cell (${x}, ${y}, ${b.z}).` };
        if (owner[k] !== 0) return { ok: false, reason: `The bricks at ${at(bricks[owner[k] - 1])} and ${at(b)} overlap at (${x}, ${y}, ${b.z}).` };
        owner[k] = i + 1;
        colours |= 1 << c;
      }
    }
    if (colours !== 1 << b.c) {
      return { ok: false, reason: (colours & (colours - 1)) !== 0 ? `The brick at ${at(b)} covers cells of two colours.` : `The brick at ${at(b)} is not the colour of its cells.` };
    }
  }
  for (let k = 0; k < model.cells.length; k += 1) {
    if (model.cells[k] !== 0 && owner[k] === 0) {
      const x = k % model.w;
      const y = ((k - x) / model.w) % model.d;
      const z = (k - x - model.w * y) / (model.w * model.d);
      return { ok: false, reason: `The filled cell (${x}, ${y}, ${z}) has no brick.` };
    }
  }
  return { ok: true };
}

/** Every footprint (w along x, d along y) of the eleven kinds, both orientations. */
const FOOTPRINTS: readonly (readonly [number, number])[] = KINDS.flatMap((k) => (k.short === k.long ? [[k.long, k.short] as const] : [[k.long, k.short] as const, [k.short, k.long] as const]));

/**
 * The greedy tiler (section 4). Even layers visit the cells by y ascending,
 * then x ascending; odd layers by y descending, then x descending, so the
 * seams stagger. At an uncovered filled cell it takes, among the footprints
 * whose first cell in the visit order is that cell, extending the way the
 * visit goes, over filled, uncovered cells of that cell's colour, the largest
 * area; ties go to the orientation along x on even layers and along y on odd
 * layers, then to the longer side. Integers only; the same model gives the
 * same bricks on every run.
 */
export function tileGreedy(model: Model): Brick[] {
  const out: Brick[] = [];
  for (let z = 0; z < model.h; z += 1) out.push(...tileLayer(model, z));
  return out;
}

/**
 * The greedy tiler on one layer (each layer is tiled on its own, so "Add
 * supports" tiles again only the layers it changed, AC-37). The bricks are in
 * the tiling order: by y, then x.
 */
export function tileLayer(model: Model, z: number): Brick[] {
  const { w: W, d: D, cells } = model;
  const covered = new Uint8Array(W * D);
  const base = W * D * z;
  const out: Brick[] = [];
  const even = z % 2 === 0;
  for (let i = 0; i < W * D; i += 1) {
    // Even: y ascending, then x ascending. Odd: the same order backwards.
    const j = even ? i : W * D - 1 - i;
    const x = j % W;
    const y = (j - x) / W;
    const c = cells[base + j];
    if (c === 0 || covered[j] !== 0) continue;
    let best: readonly [number, number] | null = null;
    let bestKey = -1;
    for (const fp of FOOTPRINTS) {
      const [fw, fd] = fp;
      const x0 = even ? x : x - fw + 1;
      const y0 = even ? y : y - fd + 1;
      if (x0 < 0 || y0 < 0 || x0 + fw > W || y0 + fd > D) continue;
      let fits = true;
      for (let yy = y0; yy < y0 + fd && fits; yy += 1) {
        for (let xx = x0; xx < x0 + fw; xx += 1) {
          const kk = xx + W * yy;
          if (cells[base + kk] !== c || covered[kk] !== 0) {
            fits = false;
            break;
          }
        }
      }
      if (!fits) continue;
      // Area first, then the layer's preferred orientation, then the longer side.
      const preferred = even ? fw > fd : fd > fw;
      const key = (fw * fd) * 1000 + (preferred ? 100 : 0) + (fw > fd ? fw : fd);
      if (key > bestKey) {
        bestKey = key;
        best = fp;
      }
    }
    // A 1x1 always fits, so `best` is set.
    const [bw, bd] = best as readonly [number, number];
    const x0 = even ? x : x - bw + 1;
    const y0 = even ? y : y - bd + 1;
    for (let yy = y0; yy < y0 + bd; yy += 1) for (let xx = x0; xx < x0 + bw; xx += 1) covered[xx + W * yy] = 1;
    out.push({ x: x0, y: y0, z, w: bw, d: bd, c });
  }
  return out.sort(compareBricks);
}

/** The longest canonical brick text a reader takes (the `bricks` column's limit, AC-20). */
export const MAX_BRICK_TEXT = 300_000;

const BRICK_FIELD = /^(0|[1-9]\d{0,2})$/;

/**
 * Reads a canonical brick text back (a draft, AC-29; a saved or shared row,
 * M5) and keeps it only when it is a tiling of `model` (AC-61's checks): the
 * text within its limit, six whole numbers a brick, no more bricks than the
 * model has filled cells, and `validateTiling`. Linear in the text; never
 * throws.
 */
export function readBrickText(text: unknown, model: Model): { readonly ok: true; readonly bricks: Brick[] } | { readonly ok: false } {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_BRICK_TEXT) return { ok: false };
  let filled = 0;
  for (const c of model.cells) if (c !== 0) filled += 1;
  const parts = text.split(';');
  if (parts.length > filled) return { ok: false };
  const bricks: Brick[] = [];
  for (const p of parts) {
    const f = p.split(',');
    if (f.length !== 6 || !f.every((v) => BRICK_FIELD.test(v))) return { ok: false };
    const [x, y, z, w, d, c] = f.map(Number);
    bricks.push({ x, y, z, w, d, c });
  }
  return validateTiling(model, bricks).ok ? { ok: true, bricks: sortBricks(bricks) } : { ok: false };
}

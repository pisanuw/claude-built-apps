/** Test helpers: a seeded generator, random models and small builders. */
import { createHash } from 'node:crypto';
import { emptyModel, cellIndex, type Model } from '../src/core/model';
import type { Brick } from '../src/core/tiling';

/** mulberry32: a small seeded generator, so every random test is the same on every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

/**
 * A random model up to 12 x 12 x 6 cells with 1 to 4 colours, sparse or
 * dense, with at least one filled cell (AC-3's property test).
 */
export function randomModel(r: () => number, max = { w: 12, d: 12, h: 6 }): Model {
  const w = int(r, 1, max.w);
  const d = int(r, 1, max.d);
  const h = int(r, 1, max.h);
  const m = emptyModel(w, d, h);
  const colours = Array.from({ length: int(r, 1, 4) }, () => int(r, 1, 16));
  const density = r() < 0.5 ? 0.25 : 0.9;
  // Dense models are made of runs of one colour, so long bricks appear; sparse ones are scattered cells.
  for (let z = 0; z < h; z += 1) {
    for (let y = 0; y < d; y += 1) {
      let c = colours[int(r, 0, colours.length - 1)];
      for (let x = 0; x < w; x += 1) {
        if (r() < 0.2) c = colours[int(r, 0, colours.length - 1)];
        if (r() < density) m.cells[cellIndex(m, x, y, z)] = c;
      }
    }
  }
  if (!m.cells.some((c) => c !== 0)) m.cells[0] = colours[0];
  return m;
}

/** A model from rows of layer text without the `layer` lines: layers[z] is the rows, north first. */
export function modelOf(layers: string[][]): Model {
  const d = layers[0].length;
  const w = layers[0][0].length;
  const m = emptyModel(w, d, layers.length);
  const chars = '123456789abcdefg';
  layers.forEach((rows, z) =>
    rows.forEach((row, r) => {
      for (let x = 0; x < w; x += 1) {
        const ch = row[x];
        m.cells[cellIndex(m, x, d - 1 - r, z)] = ch === '.' ? 0 : chars.indexOf(ch) + 1;
      }
    }),
  );
  return m;
}

/** A brick in one layer; colour 1 unless given. */
export const brick = (x: number, y: number, z: number, w: number, d: number, c = 1): Brick => ({ x, y, z, w, d, c });

export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** The multiset of kinds of a tiling, sorted, for comparisons. */
export function kindsOf(bricks: readonly Brick[]): string[] {
  return bricks.map((b) => (b.w <= b.d ? `${b.w}x${b.d}` : `${b.d}x${b.w}`)).sort();
}

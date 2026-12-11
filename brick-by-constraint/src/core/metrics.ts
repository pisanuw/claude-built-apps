/**
 * The numbers of a tiling (SPEC section 4, "Seams"; AC-7). A seam is an edge
 * between two cells of one layer that are both filled and in different
 * bricks. A stacked (aligned) seam is a seam whose same edge is also a seam
 * in the layer directly above. Works from the bricks alone: in a tiling, a
 * cell is filled when a brick covers it.
 */
import { KINDS } from './kinds';
import { colour } from './palette';
import { kindOfBrick, type Brick } from './tiling';

export interface PartCount {
  /** The kind's name, `2x4`. */
  readonly kind: string;
  readonly colour: number;
  readonly count: number;
}

export interface Metrics {
  readonly brickCount: number;
  readonly seams: number;
  readonly alignedSeams: number;
  /** Bricks by kind and colour, in the order of the parts list (AC-9). */
  readonly partCount: readonly PartCount[];
}

/** Seam edges of one layer: bit 1 for the edge east of a cell, bit 2 for the edge north of it. */
function seamGrid(owner: Int32Array, W: number, D: number, z: number): Uint8Array {
  const out = new Uint8Array(W * D);
  const base = W * D * z;
  for (let y = 0; y < D; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const a = owner[base + x + W * y];
      if (a === 0) continue;
      if (x + 1 < W) {
        const b = owner[base + x + 1 + W * y];
        if (b !== 0 && b !== a) out[x + W * y] |= 1;
      }
      if (y + 1 < D) {
        const b = owner[base + x + W * (y + 1)];
        if (b !== 0 && b !== a) out[x + W * y] |= 2;
      }
    }
  }
  return out;
}

export function metrics(bricks: readonly Brick[]): Metrics {
  let W = 0;
  let D = 0;
  let H = 0;
  for (const b of bricks) {
    if (b.x + b.w > W) W = b.x + b.w;
    if (b.y + b.d > D) D = b.y + b.d;
    if (b.z + 1 > H) H = b.z + 1;
  }
  const owner = new Int32Array(W * D * H);
  bricks.forEach((b, i) => {
    for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) owner[x + W * (y + D * b.z)] = i + 1;
  });
  let seams = 0;
  let alignedSeams = 0;
  let below: Uint8Array | null = null;
  for (let z = 0; z < H; z += 1) {
    const grid = seamGrid(owner, W, D, z);
    for (let k = 0; k < grid.length; k += 1) {
      const g = grid[k];
      seams += (g & 1) + ((g & 2) >> 1);
      if (below) {
        const both = below[k] & g;
        alignedSeams += (both & 1) + ((both & 2) >> 1);
      }
    }
    below = grid;
  }
  return { brickCount: bricks.length, seams, alignedSeams, partCount: countParts(bricks) };
}

/** Bricks by kind and colour: by area, largest first, then part number, then colour code. */
export function countParts(bricks: readonly Brick[]): PartCount[] {
  const counts = new Map<string, { kind: string; colour: number; count: number }>();
  for (const b of bricks) {
    const kind = kindOfBrick(b);
    if (!kind) throw new RangeError(`Not a brick kind: ${b.w} by ${b.d}`);
    const key = `${kind.name}:${b.c}`;
    const row = counts.get(key);
    if (row) row.count += 1;
    else counts.set(key, { kind: kind.name, colour: b.c, count: 1 });
  }
  return sortParts([...counts.values()]);
}


const KIND_BY_NAME = new Map(KINDS.map((k) => [k.name, k]));

export function sortParts<T extends { kind: string; colour: number }>(rows: T[]): T[] {
  return rows.sort((a, b) => {
    const ka = KIND_BY_NAME.get(a.kind)!;
    const kb = KIND_BY_NAME.get(b.kind)!;
    return kb.area - ka.area || Number(ka.part) - Number(kb.part) || colour(a.colour).code - colour(b.colour).code;
  });
}

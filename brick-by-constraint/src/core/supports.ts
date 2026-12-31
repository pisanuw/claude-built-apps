/**
 * "Add supports" (AC-37). Repeating until nothing floats: take the floating
 * piece with the lowest layer (ties: the lowest y, then the lowest x of its
 * first cell in that layer, the first cell being the one with the lowest y,
 * then the lowest x), add a column of that cell's colour straight down from
 * under it to the ground or to the first filled cell, and tile again with the
 * greedy tiler. Each layer is tiled on its own, so only the layers a column
 * changed are tiled again; the result is `tileGreedy` of the new model.
 * Integers only.
 */
import { LIMITS, type Limits } from './limits';
import { cellIndex, filledCount, type Model } from './model';
import { classify } from './stability';
import { tileLayer, type Brick } from './tiling';

/** One added column: under the cell (x, y, layer `from`), down to layer `to` (both 0-based, `to` <= `from` - 1). */
export interface Column {
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  readonly colour: number;
}

export type SupportsResult =
  | { readonly ok: true; readonly model: Model; readonly bricks: Brick[]; readonly cells: number; readonly pieces: number; readonly columns: readonly Column[] }
  | { readonly ok: false; readonly error: string };

export const SUPPORTS_TOO_BIG = 'The supports would make the model bigger than the limit.';

/** "Added 7 cells under 2 pieces." */
export function supportsText(cells: number, pieces: number): string {
  return `Added ${cells} ${cells === 1 ? 'cell' : 'cells'} under ${pieces} ${pieces === 1 ? 'piece' : 'pieces'}.`;
}

export function addSupports(model: Model, limits: Pick<Limits, 'maxCells' | 'weakMinArea'> = LIMITS): SupportsResult {
  const cells = model.cells.slice();
  const m: Model = { w: model.w, d: model.d, h: model.h, cells };
  const layers: Brick[][] = [];
  for (let z = 0; z < m.h; z += 1) layers.push(tileLayer(m, z));
  let filled = filledCount(m);
  let added = 0;
  const columns: Column[] = [];
  for (;;) {
    const bricks = layers.flat();
    const { status, pieces } = classify(bricks, limits);
    // Each floating piece's lowest layer and its first cell there; the lowest of them all.
    let best: { z: number; y: number; x: number } | null = null;
    const lowest = new Map<number, { z: number; y: number; x: number }>();
    bricks.forEach((b, i) => {
      if (status[i] !== 'floating') return;
      const p = pieces.piece[i];
      const cur = lowest.get(p);
      // A brick's first cell is its corner of lowest y, then lowest x.
      if (!cur || b.z < cur.z || (b.z === cur.z && (b.y < cur.y || (b.y === cur.y && b.x < cur.x)))) lowest.set(p, { z: b.z, y: b.y, x: b.x });
    });
    for (const c of lowest.values()) {
      if (!best || c.z < best.z || (c.z === best.z && (c.y < best.y || (c.y === best.y && c.x < best.x)))) best = c;
    }
    if (!best) break;
    const colour = cells[cellIndex(m, best.x, best.y, best.z)];
    let z = best.z - 1;
    // The cell under the first cell is empty: a brick there would share the cell with the piece, and be in it, lower.
    while (z >= 0 && cells[cellIndex(m, best.x, best.y, z)] === 0) {
      cells[cellIndex(m, best.x, best.y, z)] = colour;
      filled += 1;
      added += 1;
      z -= 1;
    }
    if (filled > limits.maxCells) return { ok: false, error: SUPPORTS_TOO_BIG };
    columns.push({ x: best.x, y: best.y, from: best.z, to: z + 1, colour });
    for (let zz = z + 1; zz < best.z; zz += 1) layers[zz] = tileLayer(m, zz);
  }
  return { ok: true, model: m, bricks: layers.flat(), cells: added, pieces: columns.length, columns };
}

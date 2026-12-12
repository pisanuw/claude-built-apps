/**
 * MagicaVoxel `.vox` files (AC-23, AC-24) and scaling a model down to fit
 * (AC-23, AC-31). Format: https://github.com/ephtracy/voxel-model (checked
 * on day 2, build/DECISIONS.md D-21): `VOX ` and a version, then a `MAIN`
 * chunk whose children are `SIZE` and `XYZI` pairs (one per model), an
 * optional `PACK`, an optional `RGBA` palette and, since version 200, scene
 * chunks (`nTRN`, `nGRP`, `nSHP`) and others this reader skips. Every chunk is
 * an id, the size of its content and the size of its children.
 *
 * `parseVox` never throws, never reads past the end of the bytes and never
 * allocates from a count the bytes cannot hold: every count is checked
 * against the bytes left before it is used. It is linear in the file, plus
 * the trimmed box (at most 256 cubed cells, refused above that).
 *
 * The frame is MagicaVoxel's, which is the model's own: x east, y north,
 * z up. Integers only.
 */
import { LIMITS, type Limits } from './limits';
import { limitMessage, scaledNote, type LimitKind } from './layer-text';
import { cellIndex, emptyModel, filledCount, type Model } from './model';
import { nearestColour } from './palette';
import { abgrToRgb, VOX_DEFAULT_PALETTE } from './vox-default-palette';

export type VoxResult = { readonly ok: true; readonly model: Model; readonly notes: readonly string[] } | { readonly ok: false; readonly error: string };

export const VOX_SENTENCES = {
  notVox: 'This is not a .vox file.',
  chunkTooLong: 'This .vox file is damaged: a part of it is longer than the file.',
  tooManyVoxels: 'This .vox file is damaged: it lists more voxels than it holds.',
  outside: 'This .vox file is damaged: a voxel lies outside the size of its model.',
  damaged: 'This .vox file is damaged.',
  noModel: 'This .vox file has no model in it.',
  empty: 'This .vox file has no filled voxels.',
  /** True for every file with scene chunks, moved or not (R2.1-7): MagicaVoxel 0.99 writes them for every file. */
  scene: "Any moves and turns in this file's scene are ignored: the first model is used as it is.",
} as const;

export function versionSentence(v: number): string {
  return `This .vox version (${v}) is not supported.`;
}

export function modelsNote(n: number): string {
  return `This file has ${n} models. The first one is used.`;
}

const SUPPORTED = [150, 200];

function u32(b: Uint8Array, at: number): number {
  return (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
}

function id(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
}

class VoxError {
  constructor(readonly sentence: string) {}
}

/** Reads a `.vox` file into a model with notes, or a plain sentence. Never throws. */
export function parseVox(bytes: Uint8Array, limits: Limits = LIMITS): VoxResult {
  try {
    return { ok: true, ...readVox(bytes, limits) };
  } catch (e) {
    // Only the reader's own refusals are caught; anything else is a bug and goes up.
    if (e instanceof VoxError) return { ok: false, error: e.sentence };
    throw e;
  }
}

function readVox(b: Uint8Array, limits: Limits): { model: Model; notes: string[] } {
  if (b.length > limits.maxFileBytes) throw new VoxError(limitMessage('file', b.length, limits));
  if (b.length < 8 || id(b, 0) !== 'VOX ') throw new VoxError(VOX_SENTENCES.notVox);
  const version = u32(b, 4);
  if (!SUPPORTED.includes(version)) throw new VoxError(versionSentence(version));
  if (b.length < 20 || id(b, 8) !== 'MAIN') throw new VoxError(VOX_SENTENCES.notVox);
  const mainContent = u32(b, 12);
  const mainChildren = u32(b, 16);
  const start = 20 + mainContent;
  const end = start + mainChildren;
  if (end > b.length) throw new VoxError(VOX_SENTENCES.chunkTooLong);

  let models = 0;
  let size: { x: number; y: number; z: number } | null = null;
  let xyzi: { at: number; n: number } | null = null;
  let rgba: number | null = null;
  let scene = false;
  let at = start;
  while (at < end) {
    if (at + 12 > end) throw new VoxError(VOX_SENTENCES.chunkTooLong);
    const cid = id(b, at);
    const n = u32(b, at + 4);
    const m = u32(b, at + 8);
    const content = at + 12;
    if (content + n + m > end) throw new VoxError(VOX_SENTENCES.chunkTooLong);
    if (cid === 'SIZE') {
      if (n < 12) throw new VoxError(VOX_SENTENCES.damaged);
      models += 1;
      if (models === 1) size = { x: u32(b, content), y: u32(b, content + 4), z: u32(b, content + 8) };
    } else if (cid === 'XYZI') {
      if (n < 4) throw new VoxError(VOX_SENTENCES.damaged);
      if (models === 1 && xyzi === null) {
        const count = u32(b, content);
        // Checked against the bytes the chunk holds before anything is read or made from it.
        if (count > (n - 4) / 4) throw new VoxError(VOX_SENTENCES.tooManyVoxels);
        xyzi = { at: content + 4, n: count };
      }
    } else if (cid === 'RGBA') {
      if (n < 1024) throw new VoxError(VOX_SENTENCES.damaged);
      rgba = content;
    } else if (cid === 'nTRN' || cid === 'nGRP' || cid === 'nSHP') {
      scene = true;
    }
    at = content + n + m;
  }
  if (!size || !xyzi) throw new VoxError(VOX_SENTENCES.noModel);
  const side = Math.max(size.x, size.y, size.z);
  if (side > limits.maxVoxSide) throw new VoxError(limitMessage('voxSide', side, limits));
  if (xyzi.n > limits.maxVoxVoxels) throw new VoxError(limitMessage('voxVoxels', xyzi.n, limits));

  // The box of the filled voxels (colour index 0 is empty in MagicaVoxel).
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  let z1 = -1;
  for (let i = 0; i < xyzi.n; i += 1) {
    const p = xyzi.at + 4 * i;
    const x = b[p];
    const y = b[p + 1];
    const z = b[p + 2];
    if (x >= size.x || y >= size.y || z >= size.z) throw new VoxError(VOX_SENTENCES.outside);
    if (b[p + 3] === 0) continue;
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (z < z0) z0 = z;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
    if (z > z1) z1 = z;
  }
  if (x1 < 0) throw new VoxError(VOX_SENTENCES.empty);

  // Each colour index to its nearest palette colour, once.
  const colourOf = new Uint8Array(256);
  const colourFor = (index: number): number => {
    if (colourOf[index] === 0) {
      const v = rgba === null ? VOX_DEFAULT_PALETTE[index] : u32(b, rgba + 4 * (index - 1));
      const [r, g, bl] = abgrToRgb(v);
      colourOf[index] = nearestColour(r, g, bl).index;
    }
    return colourOf[index];
  };

  const full = emptyModel(x1 - x0 + 1, y1 - y0 + 1, z1 - z0 + 1);
  for (let i = 0; i < xyzi.n; i += 1) {
    const p = xyzi.at + 4 * i;
    const index = b[p + 3];
    if (index === 0) continue;
    full.cells[cellIndex(full, b[p] - x0, b[p + 1] - y0, b[p + 2] - z0)] = colourFor(index);
  }

  const notes: string[] = [];
  if (models > 1) notes.push(modelsNote(models));
  if (scene) notes.push(VOX_SENTENCES.scene);
  const fitted = fitModel(full, limits);
  if (fitted.note) notes.push(fitted.note);
  return { model: fitted.model, notes };
}

/** What is over a limit first: the longest side when one is over, else the filled cells. */
function overLimit(m: Model, filled: number, limits: Limits): { kind: LimitKind; value: number } | null {
  const sides: [LimitKind, number][] = [
    ['wide', m.w],
    ['deep', m.d],
    ['layers', m.h],
  ];
  let worst: [LimitKind, number] | null = null;
  for (const s of sides) if (s[1] > limits.maxSide && (!worst || s[1] > worst[1])) worst = s;
  if (worst) return { kind: worst[0], value: worst[1] };
  if (filled > limits.maxCells) return { kind: 'cells', value: filled };
  return null;
}

/**
 * The model as it is when it fits, else scaled down by the smallest whole k
 * that fits both limits, with the note that says so (AC-23).
 */
export function fitModel(m: Model, limits: Limits = LIMITS): { model: Model; k: number; note: string | null } {
  const n = filledCount(m);
  const over = overLimit(m, n, limits);
  if (!over) return { model: m, k: 1, note: null };
  const side = Math.max(m.w, m.d, m.h);
  let k = 1;
  while (side > k * limits.maxSide) k += 1;
  // k is chosen from the filled cells alone, counting the blocks they fall in, and the box is scaled once (R2.1-4):
  // scaling the whole box again for each k took eight passes over 256 cubed on a 2 MB file.
  const filled = filledCoords(m, n);
  while (blocksAt(m, filled, k) > limits.maxCells) k += 1;
  return { model: scaleDown(m, k), k, note: scaledNote(over.kind, over.value, k) };
}

/** The filled cells' x, y and z, three numbers each, from one pass over the box (`n` filled cells, already counted). */
function filledCoords(m: Model, n: number): Int32Array {
  const out = new Int32Array(3 * n);
  let at = 0;
  let x = 0;
  let y = 0;
  let z = 0;
  // The cells in the order cellIndex lays them out: x fastest, then y, then z.
  for (let i = 0; i < m.cells.length; i += 1) {
    if (m.cells[i] !== 0) {
      out[at] = x;
      out[at + 1] = y;
      out[at + 2] = z;
      at += 3;
    }
    x += 1;
    if (x === m.w) {
      x = 0;
      y += 1;
      if (y === m.d) {
        y = 0;
        z += 1;
      }
    }
  }
  return out;
}

/** How many k by k by k blocks hold a filled cell: the filled cells of `scaleDown(m, k)`, linear in the filled cells. */
export function blocksAt(m: Model, filled: Int32Array, k: number): number {
  const bw = Math.ceil(m.w / k);
  const bd = Math.ceil(m.d / k);
  const seen = new Uint8Array(bw * bd * Math.ceil(m.h / k));
  let n = 0;
  for (let i = 0; i < filled.length; i += 3) {
    const at = (Math.floor(filled[i + 2] / k) * bd + Math.floor(filled[i + 1] / k)) * bw + Math.floor(filled[i] / k);
    if (seen[at] === 0) {
      seen[at] = 1;
      n += 1;
    }
  }
  return n;
}

/**
 * Scales a model down by k (AC-23): each k by k by k block becomes one cell
 * when any of its cells is filled, in the most common colour among its filled
 * cells, a tie going to the lower palette index. Two cells that share a face
 * land in one block or in two blocks that share a face, so a connected part
 * stays connected and no part is lost for being thin.
 */
export function scaleDown(m: Model, k: number): Model {
  if (!Number.isSafeInteger(k) || k < 1) throw new RangeError(`Not a scale: ${k}`);
  const out = emptyModel(Math.ceil(m.w / k), Math.ceil(m.d / k), Math.ceil(m.h / k));
  const counts = new Int32Array(17);
  for (let bz = 0; bz < out.h; bz += 1) {
    for (let by = 0; by < out.d; by += 1) {
      for (let bx = 0; bx < out.w; bx += 1) {
        counts.fill(0);
        let any = false;
        for (let z = bz * k; z < Math.min(m.h, bz * k + k); z += 1) {
          for (let y = by * k; y < Math.min(m.d, by * k + k); y += 1) {
            for (let x = bx * k; x < Math.min(m.w, bx * k + k); x += 1) {
              const c = m.cells[cellIndex(m, x, y, z)];
              if (c !== 0) {
                counts[c] += 1;
                any = true;
              }
            }
          }
        }
        if (!any) continue;
        let best = 1;
        for (let c = 2; c <= 16; c += 1) if (counts[c] > counts[best]) best = c;
        out.cells[cellIndex(out, bx, by, bz)] = best;
      }
    }
  }
  return out;
}

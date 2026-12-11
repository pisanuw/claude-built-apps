/**
 * Writes `.vox` files for the tests (AC-23: "the fixtures are made by a test
 * helper that writes the format"), following the format description: `VOX `,
 * the version, then `MAIN` with `PACK`, `SIZE` and `XYZI` pairs, `RGBA` and
 * scene chunks as children. Also a few small pictures' headers.
 */
import { cellIndex, emptyModel, type Model } from '../src/core/model';

export interface VoxModel {
  readonly size: readonly [number, number, number];
  readonly voxels: readonly (readonly [number, number, number, number])[];
}

export interface VoxSpec {
  readonly version?: number;
  readonly models: readonly VoxModel[];
  /** 256 RGBA entries as [r, g, b, a]; entry i is colour index i + 1. */
  readonly rgba?: readonly (readonly [number, number, number, number])[];
  readonly scene?: boolean;
  readonly pack?: boolean;
}

const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

export function chunk(id: string, content: number[], children: number[] = []): number[] {
  return [...ascii(id), ...le32(content.length), ...le32(children.length), ...content, ...children];
}

export function voxBytes(spec: VoxSpec): Uint8Array {
  const kids: number[] = [];
  if (spec.pack) kids.push(...chunk('PACK', le32(spec.models.length)));
  for (const m of spec.models) {
    kids.push(...chunk('SIZE', [...le32(m.size[0]), ...le32(m.size[1]), ...le32(m.size[2])]));
    const body: number[] = le32(m.voxels.length);
    for (const v of m.voxels) body.push(v[0], v[1], v[2], v[3]);
    kids.push(...chunk('XYZI', body));
  }
  if (spec.scene) {
    kids.push(...chunk('nTRN', [...le32(0), ...le32(0), ...le32(1), ...le32(-1 >>> 0), ...le32(0), ...le32(1), ...le32(0)]));
    kids.push(...chunk('nSHP', [...le32(1), ...le32(0), ...le32(1), ...le32(0), ...le32(0)]));
  }
  if (spec.rgba) {
    const body: number[] = [];
    for (let i = 0; i < 256; i += 1) body.push(...(spec.rgba[i] ?? [0, 0, 0, 255]));
    kids.push(...chunk('RGBA', body));
  }
  return new Uint8Array([...ascii('VOX '), ...le32(spec.version ?? 150), ...chunk('MAIN', [], kids)]);
}

/** The voxels of a model, for writing it as a `.vox` file (colour index = the model's colour). */
export function voxelsOf(m: Model): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let z = 0; z < m.h; z += 1) for (let y = 0; y < m.d; y += 1) for (let x = 0; x < m.w; x += 1) {
    const c = m.cells[cellIndex(m, x, y, z)];
    if (c) out.push([x, y, z, c]);
  }
  return out;
}

/** The number of face-connected groups of filled cells. */
export function groups(m: Model): number {
  const seen = new Uint8Array(m.cells.length);
  let n = 0;
  const stack: number[] = [];
  for (let start = 0; start < m.cells.length; start += 1) {
    if (m.cells[start] === 0 || seen[start]) continue;
    n += 1;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const k = stack.pop() as number;
      const x = k % m.w;
      const y = ((k - x) / m.w) % m.d;
      const z = (k - x - m.w * y) / (m.w * m.d);
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        if (nx < 0 || ny < 0 || nz < 0 || nx >= m.w || ny >= m.d || nz >= m.h) continue;
        const j = cellIndex(m, nx, ny, nz);
        if (m.cells[j] !== 0 && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
  }
  return n;
}

/** A model from a list of filled cells. */
export function modelFrom(w: number, d: number, h: number, cells: readonly (readonly [number, number, number, number])[]): Model {
  const m = emptyModel(w, d, h);
  for (const [x, y, z, c] of cells) m.cells[cellIndex(m, x, y, z)] = c;
  return m;
}

/** A PNG's first 24 bytes: the signature and an IHDR with this size. */
export function pngHeader(w: number, h: number): Uint8Array {
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...ascii('IHDR'), ...be(w), ...be(h), 8, 2, 0, 0, 0, 0, 0, 0, 0]);
}

/** A JPEG's start: SOI, an APP0 segment, then a baseline frame of this size. */
export function jpegHeader(w: number, h: number): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, (h >> 8) & 255, h & 255, (w >> 8) & 255, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
}

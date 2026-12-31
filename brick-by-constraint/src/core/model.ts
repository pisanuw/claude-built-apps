/**
 * A model (SPEC section 4, "Model"): W (x, east) by D (y, north) by H (z, up)
 * cells, each 0 (empty) or a colour 1 to 16. One right-handed frame,
 * MagicaVoxel's. Layer 0 stands on the ground.
 */

export interface Model {
  readonly w: number;
  readonly d: number;
  readonly h: number;
  /** Cell (x, y, z) is `cells[x + w * (y + d * z)]`. */
  readonly cells: Uint8Array;
}

export function emptyModel(w: number, d: number, h: number): Model {
  return { w, d, h, cells: new Uint8Array(w * d * h) };
}

export function cellIndex(m: Pick<Model, 'w' | 'd'>, x: number, y: number, z: number): number {
  return x + m.w * (y + m.d * z);
}

export function cellAt(m: Model, x: number, y: number, z: number): number {
  if (x < 0 || y < 0 || z < 0 || x >= m.w || y >= m.d || z >= m.h) return 0;
  return m.cells[cellIndex(m, x, y, z)];
}

export function filledCount(m: Model): number {
  let n = 0;
  for (const c of m.cells) if (c !== 0) n += 1;
  return n;
}

/** A whole number with thousands separators, the same in every browser ("8,000"). */
export function formatCount(n: number): string {
  const s = String(n);
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

/** "14 wide, 14 deep, 6 layers, 120 cells" (AC-11). */
export function sizeText(m: Model): string {
  const n = filledCount(m);
  return `${m.w} wide, ${m.d} deep, ${m.h} ${m.h === 1 ? 'layer' : 'layers'}, ${formatCount(n)} ${n === 1 ? 'cell' : 'cells'}`;
}

export function sameModel(a: Model, b: Model): boolean {
  if (a.w !== b.w || a.d !== b.d || a.h !== b.h || a.cells.length !== b.cells.length) return false;
  for (let i = 0; i < a.cells.length; i += 1) if (a.cells[i] !== b.cells[i]) return false;
  return true;
}

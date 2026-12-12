/**
 * Milestone 6, the engine's findings: R2.1-4 (a large `.vox` is scaled with k chosen from its filled cells, the box
 * scaled once), R2.1-5 (a picture's settings work from its averaged base, not its full-size pixels), R3.F-1 (the 3D
 * view's dot floors counted in screen pixels when CSS shrinks the canvas) and m4's Suggestion 8 (the parts table
 * writes its counts as the summary does).
 */
import { describe, expect, it } from 'vitest';
import { LIMITS, type Limits } from '../src/core/limits';
import { cellIndex, emptyModel, filledCount, type Model } from '../src/core/model';
import { fitPicture, fitPictureBase, pictureBase, type GreyGrid } from '../src/core/picture';
import { blocksAt, fitModel, scaleDown } from '../src/core/vox';

/** A small seeded generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The old `fitModel` (before R2.1-4): the whole box scaled again for each k until it fits. */
function oldFit(m: Model, limits: Limits): { model: Model; k: number } {
  const side = Math.max(m.w, m.d, m.h);
  let k = 1;
  while (side > k * limits.maxSide) k += 1;
  for (;;) {
    const scaled = scaleDown(m, k);
    if (filledCount(scaled) <= limits.maxCells) return { model: scaled, k };
    k += 1;
  }
}

describe('R2.1-4: a large .vox model is scaled once, with k chosen from its filled cells', () => {
  it('the same k and the same model as scaling the box for every k, on 300 random models with small limits', () => {
    const r = rng(41);
    const limits = { ...LIMITS, maxSide: 6, maxCells: 25 };
    let scaled = 0;
    for (let n = 0; n < 300; n += 1) {
      const m = emptyModel(1 + Math.floor(r() * 30), 1 + Math.floor(r() * 30), 1 + Math.floor(r() * 12));
      const density = r() * r();
      for (let i = 0; i < m.cells.length; i += 1) if (r() < density) m.cells[i] = 1 + Math.floor(r() * 16);
      if (filledCount(m) === 0) m.cells[0] = 3;
      const got = fitModel(m, limits);
      if (got.k === 1) {
        expect(got.model).toBe(m);
        continue;
      }
      scaled += 1;
      const want = oldFit(m, limits);
      expect(got.k).toBe(want.k);
      expect(Array.from(got.model.cells)).toEqual(Array.from(want.model.cells));
      expect([got.model.w, got.model.d, got.model.h]).toEqual([want.model.w, want.model.d, want.model.h]);
    }
    expect(scaled).toBeGreaterThan(200);
  });

  it('blocksAt counts the filled cells of scaleDown, for every k, on a model with cells at its far edges', () => {
    const m = emptyModel(13, 7, 5);
    for (const [x, y, z] of [
      [0, 0, 0],
      [12, 6, 4],
      [12, 0, 0],
      [5, 3, 2],
      [6, 3, 2],
    ])
      m.cells[cellIndex(m, x, y, z)] = 2;
    const coords = new Int32Array([0, 0, 0, 12, 6, 4, 12, 0, 0, 5, 3, 2, 6, 3, 2]);
    for (let k = 1; k <= 14; k += 1) expect(blocksAt(m, coords, k), `k = ${k}`).toBe(filledCount(scaleDown(m, k)));
  });

  it("the finding's case: 500,000 cells spread over 256 cubed become 20 x 20 x 20 at k = 13; a model that fits is not touched", () => {
    const m = emptyModel(256, 256, 256);
    const r = rng(7);
    let placed = 0;
    while (placed < 500_000) {
      const i = Math.floor(r() * m.cells.length);
      if (m.cells[i] !== 0) continue;
      m.cells[i] = 1 + Math.floor(r() * 16);
      placed += 1;
    }
    const got = fitModel(m);
    expect(got.k).toBe(13);
    expect([got.model.w, got.model.d, got.model.h]).toEqual([20, 20, 20]);
    expect(filledCount(got.model)).toBe(8000);
    expect(got.note).toBe('This model is 256 wide. It was scaled down by 13 to fit.');
    const small = emptyModel(4, 4, 4);
    small.cells.fill(1);
    expect(fitModel(small)).toEqual({ model: small, k: 1, note: null });
  });
});

/** A grid of `w` by `h` pixels from a function of the pixel. */
function grid(w: number, h: number, f: (x: number, y: number) => [number, number]): GreyGrid {
  const grey = new Uint8Array(w * h);
  const alpha = new Uint8Array(w * h);
  const rgb = new Uint8Array(3 * w * h);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const [g, a] = f(x, y);
      grey[y * w + x] = g;
      alpha[y * w + x] = a;
      rgb.set([g, (g * 3) % 256, 255 - g], 3 * (y * w + x));
    }
  return { w, h, grey, alpha, rgb };
}

describe('R2.1-5: a picture is kept as its base (at most 192 a side) and its size, and gives the same models', () => {
  const pictures: [string, GreyGrid][] = [
    ['1,000 x 600 gradient with a transparent edge', grid(1000, 600, (x, y) => [(x * 7 + y * 3) % 256, x < 40 ? 0 : 255])],
    ['600 x 1,000 rings', grid(600, 1000, (x, y) => [((x - 300) ** 2 + (y - 500) ** 2) % 256, 255])],
    ['48 x 30, no scaling', grid(48, 30, (x, y) => [(x * y) % 256, 255])],
    ['200 x 50, the side scaled', grid(200, 50, (x) => [x % 256, 255])],
  ];
  it('the same model and notes for every setting, and the base is small', () => {
    for (const [name, g] of pictures) {
      const base = pictureBase(g);
      expect(Math.max(base.base.w, base.base.h), name).toBeLessThanOrEqual(4 * LIMITS.maxSide);
      expect([base.srcW, base.srcH]).toEqual([g.w, g.h]);
      for (const levels of [1, 8, 32])
        for (const invert of [false, true])
          for (const colour of ['picture', 5] as const) {
            const opts = { levels, invert, colour };
            const a = fitPicture(g, opts);
            const b = fitPictureBase(base, opts);
            expect(b.ok, name).toBe(a.ok);
            if (a.ok && b.ok) {
              expect(b.notes).toEqual(a.notes);
              expect(Array.from(b.model.cells)).toEqual(Array.from(a.model.cells));
              expect([b.model.w, b.model.d, b.model.h]).toEqual([a.model.w, a.model.d, a.model.h]);
            } else if (!a.ok && !b.ok) expect(b.error).toBe(a.error);
          }
    }
  });
});

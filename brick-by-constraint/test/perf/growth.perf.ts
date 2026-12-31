/**
 * Growth guards: each compares two sizes and passes when the larger takes at
 * most a few times as long. They catch a search or a check that grows with
 * the square of the model; they are not time limits (ROLE.md, "No test waits
 * on the clock"; D-47, D-58). Outside coverage, because instrumented code and
 * a busy runner make short timings noisy (S3-3).
 */
import { describe, expect, it } from 'vitest';
import { Search } from '../../src/core/improve';
import { cellIndex, emptyModel, type Model } from '../../src/core/model';
import { checkModel } from '../../src/core/stability';
import { tileGreedy, type Brick } from '../../src/core/tiling';
import { fitModel } from '../../src/core/vox';

/** The median of 9 timings of `f`, each repeated until it takes at least `atLeast` ms (the count is the same for both sizes compared). */
function median(f: () => void, reps: number): number {
  const times: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    const t0 = performance.now();
    for (let k = 0; k < reps; k += 1) f();
    times.push(performance.now() - t0);
  }
  return times.sort((a, b) => a - b)[4];
}

/** Repetitions that make one sample of `f` take at least `ms`. */
function repsFor(f: () => void, ms: number): number {
  let reps = 1;
  for (;;) {
    const t0 = performance.now();
    for (let k = 0; k < reps; k += 1) f();
    if (performance.now() - t0 >= ms) return reps;
    reps *= 2;
  }
}

/** A box of W x D x H cells in one colour, tiled with 1x2 bricks along x, all aligned: W / 2 x D x H bricks. */
function box(w: number, d: number, h: number): { m: Model; bricks: Brick[] } {
  const m = emptyModel(w, d, h);
  m.cells.fill(5);
  const bricks: Brick[] = [];
  for (let z = 0; z < h; z += 1) for (let y = 0; y < d; y += 1) for (let x = 0; x < w; x += 2) bricks.push({ x, y, z, w: 2, d: 1, c: 5 });
  return { m, bricks };
}

const run = (b: { m: Model; bricks: Brick[] }) => () => {
  const s = new Search(b.m, b.bricks, 1, 'normal');
  s.step(s.total);
};

describe('AC-51: "normal" grows about linearly with the bricks', () => {
  const b400 = box(10, 10, 8);
  const b800 = box(10, 10, 16);
  const b1600 = box(20, 10, 16);

  it('the fixtures have 400, 800 and 1,600 bricks', () => {
    expect([b400.bricks.length, b800.bricks.length, b1600.bricks.length]).toEqual([400, 800, 1600]);
  });

  it('800 bricks take at most 4 times as long as 400 (median of 9; AC-51 as written)', () => {
    run(b800)(); // warm up
    const a = median(run(b400), 1);
    const b = median(run(b800), 1);
    console.log(`normal: 400 bricks ${a.toFixed(0)} ms, 800 bricks ${b.toFixed(0)} ms, ratio ${(b / a).toFixed(2)}`);
    expect(b / a).toBeLessThanOrEqual(4);
  });

  it('a move at 1,600 bricks takes at most 8 times as long as a move at 400 (S3-3: linear gives about 4, quadratic about 16)', () => {
    run(b1600)(); // warm up
    // "normal" makes 100 moves a brick: 40,000 and 160,000 moves.
    const a = median(run(b400), 1) / 40_000;
    const b = median(run(b1600), 1) / 160_000;
    console.log(`normal: ${(a * 1000).toFixed(2)} us a move at 400 bricks, ${(b * 1000).toFixed(2)} us at 1,600, ratio ${(b / a).toFixed(2)}`);
    expect(b / a).toBeLessThanOrEqual(8);
  });
});

/** The generator of e2e/measure.spec.ts (mulberry32 as a fraction), so the slabs are of the measure's family. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A slab of W x D x H cells in two colours at random, tiled greedily: in several pieces, so its moves are counted and many walk the pieces (R4.1-1). */
function slab(w: number, d: number, h: number, seed: number): { m: Model; bricks: Brick[] } {
  const r = seeded(seed);
  const m = emptyModel(w, d, h);
  for (let i = 0; i < m.cells.length; i += 1) m.cells[i] = 1 + Math.floor(r() * 2);
  return { m, bricks: tileGreedy(m) };
}

describe('AC-51: "normal" on a model in several pieces grows about linearly (R4.1-1)', () => {
  const small = slab(18, 18, 4, 6);
  const large = slab(36, 36, 4, 6);
  const search = (b: { m: Model; bricks: Brick[] }) => {
    const s = new Search(b.m, b.bricks, 1, 'normal');
    s.step(s.total);
    return s;
  };

  it('the slabs have about 600 and 2,400 bricks, in several pieces at the start (so the moves are counted, not taken on the quick path)', () => {
    expect([small.bricks.length, large.bricks.length]).toEqual([598, 2393]);
    for (const b of [small, large]) expect(search(b).result().start[2]).toBeGreaterThan(0);
  });

  it('a move at about 2,400 bricks takes at most 3 times as long as a move at about 600 (a walk of the whole piece on each counted move gave about 4)', () => {
    const f = () => void search(small);
    const g = () => void search(large);
    const moves = (b: { m: Model; bricks: Brick[] }) => search(b).total;
    g(); // warm up
    const a = median(f, 1) / moves(small);
    const b = median(g, 1) / moves(large);
    console.log(`normal, two-colour slab: ${(a * 1000).toFixed(2)} us a move at ${small.bricks.length} bricks, ${(b * 1000).toFixed(2)} us at ${large.bricks.length}, ratio ${(b / a).toFixed(2)}`);
    expect(b / a).toBeLessThanOrEqual(3);
  });
});

describe('AC-33: checkModel grows about linearly', () => {
  /** A checkerboard of two colours: all 1x1 bricks, 10 x 10 a layer (S3-3 asks for 1,000 and 4,000: 20 x 20 a layer). */
  const board = (side: number, h: number): { m: Model; bricks: Brick[] } => {
    const m = emptyModel(side, side, h);
    for (let z = 0; z < h; z += 1) for (let y = 0; y < side; y += 1) for (let x = 0; x < side; x += 1) m.cells[cellIndex(m, x, y, z)] = (x + y + z) % 2 === 0 ? 5 : 2;
    return { m, bricks: tileGreedy(m) };
  };

  it('1,000 bricks take at most 3 times as long as 500 (median of 9, five calls each; AC-33 as written, moved here from coverage)', () => {
    const small = board(10, 5);
    const large = board(10, 10);
    expect([small.bricks.length, large.bricks.length]).toEqual([500, 1000]);
    median(() => checkModel(large.m, large.bricks), 5); // warm up
    const a = median(() => checkModel(small.m, small.bricks), 5);
    const b = median(() => checkModel(large.m, large.bricks), 5);
    expect(b / Math.max(a, 0.01)).toBeLessThanOrEqual(3);
  });

  it('4,000 bricks take at most 8 times as long as 1,000, each sample at least 50 ms (S3-3: linear gives about 4, quadratic about 16)', () => {
    const small = board(10, 10);
    const large = board(20, 10);
    expect([small.bricks.length, large.bricks.length]).toEqual([1000, 4000]);
    const f = () => checkModel(small.m, small.bricks);
    const g = () => checkModel(large.m, large.bricks);
    const reps = repsFor(f, 50);
    median(g, reps); // warm up
    const a = median(f, reps);
    const b = median(g, reps);
    console.log(`checkModel: 1,000 bricks ${a.toFixed(0)} ms, 4,000 bricks ${b.toFixed(0)} ms for ${reps} calls, ratio ${(b / a).toFixed(2)}`);
    expect(b / a).toBeLessThanOrEqual(8);
  });
});

describe('R2.1-4: a large .vox model is scaled with one pass over its box, however its cells are spread', () => {
  /** 500,000 cells in a 256-cube box: spread over the whole box (k goes from 6 to 13) or packed in one corner (k = 6 fits at once). */
  const box = (spread: boolean): Model => {
    const m = emptyModel(256, 256, 256);
    let a = 7;
    const r = () => ((a = (Math.imul(a, 1103515245) + 12345) >>> 0) / 4294967296);
    let placed = 0;
    while (placed < 500_000) {
      const i = spread ? Math.floor(r() * m.cells.length) : (() => {
        const x = Math.floor(r() * 80);
        const y = Math.floor(r() * 80);
        const z = Math.floor(r() * 80);
        return cellIndex(m, x, y, z);
      })();
      if (m.cells[i] !== 0) continue;
      m.cells[i] = 1 + (placed % 16);
      placed += 1;
    }
    return m;
  };

  it('the spread box (eight sizes tried) takes at most 2 times as long as the packed one (one size), median of 5; scaling the box for each size gave 3.6', () => {
    const spread = box(true);
    const packed = box(false);
    expect(fitModel(spread).k).toBe(13);
    expect(fitModel(packed).k).toBe(6);
    const time = (m: Model) => {
      const t: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const t0 = performance.now();
        fitModel(m);
        t.push(performance.now() - t0);
      }
      return t.sort((x, y) => x - y)[2];
    };
    time(spread); // warm up
    const a = time(packed);
    const b = time(spread);
    console.log(`fitModel: packed ${a.toFixed(0)} ms, spread ${b.toFixed(0)} ms, ratio ${(b / a).toFixed(2)}`);
    expect(b / a).toBeLessThanOrEqual(2);
  });
});

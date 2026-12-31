/**
 * Milestone 4's engine: the score (AC-45), the three moves (AC-46), the
 * seeded integer search (AC-47), its fixtures (AC-48) and the moves by effort
 * (AC-51). All in `src/core/`, integers only (AC-4's scan reads these files
 * too). The growth guard of AC-51 runs outside coverage (`npm run perf`,
 * test/perf/growth.perf.ts).
 */
import { describe, expect, it } from 'vitest';
import limitsJson from '../src/core/limits.json';
import { EFFORTS, improve, movesFor, Search, thresholdAt, type Effort } from '../src/core/improve';
import { ANY_MOVE, Layout, Random, type Gate } from '../src/core/layout';
import { LIMITS } from '../src/core/limits';
import { metrics } from '../src/core/metrics';
import { parseLayerText } from '../src/core/layer-text';
import { cellIndex, emptyModel, type Model } from '../src/core/model';
import { compareScore, noPartWorse, score, SCORE_PARTS, type Score } from '../src/core/score';
import { checkModel } from '../src/core/stability';
import { brickText, tileGreedy, validateTiling, type Brick } from '../src/core/tiling';
import { SAMPLES } from '../src/samples';
import { brick, int, kindsOf, modelOf, randomModel, rng, sha256 } from './helpers';

/** A generator that gives the numbers it is told, then falls back to a seeded one: a move on a chosen brick. */
class Scripted extends Random {
  constructor(private readonly script: number[]) {
    super(7);
  }
  override below(n: number): number {
    const v = this.script.shift();
    return v === undefined ? super.below(n) : v % n;
  }
}

const sampleModel = (text: string): Model => {
  const r = parseLayerText(text);
  if (!r.ok) throw new Error(r.error.message);
  return r.model;
};

/** The id order of a layout is canonical order at the start: the index of a brick in `layout.bricks()`. */
const indexOf = (bricks: readonly Brick[], b: Brick) => bricks.findIndex((x) => x.x === b.x && x.y === b.y && x.z === b.z);

/** The wall of AC-48: 10 x 1 cells and 4 layers, started from 1x2 bricks all aligned (20 bricks). */
const WALL = modelOf(Array.from({ length: 4 }, () => ['1111111111']));
const WALL_START: Brick[] = [];
for (let z = 0; z < 4; z += 1) for (let x = 0; x < 10; x += 2) WALL_START.push(brick(x, 0, z, 2, 1));
/** 4 x 1 cells and 2 layers: 1x2, 1x2 over 1x2, 1x2 (two pieces). */
const SHORT = modelOf([['1111'], ['1111']]);
const SHORT_START = [brick(0, 0, 0, 2, 1), brick(2, 0, 0, 2, 1), brick(0, 0, 1, 2, 1), brick(2, 0, 1, 2, 1)];
/** A solid cube of 6 x 6 x 6 cells. */
const CUBE = modelOf(Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => '111111')));

describe('AC-45: the score', () => {
  // One cell deep: x = 0 to 3 on layer 0 and x = 0 to 7 on layer 1.
  const m = modelOf([['1111....'], ['11111111']]);
  const P = [brick(0, 0, 0, 4, 1), brick(0, 0, 1, 4, 1), brick(4, 0, 1, 4, 1)];
  const Q = [brick(0, 0, 0, 1, 1), brick(1, 0, 0, 1, 1), brick(2, 0, 0, 1, 1), brick(3, 0, 0, 1, 1), brick(0, 0, 1, 1, 1), brick(1, 0, 1, 1, 1), brick(2, 0, 1, 6, 1)];

  it('weights wCount 10 and wSeam 3, read from limits.json', () => {
    expect(limitsJson.wCount).toBe(10);
    expect(limitsJson.wSeam).toBe(3);
    expect(LIMITS.wCount).toBe(10);
    expect(LIMITS.wSeam).toBe(3);
  });

  it('P scores (1, 0, 1, 0, 30), Q scores (0, 0, 2, 0, 76), and Q is better', () => {
    expect(validateTiling(m, P).ok).toBe(true);
    expect(validateTiling(m, Q).ok).toBe(true);
    expect(score(m, P)).toEqual([1, 0, 1, 0, 30]);
    expect(score(m, Q)).toEqual([0, 0, 2, 0, 76]);
    expect(compareScore(score(m, Q), score(m, P))).toBeLessThan(0);
    expect(compareScore(score(m, P), score(m, Q))).toBeGreaterThan(0);
    expect(compareScore(score(m, P), score(m, P))).toBe(0);
  });

  it('each later part decides only when the parts before it are equal, whatever the parts after it are', () => {
    const WORST = Number.MAX_SAFE_INTEGER;
    expect(SCORE_PARTS).toEqual(['floating', 'hung', 'pieces', 'weak', 'size']);
    for (let i = 0; i < 5; i += 1) {
      // Better in part i, equal before it, the worst possible in every part after it.
      const better = [3, 3, 3, 3, 3].map((v, k) => (k < i ? v : k === i ? 1 : WORST)) as unknown as Score;
      const worse = [3, 3, 3, 3, 3].map((v, k) => (k < i ? v : k === i ? 2 : 0)) as unknown as Score;
      expect(compareScore(better, worse), SCORE_PARTS[i]).toBeLessThan(0);
      expect(compareScore(worse, better), SCORE_PARTS[i]).toBeGreaterThan(0);
    }
  });

  it('is made of checkModel and metrics: floating, hung, pieces - 1, weak, 10 x bricks + 3 x stacked seams (200 random tilings)', () => {
    const r = rng(45);
    for (let t = 0; t < 200; t += 1) {
      const model = randomModel(r);
      const bricks = tileGreedy(model);
      const c = checkModel(model, bricks);
      expect(score(model, bricks)).toEqual([c.floating.length, c.hung.length, c.pieces - 1, c.weak.length, 10 * bricks.length + 3 * metrics(bricks).alignedSeams]);
    }
    expect(score(emptyModel(1, 1, 1), [])[2]).toBe(0);
  });

  it('noPartWorse looks at the first four parts alone', () => {
    expect(noPartWorse([0, 1, 0, 0, 99], [0, 1, 0, 0, 1])).toBe(true);
    expect(noPartWorse([0, 0, 0, 1, 0], [1, 0, 0, 0, 0])).toBe(false);
  });
});

describe('AC-46: the three moves keep a valid tiling', () => {
  const one = (bricks: Brick[], m: Model, kind: 'merge' | 'split' | 'retile', script: number[]) => {
    const L = new Layout(m, bricks);
    const res = L[kind](new Scripted(script), ANY_MOVE);
    return { res, bricks: L.bricks() };
  };

  it('merge joins two bricks of one layer and one colour that touch along a whole side, when the union is a kind', () => {
    const row = modelOf([['11111111']]);
    const start = [brick(0, 0, 0, 2, 1), brick(2, 0, 0, 2, 1), brick(4, 0, 0, 4, 1)];
    // Brick 0 (x 0 to 1) eastward: a 1x4.
    expect(one(start, row, 'merge', [0, 0])).toEqual({ res: 'accepted', bricks: [brick(0, 0, 0, 4, 1), brick(4, 0, 0, 4, 1)] });
    // Brick 1 (x 2 to 3) westward: the same 1x4.
    expect(one(start, row, 'merge', [1, 1]).bricks).toEqual([brick(0, 0, 0, 4, 1), brick(4, 0, 0, 4, 1)]);
    // Brick 1 eastward: 1x2 and 1x4 make a 1x6.
    expect(one(start, row, 'merge', [1, 0]).bricks).toEqual([brick(0, 0, 0, 2, 1), brick(2, 0, 0, 6, 1)]);
    // Brick 0 westward: nothing there.
    expect(one(start, row, 'merge', [0, 1]).res).toBe('none');
    // North and south in a 2-deep layer: two 1x2 along x make a 2x2.
    const sq = modelOf([['11', '11']]);
    expect(one([brick(0, 0, 0, 2, 1), brick(0, 1, 0, 2, 1)], sq, 'merge', [0, 2]).bricks).toEqual([brick(0, 0, 0, 2, 2)]);
    expect(one([brick(0, 0, 0, 2, 1), brick(0, 1, 0, 2, 1)], sq, 'merge', [1, 3]).bricks).toEqual([brick(0, 0, 0, 2, 2)]);
  });

  it('merge refuses another colour, a side that is not whole, and a union that is not a kind', () => {
    const two = modelOf([['1122']]);
    expect(one([brick(0, 0, 0, 2, 1), brick(2, 0, 0, 2, 1, 2)], two, 'merge', [0, 0]).res).toBe('none');
    // A 1x2 beside a 2x2: the sides differ.
    const l = modelOf([['.111', '1111']]);
    const lb = [brick(0, 0, 0, 2, 1), brick(2, 0, 0, 2, 2), brick(1, 1, 0, 1, 1)];
    expect(validateTiling(l, lb).ok).toBe(true);
    const sorted = new Layout(l, lb).bricks();
    expect(one(lb, l, 'merge', [indexOf(sorted, lb[0]), 0]).res).toBe('none');
    // 1x3 and 1x2 would make a 1x5, which is not a kind.
    const five = modelOf([['11111']]);
    expect(one([brick(0, 0, 0, 3, 1), brick(3, 0, 0, 2, 1)], five, 'merge', [0, 0]).res).toBe('none');
  });

  it('split cuts a brick along a line between cells into two kinds, never into a 1x5 or a 1x7', () => {
    const row = modelOf([['11111111']]);
    // A 1x8 has three cuts that leave two kinds: 2 + 6, 4 + 4, 6 + 2.
    const cuts = [0, 1, 2].map((k) => kindsOf(one([brick(0, 0, 0, 8, 1)], row, 'split', [0, k]).bricks));
    expect(cuts).toEqual([
      ['1x2', '1x6'],
      ['1x4', '1x4'],
      ['1x2', '1x6'],
    ]);
    expect(one([brick(0, 0, 0, 8, 1)], row, 'split', [0, 1]).bricks).toEqual([brick(0, 0, 0, 4, 1), brick(4, 0, 0, 4, 1)]);
    // A 2x3 cuts along x (1 + 2) or along y (two 1x3).
    const b23 = modelOf([['111', '111']]);
    expect(kindsOf(one([brick(0, 0, 0, 3, 2)], b23, 'split', [0, 2]).bricks)).toEqual(['1x3', '1x3']);
    expect(kindsOf(one([brick(0, 0, 0, 3, 2)], b23, 'split', [0, 0]).bricks)).toEqual(['1x2', '2x2']);
    // A 1x1 cannot be split.
    expect(one([brick(0, 0, 0, 1, 1)], modelOf([['1']]), 'split', [0]).res).toBe('none');
  });

  it('retile window takes 1 to 3 bricks that touch, of one layer and colour, and tiles them again, sometimes differently from the greedy tiler', () => {
    const block = modelOf([['111111', '111111']]);
    const greedy = tileGreedy(block);
    expect(kindsOf(greedy)).toEqual(['2x6']);
    const seen = new Set<string>();
    for (let s = 0; s < 200; s += 1) {
      const L = new Layout(block, [brick(0, 0, 0, 3, 2), brick(3, 0, 0, 3, 2)]);
      L.retile(new Random(s), ANY_MOVE);
      const out = L.bricks();
      expect(validateTiling(block, out).ok).toBe(true);
      seen.add(brickText(out));
    }
    // The largest fitting area (a 2x6) most of the time, and other layouts too.
    expect(seen.has(brickText(greedy))).toBe(true);
    expect(seen.size).toBeGreaterThan(3);
    // A window never takes a brick of another colour or another layer: from the first 1x1, asking for 3 bricks, it gets the two red ones.
    const mixed = modelOf([['1122'], ['1111']]);
    const start = [brick(0, 0, 0, 1, 1), brick(1, 0, 0, 1, 1), brick(2, 0, 0, 2, 1, 2), brick(0, 0, 1, 4, 1)];
    for (let s = 0; s < 50; s += 1) {
      const L = new Layout(mixed, start);
      L.retile(new Scripted([0, 2, 0, 0, 0, 0, 0, s]), ANY_MOVE);
      const out = L.bricks();
      expect(validateTiling(mixed, out).ok).toBe(true);
      expect(out).toContainEqual(brick(2, 0, 0, 2, 1, 2));
      expect(out).toContainEqual(brick(0, 0, 1, 4, 1));
    }
  });

  it('10,000 random moves on each of 50 random tilings: validateTiling holds after every move', () => {
    const r = rng(46);
    const kinds = { merge: 0, split: 0, retile: 0 };
    for (let t = 0; t < 50; t += 1) {
      const m = randomModel(r);
      const L = new Layout(m, tileGreedy(m));
      const rand = new Random(t + 1);
      for (let i = 0; i < 10_000; i += 1) {
        const { kind, result } = L.move(rand, ANY_MOVE);
        if (result === 'accepted') kinds[kind] += 1;
        const v = validateTiling(m, L.bricks());
        if (!v.ok) throw new Error(`tiling ${t}, move ${i} (${kind}): ${v.reason}`);
      }
    }
    // Each move happens many times.
    for (const k of ['merge', 'split', 'retile'] as const) expect(kinds[k], k).toBeGreaterThan(10_000);
  });
});

describe('AC-47: the seeded integer search', () => {
  it('the score kept move by move equals the score of the tiling, after every move taken or refused (50 random tilings, 2,000 moves each)', () => {
    const r = rng(471);
    let taken = 0;
    for (let t = 0; t < 50; t += 1) {
      const m = randomModel(r);
      const L = new Layout(m, tileGreedy(m));
      const rand = new Random(t);
      for (let i = 0; i < 2000; i += 1) {
        const before = L.score();
        const gate: Gate = { threshold: 13 };
        const { result } = L.move(rand, gate);
        const after = L.score();
        if (result !== 'accepted') {
          expect(after).toEqual(before);
          continue;
        }
        taken += 1;
        expect(after).toEqual(score(m, L.bricks()));
        // A taken move never makes one of the first four parts worse; one that keeps them grows the last part by at most the threshold.
        expect(noPartWorse(after, before)).toBe(true);
        if (after.slice(0, 4).every((v, k) => v === before[k])) expect(after[4] - before[4]).toBeLessThanOrEqual(13);
      }
      expect(L.score()).toEqual(score(m, L.bricks()));
    }
    expect(taken).toBeGreaterThan(5000);
  });

  it('the same on sparse models with many pieces, floating and hung bricks, where moves join and split pieces', () => {
    const r = rng(472);
    let relabels = 0;
    for (let t = 0; t < 40; t += 1) {
      const m = emptyModel(int(r, 2, 10), int(r, 2, 10), int(r, 2, 6));
      const colours = [int(r, 1, 16), int(r, 1, 16)];
      for (let k = 0; k < m.cells.length; k += 1) if (r() < 0.45) m.cells[k] = colours[int(r, 0, 1)];
      if (!m.cells.some((c) => c !== 0)) m.cells[0] = colours[0];
      const L = new Layout(m, tileGreedy(m));
      const rand = new Random(t);
      for (let i = 0; i < 1500; i += 1) {
        const before = L.score();
        const { result } = L.move(rand, i % 3 === 0 ? ANY_MOVE : { threshold: 20 });
        if (result === 'accepted') expect(L.score()).toEqual(score(m, L.bricks()));
        else expect(L.score()).toEqual(before);
      }
      relabels += L.relabels;
    }
    expect(relabels).toBeGreaterThan(100);
  });

  it('the threshold falls in a straight line from 13 to 0, in integers', () => {
    expect(limitsJson.threshold).toBe(13);
    expect(thresholdAt(13, 0, 1000)).toBe(13);
    expect(thresholdAt(13, 500, 1000)).toBe(6);
    expect(thresholdAt(13, 999, 1000)).toBe(0);
    expect(thresholdAt(13, 1000, 1000)).toBe(0);
    let last = 13;
    for (let i = 0; i <= 400; i += 1) {
      const t = thresholdAt(13, i, 400);
      expect(Number.isSafeInteger(t)).toBe(true);
      expect(t).toBeLessThanOrEqual(last);
      // Within one of the straight line.
      expect(Math.abs(t - (13 * (400 - i)) / 400)).toBeLessThan(1);
      last = t;
    }
  });

  it('100 random models, 3 seeds each: a valid tiling, never a worse score, no part of the first four above the start, safe integers, the same on a second run', () => {
    const r = rng(47);
    for (let t = 0; t < 100; t += 1) {
      const m = randomModel(r);
      const start = tileGreedy(m);
      const s0 = score(m, start);
      for (const seed of [1, 2, 3]) {
        const res = improve(m, start, seed, 'quick');
        expect(validateTiling(m, res.bricks).ok).toBe(true);
        const s1 = score(m, res.bricks);
        expect(res.start).toEqual(s0);
        expect(res.best).toEqual(s1);
        expect(compareScore(s1, s0)).toBeLessThanOrEqual(0);
        expect(noPartWorse(s1, s0)).toBe(true);
        for (const v of [...s1, res.moves, res.total, res.accepted]) expect(Number.isSafeInteger(v)).toBe(true);
        for (const b of res.bricks) for (const v of [b.x, b.y, b.z, b.w, b.d, b.c]) expect(Number.isSafeInteger(v)).toBe(true);
        expect(res.stopped).toBe(false);
        if (seed === 1) expect(brickText(improve(m, start, 1, 'quick').bricks)).toBe(brickText(res.bricks));
      }
    }
  });

  it('a search stopped part way keeps the best layout found so far, valid and never worse than the start', () => {
    const m = sampleModel(SAMPLES.find((s) => s.id === 'arch')!.text);
    const start = tileGreedy(m);
    const s = new Search(m, start, 3, 'normal');
    expect(s.step(250)).toBe(false);
    const part = s.result();
    expect(part.stopped).toBe(true);
    expect(part.moves).toBe(250);
    expect(validateTiling(m, part.bricks).ok).toBe(true);
    expect(compareScore(score(m, part.bricks), part.start)).toBeLessThanOrEqual(0);
    expect(score(m, part.bricks)).toEqual(part.best);
    // Running on to the end gives what one call gives.
    s.step(s.total);
    expect(brickText(s.result().bricks)).toBe(brickText(improve(m, start, 3, 'normal').bricks));
  });

  it('keeps the best layout when it moves on to worse ones (the start, when nothing better is found)', () => {
    // Every cell a colour of its own row: no move can make the 1x1 checkerboard better.
    const m = emptyModel(4, 4, 1);
    for (let k = 0; k < 16; k += 1) m.cells[k] = 1 + (k % 2);
    const start = tileGreedy(m);
    const res = improve(m, start, 1, 'thorough');
    expect(brickText(res.bricks)).toBe(brickText(start));
    expect(res.best).toEqual(res.start);
    // A model where the walk does take worse moves: its best is kept, not its last.
    const wall = improve(WALL, WALL_START, 9, 'quick');
    expect(score(WALL, wall.bricks)).toEqual(wall.best);
  });

  it('the fixture every engine runs (e2e/m4.spec.ts) has this SHA-256 in Node', () => {
    const m = sampleModel(SAMPLES.find((s) => s.id === 'mushroom')!.text);
    const res = improve(m, tileGreedy(m), 1, 'quick');
    expect(sha256(brickText(res.bricks))).toBe(MUSHROOM_SEED1_QUICK);
  });

  it('refuses a start that is not a tiling', () => {
    expect(() => new Search(WALL, WALL_START.slice(1), 1, 'quick')).toThrow(/Not a tiling/);
  });
});

/** SHA-256 of the canonical brick text of `improve(Mushroom, greedy, seed 1, quick)`. */
export const MUSHROOM_SEED1_QUICK = '310944c163919834283600cb42f5b7e7ae3688e0e62159d6313ffc1ad37b974f';

describe('AC-48: the fixtures at "normal" effort', () => {
  it('the wall of 10 x 1 cells and 4 layers, from twenty aligned 1x2 bricks, ends with 8 bricks and no stacked seam', () => {
    expect(validateTiling(WALL, WALL_START).ok).toBe(true);
    expect(WALL_START).toHaveLength(20);
    expect(metrics(WALL_START).alignedSeams).toBe(12);
    const res = improve(WALL, WALL_START, 1, 'normal');
    expect(res.bricks).toHaveLength(8);
    expect(metrics(res.bricks).alignedSeams).toBe(0);
    expect(checkModel(WALL, res.bricks).verdict).toBe('Holds together');
  });

  it('the wall of 4 x 1 cells and 2 layers in two pieces ends in one piece', () => {
    expect(checkModel(SHORT, SHORT_START).pieces).toBe(2);
    const res = improve(SHORT, SHORT_START, 1, 'normal');
    expect(checkModel(SHORT, res.bricks).pieces).toBe(1);
  });

  it('the solid cube of 6 x 6 x 6, from the greedy tiler (three 2x6 a layer), ends with 18 bricks, no stacked seam and one piece', () => {
    const start = tileGreedy(CUBE);
    expect(start).toHaveLength(18);
    expect(kindsOf(start).every((k) => k === '2x6')).toBe(true);
    // Long sides along x on even layers and along y on odd ones.
    expect(start.filter((b) => b.z % 2 === 0).every((b) => b.w === 6)).toBe(true);
    expect(start.filter((b) => b.z % 2 === 1).every((b) => b.d === 6)).toBe(true);
    const res = improve(CUBE, start, 1, 'normal');
    expect(res.bricks).toHaveLength(18);
    expect(metrics(res.bricks).alignedSeams).toBe(0);
    expect(checkModel(CUBE, res.bricks).pieces).toBe(1);
  });

  it('holds for seeds 1 to 10 too', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      const w = improve(WALL, WALL_START, seed, 'normal');
      expect([w.bricks.length, metrics(w.bricks).alignedSeams], `seed ${seed}`).toEqual([8, 0]);
      expect(checkModel(SHORT, improve(SHORT, SHORT_START, seed, 'normal').bricks).pieces).toBe(1);
      const c = improve(CUBE, tileGreedy(CUBE), seed, 'normal');
      expect([c.bricks.length, metrics(c.bricks).alignedSeams], `seed ${seed}`).toEqual([18, 0]);
    }
  });
});

describe('AC-51: the moves by effort', () => {
  it('20, 100 and 400 moves a brick, at least 1,000 and at most 400,000, read from limits.json', () => {
    expect(limitsJson.movesPerBrick).toEqual({ quick: 20, normal: 100, thorough: 400 });
    expect([limitsJson.minMoves, limitsJson.maxMoves]).toEqual([1000, 400_000]);
    const table: Record<Effort, number[]> = { quick: [1000, 20_000, 200_000], normal: [1000, 100_000, 400_000], thorough: [4000, 400_000, 400_000] };
    expect(EFFORTS).toEqual(['quick', 'normal', 'thorough']);
    for (const e of EFFORTS) expect([10, 1000, 10_000].map((n) => movesFor(e, n)), e).toEqual(table[e]);
  });

  it('a search makes exactly that many moves', () => {
    const res = improve(WALL, WALL_START, 1, 'thorough');
    expect(res.total).toBe(movesFor('thorough', 20));
    expect(res.moves).toBe(res.total);
  });
});

describe('AC-4: the new engine files are among those scanned', () => {
  it('score.ts, layout.ts and improve.ts are in src/core', async () => {
    const fs = await import('node:fs');
    const files = fs.readdirSync('src/core');
    for (const f of ['score.ts', 'layout.ts', 'improve.ts']) expect(files).toContain(f);
  });

  it('the cube fixture is filled', () => {
    expect(CUBE.cells.every((c) => c === 1)).toBe(true);
    expect(cellIndex(CUBE, 5, 5, 5)).toBe(215);
  });
});

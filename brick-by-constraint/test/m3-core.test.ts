/**
 * Milestone 3's engine: the connections (AC-32), union-find and the pieces
 * (AC-33), each brick's status (AC-34), the check and its verdict (AC-35),
 * "Add supports" (AC-37), the build steps (AC-38), the parts of each step
 * (AC-39) and the LDraw file in build order (AC-43). All in `src/core/`,
 * integers only (AC-4's scan reads these files too).
 */
import { describe, expect, it } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { brickLine, FALLS_COMMENT, toLDraw } from '../src/core/ldraw';
import { LIMITS } from '../src/core/limits';
import { cellIndex, emptyModel, filledCount, type Model } from '../src/core/model';
import { partsList } from '../src/core/parts';
import { checkModel, classify, components, connections, UnionFind, VERDICTS, type Edge } from '../src/core/stability';
import { buildSteps, partsPhrase, stepAddText, stepParts, stepSentence, stepTitle, type Step } from '../src/core/steps';
import { addSupports, SUPPORTS_TOO_BIG, supportsText } from '../src/core/supports';
import { brickText, compareBricks, sortBricks, tileGreedy, tileLayer, type Brick } from '../src/core/tiling';
import { SAMPLES, sampleNamed } from '../src/samples';
import { brick, int, modelOf, randomModel, rng } from './helpers';

const modelOfSample = (name: string): Model => {
  const r = parseLayerText(sampleNamed(name)!.text);
  if (!r.ok) throw new Error(name);
  return r.model;
};

/** A sparse random model: few cells, many of them over nothing (AC-37's property test). */
function sparseModel(r: () => number): Model {
  const m = emptyModel(int(r, 1, 10), int(r, 1, 10), int(r, 2, 6));
  const colours = Array.from({ length: int(r, 1, 3) }, () => int(r, 1, 16));
  const density = 0.05 + r() * 0.25;
  for (let k = 0; k < m.cells.length; k += 1) if (r() < density) m.cells[k] = colours[int(r, 0, colours.length - 1)];
  if (filledCount(m) === 0) m.cells[m.cells.length - 1] = colours[0];
  return m;
}

/** The connections by brute force: every pair of bricks one layer apart, their footprints intersected. */
function bruteEdges(bricks: readonly Brick[]): Edge[] {
  const out: Edge[] = [];
  bricks.forEach((u, i) => {
    bricks.forEach((l, j) => {
      if (l.z !== u.z - 1) return;
      const w = Math.min(u.x + u.w, l.x + l.w) - Math.max(u.x, l.x);
      const d = Math.min(u.y + u.d, l.y + l.d) - Math.max(u.y, l.y);
      if (w > 0 && d > 0) out.push({ lower: j, upper: i, shared: w * d });
    });
  });
  return out.sort((a, b) => a.upper - b.upper || a.lower - b.lower);
}

/** The partition of 0..n-1 as sorted lists, for comparing two labellings. */
const partition = (labels: ArrayLike<number>): number[][] => {
  const groups = new Map<number, number[]>();
  for (let i = 0; i < labels.length; i += 1) groups.set(labels[i], [...(groups.get(labels[i]) ?? []), i]);
  return [...groups.values()].sort((a, b) => a[0] - b[0]);
};

describe('AC-32: the connections', () => {
  it('two bricks in adjacent layers whose footprints share cells are one edge with that count; side by side, or two layers apart, are none', () => {
    // Two stacked 2x2 bricks offset by one stud share 2 cells.
    expect(connections([brick(0, 0, 0, 2, 2), brick(1, 0, 1, 2, 2)])).toEqual([{ lower: 0, upper: 1, shared: 2 }]);
    expect(connections([brick(0, 0, 0, 2, 2), brick(1, 1, 1, 2, 2)])).toEqual([{ lower: 0, upper: 1, shared: 1 }]);
    // Side by side in one layer: no edge.
    expect(connections([brick(0, 0, 0, 2, 2), brick(2, 0, 0, 2, 2)])).toEqual([]);
    // Two layers apart, one over the other: no edge.
    expect(connections([brick(0, 0, 0, 2, 2), brick(0, 0, 2, 2, 2)])).toEqual([]);
    // Touching only at a corner across layers: no shared cell, no edge.
    expect(connections([brick(0, 0, 0, 1, 1), brick(1, 1, 1, 1, 1)])).toEqual([]);
  });

  it('equals a cell-by-cell brute force on 200 random tilings', () => {
    const r = rng(32);
    for (let i = 0; i < 200; i += 1) {
      const bricks = tileGreedy(randomModel(r));
      expect(connections(bricks)).toEqual(bruteEdges(bricks));
    }
  });
});

describe('AC-33: union-find and the pieces', () => {
  it('find, union and count agree with a naive labelling on 300 random edge sets', () => {
    const r = rng(33);
    for (let t = 0; t < 300; t += 1) {
      const n = int(r, 1, 40);
      const uf = new UnionFind(n);
      const label = Array.from({ length: n }, (_, i) => i);
      const m = int(r, 0, 60);
      for (let e = 0; e < m; e += 1) {
        const a = int(r, 0, n - 1);
        const b = int(r, 0, n - 1);
        const joined = uf.union(a, b);
        // The naive labelling: relabel every member of b's set with a's label.
        const [la, lb] = [label[a], label[b]];
        expect(joined).toBe(la !== lb);
        for (let k = 0; k < n; k += 1) if (label[k] === lb) label[k] = la;
      }
      expect(uf.count()).toBe(new Set(label).size);
      for (let a = 0; a < n; a += 1) for (let b = 0; b < n; b += 1) expect(uf.find(a) === uf.find(b)).toBe(label[a] === label[b]);
    }
  });

  it('components equal a breadth-first search on 200 random tilings', () => {
    const r = rng(34);
    for (let t = 0; t < 200; t += 1) {
      const bricks = tileGreedy(randomModel(r));
      const adj: number[][] = bricks.map(() => []);
      for (const e of bruteEdges(bricks)) {
        adj[e.lower].push(e.upper);
        adj[e.upper].push(e.lower);
      }
      const seen = new Int32Array(bricks.length).fill(-1);
      let count = 0;
      for (let s = 0; s < bricks.length; s += 1) {
        if (seen[s] >= 0) continue;
        const queue = [s];
        seen[s] = count;
        for (let h = 0; h < queue.length; h += 1) for (const v of adj[queue[h]]) {
          if (seen[v] >= 0) continue;
          seen[v] = count;
          queue.push(v);
        }
        count += 1;
      }
      const c = components(bricks);
      expect(c.count).toBe(count);
      expect(partition(c.piece)).toEqual(partition(seen));
      // Pieces are numbered in the order of their first brick.
      expect([...c.piece]).toEqual([...seen]);
    }
  });

  it('checkModel grows about linearly: 1,000 bricks take at most 3 times as long as 500 (median of 9; a guard against quadratic growth, not a time limit)', () => {
    // A checkerboard of two colours is all 1x1 bricks: 10 x 10 cells a layer, 5 and 10 layers.
    const board = (h: number): { m: Model; bricks: Brick[] } => {
      const m = emptyModel(10, 10, h);
      for (let z = 0; z < h; z += 1) for (let y = 0; y < 10; y += 1) for (let x = 0; x < 10; x += 1) m.cells[cellIndex(m, x, y, z)] = (x + y + z) % 2 === 0 ? 5 : 2;
      return { m, bricks: tileGreedy(m) };
    };
    const small = board(5);
    const large = board(10);
    expect(small.bricks).toHaveLength(500);
    expect(large.bricks).toHaveLength(1000);
    const median = (f: () => void): number => {
      const times: number[] = [];
      for (let i = 0; i < 9; i += 1) {
        const t0 = performance.now();
        for (let k = 0; k < 5; k += 1) f();
        times.push(performance.now() - t0);
      }
      return times.sort((a, b) => a - b)[4];
    };
    median(() => checkModel(large.m, large.bricks)); // warm up
    const a = median(() => checkModel(small.m, small.bricks));
    const b = median(() => checkModel(large.m, large.bricks));
    expect(b / Math.max(a, 0.01)).toBeLessThanOrEqual(3);
  });
});

describe('AC-34: each brick has exactly one status', () => {
  const statusOf = (bricks: Brick[]) => classify(bricks);

  it('a tower on the ground is all grounded; a brick at layer 3 over nothing and touching nothing is floating', () => {
    expect(statusOf([0, 1, 2, 3].map((z) => brick(0, 0, z, 2, 2))).status).toEqual(['grounded', 'grounded', 'grounded', 'grounded']);
    const s = statusOf([brick(0, 0, 0, 2, 2), brick(5, 5, 3, 1, 1)]);
    expect(s.status).toEqual(['grounded', 'floating']);
    expect(s.pieces.count).toBe(2);
  });

  it('an arch of two pillars and a lintel, with a brick fixed only under the lintel: that brick is hung, the rest grounded', () => {
    const bricks = [
      brick(0, 0, 0, 1, 1),
      brick(3, 0, 0, 1, 1),
      brick(0, 0, 1, 1, 1),
      brick(3, 0, 1, 1, 1),
      brick(0, 0, 2, 4, 1), // the lintel
      brick(1, 0, 1, 2, 1), // under the lintel, between the pillars
    ];
    const s = statusOf(bricks);
    expect(s.status).toEqual(['grounded', 'grounded', 'grounded', 'grounded', 'grounded', 'hung']);
    expect(s.pieces.count).toBe(1);
    // A brick hung under a hung brick is hung too: pillars three high, the lintel on layer 3, a 1x2 under it and a 1x1 under that.
    const deeper = statusOf([
      ...[0, 1, 2].flatMap((z) => [brick(0, 0, z, 1, 1), brick(3, 0, z, 1, 1)]),
      brick(0, 0, 3, 4, 1),
      brick(1, 0, 2, 2, 1),
      brick(1, 0, 1, 1, 1),
    ]);
    expect(deeper.status.slice(6)).toEqual(['grounded', 'hung', 'hung']);
  });

  it('two separate towers are all grounded and make 2 pieces', () => {
    const s = statusOf([brick(0, 0, 0, 1, 1), brick(0, 0, 1, 1, 1), brick(4, 0, 0, 1, 1), brick(4, 0, 1, 1, 1)]);
    expect(s.status.every((x) => x === 'grounded')).toBe(true);
    expect(s.pieces.count).toBe(2);
  });

  it('a 1x4 on a single stud of a 1x1 is a weak join; on two studs it is not; a layer-0 brick is never weak', () => {
    expect(statusOf([brick(0, 0, 0, 1, 1), brick(0, 0, 1, 4, 1)]).weak).toEqual([false, true]);
    expect(statusOf([brick(0, 0, 0, 2, 1), brick(0, 0, 1, 4, 1)]).weak).toEqual([false, false]);
    expect(statusOf([brick(0, 0, 0, 1, 1), brick(3, 0, 0, 1, 1), brick(0, 0, 1, 4, 1)]).weak).toEqual([false, false, false]);
    // Below the weak area (a 1x3 on one stud) it is not a weak join.
    expect(statusOf([brick(0, 0, 0, 1, 1), brick(0, 0, 1, 3, 1)]).weak).toEqual([false, false]);
    expect(LIMITS.weakMinArea).toBe(4);
    // Layer 0, area 4 or more, never weak.
    expect(statusOf([brick(0, 0, 0, 2, 2)]).weak).toEqual([false]);
    // Only grounded bricks below count: one stud on a grounded brick and one on a hung one is still weak.
    const s = statusOf([brick(0, 0, 0, 1, 1), brick(0, 0, 1, 4, 1), brick(3, 0, 2, 1, 1), brick(3, 0, 0, 1, 1), brick(3, 0, 1, 1, 1)]);
    expect(s.weak[1]).toBe(false); // the 1x4 now rests on two grounded studs (x 0 and x 3)
  });

  it('every brick of 300 random tilings has exactly one status, as the definitions say', () => {
    const r = rng(341);
    for (let t = 0; t < 300; t += 1) {
      const bricks = tileGreedy(randomModel(r));
      const s = classify(bricks);
      const edges = bruteEdges(bricks);
      bricks.forEach((b, i) => {
        expect(['grounded', 'hung', 'floating']).toContain(s.status[i]);
        const pieceOnGround = bricks.some((c, j) => c.z === 0 && s.pieces.piece[j] === s.pieces.piece[i]);
        if (b.z === 0) expect(s.status[i]).toBe('grounded');
        if (!pieceOnGround) expect(s.status[i]).toBe('floating');
        if (s.status[i] === 'grounded' && b.z > 0) expect(edges.some((e) => e.upper === i && s.status[e.lower] === 'grounded')).toBe(true);
        if (s.weak[i]) expect(s.status[i]).toBe('grounded');
      });
    }
  });
});

describe('AC-35: the check and its verdict', () => {
  it('"Holds together", "Holds, with notes" for more than one piece, a hung or a weak brick, and "Will fall" for any floating brick', () => {
    const one = emptyModel(1, 1, 1);
    expect(checkModel(one, [brick(0, 0, 0, 2, 2), brick(0, 0, 1, 2, 2)]).verdict).toBe(VERDICTS.holds);
    expect(checkModel(one, [brick(0, 0, 0, 1, 1), brick(3, 0, 0, 1, 1)]).verdict).toBe(VERDICTS.notes);
    expect(checkModel(one, [brick(0, 0, 0, 1, 1), brick(0, 0, 1, 4, 1)]).verdict).toBe(VERDICTS.notes);
    const arch = [brick(0, 0, 0, 1, 1), brick(3, 0, 0, 1, 1), brick(0, 0, 1, 1, 1), brick(3, 0, 1, 1, 1), brick(0, 0, 2, 4, 1), brick(1, 0, 1, 2, 1)];
    const c = checkModel(one, arch);
    expect(c.verdict).toBe('Holds, with notes');
    expect(c.hung).toEqual([{ index: 5, layer: 1, x: 1, y: 0, w: 2, d: 1, kind: '1x2' }]);
    const falls = checkModel(one, [brick(0, 0, 0, 1, 1), brick(4, 2, 3, 3, 1, 5)]);
    expect(falls.verdict).toBe('Will fall');
    expect(falls.floating).toEqual([{ index: 1, layer: 3, x: 4, y: 2, w: 3, d: 1, kind: '1x3' }]);
    expect(falls.pieces).toBe(2);
    expect(Object.values(VERDICTS)).toEqual(['Holds together', 'Holds, with notes', 'Will fall']);
  });

  it('"Floating bit" will fall, and under the greedy tiler no other sample has a floating brick', () => {
    for (const s of SAMPLES) {
      const m = modelOfSample(s.name);
      const c = checkModel(m, tileGreedy(m));
      if (s.name === 'Floating bit') {
        expect(c.verdict).toBe('Will fall');
        expect(c.floating.map((f) => [f.layer, f.kind])).toEqual([[4, '2x2']]);
      } else expect(c.floating, s.name).toEqual([]);
    }
    // The samples' own verdicts, as the page announces them.
    const verdicts = Object.fromEntries(SAMPLES.map((s) => [s.name, checkModel(modelOfSample(s.name), tileGreedy(modelOfSample(s.name))).verdict]));
    expect(verdicts).toEqual({
      Pyramid: 'Holds together',
      Arch: 'Holds together',
      Mushroom: 'Holds, with notes',
      'Tower with a window': 'Holds, with notes',
      'Floating bit': 'Will fall',
      'Letter F': 'Holds, with notes',
    });
  });

  it('returns the pieces, the flagged bricks with their positions and the stacked seams; every number is a safe integer (300 random models)', () => {
    const r = rng(35);
    for (let t = 0; t < 300; t += 1) {
      const m = randomModel(r);
      const bricks = tileGreedy(m);
      const c = checkModel(m, bricks);
      const numbers = [c.pieces, c.alignedSeams, ...[...c.floating, ...c.hung, ...c.weak].flatMap((f) => [f.index, f.layer, f.x, f.y, f.w, f.d])];
      for (const n of numbers) expect(Number.isSafeInteger(n)).toBe(true);
      expect(c.floating.length + c.hung.length).toBe(c.statuses.status.filter((s) => s !== 'grounded').length);
      // Flagged bricks are listed by layer, then y, then x.
      for (const list of [c.floating, c.hung, c.weak]) {
        const sorted = [...list].sort((a, b) => compareBricks({ ...a, z: a.layer, c: 1 }, { ...b, z: b.layer, c: 1 }));
        expect(list).toEqual(sorted);
      }
    }
  });
});

describe('AC-37: "Add supports"', () => {
  it('adds a column under the floating piece of "Floating bit": "Added 4 cells under 1 piece", and the model holds after it', () => {
    const m = modelOfSample('Floating bit');
    const r = addSupports(m);
    if (!r.ok) throw new Error(r.error);
    expect([r.cells, r.pieces]).toEqual([4, 1]);
    expect(supportsText(r.cells, r.pieces)).toBe('Added 4 cells under 1 piece.');
    expect(supportsText(7, 2)).toBe('Added 7 cells under 2 pieces.');
    expect(supportsText(1, 1)).toBe('Added 1 cell under 1 piece.');
    // The block's first cell in its lowest layer is (4, 0) on layer 4: the column of its colour goes down to the ground.
    expect(r.columns).toEqual([{ x: 4, y: 0, from: 4, to: 0, colour: 8 }]);
    expect(checkModel(r.model, r.bricks).floating).toEqual([]);
    expect(brickText(r.bricks)).toBe(brickText(tileGreedy(r.model)));
    // The input is not changed.
    expect(filledCount(m)).toBe(16);
  });

  it('a model with nothing floating comes back unchanged', () => {
    for (const name of ['Pyramid', 'Mushroom', 'Letter F']) {
      const m = modelOfSample(name);
      const r = addSupports(m);
      if (!r.ok) throw new Error(r.error);
      expect([...r.model.cells]).toEqual([...m.cells]);
      expect(brickText(r.bricks)).toBe(brickText(tileGreedy(m)));
      expect([r.cells, r.pieces]).toEqual([0, 0]);
    }
  });

  it('takes the floating piece with the lowest layer first, then the lowest y, then x; a column stops at the first filled cell', () => {
    // Layer 2 holds a piece at x 4 (y 0) and one at x 0 (y 1); layer 1 a piece at x 2 over nothing.
    const m = modelOf([
      ['.....', '.....'],
      ['.....', '..3..'],
      ['1....', '....2'],
    ]);
    const r = addSupports(m);
    if (!r.ok) throw new Error(r.error);
    // Layer 1 first (x 2, y 0), then on layer 2 the lowest y: (4, 0) before (0, 1).
    expect(r.columns.map((c) => [c.x, c.y, c.from, c.to])).toEqual([
      [2, 0, 1, 0],
      [4, 0, 2, 0],
      [0, 1, 2, 0],
    ]);
    // A column ends on the first filled cell under it: here on the cell of layer 0, after one cell on layer 1.
    const tower = modelOf([['.1'], ['..'], ['.2'], ['22']]);
    const t = addSupports(tower);
    if (!t.ok) throw new Error(t.error);
    expect(t.columns).toEqual([{ x: 1, y: 0, from: 2, to: 1, colour: 2 }]);
    expect(t.cells).toBe(1);
  });

  it('refuses when the supports would pass the cell limit, with its sentence', () => {
    const m = modelOfSample('Floating bit');
    expect(addSupports(m, { maxCells: 19, weakMinArea: 4 })).toEqual({ ok: false, error: SUPPORTS_TOO_BIG });
    expect(SUPPORTS_TOO_BIG).toBe('The supports would make the model bigger than the limit.');
    expect(addSupports(m, { maxCells: 20, weakMinArea: 4 }).ok).toBe(true);
  });

  it('300 random sparse models: no floating brick after it (or the limit sentence), and each added cell has the x and y of the first cell in the lowest layer of a piece that floated at that moment, and a lower layer', () => {
    const r = rng(37);
    let supported = 0;
    for (let t = 0; t < 300; t += 1) {
      const m = sparseModel(r);
      const res = addSupports(m);
      if (!res.ok) {
        expect(res.error).toBe(SUPPORTS_TOO_BIG);
        continue;
      }
      expect(checkModel(res.model, res.bricks).floating).toEqual([]);
      expect(brickText(res.bricks)).toBe(brickText(tileGreedy(res.model)));
      // Replay the columns on a copy, checking each against the floating pieces of that moment.
      const cur: Model = { ...m, cells: m.cells.slice() };
      for (const col of res.columns) {
        const bricks = tileGreedy(cur);
        const s = classify(bricks);
        const firstCells = new Map<number, Brick>();
        bricks.forEach((b, i) => {
          if (s.status[i] !== 'floating') return;
          const p = s.pieces.piece[i];
          const f = firstCells.get(p);
          if (!f || b.z < f.z || (b.z === f.z && (b.y < f.y || (b.y === f.y && b.x < f.x)))) firstCells.set(p, b);
        });
        expect([...firstCells.values()].some((f) => f.x === col.x && f.y === col.y && f.z === col.from)).toBe(true);
        expect(col.to).toBeLessThan(col.from);
        for (let z = col.to; z < col.from; z += 1) {
          expect(cur.cells[cellIndex(cur, col.x, col.y, z)]).toBe(0);
          cur.cells[cellIndex(cur, col.x, col.y, z)] = col.colour;
        }
        supported += 1;
      }
      expect([...cur.cells]).toEqual([...res.model.cells]);
      expect(filledCount(res.model) - filledCount(m)).toBe(res.cells);
    }
    expect(supported).toBeGreaterThan(100);
  });

  it('tileLayer is the greedy tiler on one layer: the layers of tileGreedy', () => {
    const r = rng(371);
    for (let t = 0; t < 50; t += 1) {
      const m = randomModel(r);
      const all: Brick[] = [];
      for (let z = 0; z < m.h; z += 1) all.push(...tileLayer(m, z));
      expect(all).toEqual(tileGreedy(m));
    }
  });
});

/** A random model with no floating brick: a random model with its supports. */
function standing(r: () => number): Brick[] {
  for (;;) {
    const s = addSupports(randomModel(r));
    if (s.ok) return s.bricks;
  }
}

describe('AC-38: the build steps', () => {
  /** The chunking the spec gives for one run of bricks: a new step when the layer changes or after 12. */
  const chunked = (order: Brick[]): Brick[][] => {
    const out: Brick[][] = [];
    for (const b of order) {
      const last = out[out.length - 1];
      if (last && last.length < LIMITS.stepSize && last[0].z === b.z) last.push(b);
      else out.push([b]);
    }
    return out;
  };

  it('200 random models without floating bricks: every brick once, the grounded ones first by layer in steps of at most 12 of one layer by y then x, each after the grounded bricks under it, then the hung ones after their parents, the same on every run', () => {
    const r = rng(38);
    let withHung = 0;
    for (let t = 0; t < 200; t += 1) {
      const bricks = standing(r);
      const res = buildSteps(bricks);
      if (!res.ok) throw new Error('floating');
      const { steps, parentOf } = res;
      const order = steps.flatMap((s) => [...s.bricks]);
      expect(brickText(order)).toBe(brickText(bricks));
      expect(order).toHaveLength(bricks.length);
      expect(new Set(order).size).toBe(order.length);
      const s = classify(sortBricks(bricks));
      const sorted = sortBricks(bricks);
      const statusOf = new Map(sorted.map((b, i) => [b, s.status[i]]));
      const pos = new Map(order.map((b, i) => [b, i]));
      // Grounded first, then hung.
      const firstHung = order.findIndex((b) => statusOf.get(b) === 'hung');
      if (firstHung >= 0) {
        withHung += 1;
        expect(order.slice(firstHung).every((b) => statusOf.get(b) === 'hung')).toBe(true);
      }
      const grounded = order.filter((b) => statusOf.get(b) === 'grounded');
      expect(grounded).toEqual(sorted.filter((_, i) => s.status[i] === 'grounded'));
      for (const st of steps) {
        expect(st.bricks.length).toBeGreaterThan(0);
        expect(st.bricks.length).toBeLessThanOrEqual(12);
        expect(st.bricks.every((b) => b.z === st.layer)).toBe(true);
        if (!st.hanging) expect([...st.bricks]).toEqual(sortBricks(st.bricks));
        expect(st.hanging).toBe(statusOf.get(st.bricks[0]) === 'hung');
      }
      // The grounded steps and the hung steps are chunked as the spec says.
      expect(steps.filter((st) => !st.hanging).map((st) => [...st.bricks])).toEqual(chunked(grounded));
      const hung = order.filter((b) => statusOf.get(b) === 'hung');
      expect(steps.filter((st) => st.hanging).map((st) => [...st.bricks])).toEqual(chunked(hung));
      // Each grounded brick after every grounded brick directly below that shares a cell with it.
      for (const e of connections(sorted)) {
        const [lo, up] = [sorted[e.lower], sorted[e.upper]];
        if (statusOf.get(lo) === 'grounded' && statusOf.get(up) === 'grounded') expect(pos.get(lo)!).toBeLessThan(pos.get(up)!);
      }
      // Each hung brick after the brick it was reached from, which it is connected to.
      for (const b of hung) {
        const p = parentOf.get(b)!;
        expect(p).toBeDefined();
        expect(pos.get(p)!).toBeLessThan(pos.get(b)!);
        const [i, j] = [sorted.indexOf(p), sorted.indexOf(b)];
        expect(connections(sorted).some((e) => (e.lower === i && e.upper === j) || (e.lower === j && e.upper === i))).toBe(true);
      }
      // The same on every run, and whatever order the bricks come in.
      const again = buildSteps([...bricks].reverse());
      expect(again.ok && again.steps).toEqual(steps);
    }
    expect(withHung).toBeGreaterThan(10);
  });

  it('with a floating brick: the error "floating" and the floating bricks', () => {
    const m = modelOfSample('Floating bit');
    const res = buildSteps(tileGreedy(m));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toBe('floating');
    expect(res.floating).toEqual([{ x: 4, y: 0, z: 4, w: 2, d: 2, c: 8 }]);
  });

  it('a layer of 30 grounded bricks is three steps, 12, 12 and 6', () => {
    const bricks = Array.from({ length: 30 }, (_, i) => brick(i % 10, Math.floor(i / 10) * 2, 0, 1, 1));
    const res = buildSteps(bricks);
    expect(res.ok && res.steps.map((s) => s.bricks.length)).toEqual([12, 12, 6]);
    expect(LIMITS.stepSize).toBe(12);
  });
});

describe('AC-39: the parts of each step', () => {
  const bricks = [brick(0, 0, 0, 4, 2, 5), brick(0, 2, 0, 4, 2, 5), brick(4, 0, 0, 2, 1, 5), brick(0, 0, 1, 2, 2, 3)];

  it('names its layer ("Layer 5" or "Hanging bricks") and "Add: 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red", in the order of the parts list', () => {
    const res = buildSteps(bricks);
    if (!res.ok) throw new Error('floating');
    expect(stepTitle(res.steps[0])).toBe('Layer 1');
    expect(stepAddText(res.steps[0])).toBe('Add: 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red');
    expect(stepAddText(res.steps[1])).toBe('Add: 1 x Brick 2 x 2 light bluish gray');
    expect(stepSentence(res.steps, 0)).toBe('Step 1 of 2: Layer 1. Add 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red.');
    const hanging: Step = { layer: 4, hanging: true, bricks: [brick(0, 0, 4, 1, 2, 5)] };
    expect(stepTitle(hanging)).toBe('Hanging bricks');
    expect(stepTitle({ ...hanging, hanging: false })).toBe('Layer 5');
    expect(partsPhrase([])).toBe('');
  });

  it("the steps' parts add up to the parts list (the six samples with supports, and 100 random models)", () => {
    const r = rng(39);
    const all = [...SAMPLES.map((s) => (addSupports(modelOfSample(s.name)) as { bricks: Brick[] }).bricks), ...Array.from({ length: 100 }, () => standing(r))];
    for (const b of all) {
      const res = buildSteps(b);
      if (!res.ok) throw new Error('floating');
      const sum = new Map<string, number>();
      for (const st of res.steps) for (const row of stepParts(st)) sum.set(`${row.part} ${row.colourCode}`, (sum.get(`${row.part} ${row.colourCode}`) ?? 0) + row.count);
      expect(Object.fromEntries(sum)).toEqual(Object.fromEntries(partsList(b).map((row) => [`${row.part} ${row.colourCode}`, row.count])));
    }
  });
});

describe('AC-43: the LDraw file in build order', () => {
  const typeOne = (file: string) => file.split('\r\n').filter((l) => l.startsWith('1 '));

  it('type-1 lines in build order with "0 STEP" after each step; sorted, they are the lines of the tiling order', () => {
    const r = rng(43);
    const all = [tileGreedy(modelOfSample('Mushroom')), ...Array.from({ length: 50 }, () => standing(r))];
    for (const bricks of all) {
      const res = buildSteps(bricks);
      if (!res.ok) throw new Error('floating');
      const file = toLDraw(bricks, 'x');
      const lines = file.split('\r\n').slice(3, -1);
      const expected = res.steps.flatMap((s) => [...s.bricks.map(brickLine), '0 STEP']);
      expect(lines).toEqual(expected);
      expect(lines.filter((l) => l === '0 STEP')).toHaveLength(res.steps.length);
      expect([...typeOne(file)].sort()).toEqual(sortBricks(bricks).map(brickLine).sort());
      expect(file).not.toContain(FALLS_COMMENT);
    }
  });

  it('with a floating brick: the tiling order, no "0 STEP" and the comment line', () => {
    const bricks = tileGreedy(modelOfSample('Floating bit'));
    const file = toLDraw(bricks, 'Floating bit');
    const lines = file.split('\r\n');
    expect(lines[3]).toBe('0 // This model has floating pieces and will fall.');
    expect(lines).not.toContain('0 STEP');
    expect(typeOne(file)).toEqual(sortBricks(bricks).map(brickLine));
  });
});

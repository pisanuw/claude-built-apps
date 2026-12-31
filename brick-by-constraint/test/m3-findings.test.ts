/**
 * The engine's findings carried from milestone 2's review (build/review-m2-r1.md):
 * R2.1-3 (a scaled picture's transparent edges), R2.1-7 (the scene note's
 * words) and R2.1-8's `.vox` guard (a short `RGBA` chunk). Each has the case
 * the finding names, the nearest case the old code got right, and another
 * form of the same input. The page's findings are in test/m3-app.test.ts.
 * Also milestone 3's review: R3.1-1 (a weak join's dot in the 3D view), and
 * R3.3-1 and R3.3-2 (the dot's least size in pixels, painted last, and the
 * side dot's painting).
 */
import { describe, expect, it } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { cellAt, emptyModel, filledCount, type Model } from '../src/core/model';
import { checkModel } from '../src/core/stability';
import { tileGreedy } from '../src/core/tiling';
import { flagsOf } from '../src/ui/app';
import { isoBounds, isoDisplayList, paintIso, type IsoCell, type Turn } from '../src/ui/iso';
import { fitPicture, gridFromRgba, resampleGrid, type GreyGrid } from '../src/core/picture';
import { parseVox, VOX_SENTENCES } from '../src/core/vox';
import { int, rng } from './helpers';
import { chunk, voxBytes } from './vox-writer';

/** Bytes that throw when read past their end. */
function guarded(b: Uint8Array): Uint8Array {
  return new Proxy(b, {
    get(t, p) {
      if (typeof p === 'string' && /^\d+$/.test(p) && Number(p) >= t.length) throw new Error(`read past the end at ${p} of ${t.length}`);
      const v = Reflect.get(t, p);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

const picture = (w: number, h: number, px: (x: number, y: number) => [number, number, number, number]): GreyGrid => {
  const rgba = new Uint8Array(4 * w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) rgba.set(px(x, y), 4 * (y * w + x));
  return gridFromRgba(w, h, rgba);
};

describe('R2.1-3: transparent pixels add nothing to a scaled picture, inverted or not', () => {
  it('a picture transparent on its left half and white on its right makes no cells inverted (it made a wall 3 high before)', () => {
    const g = picture(96, 96, (x) => (x < 48 ? [0, 0, 0, 0] : [255, 255, 255, 255]));
    const r = fitPicture(g, { levels: 8, invert: true, colour: 'picture' });
    expect(r.ok).toBe(false);
    // Not inverted, the white half is 8 high and the transparent half empty, as before.
    const n = fitPicture(g, { levels: 8, invert: false, colour: 1 });
    if (!n.ok) throw new Error(n.error);
    expect(n.model.h).toBe(8);
    expect(cellAt(n.model, 0, 0, 0)).toBe(0);
    expect(cellAt(n.model, n.model.w - 1, 0, 7)).toBe(1);
  });

  it('a grey disc on a transparent background: its rim is no taller than its inside, and its colour is the disc\'s', () => {
    const g = picture(128, 128, (x, y) => ((x - 63.5) ** 2 + (y - 63.5) ** 2 <= 50 ** 2 ? [200, 200, 200, 255] : [0, 0, 0, 0]));
    const r = fitPicture(g, { levels: 8, invert: true, colour: 'picture' });
    if (!r.ok) throw new Error(r.error);
    // Inside: (55 * 8 + 254) div 255 = 2 cells. Before the fix the rim stood 3 high.
    expect(r.model.h).toBe(2);
    const colours = new Set([...r.model.cells].filter((c) => c !== 0));
    expect(colours.size).toBe(1);
  });

  it('the nearest case: an opaque picture averages as before (coverage 255 everywhere is the same as none)', () => {
    const r = (x: number, y: number): [number, number, number, number] => [(x * 37 + y * 11) % 256, (x * 5) % 256, (y * 9) % 256, 255];
    const opaque = picture(50, 30, r);
    const none: GreyGrid = { w: opaque.w, h: opaque.h, grey: opaque.grey, rgb: opaque.rgb };
    const a = resampleGrid(opaque, 25, 15);
    const b = resampleGrid(none, 25, 15);
    expect([...a.grey]).toEqual([...b.grey]);
    expect([...a.rgb!]).toEqual([...b.rgb!]);
    expect([...a.alpha!].every((v) => v === 255)).toBe(true);
    // Without coverage it is the plain rounded mean: 0, 1, 2, 3 averaged is 2 (1.5 rounded up).
    expect([...resampleGrid({ w: 4, h: 1, grey: new Uint8Array([0, 1, 2, 3]) }, 1, 1).grey]).toEqual([2]);
  });

  it('another form: half-covered pixels weigh by their coverage; a cell with no coverage at all is empty', () => {
    // Two pixels into one: white at full coverage and black at a quarter: grey (255 * 255 + 0 * 64) / 319 = 204, coverage 160.
    const g = picture(2, 1, (x) => (x === 0 ? [255, 255, 255, 255] : [0, 0, 0, 64]));
    const s = resampleGrid(g, 1, 1);
    expect([s.grey[0], s.alpha![0]]).toEqual([204, 160]);
    const clear = resampleGrid(picture(2, 1, () => [90, 90, 90, 0]), 1, 1);
    expect([clear.grey[0], clear.alpha![0]]).toEqual([0, 0]);
  });
});

describe('R2.1-7: the scene note is true for every file with a scene', () => {
  it('says that any moves and turns are ignored, not that the file has them', () => {
    const r = parseVox(voxBytes({ version: 200, scene: true, models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] }));
    if (!r.ok) throw new Error(r.error);
    expect(r.notes).toEqual(["Any moves and turns in this file's scene are ignored: the first model is used as it is."]);
    expect(VOX_SENTENCES.scene).toBe(r.notes[0]);
    // The nearest case: a file without a scene has no such note.
    const plain = parseVox(voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] }));
    expect(plain.ok && plain.notes).toEqual([]);
  });
});

describe('R2.1-8: a short RGBA chunk is refused, never read past its end', () => {
  const le32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const file = (rgba: number[]): Uint8Array => {
    const kids = [...chunk('SIZE', [...le32(1), ...le32(1), ...le32(1)]), ...chunk('XYZI', [...le32(1), 0, 0, 0, 255]), ...chunk('RGBA', rgba)];
    return new Uint8Array([...[86, 79, 88, 32], ...le32(150), ...chunk('MAIN', [], kids)]);
  };

  it('a 4-byte RGBA chunk as the last chunk, with a voxel of index 255: 80 bytes, refused as damaged', () => {
    const b = file([1, 2, 3, 4]);
    expect(b.length).toBe(80);
    expect(parseVox(guarded(b))).toEqual({ ok: false, error: VOX_SENTENCES.damaged });
  });

  it('another form: an RGBA chunk 4 bytes short of 1,024 is refused too; the nearest case, a whole one, is read', () => {
    expect(parseVox(guarded(file(new Array(1020).fill(9))))).toEqual({ ok: false, error: VOX_SENTENCES.damaged });
    const whole = parseVox(guarded(file(new Array(1024).fill(255))));
    expect(whole.ok).toBe(true);
  });
});

describe('R3.1-1: a weak join has one dot in the 3D view, where it shows after painting, in every turn', () => {
  const model = (text: string): Model => {
    const r = parseLayerText(text);
    if (!r.ok) throw new Error(r.error.message);
    return r.model;
  };
  /** The display list of a model at a turn, with the check's flags, and the weak bricks' indices. */
  const listOf = (m: Model, turn: Turn, maxLayer = m.h - 1): { cells: IsoCell[]; weak: number[] } => {
    const bricks = tileGreedy(m);
    const flags = flagsOf(checkModel(m, bricks));
    const weak = flags.flatMap((f, i) => (f === 'weak' ? [i] : []));
    return { cells: isoDisplayList(bricks, m, { turn, maxLayer }, { flags }), weak };
  };
  const dots = (cells: IsoCell[], brick: number) => cells.filter((c) => c.brick === brick && c.dot !== null);

  /**
   * What the viewer sees through a screen point, found by casting a ray and
   * not by the painter (as AC-30's exact-order test does): the first cube the
   * ray meets, and the face it enters by. The point is in lattice units (a =
   * u - v, b = u + v + 2z); the ray is (a, 0, -b/2 ... ) moving along (1, 1, -1).
   */
  const seen = (cells: readonly IsoCell[], a: number, b: number): { cell: number; face: string } | null => {
    const base = [a, 0, b / 2 - a / 2];
    const dir = [1, 1, -1];
    let best: { cell: number; face: string } | null = null;
    let bestT = Infinity;
    cells.forEach((c, i) => {
      const lo = [c.u, c.v, c.z];
      let t0 = -Infinity;
      let t1 = Infinity;
      let axis = -1;
      for (let k = 0; k < 3; k += 1) {
        const p = (lo[k] - base[k]) / dir[k];
        const q = (lo[k] + 1 - base[k]) / dir[k];
        if (Math.min(p, q) > t0) {
          t0 = Math.min(p, q);
          axis = k;
        }
        t1 = Math.min(t1, Math.max(p, q));
      }
      if (t0 < t1 && t0 < bestT) {
        bestT = t0;
        best = { cell: i, face: ['left', 'right', 'top'][axis] };
      }
    });
    return best;
  };
  /**
   * Points on the rim of the dot as `paintIso` draws it at a desktop cell
   * (17 px and up, where the pixel floors of D-53 do not bind), in cells on
   * the screen: on a top an ellipse of 0.18 cos 30° 1.15 by 0.18 x 0.6, on a
   * side a circle of 0.16 (R3.3-2), at angles that miss the grid's lines.
   */
  const disc = (a: number, b: number, face: string): [number, number][] =>
    Array.from({ length: 8 }, (_, k) => {
      const t = 0.3 + (k * Math.PI) / 4;
      const [rx, ry] = face === 'top' ? [0.18 * (Math.sqrt(3) / 2) * 1.15, 0.18 * 0.6] : [0.16, 0.16];
      const X = a * (Math.sqrt(3) / 2) + rx * Math.cos(t);
      const Y = -b / 2 + ry * Math.sin(t);
      return [X / (Math.sqrt(3) / 2), -2 * Y];
    });
  /** True when every point of the painted dot's rim shows its own cell's face. */
  const dotShows = (cells: IsoCell[], i: number): boolean => {
    const d = cells[i].dot!;
    return disc(d.a, d.b, d.face).every(([a, b]) => {
      const hit = seen(cells, a, b);
      return hit !== null && hit.cell === i && hit.face === d.face;
    });
  };
  /** True when some part of the brick shows: a ray through a centre of one of its faces' triangles meets it first. */
  const brickShows = (cells: IsoCell[], brick: number): boolean =>
    cells.some((c, i) => {
      if (c.brick !== brick) return false;
      return c.faces.some((f) => {
        const [A, B] = [c.u - c.v, c.u + c.v + 2 * c.z];
        const pts: [number, number][] =
          f.kind === 'top'
            ? [[A - 1 / 3, B + 3], [A + 1 / 3, B + 3]]
            : f.kind === 'left'
              ? [[A - 1 / 3, B + 1], [A - 2 / 3, B + 2]]
              : [[A + 1 / 3, B + 1], [A + 2 / 3, B + 2]];
        return pts.some(([a, b]) => cells[seen(cells, a, b)?.cell ?? -1]?.brick === brick && seen(cells, a, b)?.cell === i);
      });
    });

  /** Checks every turn of a model: each weak brick that shows has exactly one dot, and all of the dot shows. */
  const check = (m: Model, maxLayer = m.h - 1) => {
    let placed = 0;
    for (const turn of [0, 1, 2, 3] as Turn[]) {
      const { cells, weak } = listOf(m, turn, maxLayer);
      for (const w of weak) {
        const mine = dots(cells, w);
        if (!brickShows(cells, w)) {
          expect(mine, `turn ${turn}: a hidden brick has no dot`).toHaveLength(0);
          continue;
        }
        expect(mine, `turn ${turn}`).toHaveLength(1);
        const i = cells.indexOf(mine[0]);
        expect(dotShows(cells, i), `turn ${turn}: the dot at (${mine[0].x}, ${mine[0].y}, ${mine[0].z}) ${mine[0].dot!.face} shows`).toBe(true);
        placed += 1;
      }
    }
    return placed;
  };

  // Round 2's model: a 2x2 on layer 3 overhangs the weak 1x4's middle towards the viewer at turn 0.
  const overhang = 'layer 0\n...3\n....\nlayer 1\n5555\n....\nlayer 2\nee..\nee..\n';
  const mirror = (text: string) => text.split('\n').map((l) => (l.startsWith('layer') ? l : [...l].reverse().join(''))).join('\n');

  it("round 2's case: the cube that overhangs the middle top does not hide the dot, in each turn, and its mirror image the same", () => {
    expect(check(model(overhang))).toBe(4);
    expect(check(model(mirror(overhang)))).toBe(4);
    // At turn 0 the dot leaves the covered middle (x 2) for the top that shows whole at the east end.
    const { cells, weak } = listOf(model(overhang), 0);
    expect(dots(cells, weak[0]).map((c) => [c.x, c.y, c.z, c.dot!.face])).toEqual([[3, 1, 1, 'top']]);
  });

  it("round 1's cases: a cube on the middle of a weak 1x4 (no half dot), a weak 1x4 under a wall (a side), a cube on a weak 2x2", () => {
    expect(check(model('layer 0\n3...\nlayer 1\n5555\nlayer 2\n.e..\n'))).toBe(4);
    expect(check(model('layer 0\n3...\nlayer 1\n5555\nlayer 2\n3333\n'))).toBe(4);
    expect(check(model('layer 0\n...\n3..\nlayer 1\n55.\n55.\nlayer 2\n...\ne..\n'))).toBe(4);
    // Under the wall every top is covered: at turn 0 the dot is on the 1x4's south side (-v), its middle cell rounded down.
    const wall = listOf(model('layer 0\n3...\nlayer 1\n5555\nlayer 2\n3333\n'), 0);
    expect(dots(wall.cells, wall.weak[0]).map((c) => [c.x, c.dot!.face])).toEqual([[1, 'right']]);
  });

  it('3,000 random models up to 6 x 5 x 4, in all four turns: every weak brick that shows has one dot, all of it showing; one that shows nowhere has none', () => {
    // Mostly one colour and fairly full, so weak joins are common (about one model in ten has one).
    const r = rng(311);
    let placed = 0;
    let weak = 0;
    for (let i = 0; i < 3000; i += 1) {
      const m = emptyModel(int(r, 2, 6), int(r, 2, 5), int(r, 2, 4));
      const density = 0.4 + r() * 0.4;
      const colours = [int(r, 1, 16), int(r, 1, 16)];
      for (let k = 0; k < m.cells.length; k += 1) if (r() < density) m.cells[k] = colours[r() < 0.8 ? 0 : 1];
      if (filledCount(m) === 0) continue;
      weak += checkModel(m, tileGreedy(m)).weak.length;
      placed += check(m);
    }
    expect(weak).toBeGreaterThan(200);
    expect(placed).toBeGreaterThan(600);
  });

  it('the nearest case the old code got right: a weak brick on the top layer keeps its dot on its middle top, rounded down', () => {
    for (const [text, at] of [
      ['layer 0\n3...\nlayer 1\n5555\n', [1, 0]],
      ['layer 0\n...\n3..\nlayer 1\n55.\n55.\n', [0, 0]],
    ] as const) {
      const m = model(text);
      for (const turn of [0, 1, 2, 3] as Turn[]) {
        const { cells, weak } = listOf(m, turn);
        const mine = dots(cells, weak[0]);
        expect(mine.map((c) => [c.x, c.y, c.dot!.face])).toEqual([[...at, 'top']]);
        // At the top's centre: a = u - v, b = u + v + 2z + 3.
        expect(mine[0].dot!.a).toBeCloseTo(mine[0].u - mine[0].v, 9);
        expect(mine[0].dot!.b).toBeCloseTo(mine[0].u + mine[0].v + 2 * mine[0].z + 3, 9);
      }
      expect(check(m)).toBe(4);
    }
  });

  it('painted: the dot is filled in its face\'s edge colour at its own place; "Show up to layer" that uncovers the brick brings it back to the middle top; a brick that is not weak has none', () => {
    const m = model(overhang);
    const { cells, weak } = listOf(m, 0);
    const calls: string[] = [];
    const ctx = {
      canvas: { width: 300, height: 300 },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      setTransform: () => undefined,
      fillRect: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      stroke: () => undefined,
      ellipse: (x: number, y: number) => calls.push(`ellipse ${x.toFixed(3)},${y.toFixed(3)}`),
      arc: () => undefined,
      save: () => undefined,
      restore: () => undefined,
      clip: () => undefined,
      setLineDash: () => undefined,
      fill: () => calls.push(`fill ${ctx.fillStyle}`),
    };
    paintIso(ctx as unknown as CanvasRenderingContext2D, cells, { canvas: '#ffffff' }, 10, 4);
    const c = dots(cells, weak[0])[0];
    // Where paintIso puts the dot: 4 + (x - x0) * 10, from the list's bounds; filled at once in its top's edge colour.
    const bounds = isoBounds(cells);
    const at = `ellipse ${(4 + (c.dot!.a * (Math.sqrt(3) / 2) - bounds.x0) * 10).toFixed(3)},${(4 + (-c.dot!.b / 2 - bounds.y0) * 10).toFixed(3)}`;
    const k = calls.lastIndexOf(at);
    expect(k).toBeGreaterThan(0);
    expect(calls[k + 1]).toBe(`fill ${c.faces.find((f) => f.kind === 'top')!.edge}`);
    const low = listOf(m, 0, 1);
    expect(dots(low.cells, low.weak[0]).map((k) => [k.x, k.y, k.z, k.dot!.face])).toEqual([[1, 1, 1, 'top']]);
    const plain = isoDisplayList(tileGreedy(m), m, { turn: 0, maxLayer: m.h - 1 });
    expect(plain.filter((k) => k.dot !== null)).toEqual([]);
  });

  /** One fill of a painted list: the shape filled (a face's outline, or an ellipse's or an arc's numbers) and its colour. */
  interface Filled {
    readonly shape: 'face' | 'ellipse' | 'arc';
    readonly at: number[];
    readonly colour: string;
  }
  /** Paints a list on a context that records every fill in order (R3.3-1, R3.3-2). */
  const paintFills = (cells: IsoCell[], cell: number): Filled[] => {
    const fills: Filled[] = [];
    let shape: Filled['shape'] = 'face';
    let at: number[] = [];
    const ctx = {
      canvas: { width: 2000, height: 2000 },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      setTransform: () => undefined,
      fillRect: () => undefined,
      beginPath: () => {
        shape = 'face';
        at = [];
      },
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      stroke: () => undefined,
      ellipse: (x: number, y: number, rx: number, ry: number) => {
        shape = 'ellipse';
        at = [x, y, rx, ry];
      },
      arc: (x: number, y: number, r: number) => {
        shape = 'arc';
        at = [x, y, r];
      },
      save: () => undefined,
      restore: () => undefined,
      clip: () => undefined,
      setLineDash: () => undefined,
      fill: () => fills.push({ shape, at, colour: ctx.fillStyle }),
    };
    paintIso(ctx as unknown as CanvasRenderingContext2D, cells, { canvas: '#ffffff' }, cell, 4);
    return fills;
  };
  /** The dot's centre on the canvas as paintIso places it: pad + (screen - bounds) x cell. */
  const centreOf = (cells: IsoCell[], c: IsoCell, cell: number): [number, number] => {
    const b = isoBounds(cells);
    return [4 + (c.dot!.a * (Math.sqrt(3) / 2) - b.x0) * cell, 4 + (-c.dot!.b / 2 - b.y0) * cell];
  };
  const COS30 = Math.sqrt(3) / 2;
  // A weak 1x4 on one stud (its top shows: a top dot), and the same under a wall (every top covered: a side dot).
  const onOneStud = 'layer 0\n3...\nlayer 1\n5555\n';
  const underWall = 'layer 0\n3...\nlayer 1\n5555\nlayer 2\n3333\n';

  it('R3.3-1: at cell 4 (the 3D view\'s smallest) the top dot is at least 3 by 1.8 px and the side dot 2 px in radius, in every turn, filled after the last face', () => {
    for (const [text, face] of [
      [onOneStud, 'top'],
      [underWall, 'side'],
    ] as const) {
      for (const turn of [0, 1, 2, 3] as Turn[]) {
        const { cells, weak } = listOf(model(text), turn);
        const [c] = dots(cells, weak[0]);
        expect(c.dot!.face === 'top' ? 'top' : 'side', `turn ${turn}`).toBe(face);
        const fills = paintFills(cells, 4);
        const [x, y] = centreOf(cells, c, 4);
        const dot = fills.findIndex((f) => f.shape !== 'face' && Math.abs(f.at[0] - x) < 1e-9 && Math.abs(f.at[1] - y) < 1e-9);
        expect(dot, `turn ${turn}: the dot is filled at its centre`).toBeGreaterThan(0);
        const f = fills[dot];
        if (face === 'top') {
          expect(f.shape).toBe('ellipse');
          // Without the floor: 4 x 0.18 x cos 30° x 1.15 = 0.72 and 4 x 0.18 x 0.6 = 0.43 px.
          expect(f.at[2]).toBeCloseTo(3, 9);
          expect(f.at[3]).toBeCloseTo(1.8, 9);
        } else {
          expect(f.shape).toBe('arc');
          expect(f.at[2]).toBeCloseTo(2, 9);
        }
        expect(f.colour).toBe(c.faces.find((g) => g.kind === c.dot!.face)!.edge);
        // Painted last: no face is filled after it, so no nearer face covers the part that spills (D-53).
        expect(fills.slice(dot + 1).filter((g) => g.shape === 'face'), `turn ${turn}`).toEqual([]);
        expect(dot).toBeGreaterThan(fills.map((g) => g.shape).lastIndexOf('face'));
      }
    }
  });

  it('R3.3-1, the nearest case: at cell 28 and at cell 17 the dots are their size in cells, as before the floor', () => {
    for (const cell of [28, 17]) {
      const top = listOf(model(onOneStud), 0);
      const t = dots(top.cells, top.weak[0])[0];
      const tf = paintFills(top.cells, cell).find((f) => f.shape === 'ellipse')!;
      expect(tf.at.slice(0, 2)).toEqual(centreOf(top.cells, t, cell));
      expect(tf.at[2]).toBeCloseTo(cell * 0.18 * COS30 * 1.15, 9);
      expect(tf.at[3]).toBeCloseTo(cell * 0.18 * 0.6, 9);
      const side = listOf(model(underWall), 0);
      const s = dots(side.cells, side.weak[0])[0];
      const sf = paintFills(side.cells, cell).find((f) => f.shape === 'arc')!;
      expect(sf.at.slice(0, 2)).toEqual(centreOf(side.cells, s, cell));
      expect(sf.at[2]).toBeCloseTo(cell * 0.16, 9);
    }
    // Between: at cell 13 the top's floor binds on both axes (2.33 and 1.40 px without it) and the side's does not (2.08 px).
    const top = listOf(model(onOneStud), 0);
    const tf = paintFills(top.cells, 13).find((f) => f.shape === 'ellipse')!;
    expect([tf.at[2], tf.at[3]]).toEqual([3, 1.8]);
    const side = listOf(model(underWall), 0);
    expect(paintFills(side.cells, 13).find((f) => f.shape === 'arc')!.at[2]).toBeCloseTo(2.08, 9);
  });

  it("R3.3-2: the side dot is painted: under a wall at turn 0 a circle on the 1x4's right side (-v), at its centre, 0.16 of a cell (4.48 px at 28), in that side's edge colour", () => {
    const { cells, weak } = listOf(model(underWall), 0);
    const [c] = dots(cells, weak[0]);
    expect([c.x, c.y, c.z, c.dot!.face]).toEqual([1, 0, 1, 'right']);
    // The right side's centre: a = u - v + 1/2, b = u + v + 2z + 3/2.
    expect(c.dot!.a).toBeCloseTo(c.u - c.v + 0.5, 9);
    expect(c.dot!.b).toBeCloseTo(c.u + c.v + 2 * c.z + 1.5, 9);
    const fills = paintFills(cells, 28);
    const arcs = fills.filter((f) => f.shape === 'arc');
    expect(arcs).toHaveLength(1);
    const [x, y] = centreOf(cells, c, 28);
    expect(arcs[0].at[0]).toBeCloseTo(x, 9);
    expect(arcs[0].at[1]).toBeCloseTo(y, 9);
    expect(arcs[0].at[2]).toBeCloseTo(4.48, 9);
    const right = c.faces.find((f) => f.kind === 'right')!;
    expect(arcs[0].colour).toBe(right.edge);
    // Another form: the edge colour is not the side's own fill, so the dot shows on it (AC-82's 3:1, D-40).
    expect(right.edge).not.toBe(right.fill);
    // The top dot's colour is its top's edge colour, the same rule.
    const top = listOf(model(onOneStud), 0);
    const t = dots(top.cells, top.weak[0])[0];
    expect(paintFills(top.cells, 28).find((f) => f.shape === 'ellipse')!.colour).toBe(t.faces.find((f) => f.kind === 'top')!.edge);
  });
});

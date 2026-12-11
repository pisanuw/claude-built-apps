/**
 * The engine's findings carried from milestone 2's review (build/review-m2-r1.md):
 * R2.1-3 (a scaled picture's transparent edges), R2.1-7 (the scene note's
 * words) and R2.1-8's `.vox` guard (a short `RGBA` chunk). Each has the case
 * the finding names, the nearest case the old code got right, and another
 * form of the same input. The page's findings are in test/m3-app.test.ts.
 * Also milestone 3's review: R3.1-1 (a weak join's dot in the 3D view).
 */
import { describe, expect, it } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { cellAt, type Model } from '../src/core/model';
import { checkModel } from '../src/core/stability';
import { tileGreedy } from '../src/core/tiling';
import { flagsOf } from '../src/ui/app';
import { isoDisplayList, paintIso, type IsoCell, type Turn } from '../src/ui/iso';
import { fitPicture, gridFromRgba, resampleGrid, type GreyGrid } from '../src/core/picture';
import { parseVox, VOX_SENTENCES } from '../src/core/vox';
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

describe('R3.1-1: a weak join has one dot in the 3D view on a face that shows, in every turn', () => {
  const model = (text: string): Model => {
    const r = parseLayerText(text);
    if (!r.ok) throw new Error(r.error.message);
    return r.model;
  };
  /** The display list of a model at a turn, with the check's flags. */
  const listOf = (m: Model, turn: Turn): { cells: IsoCell[]; weak: number[] } => {
    const bricks = tileGreedy(m);
    const flags = flagsOf(checkModel(m, bricks));
    const weak = flags.flatMap((f, i) => (f === 'weak' ? [i] : []));
    return { cells: isoDisplayList(bricks, m, { turn, maxLayer: m.h - 1 }, { flags }), weak };
  };
  const dots = (cells: IsoCell[], brick: number) => cells.filter((c) => c.brick === brick && c.dot !== null);

  const cases: [string, string, 'top' | 'side'][] = [
    // A red 1x4 on one stud, a 1x1 on its x = 1 cell (its middle, rounded down): three tops still show.
    ['a 1x1 on the middle of a weak 1x4', 'layer 0\n3...\nlayer 1\n5555\nlayer 2\n.e..\n', 'top'],
    // A weak 1x4 inside a wall: every top is covered, only sides show.
    ['a weak 1x4 under a 1x4', 'layer 0\n3...\nlayer 1\n5555\nlayer 2\n3333\n', 'side'],
    // A weak 2x2 with a 1x1 on its first cell.
    ['a 1x1 on a weak 2x2', 'layer 0\n...\n3..\nlayer 1\n55.\n55.\nlayer 2\n...\ne..\n', 'top'],
  ];
  for (const [name, text, where] of cases) {
    it(`${name}: exactly one dot in each of the four turns, on a face of the brick that is drawn`, () => {
      const m = model(text);
      for (const turn of [0, 1, 2, 3] as Turn[]) {
        const { cells, weak } = listOf(m, turn);
        expect(weak).toHaveLength(1);
        const mine = dots(cells, weak[0]);
        expect(mine, `turn ${turn}`).toHaveLength(1);
        const [c] = mine;
        expect(c.faces.map((f) => f.kind)).toContain(c.dot);
        expect(c.dot === 'top' ? 'top' : 'side').toBe(where);
        // The visible top nearest the middle: for the 1x4 the 1x1 covers x = 1, so x = 2 (as near, and the next in x).
        if (name.startsWith('a 1x1 on the middle')) expect([c.x, c.y]).toEqual([2, 0]);
        // Painted: a filled dot in the edge colour of its face.
        const fills: string[] = [];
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
          ellipse: () => undefined,
          arc: () => undefined,
          save: () => undefined,
          restore: () => undefined,
          clip: () => undefined,
          setLineDash: () => undefined,
          fill: () => fills.push(ctx.fillStyle),
        };
        paintIso(ctx as unknown as CanvasRenderingContext2D, cells, { canvas: '#ffffff' }, 10, 4);
        const face = c.faces.find((f) => f.kind === c.dot)!;
        expect(fills).toContain(face.edge);
      }
    });
  }

  it('the nearest case the old code got right: a weak brick on the top layer keeps its dot on its middle cell, rounded down', () => {
    for (const [text, at] of [
      ['layer 0\n3...\nlayer 1\n5555\n', [1, 0]],
      ['layer 0\n...\n3..\nlayer 1\n55.\n55.\n', [0, 0]],
    ] as const) {
      const m = model(text);
      for (const turn of [0, 1, 2, 3] as Turn[]) {
        const { cells, weak } = listOf(m, turn);
        const mine = dots(cells, weak[0]);
        expect(mine.map((c) => [c.x, c.y, c.dot])).toEqual([[...at, 'top']]);
      }
    }
  });

  it('another form: "Show up to layer" that uncovers the brick moves the dot back to its middle top; a brick that is not weak has none', () => {
    const m = model('layer 0\n3...\nlayer 1\n5555\nlayer 2\n3333\n');
    const bricks = tileGreedy(m);
    const flags = flagsOf(checkModel(m, bricks));
    const cells = isoDisplayList(bricks, m, { turn: 0, maxLayer: 1 }, { flags });
    expect(cells.filter((c) => c.dot !== null).map((c) => [c.x, c.y, c.z, c.dot])).toEqual([[1, 0, 1, 'top']]);
    const plain = isoDisplayList(bricks, m, { turn: 0, maxLayer: 2 });
    expect(plain.filter((c) => c.dot !== null)).toEqual([]);
  });
});

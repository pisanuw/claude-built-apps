/**
 * Milestone 2's engine: `.vox` files (AC-23, AC-24), pictures as heightmaps
 * (AC-25), the one limits sentence for every way in (AC-31), the brick text
 * read back from a draft (AC-29's check) and the LDraw title made safe
 * (R1.1-2).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../src/core/limits';
import { limitMessage, parseLayerText, scaledNote, serializeLayerText } from '../src/core/layer-text';
import { ldrawTitle, toLDraw } from '../src/core/ldraw';
import { cellAt, emptyModel, filledCount, cellIndex, sizeText, type Model } from '../src/core/model';
import { nearestColour } from '../src/core/palette';
import {
  checkPicture,
  columnHeight,
  fitPicture,
  fitWithin,
  greyOf,
  gridFromRgba,
  heightmapToModel,
  looksLikePicture,
  PICTURE_SENTENCES,
  readImageSize,
  resampleGrid,
  scaledToCellsNote,
  scaledToSideNote,
  type GreyGrid,
} from '../src/core/picture';
import { brickText, MAX_BRICK_TEXT, readBrickText, tileGreedy, validateTiling } from '../src/core/tiling';
import { fitModel, modelsNote, parseVox, scaleDown, versionSentence, VOX_SENTENCES } from '../src/core/vox';
import { abgrToRgb, VOX_DEFAULT_PALETTE } from '../src/core/vox-default-palette';
import { brick, int, randomModel, rng } from './helpers';
import { chunk, groups, jpegHeader, modelFrom, pngHeader, voxBytes, voxelsOf } from './vox-writer';

const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};
const refused = (r: { ok: boolean; error?: string }) => {
  expect(r.ok).toBe(false);
  return (r as { error: string }).error;
};

/** Bytes that throw when read past their end, so a test can prove a reader never does. */
function guarded(b: Uint8Array): Uint8Array {
  return new Proxy(b, {
    get(t, p) {
      if (typeof p === 'string' && /^\d+$/.test(p) && Number(p) >= t.length) throw new Error(`read past the end at ${p} of ${t.length}`);
      const v = Reflect.get(t, p);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

describe('AC-23: .vox files', () => {
  it("uses MagicaVoxel's frame: voxels at (1, 0, 0) and (0, 1, 0) are east and north of the corner cell", () => {
    const r = ok(parseVox(voxBytes({ models: [{ size: [4, 4, 4], voxels: [[0, 0, 0, 1], [1, 0, 0, 1], [0, 1, 0, 1]] }] })));
    expect([r.model.w, r.model.d, r.model.h]).toEqual([2, 2, 1]);
    expect(cellAt(r.model, 1, 0, 0)).not.toBe(0);
    expect(cellAt(r.model, 0, 1, 0)).not.toBe(0);
    expect(cellAt(r.model, 1, 1, 0)).toBe(0);
    // North is the first row of the layer text: (0, 1) is in the first row, (1, 0) in the last.
    expect(serializeLayerText(r.model)).toBe('layer 0\n2.\n22\n');
    expect(r.notes).toEqual([]);
  });

  it('trims the box to the filled cells, so the model starts at (0, 0, 0); colour index 0 is empty', () => {
    const r = ok(parseVox(voxBytes({ models: [{ size: [20, 20, 20], voxels: [[5, 6, 7, 1], [6, 6, 9, 1], [1, 1, 1, 0]] }] })));
    expect([r.model.w, r.model.d, r.model.h]).toEqual([2, 1, 3]);
    expect(cellAt(r.model, 0, 0, 0)).not.toBe(0);
    expect(cellAt(r.model, 1, 0, 2)).not.toBe(0);
    expect(filledCount(r.model)).toBe(2);
  });

  it("maps one voxel index through each palette: the file's RGBA entry i - 1, or the bundled default palette's entry i", () => {
    // Default palette, index 36: 0xff0000ff, pure red, nearest "Red".
    expect(abgrToRgb(VOX_DEFAULT_PALETTE[36])).toEqual([255, 0, 0]);
    const viaDefault = ok(parseVox(voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 36]] }] })));
    expect(cellAt(viaDefault.model, 0, 0, 0)).toBe(nearestColour(255, 0, 0).index);
    expect(cellAt(viaDefault.model, 0, 0, 0)).toBe(5);
    // A file whose RGBA entry 35 is blue and entry 36 is red: index 36 is blue (entry i - 1).
    const rgba = Array.from({ length: 256 }, () => [0, 0, 0, 255] as [number, number, number, number]);
    rgba[35] = [30, 90, 168, 255];
    rgba[36] = [255, 0, 0, 255];
    const viaFile = ok(parseVox(voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 36]] }], rgba })));
    expect(cellAt(viaFile.model, 0, 0, 0)).toBe(14); // Blue
    // Entry 0 of the default palette is unused; index 1 is white, index 255 near black.
    expect(VOX_DEFAULT_PALETTE).toHaveLength(256);
    expect(VOX_DEFAULT_PALETTE[0]).toBe(0);
    expect(abgrToRgb(VOX_DEFAULT_PALETTE[1])).toEqual([255, 255, 255]);
    expect(abgrToRgb(VOX_DEFAULT_PALETTE[255])).toEqual([17, 17, 17]);
    // The bundled table is the format description's: 256 distinct values but the first (and its 0xff alpha everywhere else).
    expect(new Set(VOX_DEFAULT_PALETTE).size).toBe(256);
    expect(VOX_DEFAULT_PALETTE.slice(1).every((v) => v >>> 24 === 0xff)).toBe(true);
  });

  it('a file with more than one model gives the first, with the note "This file has N models. The first one is used."', () => {
    const r = ok(parseVox(voxBytes({ pack: true, models: [{ size: [2, 1, 1], voxels: [[0, 0, 0, 1], [1, 0, 0, 1]] }, { size: [1, 1, 3], voxels: [[0, 0, 0, 1], [0, 0, 1, 1], [0, 0, 2, 1]] }, { size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })));
    expect([r.model.w, r.model.h]).toEqual([2, 1]);
    expect(r.notes).toEqual([modelsNote(3)]);
    expect(modelsNote(3)).toBe('This file has 3 models. The first one is used.');
  });

  it('ignores a scene graph and its transforms, and the note says so; version 200 is read like 150', () => {
    const r = ok(parseVox(voxBytes({ version: 200, scene: true, models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })));
    expect(r.notes).toEqual([VOX_SENTENCES.scene]);
  });

  it('refuses another version with "This .vox version (N) is not supported."', () => {
    for (const v of [149, 151, 0, 201]) expect(refused(parseVox(voxBytes({ version: v, models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })))).toBe(`This .vox version (${v}) is not supported.`);
    expect(versionSentence(151)).toBe('This .vox version (151) is not supported.');
  });

  it('scales a model over 48 on a side down by the smallest whole k, with "This model is 96 wide. It was scaled down by 2 to fit."', () => {
    const voxels: [number, number, number, number][] = Array.from({ length: 96 }, (_, x) => [x, 0, 0, 1]);
    const r = ok(parseVox(voxBytes({ models: [{ size: [96, 1, 1], voxels }] })));
    expect([r.model.w, r.model.d, r.model.h]).toEqual([48, 1, 1]);
    expect(r.notes).toEqual(['This model is 96 wide. It was scaled down by 2 to fit.']);
    // 97 wide needs 3.
    const r3 = ok(parseVox(voxBytes({ models: [{ size: [97, 1, 1], voxels: [...voxels, [96, 0, 0, 1]] }] })));
    expect(r3.model.w).toBe(33);
    expect(r3.notes).toEqual([scaledNote('wide', 97, 3)]);
  });

  it('scales a model with more than 8,000 filled voxels, naming the cells, and is never refused for it', () => {
    // 21 x 21 x 20 = 8,820 voxels, every side within 48: k = 2 gives 11 x 11 x 10 = 1,210.
    const voxels: [number, number, number, number][] = [];
    for (let z = 0; z < 20; z += 1) for (let y = 0; y < 21; y += 1) for (let x = 0; x < 21; x += 1) voxels.push([x, y, z, 1]);
    const r = ok(parseVox(voxBytes({ models: [{ size: [21, 21, 20], voxels }] })));
    expect(r.notes).toEqual(['This model has 8,820 filled cells. It was scaled down by 2 to fit.']);
    expect(filledCount(r.model)).toBe(1210);
  });

  it('scaleDown: a block with one filled cell becomes a cell', () => {
    const m = modelFrom(4, 4, 4, [[3, 3, 3, 7]]);
    const s = scaleDown(m, 2);
    expect([s.w, s.d, s.h]).toEqual([2, 2, 2]);
    expect(cellAt(s, 1, 1, 1)).toBe(7);
    expect(filledCount(s)).toBe(1);
    expect(() => scaleDown(m, 0)).toThrow(RangeError);
  });

  it('scaleDown: a model 60 high on two legs one voxel across keeps both legs down to layer 0', () => {
    const cells: [number, number, number, number][] = [];
    for (let z = 0; z < 60; z += 1) cells.push([0, 0, z, 1], [5, 0, z, 1]);
    for (let x = 1; x < 5; x += 1) cells.push([x, 0, 59, 1]);
    const m = modelFrom(6, 1, 60, cells);
    const s = scaleDown(m, 2);
    expect(s.h).toBe(30);
    for (let z = 0; z < 30; z += 1) {
      expect(cellAt(s, 0, 0, z), `left leg at ${z}`).not.toBe(0);
      expect(cellAt(s, 2, 0, z), `right leg at ${z}`).not.toBe(0);
    }
    expect(groups(s)).toBe(1);
  });

  it('scaleDown: the most common colour of a block; a tie goes to the lower palette index', () => {
    const tie = modelFrom(2, 2, 1, [[0, 0, 0, 14], [1, 0, 0, 14], [0, 1, 0, 5], [1, 1, 0, 5]]);
    expect(cellAt(scaleDown(tie, 2), 0, 0, 0)).toBe(5);
    const most = modelFrom(2, 2, 1, [[0, 0, 0, 14], [1, 0, 0, 14], [0, 1, 0, 14], [1, 1, 0, 5]]);
    expect(cellAt(scaleDown(most, 2), 0, 0, 0)).toBe(14);
  });

  it('as properties on random models: the result is within the limits and has no more face-connected groups than the input', () => {
    const r = rng(23);
    for (let i = 0; i < 40; i += 1) {
      // Up to 110 a side, sparse or dense, so most need scaling by a side, some by the cells.
      const m = randomModel(r, { w: 110, d: 60, h: 50 });
      const f = fitModel(m);
      expect(Math.max(f.model.w, f.model.d, f.model.h)).toBeLessThanOrEqual(LIMITS.maxSide);
      expect(filledCount(f.model)).toBeLessThanOrEqual(LIMITS.maxCells);
      expect(groups(f.model)).toBeLessThanOrEqual(groups(m));
      // The smallest k: one less would not fit.
      if (f.k > 1) {
        const less = scaleDown(m, f.k - 1);
        expect(Math.max(less.w, less.d, less.h) > LIMITS.maxSide || filledCount(less) > LIMITS.maxCells).toBe(true);
      }
    }
    for (let i = 0; i < 200; i += 1) {
      const m = randomModel(r);
      const s = scaleDown(m, int(r, 2, 4));
      expect(groups(s)).toBeLessThanOrEqual(groups(m));
      expect(filledCount(s)).toBeGreaterThan(0);
    }
  });

  it('a real MagicaVoxel export (chr_knight.vox, MIT, from ephtracy/voxel-model): its box, cells and colours, checked by an independent reading', () => {
    // test/fixtures/chr_knight.LICENSE is the repository's notice. Version 150, SIZE 20 x 21 x 20, 398 voxels, an RGBA chunk.
    const bytes = new Uint8Array(fs.readFileSync('test/fixtures/chr_knight.vox'));
    const r = ok(parseVox(bytes));
    expect(sizeText(r.model)).toBe('18 wide, 8 deep, 15 layers, 398 cells');
    expect(r.notes).toEqual([]);
    // Its first voxel (0, 10, 10) has colour index 247, whose RGBA entry 246 is (220, 220, 220): White, at (0, 3, 10) after trimming.
    expect(cellAt(r.model, 0, 3, 10)).toBe(2);
    expect(validateTiling(r.model, tileGreedy(r.model)).ok).toBe(true);
  });

  it('a model read from a .vox file is a model the rest of the page takes: its layer text reads back the same', () => {
    const m = randomModel(rng(5));
    const r = ok(parseVox(voxBytes({ models: [{ size: [m.w, m.d, m.h], voxels: voxelsOf(m) }], rgba: Array.from({ length: 256 }, () => [244, 244, 244, 255]) })));
    const back = parseLayerText(serializeLayerText(r.model));
    expect(back.ok && back.model.cells).toEqual(r.model.cells);
  });
});

describe('AC-24: any bytes', () => {
  const valid = voxBytes({ version: 200, pack: true, scene: true, models: [{ size: [3, 3, 3], voxels: [[0, 0, 0, 1], [1, 1, 1, 2], [2, 2, 2, 3]] }], rgba: [[255, 0, 0, 255]] });

  it('1,000 random byte arrays and 500 one-byte mutations of a valid file: a model or a sentence, never a throw, never a read past the end', () => {
    const r = rng(24);
    const check = (b: Uint8Array) => {
      const res = parseVox(guarded(b));
      if (res.ok) expect(filledCount(res.model)).toBeGreaterThan(0);
      else expect(res.error).toMatch(/^[A-Z].*\.$/);
    };
    for (let i = 0; i < 1000; i += 1) {
      const n = int(r, 0, 120);
      const b = new Uint8Array(n);
      for (let k = 0; k < n; k += 1) b[k] = int(r, 0, 255);
      // Half start like a real file, so the reader gets past the magic and the version.
      if (i % 2 === 0 && n >= 8) b.set([0x56, 0x4f, 0x58, 0x20, 150, 0, 0, 0]);
      check(b);
    }
    for (let i = 0; i < 500; i += 1) {
      const b = valid.slice();
      b[int(r, 0, b.length - 1)] = int(r, 0, 255);
      check(b);
    }
    // And every truncation of the valid file.
    for (let n = 0; n < valid.length; n += 1) check(valid.slice(0, n));
    expect(ok(parseVox(guarded(valid))).model.w).toBe(3);
  });

  it('refuses each named case with its own sentence', () => {
    expect(refused(parseVox(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])))).toBe('This is not a .vox file.');
    expect(refused(parseVox(new Uint8Array(0)))).toBe('This is not a .vox file.');
    // A chunk longer than the file: MAIN says its children are 1,000 bytes.
    const long = valid.slice();
    long.set([0xe8, 0x03, 0, 0], 16);
    expect(refused(parseVox(long))).toBe('This .vox file is damaged: a part of it is longer than the file.');
    // A voxel count larger than the bytes left: 4 billion voxels in a 16-byte chunk, refused before anything is made from it.
    const head = [0x56, 0x4f, 0x58, 0x20, 150, 0, 0, 0];
    const kids = [...chunk('SIZE', [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0]), ...chunk('XYZI', [0xff, 0xff, 0xff, 0xff, 0, 0, 0, 1, 1, 1, 1, 1])];
    expect(refused(parseVox(new Uint8Array([...head, ...chunk('MAIN', [], kids)])))).toBe('This .vox file is damaged: it lists more voxels than it holds.');
    // A voxel outside SIZE.
    expect(refused(parseVox(voxBytes({ models: [{ size: [2, 2, 2], voxels: [[2, 0, 0, 1]] }] })))).toBe('This .vox file is damaged: a voxel lies outside the size of its model.');
    // A side over 256, and more than 500,000 voxels.
    expect(refused(parseVox(voxBytes({ models: [{ size: [300, 1, 1], voxels: [[0, 0, 0, 1]] }] })))).toBe('This model is too large to scale down. It is 300 on its longest side, and the most is 256.');
    const many = new Uint8Array([...head, ...chunk('MAIN', [], [...chunk('SIZE', [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]), ...chunk('XYZI', [...[0x21, 0xa1, 0x07, 0], ...new Array(4 * 500_001).fill(1)])])]);
    expect(many.length).toBeLessThan(LIMITS.maxFileBytes);
    expect(refused(parseVox(many))).toBe('This model is too large to scale down. It has 500,001 voxels, and the most is 500,000.');
    // Both start with AC-24's own sentence.
    expect(limitMessage('voxSide', 300)).toMatch(/^This model is too large to scale down\. /);
    // No model, and no filled voxel.
    expect(refused(parseVox(new Uint8Array([...head, ...chunk('MAIN', [], [])])))).toBe(VOX_SENTENCES.noModel);
    expect(refused(parseVox(voxBytes({ models: [{ size: [2, 2, 2], voxels: [[0, 0, 0, 0]] }] })))).toBe(VOX_SENTENCES.empty);
    // A chunk too short for what it must hold.
    expect(refused(parseVox(new Uint8Array([...head, ...chunk('MAIN', [], chunk('SIZE', [1, 0, 0, 0]))])))).toBe(VOX_SENTENCES.damaged);
  });

  it('refuses a file over 2 MB before it is read, with "The file is larger than 2 MB."', () => {
    const big = new Uint8Array(LIMITS.maxFileBytes + 1);
    big.set([0x56, 0x4f, 0x58, 0x20, 150, 0, 0, 0]);
    expect(refused(parseVox(big))).toBe('The file is larger than 2 MB.');
  });
});

describe('AC-25: a picture as a heightmap', () => {
  const grid = (w: number, h: number, grey: number[]): GreyGrid => ({ w, h, grey: new Uint8Array(grey) });

  it('a column is (g * L + 254) div 255 cells: black is empty, white is L; inverted, dark is tall', () => {
    expect(columnHeight(0, 8)).toBe(0);
    expect(columnHeight(255, 8)).toBe(8);
    expect(columnHeight(1, 8)).toBe(1);
    expect(columnHeight(128, 8)).toBe(5);
    expect(columnHeight(255, 32)).toBe(32);
    const g = grid(2, 1, [0, 255]);
    const plain = heightmapToModel(g, { levels: 3, invert: false, colour: 5 })!;
    expect([cellAt(plain, 0, 0, 0), cellAt(plain, 1, 0, 2)]).toEqual([0, 5]);
    const inv = heightmapToModel(g, { levels: 3, invert: true, colour: 5 })!;
    expect([cellAt(inv, 0, 0, 2), cellAt(inv, 1, 0, 0)]).toEqual([5, 0]);
  });

  it("the picture's top row is the north row: one white pixel at the top-left of a black picture is one column at the north-west corner", () => {
    const m = heightmapToModel(grid(3, 2, [255, 0, 0, 0, 0, 0]), { levels: 2, invert: false, colour: 2 })!;
    expect([m.w, m.d, m.h]).toEqual([3, 2, 2]);
    expect(filledCount(m)).toBe(2);
    expect(cellAt(m, 0, m.d - 1, 0)).toBe(2);
    expect(cellAt(m, 0, m.d - 1, 1)).toBe(2);
    expect(heightmapToModel(grid(2, 2, [0, 0, 0, 0]), { levels: 8, invert: false, colour: 2 })).toBeNull();
  });

  it('a 4 x 4 fixture gives the expected layer text; "from the picture" takes each pixel\'s nearest palette colour', () => {
    const g = grid(4, 4, [255, 0, 0, 64, 0, 128, 0, 0, 0, 0, 192, 0, 32, 0, 0, 255]);
    const m = heightmapToModel(g, { levels: 4, invert: false, colour: 5 })!;
    // Heights at 4 levels, top row first: 255, 64 give 4, 2; 128 gives 3; 192 gives 4; 32 gives 1.
    expect(serializeLayerText(m)).toBe('layer 0\n5..5\n.5..\n..5.\n5..5\nlayer 1\n5..5\n.5..\n..5.\n...5\nlayer 2\n5...\n.5..\n..5.\n...5\nlayer 3\n5...\n....\n..5.\n...5\n');
    const rgba = new Uint8Array([200, 0, 0, 255, 0, 0, 200, 255]);
    const fromPic = heightmapToModel(gridFromRgba(2, 1, rgba), { levels: 1, invert: true, colour: 'picture' })!;
    expect([cellAt(fromPic, 0, 0, 0), cellAt(fromPic, 1, 0, 0)]).toEqual([nearestColour(200, 0, 0).index, nearestColour(0, 0, 200).index]);
    expect(greyOf(255, 255, 255)).toBe(255);
    expect(greyOf(0, 0, 0)).toBe(0);
    // Without colours, "from the picture" uses the grey.
    const greyOnly = heightmapToModel(grid(1, 1, [255]), { levels: 1, invert: false, colour: 'picture' })!;
    expect(cellAt(greyOnly, 0, 0, 0)).toBe(nearestColour(255, 255, 255).index);
  });

  it('a transparent pixel is empty, whether or not the picture is inverted (D-24)', () => {
    const rgba = new Uint8Array([255, 255, 255, 0, 0, 0, 0, 0, 255, 255, 255, 255]);
    const g = gridFromRgba(3, 1, rgba);
    expect(filledCount(heightmapToModel(g, { levels: 2, invert: false, colour: 1 })!)).toBe(2);
    expect(filledCount(heightmapToModel(g, { levels: 2, invert: true, colour: 1 }) ?? emptyModel(1, 1, 1))).toBe(0);
    expect(() => gridFromRgba(2, 2, new Uint8Array(4))).toThrow(RangeError);
  });

  it('box averaging in integers; a grid over 48 on a side is resampled to fit, keeping the aspect: 96 x 48 gives 48 x 24', () => {
    expect(resampleGrid(grid(2, 1, [0, 255]), 1, 1).grey[0]).toBe(128);
    expect(resampleGrid(grid(3, 1, [0, 0, 255]), 1, 1).grey[0]).toBe(85);
    expect(fitWithin(96, 48, 48)).toEqual({ w: 48, h: 24 });
    expect(fitWithin(48, 96, 48)).toEqual({ w: 24, h: 48 });
    expect(fitWithin(30, 20, 48)).toEqual({ w: 30, h: 20 });
    const wide = grid(96, 48, new Array(96 * 48).fill(40));
    const r = ok(fitPicture(wide, { levels: 1, invert: false, colour: 2 }));
    expect([r.model.w, r.model.d]).toEqual([48, 24]);
    expect(r.notes).toEqual([scaledToSideNote(48, 24)]);
    expect(r.notes[0]).toBe('Scaled to 48 wide and 24 deep to stay within 48 cells a side.');
    // Upscaling never happens: a small picture stays its size.
    const small = ok(fitPicture(grid(3, 2, [255, 255, 255, 255, 255, 255]), { levels: 1, invert: false, colour: 2 }));
    expect([small.model.w, small.model.d]).toEqual([3, 2]);
    expect(small.notes).toEqual([]);
  });

  it('fitPicture takes the largest width whose model has at most 8,000 cells: a uniform grey of 128 at 8 levels', () => {
    const g = grid(48, 48, new Array(48 * 48).fill(128));
    const r = ok(fitPicture(g, { levels: 8, invert: false, colour: 2 }));
    expect(r.model.w).toBe(40); // 40 x 40 x 5 = 8,000; 41 x 41 x 5 = 8,405.
    expect(r.model.w).toBeLessThan(48);
    expect(filledCount(r.model)).toBeLessThanOrEqual(LIMITS.maxCells);
    expect(r.notes).toEqual(['Scaled to 40 wide to stay within 8,000 cells.']);
    expect(scaledToCellsNote(30)).toBe('Scaled to 30 wide to stay within 8,000 cells.');
    // A tall white picture at 32 levels: a narrow model, still within the limit, and within 48 deep.
    const tall = ok(fitPicture(grid(50, 100, new Array(5000).fill(255)), { levels: 32, invert: false, colour: 2 }));
    expect(filledCount(tall.model)).toBeLessThanOrEqual(8000);
    expect(tall.model.d).toBeLessThanOrEqual(48);
    // A black picture makes nothing.
    expect(refused(fitPicture(grid(2, 2, [0, 0, 0, 0]), { levels: 8, invert: false, colour: 2 }))).toBe(PICTURE_SENTENCES.empty);
  });

  it('a 4,096-pixel picture is averaged once to 192 pixels, then fitted (D-24)', () => {
    const n = 1024;
    const g: GreyGrid = { w: n, h: n, grey: new Uint8Array(n * n).fill(255) };
    const r = ok(fitPicture(g, { levels: 8, invert: false, colour: 2 }));
    expect(r.model.w).toBeLessThan(48);
    expect(filledCount(r.model)).toBeLessThanOrEqual(8000);
  });

  it('readImageSize reads a PNG or JPEG header without decoding; checkPicture refuses over 4,096 pixels, another type and over 2 MB', () => {
    expect(readImageSize(pngHeader(640, 480))).toEqual({ ok: true, type: 'png', w: 640, h: 480 });
    expect(readImageSize(jpegHeader(300, 200))).toEqual({ ok: true, type: 'jpeg', w: 300, h: 200 });
    expect(looksLikePicture(pngHeader(1, 1))).toBe(true);
    expect(looksLikePicture(jpegHeader(1, 1))).toBe(true);
    expect(looksLikePicture(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe(false);
    // A crafted PNG header of 5,000 x 5,000.
    expect(refused(checkPicture(pngHeader(5000, 5000)))).toBe('This picture is 5,000 pixels on its longer side. The most is 4,096.');
    expect(refused(checkPicture(jpegHeader(100, 4097)))).toBe(limitMessage('picture', 4097));
    expect(checkPicture(pngHeader(4096, 10)).ok).toBe(true);
    expect(refused(checkPicture(new TextEncoder().encode('GIF89a......')))).toBe(PICTURE_SENTENCES.notPicture);
    const big = new Uint8Array(LIMITS.maxFileBytes + 1);
    big.set(pngHeader(10, 10));
    expect(refused(checkPicture(big))).toBe('The file is larger than 2 MB.');
    // Damaged headers: a sentence, never a throw or a read past the end.
    for (const b of [pngHeader(0, 5), pngHeader(5, 5).slice(0, 20), new Uint8Array([0xff, 0xd8]), new Uint8Array([0xff, 0xd8, 0x00, 0x00, 0, 0]), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1]), new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4]), jpegHeader(0, 3), jpegHeader(3, 3).slice(0, 24)]) {
      expect(refused(readImageSize(guarded(b)))).toBe(PICTURE_SENTENCES.unreadable);
    }
    // Fill bytes and markers without a length are passed over.
    const filled = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xd0, ...jpegHeader(7, 9).slice(2)]);
    expect(readImageSize(guarded(filled))).toEqual({ ok: true, type: 'jpeg', w: 7, h: 9 });
    // Fuzzed JPEG starts: linear, never a throw.
    const r = rng(25);
    for (let i = 0; i < 500; i += 1) {
      const b = new Uint8Array(int(r, 2, 60));
      for (let k = 0; k < b.length; k += 1) b[k] = int(r, 0, 255);
      b[0] = 0xff;
      b[1] = 0xd8;
      expect(() => readImageSize(guarded(b))).not.toThrow();
    }
  });
});

describe('AC-31: one sentence for every limit, from every way in', () => {
  const over = 'layer 0\n' + Array.from({ length: 48 }, () => '1'.repeat(48)).join('\n') + '\n' + Array.from({ length: 3 }, (_, z) => `layer ${z + 1}\n` + Array.from({ length: 48 }, () => '1'.repeat(48)).join('\n')).join('\n');
  const cases: { way: string; sentence: () => string; expected: string }[] = [
    { way: 'layer text', sentence: () => refused({ ok: false, error: (parseLayerText(over) as { error: { message: string } }).error.message }), expected: limitMessage('cells', 9216) },
    { way: 'a .vox file over 256 a side', sentence: () => refused(parseVox(voxBytes({ models: [{ size: [1, 1, 400], voxels: [[0, 0, 0, 1]] }] }))), expected: limitMessage('voxSide', 400) },
    { way: 'a picture over 4,096 pixels', sentence: () => refused(checkPicture(pngHeader(4097, 4097))), expected: limitMessage('picture', 4097) },
    { way: 'a .vox file over 2 MB', sentence: () => refused(parseVox(new Uint8Array(LIMITS.maxFileBytes + 10))), expected: limitMessage('file', 0) },
    { way: 'a picture over 2 MB', sentence: () => refused(checkPicture(new Uint8Array(LIMITS.maxFileBytes + 10))), expected: limitMessage('file', 0) },
  ];
  it.each(cases)('$way: refused with the limit and its number, in the words of limitMessage', ({ sentence, expected }) => {
    expect(sentence()).toBe(expected);
    expect(expected).toMatch(/\d/);
  });

  it('limitMessage names the limit and its number for each kind; a .vox file or a picture that can be scaled is scaled with a note, not refused', () => {
    expect(limitMessage('cells', 9200)).toBe('This model has 9,200 filled cells. The most is 8,000.');
    expect(limitMessage('wide', 50)).toBe('This model is 50 wide. The most is 48.');
    expect(limitMessage('layers', 49)).toBe('This model has 49 layers. The most is 48.');
    expect(limitMessage('file', 3_000_000)).toBe('The file is larger than 2 MB.');
    expect(limitMessage('file', 1, { ...LIMITS, maxFileBytes: 1572864 })).toBe('The file is larger than 1.5 MB.');
    expect(limitMessage('voxVoxels', 600000)).toBe('This model is too large to scale down. It has 600,000 voxels, and the most is 500,000.');
    // The scaled notes start with the same first sentence as the refusal.
    expect(scaledNote('wide', 96, 2).split('. ')[0]).toBe(limitMessage('wide', 96).split('. ')[0]);
    const vox = ok(parseVox(voxBytes({ models: [{ size: [50, 1, 1], voxels: Array.from({ length: 50 }, (_, x) => [x, 0, 0, 1] as [number, number, number, number]) }] })));
    expect(vox.notes).toEqual(['This model is 50 wide. It was scaled down by 2 to fit.']);
    const pic = ok(fitPicture({ w: 100, h: 10, grey: new Uint8Array(1000).fill(255) }, { levels: 1, invert: false, colour: 2 }));
    expect(pic.model.w).toBe(48);
  });
});

describe("AC-29's check: a brick text read back is kept only when it is a tiling of the layer text", () => {
  const m = (parseLayerText('layer 0\n1111\n1122\nlayer 1\n..1.\n....\n') as { ok: true; model: Model }).model;
  const bricks = tileGreedy(m);

  it('reads back what brickText wrote', () => {
    const r = readBrickText(brickText(bricks), m);
    expect(r.ok && brickText(r.bricks)).toBe(brickText(bricks));
  });

  it('refuses the wrong type, wrong fields, a brick outside the grid, an unknown kind, an overlap, a gap, too many bricks and a text over its limit', () => {
    const good = brickText(bricks);
    const bad: unknown[] = [
      null,
      42,
      '',
      'x',
      good.replace(/^\d+/, '-1'),
      good.replace(/^\d+/, '1.5'),
      good.replace(/^\d+/, '0001'),
      `${good};9,9,0,1,1,1`,
      good.replace(/,1;/, ',1,1;'),
      `${good};0,0,0,1,1,1`,
      good.split(';').slice(1).join(';'),
      brickText([brick(0, 0, 0, 5, 1, 1)]),
      Array.from({ length: 20 }, () => '0,0,0,1,1,1').join(';'),
      '1'.repeat(MAX_BRICK_TEXT + 1),
    ];
    for (const b of bad) expect(readBrickText(b, m).ok, String(b).slice(0, 40)).toBe(false);
  });
});

describe('R1.1-2: a name cannot put an LDraw command on the title line', () => {
  it('takes leading "!" off and puts "Model" before a first word LDraw reads as a command', () => {
    expect(ldrawTitle('!COLOUR Red CODE 4 VALUE #00FF00 EDGE #000000')).toBe('COLOUR Red CODE 4 VALUE #00FF00 EDGE #000000');
    expect(ldrawTitle('STEP 1')).toBe('Model STEP 1');
    expect(ldrawTitle('step')).toBe('Model step');
    expect(ldrawTitle('0 FILE x.ldr'.slice(2))).toBe('Model FILE x.ldr');
    expect(ldrawTitle('  !! BFC INVERTNEXT')).toBe('Model BFC INVERTNEXT');
    expect(ldrawTitle('Name: other.ldr')).toBe('Model Name: other.ldr');
    expect(ldrawTitle('author: me')).toBe('Model author: me');
    expect(ldrawTitle('!!!')).toBe('Model');
  });

  it('keeps every ordinary name as it was (the nearest names the old code got right)', () => {
    for (const n of ['Pyramid', 'Letter F', 'Steps to heaven', 'Filed away', 'Model', 'Tower with a window', 'castle 2', 'A!B']) expect(ldrawTitle(n)).toBe(n);
    expect(toLDraw([brick(0, 0, 0, 1, 1, 5)], 'Pyramid').split('\r\n')[0]).toBe('0 Pyramid');
  });

  it("the file's first line holds no command, and the file has exactly one header line of each kind", () => {
    for (const name of ['!COLOUR Red CODE 4 VALUE #00FF00 EDGE #000000', 'STEP', 'FILE x.ldr', 'NOFILE', 'Name: x', 'Author: y', '0 STEP\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat']) {
      const lines = toLDraw([brick(0, 0, 0, 1, 1, 5)], name).split('\r\n');
      const words = lines[0].split(' ');
      expect(words[0]).toBe('0');
      expect(words[1].startsWith('!')).toBe(false);
      expect(['STEP', 'FILE', 'NOFILE', 'NAME:', 'AUTHOR:', 'BFC']).not.toContain(words[1].toUpperCase());
      expect(lines.filter((l) => l.startsWith('0 Name:'))).toHaveLength(1);
      expect(lines.filter((l) => l.startsWith('1 '))).toHaveLength(1);
    }
  });
});

describe('the limits file', () => {
  it('holds the numbers AC-31 names: 48 a side, 8,000 cells, 2 MB a file, 4,096 pixels a side', () => {
    expect(LIMITS.maxSide).toBe(48);
    expect(LIMITS.maxCells).toBe(8000);
    expect(LIMITS.maxFileBytes).toBe(2 * 1024 * 1024);
    expect(LIMITS.maxPictureSide).toBe(4096);
    expect(LIMITS.maxVoxSide).toBe(256);
    expect(LIMITS.maxVoxVoxels).toBe(500000);
    expect(LIMITS.maxHistory).toBe(100);
    expect(LIMITS.maxDraftChars).toBe(500000);
    expect([LIMITS.defaultLevels, LIMITS.maxLevels]).toEqual([8, 32]);
    // A model at the side limit, through a .vox file, is not scaled.
    const m = emptyModel(48, 1, 1);
    for (let x = 0; x < 48; x += 1) m.cells[cellIndex(m, x, 0, 0)] = 1;
    expect(fitModel(m).k).toBe(1);
  });
});

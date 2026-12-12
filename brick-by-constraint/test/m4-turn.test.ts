/**
 * The turning 3D view's pure parts (AC-80 (a), (c), (h)): the scene, the
 * camera and the drawing order. The view on the page (turning, Pause, keys,
 * drag, theme, a canvas that cannot draw) is in test/m4-app.test.ts under
 * jsdom and in e2e/m4.spec.ts in Chromium.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { parseLayerText } from '../src/core/layer-text';
import { PALETTE } from '../src/core/palette';
import { tileGreedy, type Brick } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { contrast, INK_DARK, INK_LIGHT, shade, SIDE_SHADE, type ThemeColours } from '../src/ui/contrast';
import { camera, depthOf, drawOrder, edgeSegments, faceCorners, faces, FACE_DIRS, fitScale, paintOf, projectPoint, turnScene, type Dims, type FaceDir, type Vec } from '../src/ui/turn-scene';
import { normal, seenFrom, START } from '../src/ui/turn-view';
import { brick, randomModel, rng } from './helpers';

/** The two themes' tokens, read from the stylesheet (as test/m3-contrast.test.ts does). */
function themes(): Record<'light' | 'dark', ThemeColours> {
  const css = fs.readFileSync('src/styles.css', 'utf8');
  const token = (block: string, name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(block)![1];
  const light = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  const darkAt = css.indexOf(':root[data-theme="dark"]');
  const dark = css.slice(darkAt, css.indexOf('}', darkAt));
  const read = (b: string): ThemeColours => ({ canvas: token(b, '--canvas-bg'), outline: token(b, '--brick-outline'), below: token(b, '--layer-below') });
  return { light: read(light), dark: read(dark) };
}

describe('AC-80 (a): the scene has one box a brick, with its position, size and colour', () => {
  it('a hand-made tiling', () => {
    const bricks = [brick(0, 0, 0, 2, 4, 5), brick(2, 0, 0, 1, 1, 2), brick(0, 1, 1, 1, 3, 14)];
    const scene = turnScene(bricks, { w: 3, d: 4, h: 2 }, themes().light);
    expect(scene.boxes.map((b) => [b.x, b.y, b.z, b.w, b.d, b.h, b.colour])).toEqual([
      [0, 0, 0, 2, 4, 1, 5],
      [2, 0, 0, 1, 1, 1, 2],
      [0, 1, 1, 1, 3, 1, 14],
    ]);
    // Each box's top is its palette colour; its sides are that colour darkened as in AC-30's view.
    expect(scene.boxes.map((b) => b.top.fill)).toEqual([5, 2, 14].map((c) => PALETTE[c - 1].hex));
    expect(scene.boxes[0].sideX.fill).toBe(shade(PALETTE[4].hex, SIDE_SHADE.left));
    expect(scene.boxes[0].sideY.fill).toBe(shade(PALETTE[4].hex, SIDE_SHADE.right));
    // One cell a cell of each brick, and each cell's open faces only.
    expect(scene.cells).toHaveLength(8 + 1 + 3);
    const cell = (x: number, y: number, z: number) => scene.cells.find((c) => c.x === x && c.y === y && c.z === z)!;
    // (0, 1, 0) has a brick on it and one beside it: no top, no east face.
    expect(cell(0, 1, 0).faces.map((f) => f.dir)).toEqual(['bottom', 'west']);
    // The top of (0, 2, 1): its edges along x are brick edges; along y, inside the 1x3, they are not except at its ends.
    expect(cell(0, 2, 1).faces.find((f) => f.dir === 'top')!.edges).toEqual([true, true, false, false]);
    expect(cell(0, 1, 1).faces.find((f) => f.dir === 'top')!.edges).toEqual([true, true, true, false]);
    // A side face's top and bottom edges are always brick edges (bricks are one layer high).
    expect(cell(0, 2, 1).faces.find((f) => f.dir === 'east')!.edges).toEqual([true, true, false, false]);
  });

  it('a cell with no open face is left out: a solid cube 3 x 3 x 3 has 26 cells in the scene, not its hidden centre (R4.1-6)', () => {
    const bricks: Brick[] = [];
    for (let z = 0; z < 3; z += 1) for (let y = 0; y < 3; y += 1) for (let x = 0; x < 3; x += 1) bricks.push(brick(x, y, z, 1, 1, 5));
    const scene = turnScene(bricks, { w: 3, d: 3, h: 3 }, themes().light);
    expect(scene.boxes).toHaveLength(27);
    expect(scene.cells).toHaveLength(26);
    expect(scene.cells.some((c) => c.x === 1 && c.y === 1 && c.z === 1)).toBe(false);
    expect(scene.cells.every((c) => c.faces.length > 0)).toBe(true);
  });

  it('an empty tiling has no boxes and no cells', () => {
    const scene = turnScene([], { w: 1, d: 1, h: 1 }, themes().light);
    expect(scene.boxes).toEqual([]);
    expect(scene.cells).toEqual([]);
  });
});

describe('AC-80 (c): the camera uses the model frame and cannot show a mirror image', () => {
  it('Letter F from straight above at the start angle: north at the top, east at the right, the tower at the north-east corner', () => {
    const r = parseLayerText(sampleNamed('Letter F')!.text);
    if (!r.ok) throw new Error('Letter F');
    const m = r.model;
    const bricks = tileGreedy(m);
    // The sample's text puts the tower (layers 1 to 3) at x = 3, y = 4: the north-east corner.
    const tower = bricks.filter((b) => b.z > 0);
    expect(tower.every((b) => b.x === 3 && b.y === 4)).toBe(true);
    expect(START.angle).toBe(0);
    const cam = camera(START.angle, 90);
    const dims: Dims = { w: m.w, d: m.d, h: m.h };
    const centre = (b: Brick): [number, number] => projectPoint(cam, dims, [b.x + b.w / 2, b.y + b.d / 2, b.z + 1]);
    const all = bricks.map(centre);
    const [tx, ty] = centre(tower[tower.length - 1]);
    // East at the right and north at the top (screen y grows downward): the tower is the right-most and the top-most.
    expect(tx).toBeCloseTo(Math.max(...all.map((p) => p[0])), 6);
    expect(ty).toBeCloseTo(Math.min(...all.map((p) => p[1])), 6);
    // The cells of the F's stem (x = 0) are at the left; its top bar (y = 4) at the top.
    const at = (x: number, y: number) => projectPoint(cam, dims, [x + 0.5, y + 0.5, 1]);
    expect(at(0, 0)[0]).toBeLessThan(at(3, 4)[0]);
    expect(at(0, 4)[1]).toBeLessThan(at(0, 0)[1]);
  });

  it('screen right x screen up points to the viewer at every angle and tilt (a rotation, never a reflection)', () => {
    for (let a = 0; a < 360; a += 15) {
      for (const t of [0, 10, 30, 45, 60, 90]) {
        const c = camera(a, t);
        const [r, u, d] = [c.right, c.up, c.dir];
        const cross: Vec = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]];
        for (let k = 0; k < 3; k += 1) expect(cross[k]).toBeCloseTo(-d[k], 9);
        // Up has no part along the view direction, and both are unit vectors.
        expect(u[0] * d[0] + u[1] * d[1] + u[2] * d[2]).toBeCloseTo(0, 9);
        expect(Math.hypot(...r)).toBeCloseTo(1, 9);
      }
    }
  });

  it('level shows no top; straight down shows only tops; the faces shown turn with the angle', () => {
    const level = camera(0, 0);
    expect(FACE_DIRS.filter((f) => faces(level, f))).toEqual(['south']);
    expect(FACE_DIRS.filter((f) => faces(camera(0, 90), f))).toEqual(['top']);
    expect(FACE_DIRS.filter((f) => faces(camera(45, 30), f))).toEqual(['top', 'west', 'south']);
    expect(FACE_DIRS.filter((f) => faces(camera(180, 30), f))).toEqual(['top', 'north']);
    expect(faces(camera(0, 30), 'bottom')).toBe(false);
    // The tilt is kept between level and straight down.
    expect(camera(0, 120).tilt).toBe(120);
    expect(camera(0, 120).dir[2]).toBeCloseTo(-1, 9);
  });

  it('where the viewer stands, and the angle kept from 0 to 360', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315, 359].map(seenFrom)).toEqual(['south', 'south-west', 'west', 'north-west', 'north', 'north-east', 'east', 'south-east', 'south']);
    expect(seenFrom(-90)).toBe('east');
    expect(normal(370.04)).toBe(10);
    expect(normal(-15)).toBe(345);
  });

  it('the scale keeps the whole model inside the canvas at any turn and tilt', () => {
    const dims: Dims = { w: 12, d: 5, h: 9 };
    const s = fitScale(dims, 400, 300);
    for (let a = 0; a < 360; a += 10) {
      for (const t of [0, 30, 90]) {
        const cam = camera(a, t);
        for (const corner of [0, 1, 2, 3, 4, 5, 6, 7]) {
          const p: Vec = [corner & 1 ? 12 : 0, corner & 2 ? 5 : 0, corner & 4 ? 9 : 0];
          const [x, y] = projectPoint(cam, dims, p);
          expect(Math.abs(x * s)).toBeLessThanOrEqual(200);
          expect(Math.abs(y * s)).toBeLessThanOrEqual(150);
        }
      }
    }
  });
});

describe('AC-80: the drawing order is exact', () => {
  /** Cast rays through screen points: the last cube painted at a point must be the first the ray meets. */
  function check(bricks: Brick[], dims: Dims, angle: number, tilt: number): void {
    const scene = turnScene(bricks, dims, themes().light);
    const cam = camera(angle, tilt);
    const order = drawOrder(scene, cam);
    const rank = new Map(order.map((c, i) => [`${c.x},${c.y},${c.z}`, i]));
    const filled = new Set(scene.cells.map((c) => `${c.x},${c.y},${c.z}`));
    const r = rng(Math.round(angle * 7 + tilt));
    for (let k = 0; k < 150; k += 1) {
      // A point on the screen plane through the centre, then march along the view direction.
      const sx = (r() - 0.5) * (dims.w + dims.d + dims.h);
      const sy = (r() - 0.5) * (dims.w + dims.d + dims.h);
      const base: Vec = [dims.w / 2 + sx * cam.right[0] + sy * cam.up[0], dims.d / 2 + sx * cam.right[1] + sy * cam.up[1], dims.h / 2 + sx * cam.right[2] + sy * cam.up[2]];
      const hit: number[] = [];
      for (let t = -40; t <= 40; t += 0.02) {
        const p = [base[0] + t * cam.dir[0], base[1] + t * cam.dir[1], base[2] + t * cam.dir[2]];
        const key = `${Math.floor(p[0])},${Math.floor(p[1])},${Math.floor(p[2])}`;
        if (filled.has(key)) {
          const i = rank.get(key)!;
          if (!hit.includes(i)) hit.push(i);
        }
      }
      // The first cube met has the highest rank (drawn last) among those the ray meets.
      if (hit.length > 1) expect(hit[0]).toBe(Math.max(...hit));
    }
  }

  it('on random tilings at many angles and tilts, by casting rays', () => {
    const r = rng(80);
    for (let t = 0; t < 6; t += 1) {
      const m = randomModel(r, { w: 6, d: 6, h: 4 });
      const bricks = tileGreedy(m);
      for (const [a, tl] of [
        [0, 30],
        [37, 20],
        [128, 55],
        [200, 5],
        [301, 80],
        [90, 90],
      ]) {
        check(bricks, { w: m.w, d: m.d, h: m.h }, a, tl);
      }
    }
  });

  it('depth grows along the view direction', () => {
    const cam = camera(30, 40);
    expect(depthOf(cam, [cam.dir[0], cam.dir[1], cam.dir[2]])).toBeCloseTo(1, 9);
  });
});

describe('AC-80 (h): outlines and studs from the shared colour function, 3:1 against their own face in both themes', () => {
  it('a White and a Black brick: every face paint in the scene reaches 3:1, tops and darkened sides, in light and dark', () => {
    const white = PALETTE.findIndex((p) => p.name === 'White') + 1;
    const black = PALETTE.findIndex((p) => p.name === 'Black') + 1;
    const bricks = [brick(0, 0, 0, 2, 1, white), brick(2, 0, 0, 2, 1, black)];
    for (const [name, theme] of Object.entries(themes())) {
      const scene = turnScene(bricks, { w: 4, d: 1, h: 1 }, theme);
      for (const box of scene.boxes) {
        for (const dir of ['top', 'east', 'west', 'north', 'south'] as FaceDir[]) {
          const p = paintOf(box, dir);
          expect(contrast(p.edge, p.fill), `${name} ${box.colour} ${dir}`).toBeGreaterThanOrEqual(3);
        }
      }
      // The White brick's outline is the dark ink in dark mode (the light token would vanish on it).
      if (name === 'dark') expect(scene.boxes[0].top.edge).toBe(INK_DARK);
      if (name === 'light') expect(scene.boxes[1].top.edge).toBe(INK_LIGHT);
    }
  });

  it('the 16 colours in both themes: every face of every box reaches 3:1', () => {
    for (const theme of Object.values(themes())) {
      const bricks = PALETTE.map((_, i) => brick(i, 0, 0, 1, 1, i + 1));
      const scene = turnScene(bricks, { w: 16, d: 1, h: 1 }, theme);
      for (const box of scene.boxes) for (const p of [box.top, box.sideX, box.sideY]) expect(contrast(p.edge, p.fill)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('the faces and their edges', () => {
  it('corners and edge segments name the right sides', () => {
    const c = { x: 1, y: 2, z: 3 };
    const top = faceCorners(c, 'top');
    expect(top).toEqual([
      [1, 2, 4],
      [2, 2, 4],
      [2, 3, 4],
      [1, 3, 4],
    ]);
    // Top: [x0, x1, y0, y1].
    expect(edgeSegments(top, 'top')).toEqual([
      [top[3], top[0]],
      [top[1], top[2]],
      [top[0], top[1]],
      [top[2], top[3]],
    ]);
    expect(faceCorners(c, 'bottom')[0]).toEqual([1, 2, 3]);
    expect(faceCorners(c, 'west')[0]).toEqual([1, 2, 3]);
    expect(faceCorners(c, 'east')[0]).toEqual([2, 2, 3]);
    expect(faceCorners(c, 'south')[0]).toEqual([1, 2, 3]);
    expect(faceCorners(c, 'north')[0]).toEqual([1, 3, 3]);
    const east = faceCorners(c, 'east');
    // Sides: [bottom, top, one end, the other end].
    expect(edgeSegments(east, 'east')[0]).toEqual([east[0], east[1]]);
    expect(edgeSegments(east, 'east')[1]).toEqual([east[2], east[3]]);
  });
});

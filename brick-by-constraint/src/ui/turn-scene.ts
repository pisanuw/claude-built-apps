/**
 * The turning 3D view's pure parts (AC-80): the scene (every brick as a box
 * in its colour, with the colours of its faces, outlines and studs) and the
 * camera (a turn about the vertical axis and a tilt between level and
 * straight down), and the drawing order.
 *
 * The frame is the model's: x east, y north, z up, right-handed. The camera
 * at angle 0 stands to the south and looks north; tilted to 90 degrees it
 * looks straight down with north at the top and east at the right. Screen
 * right and screen up are turned with the model, and right x up points to
 * the viewer, so the picture is never a mirror image.
 *
 * Drawing order. The view draws unit cells (as AC-30's view does), each a
 * cube of the lattice. If cube A hides part of cube B, a ray along the view
 * direction leaves A and later enters B; along each axis it moves only one
 * way, so B is not nearer than A on any axis and farther on at least one
 * whose view component is not 0. The depth of a cube's centre along the
 * view direction is then larger for B. So drawing the cubes by that depth,
 * farthest first, is exact for any angle and tilt (tested by casting rays).
 *
 * Colours: the top is the brick's colour; the sides facing east and west are
 * darkened by AC-30's 25 %, those facing north and south by its 45 %, fixed
 * to the model (so a side keeps its shade as the model turns). Each face's
 * outline and studs take `edgeColour` of that face's fill (AC-82), so no
 * colour is the view's own.
 *
 * Floats are fine here: this is the page, not `src/core/` (AC-4).
 */
import { colour } from '../core/palette';
import type { Brick } from '../core/tiling';
import { edgeColour, shade, SIDE_SHADE, type ThemeColours } from './contrast';

export interface Dims {
  readonly w: number;
  readonly d: number;
  readonly h: number;
}

/** The six faces of a cube, by their outward direction. */
export type FaceDir = 'top' | 'bottom' | 'east' | 'west' | 'north' | 'south';
export const FACE_DIRS: readonly FaceDir[] = ['top', 'bottom', 'east', 'west', 'north', 'south'];
const NORMAL: Record<FaceDir, readonly [number, number, number]> = {
  top: [0, 0, 1],
  bottom: [0, 0, -1],
  east: [1, 0, 0],
  west: [-1, 0, 0],
  north: [0, 1, 0],
  south: [0, -1, 0],
};

export interface FacePaint {
  readonly fill: string;
  /** Its outline's and (on top) its studs' colour: `edgeColour(fill)`. */
  readonly edge: string;
}

export interface Box {
  /** The brick's first cell, footprint and layer. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  /** One layer high. */
  readonly h: 1;
  readonly colour: number;
  readonly top: FacePaint;
  /** The sides facing east and west. */
  readonly sideX: FacePaint;
  /** The sides facing north and south. */
  readonly sideY: FacePaint;
}

/** One visible-from-somewhere face of a unit cell: which way it faces and which of its four edges are brick edges. */
export interface CellFace {
  readonly dir: FaceDir;
  /**
   * For top and bottom: the edges at [x0, x1, y0, y1]. For east and west:
   * [bottom, top, y0, y1]. For north and south: [bottom, top, x0, x1]. True
   * where the edge is a brick edge (the next cell across it is in another
   * brick or empty, or it is a brick's top or bottom).
   */
  readonly edges: readonly [boolean, boolean, boolean, boolean];
}

export interface SceneCell {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Its brick, an index into `boxes`. */
  readonly box: number;
  /** The faces with no filled cell beyond them. */
  readonly faces: readonly CellFace[];
}

export interface Scene {
  readonly dims: Dims;
  readonly boxes: readonly Box[];
  readonly cells: readonly SceneCell[];
}

/** The scene of a tiling (AC-80 (a), (h)): one box a brick, and the cells that have an open face, with those faces. */
export function turnScene(bricks: readonly Brick[], dims: Dims, theme: Pick<ThemeColours, 'outline'>): Scene {
  const { w: W, d: D, h: H } = dims;
  const owner = new Int32Array(W * D * H).fill(-1);
  const boxes: Box[] = bricks.map((b, i) => {
    for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) owner[x + W * (y + D * b.z)] = i;
    const fill = colour(b.c).hex;
    const paint = (f: string): FacePaint => ({ fill: f, edge: edgeColour(f, theme) });
    return { x: b.x, y: b.y, z: b.z, w: b.w, d: b.d, h: 1, colour: b.c, top: paint(fill), sideX: paint(shade(fill, SIDE_SHADE.left)), sideY: paint(shade(fill, SIDE_SHADE.right)) };
  });
  const at = (x: number, y: number, z: number) => (x < 0 || y < 0 || z < 0 || x >= W || y >= D || z >= H ? -1 : owner[x + W * (y + D * z)]);
  const cells: SceneCell[] = [];
  bricks.forEach((b, i) => {
    for (let y = b.y; y < b.y + b.d; y += 1) {
      for (let x = b.x; x < b.x + b.w; x += 1) {
        const z = b.z;
        const other = (xx: number, yy: number, zz: number) => at(xx, yy, zz) !== i;
        const faces: CellFace[] = [];
        for (const dir of FACE_DIRS) {
          const [nx, ny, nz] = NORMAL[dir];
          if (at(x + nx, y + ny, z + nz) >= 0) continue;
          if (dir === 'top' || dir === 'bottom') faces.push({ dir, edges: [other(x - 1, y, z), other(x + 1, y, z), other(x, y - 1, z), other(x, y + 1, z)] });
          else if (dir === 'east' || dir === 'west') faces.push({ dir, edges: [true, true, other(x, y - 1, z), other(x, y + 1, z)] });
          else faces.push({ dir, edges: [true, true, other(x - 1, y, z), other(x + 1, y, z)] });
        }
        // A cell with no open face paints nothing, so it is left out of the drawing order (R4.1-6).
        if (faces.length > 0) cells.push({ x, y, z, box: i, faces });
      }
    }
  });
  return { dims, boxes, cells };
}

export type Vec = readonly [number, number, number];

export interface Camera {
  /** Turn about the vertical axis, degrees. */
  readonly angle: number;
  /** 0: level; 90: straight down. */
  readonly tilt: number;
  /** Screen right, screen up and the view direction (into the scene), in the model's frame. */
  readonly right: Vec;
  readonly up: Vec;
  readonly dir: Vec;
}

/** The camera at a turn and a tilt (AC-80 (c)). At angle 0 it looks north from the south; at tilt 90, straight down. */
export function camera(angle: number, tilt: number): Camera {
  const t = (angle * Math.PI) / 180;
  const p = (Math.max(0, Math.min(90, tilt)) * Math.PI) / 180;
  const [st, ct, sp, cp] = [Math.sin(t), Math.cos(t), Math.sin(p), Math.cos(p)];
  return { angle, tilt, right: [ct, -st, 0], up: [st * sp, ct * sp, cp], dir: [st * cp, ct * cp, -sp] };
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Where a point of the model lands on the screen, in units of one cell, y downward, from the model's centre. */
export function projectPoint(cam: Camera, dims: Dims, p: Vec): [number, number] {
  const q: Vec = [p[0] - dims.w / 2, p[1] - dims.d / 2, p[2] - dims.h / 2];
  return [dot(q, cam.right), -dot(q, cam.up)];
}

/** How far a point lies along the view direction (larger is farther). */
export function depthOf(cam: Camera, p: Vec): number {
  return dot(p, cam.dir);
}

/** True when a face with this outward direction faces the camera. */
export function faces(cam: Camera, dir: FaceDir): boolean {
  return dot(NORMAL[dir], cam.dir) < -1e-9;
}

/** The cells in drawing order, farthest first (exact for cubes of the lattice; see the top of this file). */
export function drawOrder(scene: Scene, cam: Camera): SceneCell[] {
  const depth = scene.cells.map((c) => depthOf(cam, [c.x + 0.5, c.y + 0.5, c.z + 0.5]));
  const idx = scene.cells.map((_, i) => i);
  idx.sort((a, b) => depth[b] - depth[a] || a - b);
  return idx.map((i) => scene.cells[i]);
}

/** The four corners of a face of the unit cell at (x, y, z), in the order its `edges` are named around. */
export function faceCorners(c: Pick<SceneCell, 'x' | 'y' | 'z'>, dir: FaceDir): [Vec, Vec, Vec, Vec] {
  const { x, y, z } = c;
  switch (dir) {
    case 'top':
    case 'bottom': {
      const zz = dir === 'top' ? z + 1 : z;
      return [
        [x, y, zz],
        [x + 1, y, zz],
        [x + 1, y + 1, zz],
        [x, y + 1, zz],
      ];
    }
    case 'east':
    case 'west': {
      const xx = dir === 'east' ? x + 1 : x;
      return [
        [xx, y, z],
        [xx, y + 1, z],
        [xx, y + 1, z + 1],
        [xx, y, z + 1],
      ];
    }
    default: {
      const yy = dir === 'north' ? y + 1 : y;
      return [
        [x, yy, z],
        [x + 1, yy, z],
        [x + 1, yy, z + 1],
        [x, yy, z + 1],
      ];
    }
  }
}

/**
 * The corner pairs of a face's edges, in the order of `CellFace.edges`:
 * top and bottom [x0, x1, y0, y1]; east and west [bottom, top, y0, y1];
 * north and south [bottom, top, x0, x1].
 */
export function edgeSegments(corners: readonly [Vec, Vec, Vec, Vec], dir: FaceDir): [Vec, Vec][] {
  const [a, b, c, d] = corners;
  if (dir === 'top' || dir === 'bottom') return [[d, a], [b, c], [a, b], [c, d]];
  return [[a, b], [c, d], [d, a], [b, c]];
}

/** The paint of a face of a box. */
export function paintOf(box: Box, dir: FaceDir): FacePaint {
  return dir === 'top' || dir === 'bottom' ? box.top : dir === 'east' || dir === 'west' ? box.sideX : box.sideY;
}

/** The scale (pixels a cell) that keeps the whole model inside a canvas of this size at any turn and tilt. */
export function fitScale(dims: Dims, width: number, height: number, pad = 8): number {
  const r = Math.sqrt(dims.w * dims.w + dims.d * dims.d + dims.h * dims.h) / 2;
  return Math.max(1, (Math.min(width, height) - 2 * pad) / (2 * r));
}

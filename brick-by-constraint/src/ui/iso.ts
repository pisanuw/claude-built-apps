/**
 * The isometric view (AC-30): the model drawn by its unit cells, seen from
 * above at one of four turns, each cell a cube whose visible faces are drawn
 * back to front. A pure display list (`isoDisplayList`) is what the unit
 * tests check; `paintIso` turns it into canvas calls with the theme's colours.
 *
 * The frame. A turn maps the model's (x, y) to view coordinates (u, v); the
 * viewer always looks from the side of low u and low v and from above, and
 * the projection is the true isometric one:
 *   screen x = (u - v) cos 30°, screen y (down) = -((u + v) / 2 + z),
 * in cell units. Its null direction is (1, 1, -1), so a cube's distance from
 * the viewer is u + v - z, and drawing in order of z - u - v (ascending) is
 * exact for unit cubes: two cubes with the same sum project to hexagons that
 * do not overlap. At turn 0 (u = x, v = y), +x goes right and up on the
 * screen and +y left and up, so turning from +x to +y is counter-clockwise,
 * as on a map seen from above: the view is never a mirror image.
 */
import { kindOfBrick, type Brick } from '../core/tiling';
import { colour } from '../core/palette';
import { formatCount } from '../core/model';
import { edgeColour, FLAG_RED, shade, SIDE_SHADE, type ThemeColours } from './contrast';
import { el } from './dom';
import { STATES } from './states';
import { HATCH, LIGHT_THEME, readThemeColours, type Dims, type Flag } from './layer-view';
import { isKey } from './keys';

export { shade } from './contrast';

export type Turn = 0 | 1 | 2 | 3;

export interface IsoView {
  readonly turn: Turn;
  /** The highest layer drawn, 0-based ("Show up to layer N" is N - 1). */
  readonly maxLayer: number;
}

/** The faces a viewer at low u and low v can see: the top, the -u side ("left") and the -v side ("right"). */
export type FaceKind = 'top' | 'left' | 'right';

export interface IsoFace {
  readonly kind: FaceKind;
  /**
   * Which edges get the brick outline, because they are brick edges: for the
   * top [-u, +u, -v, +v]; for a side [top, bottom, one end, the other end]
   * (left: -v then +v; right: -u then +u).
   */
  readonly edges: readonly [boolean, boolean, boolean, boolean];
  /** The face's fill: the brick's colour on top, darkened on the sides (SIDE_SHADE). */
  readonly fill: string;
  /** Its outline's, stud's and flag marks' colour: `edgeColour(fill)` (AC-82). */
  readonly edge: string;
}

export interface IsoCell {
  /** The cell in the model. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The cell in the view. */
  readonly u: number;
  readonly v: number;
  /** The brick it belongs to (its index in the list given) and that brick's kind and colour. */
  readonly brick: number;
  readonly kind: string;
  readonly colour: number;
  readonly fill: string;
  /** Its visible faces; a cell hidden on every side has none, and still appears once. */
  readonly faces: readonly IsoFace[];
  /** A stud on its top face, drawn when the top is visible. */
  readonly stud: boolean;
  /** Its brick's flag (AC-36), or null. */
  readonly flag: Flag | null;
  /**
   * A weak join's one dot, on this cell, or null (R3.1-1, D-48, D-51): the
   * face it is on and its centre in lattice units (`a` = u - v, `b` = u + v +
   * 2z; on the screen x = a cos 30°, y = -b / 2), chosen by what shows after
   * painting (`placeDots`).
   */
  readonly dot: IsoDot | null;
  /** True for a cell of a brick a step adds (AC-40): its outlined edges are drawn bold. */
  readonly highlight: boolean;
}

/** Where a weak join's dot is drawn: on which face of its cell, and its centre in lattice units. */
export interface IsoDot {
  readonly face: FaceKind;
  readonly a: number;
  readonly b: number;
}

export interface IsoListOptions {
  /** The theme's colours; default the light tokens. */
  readonly theme?: ThemeColours;
  /** Each brick's flag, by its index in the list given (AC-36). */
  readonly flags?: readonly (Flag | null)[];
  /** The bricks drawn bold, by index (a step's new bricks, AC-40). */
  readonly highlight?: readonly boolean[];
}

/** The model's +u and +v directions for each turn, in (dx, dy). */
const AXES: readonly (readonly [readonly [number, number], readonly [number, number]])[] = [
  [
    [1, 0],
    [0, 1],
  ],
  [
    [0, 1],
    [-1, 0],
  ],
  [
    [-1, 0],
    [0, -1],
  ],
  [
    [0, -1],
    [1, 0],
  ],
];

/** View coordinates of a cell at a turn. */
export function toView(x: number, y: number, dims: Pick<Dims, 'w' | 'd'>, turn: Turn): { u: number; v: number } {
  switch (turn) {
    case 0:
      return { u: x, v: y };
    case 1:
      return { u: y, v: dims.w - 1 - x };
    case 2:
      return { u: dims.w - 1 - x, v: dims.d - 1 - y };
    case 3:
      return { u: dims.d - 1 - y, v: x };
  }
}

/** Where the viewer stands, for the view's name. */
export const VIEW_FROM = ['the south-west', 'the south-east', 'the north-east', 'the north-west'] as const;

export function isoDisplayList(bricks: readonly Brick[], dims: Dims, view: IsoView, opts: IsoListOptions = {}): IsoCell[] {
  const { w, d } = dims;
  const theme = opts.theme ?? LIGHT_THEME;
  const top = Math.min(view.maxLayer, dims.h - 1);
  // Which brick owns each cell (index + 1; 0 is empty), up to the layer shown.
  const owner = new Int32Array(w * d * Math.max(1, top + 1));
  const at = (x: number, y: number, z: number): number => (x < 0 || y < 0 || z < 0 || x >= w || y >= d || z > top ? 0 : owner[x + w * (y + d * z)]);
  bricks.forEach((b, i) => {
    if (b.z > top) return;
    for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) owner[x + w * (y + d * b.z)] = i + 1;
  });
  const [[ux, uy], [vx, vy]] = AXES[view.turn];
  const cells: IsoCell[] = [];
  bricks.forEach((b, i) => {
    if (b.z > top) return;
    const kind = kindOfBrick(b)?.name ?? '?';
    const fill = colour(b.c).hex;
    const faceColours = {
      top: { fill, edge: edgeColour(fill, theme) },
      left: { fill: shade(fill, SIDE_SHADE.left), edge: '' },
      right: { fill: shade(fill, SIDE_SHADE.right), edge: '' },
    };
    faceColours.left.edge = edgeColour(faceColours.left.fill, theme);
    faceColours.right.edge = edgeColour(faceColours.right.fill, theme);
    const flag = opts.flags?.[i] ?? null;
    const highlight = opts.highlight?.[i] ?? false;
    for (let y = b.y; y < b.y + b.d; y += 1) {
      for (let x = b.x; x < b.x + b.w; x += 1) {
        const z = b.z;
        const me = i + 1;
        const other = (dx: number, dy: number, dz = 0) => at(x + dx, y + dy, z + dz) !== me;
        const empty = (dx: number, dy: number, dz = 0) => at(x + dx, y + dy, z + dz) === 0;
        const faces: IsoFace[] = [];
        if (empty(0, 0, 1)) faces.push({ kind: 'top', edges: [other(-ux, -uy), other(ux, uy), other(-vx, -vy), other(vx, vy)], ...faceColours.top });
        if (empty(-ux, -uy)) faces.push({ kind: 'left', edges: [true, true, other(-vx, -vy), other(vx, vy)], ...faceColours.left });
        if (empty(-vx, -vy)) faces.push({ kind: 'right', edges: [true, true, other(-ux, -uy), other(ux, uy)], ...faceColours.right });
        const { u, v } = toView(x, y, dims, view.turn);
        cells.push({
          x,
          y,
          z,
          u,
          v,
          brick: i,
          kind,
          colour: b.c,
          fill,
          faces,
          stud: faces.some((f) => f.kind === 'top'),
          flag,
          dot: null,
          highlight,
        });
      }
    }
  });
  // Back to front: z - u - v ascending; ties (cubes that cannot overlap) by u, then z, for one order.
  cells.sort((a, b) => a.z - a.u - a.v - (b.z - b.u - b.v) || a.u - b.u || a.z - b.z);
  if (cells.some((c) => c.flag === 'weak')) placeDots(cells, bricks);
  return cells;
}

/**
 * The two triangles of the isometric grid a face covers, as keys. A cell at
 * view (u, v, z), with A = u - v and B = u + v + 2z, projects onto six
 * triangles: (strip, row) for strips A - 1 and A and rows B + 1 to B + 3.
 * Its top is row B + 3 in both strips, its left (-u) side strip A - 1, rows
 * B + 1 and B + 2, its right (-v) side strip A, rows B + 1 and B + 2.
 */
export function faceTriangles(c: Pick<IsoCell, 'u' | 'v' | 'z'>, f: FaceKind): [[number, number], [number, number]] {
  const A = c.u - c.v;
  const B = c.u + c.v + 2 * c.z;
  if (f === 'top')
    return [
      [A - 1, B + 3],
      [A, B + 3],
    ];
  const s = f === 'left' ? A - 1 : A;
  return [
    [s, B + 1],
    [s, B + 2],
  ];
}

/** A triangle's centre in lattice units: one third of the strip in from its vertical edge. */
function triangleCentre([s, m]: [number, number]): { a: number; b: number } {
  // In strip s, a triangle whose row has the parity of s + 1 has its vertical edge on the left (column s).
  const leftEdge = ((s + m) & 1) !== 0;
  return { a: s + (leftEdge ? 1 / 3 : 2 / 3), b: m };
}

/**
 * Puts each weak join's dot where it shows after painting (R3.1-1, D-51).
 * The faces are painted in the list's order, and the last face over a
 * triangle of the grid is the one that shows there, so a face shows whole
 * when it still owns both its triangles. The dot goes on the brick's cell
 * nearest its middle (distances in half cells; ties by y, then x) with a top
 * that shows whole; else with a side that shows whole (left before right),
 * at the face's centre; else on any triangle of the brick that still shows,
 * at that triangle's centre; a brick that shows nowhere has no dot.
 */
function placeDots(cells: IsoCell[], bricks: readonly Brick[]): void {
  // One number per triangle. Within maxSide 48 (limits.json, layers too) a strip is -48 to 47 and a row 1 to 191,
  // so no two triangles share a key (that holds up to a side of 256; beyond it the fields need widening).
  const key = ([s, m]: [number, number]) => (s + 256) * 1024 + m;
  const shown = new Map<number, number>();
  cells.forEach((c, i) => c.faces.forEach((f, k) => faceTriangles(c, f.kind).forEach((t) => shown.set(key(t), i * 4 + k))));
  const byBrick = new Map<number, number[]>();
  cells.forEach((c, i) => {
    if (c.flag === 'weak') byBrick.set(c.brick, [...(byBrick.get(c.brick) ?? []), i]);
  });
  for (const [brick, mine] of byBrick) {
    const b = bricks[brick];
    const mx = 2 * b.x + b.w;
    const my = 2 * b.y + b.d;
    const dist = (c: IsoCell) => (2 * c.x + 1 - mx) * (2 * c.x + 1 - mx) + (2 * c.y + 1 - my) * (2 * c.y + 1 - my);
    const order = [...mine].sort((p, q) => dist(cells[p]) - dist(cells[q]) || cells[p].y - cells[q].y || cells[p].x - cells[q].x);
    const owned = (i: number, k: number) => faceTriangles(cells[i], cells[i].faces[k].kind).map((t) => shown.get(key(t)) === i * 4 + k);
    const pick = (): { i: number; dot: IsoDot } | null => {
      for (const kinds of [['top'], ['left', 'right']] as const) {
        for (const i of order) {
          for (const kind of kinds) {
            const k = cells[i].faces.findIndex((f) => f.kind === kind);
            if (k < 0 || !owned(i, k).every(Boolean)) continue;
            const [t0, t1] = faceTriangles(cells[i], kind);
            // The face's centre is the middle of the edge its two triangles share.
            return { i, dot: { face: kind, a: (triangleCentre(t0).a + triangleCentre(t1).a) / 2, b: (t0[1] + t1[1]) / 2 } };
          }
        }
      }
      for (const i of order) {
        for (let k = 0; k < cells[i].faces.length; k += 1) {
          const tris = faceTriangles(cells[i], cells[i].faces[k].kind);
          const t = owned(i, k).findIndex(Boolean);
          if (t >= 0) return { i, dot: { face: cells[i].faces[k].kind, ...triangleCentre(tris[t]) } };
        }
      }
      return null;
    };
    const p = pick();
    if (p) cells[p.i] = { ...cells[p.i], dot: p.dot };
  }
}

/** A cell's corners on the screen, in cell units (x right, y down), before scaling. */
const COS30 = Math.sqrt(3) / 2;
export function project(u: number, v: number, z: number): [number, number] {
  return [(u - v) * COS30, -((u + v) / 2 + z)];
}

/** "12 wide, 10 deep, 8 layers, 148 bricks" (AC-30's text description). */
export function describeModel(dims: Dims, bricks: number): string {
  return `${dims.w} wide, ${dims.d} deep, ${dims.h} ${dims.h === 1 ? 'layer' : 'layers'}, ${formatCount(bricks)} ${bricks === 1 ? 'brick' : 'bricks'}`;
}

interface Colours {
  readonly canvas: string;
}

/** The face's four corners in (u, v, z) for a cell. */
function corners(c: IsoCell, f: FaceKind): [number, number, number][] {
  const { u, v, z } = c;
  if (f === 'top')
    return [
      [u, v, z + 1],
      [u + 1, v, z + 1],
      [u + 1, v + 1, z + 1],
      [u, v + 1, z + 1],
    ];
  if (f === 'left')
    return [
      [u, v, z + 1],
      [u, v + 1, z + 1],
      [u, v + 1, z],
      [u, v, z],
    ];
  return [
    [u, v, z + 1],
    [u + 1, v, z + 1],
    [u + 1, v, z],
    [u, v, z],
  ];
}

/** The corner pairs of each outlined edge, in the order of `IsoFace.edges`. */
function edgeCorners(f: FaceKind): [number, number][] {
  // top: corners 0 (u,v) 1 (u+1,v) 2 (u+1,v+1) 3 (u,v+1): -u is 0-3, +u is 1-2, -v is 0-1, +v is 3-2.
  if (f === 'top')
    return [
      [0, 3],
      [1, 2],
      [0, 1],
      [3, 2],
    ];
  // sides: top edge 0-1, bottom edge 3-2, ends 0-3 and 1-2.
  return [
    [0, 1],
    [3, 2],
    [0, 3],
    [1, 2],
  ];
}

/** The bounds of a display list on the screen, in cell units. */
export function isoBounds(cells: readonly IsoCell[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cells) {
    for (const [du, dv, dz] of [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [1, 1, 1],
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
    ]) {
      const [px, py] = project(c.u + du, c.v + dv, c.z + dz);
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
  }
  return cells.length ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 1, y1: 1 };
}

/**
 * A weak join's dot's least size in pixels (R3.3-1, D-53): the top's
 * semi-axes (the same 5:3 as its size in cells) and the side's radius. The
 * top's is larger than the side's because every top already has a stud ring
 * in the same colour, which at 4 or 5 px a cell is a blot of about 2 by 1.4
 * px: a dot must be larger than that blot to be told from it.
 */
const DOT_FLOOR = { topX: 3, topY: 1.8, side: 2 } as const;

/**
 * `shrink` is how many canvas pixels make one pixel on the screen (1 when the canvas is shown at its own size). On a
 * phone a wide model's canvas is wider than the screen and CSS scales it down, so the dots' floors are counted in
 * screen pixels, multiplied by it (R3.F-1).
 */
export function paintIso(ctx: CanvasRenderingContext2D, cells: readonly IsoCell[], colours: Colours, cell: number, pad: number, bounds?: { x0: number; y0: number }, shrink = 1): void {
  const b = bounds ?? isoBounds(cells);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = colours.canvas;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const sx = (p: [number, number]): [number, number] => [pad + (p[0] - b.x0) * cell, pad + (p[1] - b.y0) * cell];
  for (const c of cells) {
    for (const f of c.faces) {
      const pts = corners(c, f.kind).map(([u, v, z]) => sx(project(u, v, z)));
      const outline = (): void => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
        ctx.closePath();
      };
      ctx.fillStyle = f.fill;
      outline();
      ctx.fill();
      if (c.flag === 'floating') {
        // The two-tone hatch of AC-36, clipped to the face.
        ctx.save();
        outline();
        ctx.clip();
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const x0 = Math.min(...xs);
        const y0 = Math.min(...ys);
        const w = Math.max(...xs) - x0;
        const h = Math.max(...ys) - y0;
        const step = Math.max(4, cell * HATCH.spacing);
        for (const [width, ink] of [
          [HATCH.outer, f.edge],
          [HATCH.inner, FLAG_RED],
        ] as const) {
          ctx.lineWidth = width;
          ctx.strokeStyle = ink;
          for (let s = -h; s < w; s += step) {
            ctx.beginPath();
            ctx.moveTo(x0 + s, y0 + h);
            ctx.lineTo(x0 + s + h, y0);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
      ctx.strokeStyle = f.edge;
      ctx.lineWidth = c.highlight ? 3 : 1.5;
      if (c.flag === 'hung') ctx.setLineDash?.([Math.max(3, cell * 0.25), Math.max(2, cell * 0.15)]);
      edgeCorners(f.kind).forEach(([a, z], k) => {
        if (!f.edges[k]) return;
        ctx.beginPath();
        ctx.moveTo(pts[a][0], pts[a][1]);
        ctx.lineTo(pts[z][0], pts[z][1]);
        ctx.stroke();
      });
      if (c.flag === 'hung') ctx.setLineDash?.([]);
      if (f.kind === 'top' && c.stud) {
        const [cx, cy] = sx(project(c.u + 0.5, c.v + 0.5, c.z + 1));
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cell * 0.3 * COS30 * 1.15, cell * 0.3 * 0.6, 0, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
  }
  // The weak joins' dots, in a last pass over every face (R3.3-1, D-53), each
  // where it shows (D-51), in its face's edge colour: flat on a top, round on
  // a side. Each has a floor in pixels, as the layer view's dot has, so it
  // shows at the 3D view's smallest cell (4 px); the top's floor binds below
  // cell 17 and the side's below 13. At small cells a dot can spill a pixel
  // or two over the next face, and painting it last keeps that face from
  // covering it.
  for (const c of cells) {
    for (const f of c.faces) {
      if (c.dot?.face !== f.kind) continue;
      const [dx, dy] = sx([c.dot.a * COS30, -c.dot.b / 2]);
      ctx.fillStyle = f.edge;
      ctx.beginPath();
      if (f.kind === 'top') ctx.ellipse(dx, dy, Math.max(DOT_FLOOR.topX * shrink, cell * 0.18 * COS30 * 1.15), Math.max(DOT_FLOOR.topY * shrink, cell * 0.18 * 0.6), 0, 0, 2 * Math.PI);
      else ctx.arc(dx, dy, Math.max(DOT_FLOOR.side * shrink, cell * 0.16), 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

export const TURN_LEFT = 'Turn left';
export const TURN_RIGHT = 'Turn right';

export interface IsoViewHandle {
  readonly element: HTMLElement;
  turn(): Turn;
  maxLayer(): number;
  setTurn(t: number): void;
  setMaxLayer(z: number): void;
  /** Draws other bricks of the same model (a step's, AC-40), keeping the turn. */
  update(bricks: readonly Brick[], highlight?: readonly boolean[]): void;
  redraw(): void;
  destroy(): void;
  /** The last display list drawn (tests). */
  list(): readonly IsoCell[];
}

/** The bounds on the screen of the model's whole box up to `maxLayer`, so a view of part of it keeps its size. */
export function boxBounds(dims: Dims, turn: Turn, maxLayer: number): { x0: number; y0: number; x1: number; y1: number } {
  const [uw, vw] = turn % 2 === 0 ? [dims.w, dims.d] : [dims.d, dims.w];
  const top = Math.min(maxLayer, dims.h - 1) + 1;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const u of [0, uw]) {
    for (const v of [0, vw]) {
      for (const z of [0, top]) {
        const [px, py] = project(u, v, z);
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
    }
  }
  return { x0, y0, x1, y1 };
}

export interface IsoViewOptions {
  /** The width the canvas may take, in CSS pixels; default the container's, else 480. */
  readonly maxWidth?: number;
  /** Each brick's flag, by its index (AC-36). */
  readonly flags?: readonly (Flag | null)[];
  /** The bricks drawn bold, by index (AC-40). */
  readonly highlight?: readonly boolean[];
  /** The class names' stem: `iso` (the 3D tab) or `step-iso` (the Steps tab), so the two never share a selector. */
  readonly prefix?: string;
  /** The turn it starts at. */
  readonly turn?: Turn;
  /** Sized to the model's whole box instead of the bricks drawn (the Steps tab: the view keeps its size from step to step). */
  readonly fullBox?: boolean;
  /** The canvas's name, given the turn's "seen from" words and the layers shown; default "The model in 3D, seen from ...". */
  readonly name?: (from: string, layers: string) => string;
}

let isoViews = 0;

export function mountIsoView(initial: readonly Brick[], dims: Dims, opts: IsoViewOptions = {}): IsoViewHandle {
  isoViews += 1;
  const p = opts.prefix ?? 'iso';
  const id = `${p}-view-${isoViews}`;
  const doc = document;
  let bricks = initial;
  let highlight = opts.highlight;
  const canvas = el('canvas', { class: `${p}-canvas`, tabindex: 0, role: 'img', 'aria-describedby': `${id}-desc` });
  const desc = el('p', { id: `${id}-desc`, class: `${p}-desc`, text: describeModel(dims, bricks.length) });
  const failed = el('p', { class: 'canvas-error', hidden: true, text: STATES.canvas.error });
  const left = el('button', { type: 'button', text: TURN_LEFT });
  const right = el('button', { type: 'button', text: TURN_RIGHT });
  const select = el('select', { id: `${id}-layers` });
  for (let z = 1; z <= dims.h; z += 1) select.append(el('option', { value: z, text: `Layer ${z}` }));
  select.value = String(dims.h);
  const controls = el('div', { class: `${p}-controls` }, left, right, el('label', { for: `${id}-layers`, text: 'Show up to layer' }), select);
  const element = el('div', { class: `${p}-view` }, canvas, failed, desc, controls);
  let turn: Turn = opts.turn ?? 0;
  let maxLayer = dims.h - 1;
  let last: IsoCell[] = [];

  const draw = (): void => {
    const theme = readThemeColours(doc);
    last = isoDisplayList(bricks, dims, { turn, maxLayer }, { theme, flags: opts.flags, highlight });
    const b = opts.fullBox ? boxBounds(dims, turn, maxLayer) : isoBounds(last);
    const spanX = b.x1 - b.x0;
    const avail = opts.maxWidth ?? (element.parentElement?.clientWidth || 480);
    const cell = Math.max(4, Math.min(28, Math.floor((avail - 8) / Math.max(1, spanX))));
    const pad = 4;
    canvas.width = Math.ceil(spanX * cell + 2 * pad);
    canvas.height = Math.ceil((b.y1 - b.y0) * cell + 2 * pad);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      failed.hidden = false;
      return;
    }
    failed.hidden = true;
    // The canvas is shown at most as wide as its box (`max-width: 100%`, a 1 px border each side): wider, it shrinks.
    const shrink = Math.max(1, canvas.width / Math.max(1, avail - 2));
    paintIso(ctx, last, { canvas: theme.canvas }, cell, pad, opts.fullBox ? b : undefined, shrink);
  };

  const label = (): void => {
    const shown = maxLayer === dims.h - 1 ? '' : `, layers 1 to ${maxLayer + 1}`;
    canvas.setAttribute('aria-label', opts.name ? opts.name(VIEW_FROM[turn], shown) : `The model in 3D, seen from ${VIEW_FROM[turn]}${shown}`);
  };
  const setTurn = (t: number): void => {
    turn = (((t % 4) + 4) % 4) as Turn;
    label();
    draw();
  };
  const setMaxLayer = (z: number): void => {
    maxLayer = Math.max(0, Math.min(dims.h - 1, z));
    select.value = String(maxLayer + 1);
    label();
    draw();
  };
  left.addEventListener('click', () => setTurn(turn - 1));
  right.addEventListener('click', () => setTurn(turn + 1));
  select.addEventListener('change', () => setMaxLayer(Number(select.value) - 1));
  canvas.addEventListener('keydown', (e) => {
    if (isKey('isoLeft', e)) {
      e.preventDefault();
      setTurn(turn - 1);
    } else if (isKey('isoRight', e)) {
      e.preventDefault();
      setTurn(turn + 1);
    }
  });
  const onTheme = (): void => draw();
  doc.addEventListener('hw-themechange', onTheme);
  const print = doc.defaultView?.matchMedia?.('print');
  print?.addEventListener?.('change', onTheme);
  label();
  draw();
  return {
    element,
    turn: () => turn,
    maxLayer: () => maxLayer,
    setTurn,
    setMaxLayer,
    update: (next, hl) => {
      bricks = next;
      highlight = hl;
      desc.textContent = describeModel(dims, bricks.length);
      label();
      draw();
    },
    redraw: draw,
    destroy: () => {
      doc.removeEventListener('hw-themechange', onTheme);
      print?.removeEventListener?.('change', onTheme);
    },
    list: () => last,
  };
}

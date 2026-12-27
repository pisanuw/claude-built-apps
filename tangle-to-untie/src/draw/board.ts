/**
 * The board (SPEC.md section 5.4, step 6; AC-7 to AC-9, AC-12, AC-13): a layout fitted into the square board,
 * turned by the quarter turn that keeps the surviving crossings nearest their old places, drawn as SVG with the
 * under strand broken at each crossing, the lit regions tinted, and the places that taps and buttons need.
 *
 * Coordinates: a layout is on a grid with y up; `fitted` points are in the square -0.5 .. 0.5 (y up); the board is
 * SVG pixels with y down. Turning is a rotation (multiplying by i, k times); nothing is ever mirrored.
 */
import { faces, opp, size, type Diagram, type Move } from '../engine/engine';
import { chainOf, layout as makeLayout, type Layout, type Point } from './layout';

/** The board's margin on each side, in px (section 5.4, step 6). */
export const MARGIN = 12;

/** How a layout sits in the fitted square: k quarter turns, then centred and scaled by the longer side. */
export interface Frame {
  turn: number;
  mx: number;
  my: number;
  side: number;
}

export interface Drawn {
  diagram: Diagram;
  /** Stable crossing ids (section 5.1): survivors keep theirs. */
  ids: readonly number[];
  layout: Layout | null;
  frame: Frame;
  /** Fitted positions of the crossings, by stable id: what the next drawing turns to stay near. */
  byId: Map<number, Point>;
}

const rotate = ([x, y]: Point, turn: number): Point => {
  let p: Point = [x, y];
  for (let i = 0; i < ((turn % 4) + 4) % 4; i++) p = [-p[1], p[0]];
  return p;
};

/** The longer side of the drawing, in grid units. */
export function sideOf(points: readonly Point[]): number {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

export function frameOf(points: readonly Point[], turn: number): Frame {
  const turned = points.map((p) => rotate(p, turn));
  const xs = turned.map((p) => p[0]);
  const ys = turned.map((p) => p[1]);
  return { turn, mx: (Math.max(...xs) + Math.min(...xs)) / 2, my: (Math.max(...ys) + Math.min(...ys)) / 2, side: sideOf(points) || 1 };
}

export function fit(p: Point, f: Frame): Point {
  const [x, y] = rotate(p, f.turn);
  return [(x - f.mx) / f.side, (y - f.my) / f.side];
}

/**
 * The quarter turn that keeps the surviving crossings nearest their old places (least summed squared distance,
 * draw.py `steady`); with fewer than two survivors the last turn stays. Turns are tried in the order 0, 1, 2, 3
 * (draw.py's 1, 1j, -1, -1j), and the first least one wins.
 */
export function chooseTurn(previous: Map<number, Point>, points: readonly Point[], ids: readonly number[], lastTurn: number): number {
  const kept: [Point, number][] = [];
  ids.forEach((id, c) => {
    const old = previous.get(id);
    if (old) kept.push([old, c]);
  });
  if (kept.length < 2) return lastTurn;
  let best = lastTurn;
  let bestCost = Infinity;
  for (let turn = 0; turn < 4; turn++) {
    const f = frameOf(points, turn);
    let cost = 0;
    for (const [old, c] of kept) {
      const [x, y] = fit(points[c], f);
      cost += (x - old[0]) ** 2 + (y - old[1]) ** 2;
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = turn;
    }
  }
  return best;
}

/**
 * Lays a position out and places it on the board, turned to follow the previous drawing (AC-9), or by the given
 * quarter turn (a position brought back after a reload is drawn as it was, AC-27).
 */
export function place(diagram: Diagram, ids: readonly number[], previous: Drawn | null, given: number | null = null): Drawn {
  const lastTurn = given ?? (previous ? previous.frame.turn : 0);
  if (!diagram.theta.length) {
    return { diagram, ids, layout: null, frame: { turn: lastTurn, mx: 0, my: 0, side: 1 }, byId: new Map() };
  }
  const lay = makeLayout(diagram);
  const turn = given ?? (previous ? chooseTurn(previous.byId, lay.points, ids, lastTurn) : 0);
  const frame = frameOf(lay.points, turn);
  const byId = new Map<number, Point>();
  ids.forEach((id, c) => byId.set(id, fit(lay.points[c], frame)));
  return { diagram, ids, layout: lay, frame, byId };
}

// ------------------------------------------------------------------------------------------------- on the board

export interface Board {
  /** The board's side in px. */
  size: number;
  /** One grid unit in px. */
  unit: number;
  /** Every point of the layout on the board. */
  at: Point[];
  toBoard(p: Point): Point;
}

export function onBoard(drawn: Drawn, boardSize: number): Board {
  const span = boardSize - 2 * MARGIN;
  const toBoard = (p: Point): Point => {
    const [x, y] = fit(p, drawn.frame);
    return [boardSize / 2 + x * span, boardSize / 2 - y * span];
  };
  const at = drawn.layout ? drawn.layout.points.map(toBoard) : [];
  return { size: boardSize, unit: span / drawn.frame.side, at, toBoard };
}

const fmt = (p: Point) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
const towards = (p: Point, q: Point, length: number): Point => {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l = Math.hypot(dx, dy) || 1;
  return [p[0] + (dx / l) * length, p[1] + (dy / l) * length];
};

/** The points of the knot in order, and the places in that list where the strand passes under (draw.py `svg`). */
export function knotPath(drawn: Drawn): { path: number[]; under: number[] } {
  const { theta } = drawn.diagram;
  const chains = (drawn.layout as Layout).chains;
  const n = size(drawn.diagram);
  const path: number[] = [];
  const under: number[] = [];
  let d = 0;
  for (let i = 0; i < 2 * n; i++) {
    const chain = chainOf(theta, chains, d);
    if (theta[d] % 2 === 0) under.push(path.length + chain.length - 1);
    path.push(...chain.slice(0, -1));
    d = opp(theta[d]);
  }
  return { path, under: under.map((i) => i % path.length).sort((a, b) => a - b) };
}

/**
 * The SVG path of the knot: one open piece from each under-crossing to the next, so that the under strand is broken
 * by a gap in its own path (the smaller of 0.35 of a unit and 7 px each side) and nothing is painted over anything.
 * Bends are rounded within 0.4 of a unit.
 */
export function strandPathData(drawn: Drawn, b: Board): string {
  const n = size(drawn.diagram);
  if (!n) {
    const r = (b.size - 2 * MARGIN) / 2.5;
    const c = b.size / 2;
    return `M ${(c - r).toFixed(1)} ${c.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(c + r).toFixed(1)} ${c.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(c - r).toFixed(1)} ${c.toFixed(1)} Z`;
  }
  const { path, under } = knotPath(drawn);
  const gap = Math.min(7, 0.35 * b.unit);
  const len = path.length;
  const pt = (i: number) => b.at[path[((i % len) + len) % len]];
  const out: string[] = [];
  for (let k = 0; k < under.length; k++) {
    const from = under[k];
    const to = k + 1 < under.length ? under[k + 1] : under[0] + len;
    out.push(`M ${fmt(towards(pt(from), pt(from + 1), gap))}`);
    for (let i = from + 1; i < to; i++) out.push(corner(path[((i % len) + len) % len] < n, pt(i), pt(i - 1), pt(i + 1), b.unit));
    out.push(`L ${fmt(towards(pt(to), pt(to - 1), gap))}`);
  }
  return out.join(' ');
}

/** A point of a path: straight through a crossing; a bend rounded within 0.4 of a unit. */
function corner(isCrossing: boolean, p: Point, a: Point, q: Point, unit: number): string {
  if (isCrossing) return `L ${fmt(p)}`;
  return `L ${fmt(towards(p, a, 0.4 * unit))} Q ${fmt(p)} ${fmt(towards(p, q, 0.4 * unit))}`;
}

/** The points round a region (draw.py: the chains of its darts without their last points). */
export function regionCorners(drawn: Drawn, region: readonly number[]): number[] {
  const { theta } = drawn.diagram;
  const chains = (drawn.layout as Layout).chains;
  return region.flatMap((d) => chainOf(theta, chains, d).slice(0, -1));
}

/** A closed path along a region's edge, rounded as the strand is (the tint and the outlines). */
export function regionPathData(drawn: Drawn, b: Board, region: readonly number[]): string {
  const n = size(drawn.diagram);
  const pts = regionCorners(drawn, region);
  const len = pts.length;
  const at = (i: number) => b.at[pts[((i % len) + len) % len]];
  const parts = pts.map((v, i) => corner(v < n, at(i), at(i - 1), at(i + 1), b.unit));
  // start where the last part ends, so that the first part's line closes the loop
  const last = parts[len - 1].split(' ');
  return `M ${last.slice(-2).join(' ')} ${parts.join(' ')} Z`;
}

// ------------------------------------------------------------------------------------------------- lit regions

export interface LitRegion {
  /** 1, 2, ...: by the place of the region's number, top to bottom, then left to right. */
  number: number;
  move: Move;
  /** The region's darts (engine.faceOf order). */
  region: number[];
  /** Where its number goes: the middle of its largest step-4 rectangle, on the board. */
  spot: Point;
  /** "Untwist loop 3", "Pull apart region 1", "Slide across region 2". */
  name: string;
}

export function regionOfMove(drawn: Drawn, move: Move): number[] {
  if (move.kind === 'R3') return [...(move.where as readonly number[])];
  const d = move.where as number;
  return faces(drawn.diagram.theta).find((f) => f.includes(d)) as number[];
}

const NAMES: Record<string, string> = { 'R1-': 'Untwist loop', 'R2-': 'Pull apart region', R3: 'Slide across region' };

/** The lit moves with their regions, numbered by where they are on the board (AC-12). */
export function litRegions(drawn: Drawn, b: Board, lit: readonly Move[]): LitRegion[] {
  if (!drawn.layout) return [];
  const all = faces(drawn.diagram.theta);
  const rects = drawn.layout.rects;
  const out = lit.map((move) => {
    const region = regionOfMove(drawn, move);
    const index = all.findIndex((f) => f.includes(region[0]));
    const [lx, ly, hx, hy] = rects.get(index) as [number, number, number, number];
    return { number: 0, move, region, spot: b.toBoard([(lx + hx) / 2, (ly + hy) / 2]), name: '' };
  });
  out.sort((p, q) => p.spot[1] - q.spot[1] || p.spot[0] - q.spot[0]);
  out.forEach((r, i) => {
    r.number = i + 1;
    r.name = `${NAMES[r.move.kind]} ${r.number}`;
  });
  return out;
}

/** A number's disc: 0.7 of a unit across, at most 24 px (section 5.4, step 6). */
export function discRadius(unit: number): number {
  return Math.min(0.35 * unit, 12);
}

/** The disc's text size; below 9 px it is left out until its button has focus (S3-1, D-12). */
export function discFont(unit: number): number {
  return Math.min(1.3 * 0.35 * unit, 14);
}
export const SMALLEST_TEXT = 9;

// ------------------------------------------------------------------------------------------------- strands and taps

export interface Strand {
  /** The dart d < theta[d] whose strand piece this is. */
  dart: number;
  /** Its points on the board, from d's crossing to theta[d]'s. */
  points: Point[];
  /** The middle of its longest segment (where its number goes, AC-24). */
  spot: Point;
  /** That longest segment's index in `points` (the picker draws along it when the strand is chosen by number, AC-24). */
  segment: number;
}

export function strands(drawn: Drawn, b: Board): Strand[] {
  if (!drawn.layout) return [];
  const out: Strand[] = [];
  for (const [d, chain] of drawn.layout.chains) {
    const points = chain.map((v) => b.at[v]);
    let best = 0;
    let bestLen = -1;
    for (let i = 0; i + 1 < points.length; i++) {
      const l = Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
      if (l > bestLen + 1e-9) {
        bestLen = l;
        best = i;
      }
    }
    const [p, q] = [points[best], points[best + 1]];
    out.push({ dart: d, points, spot: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], segment: best });
  }
  return out;
}

/** A strand with its number on the board (AC-24): numbered as lit regions are, top to bottom, then left to right. */
export interface NumberedStrand extends Strand {
  number: number;
}

export function numberedStrands(drawn: Drawn, b: Board): NumberedStrand[] {
  const out = strands(drawn, b).map((s) => ({ ...s, number: 0 }));
  out.sort((p, q) => p.spot[1] - q.spot[1] || p.spot[0] - q.spot[0]);
  out.forEach((s, i) => (s.number = i + 1));
  return out;
}

/** One strand as drawn (its bends rounded as the knot's are), from one crossing to the next: the marks of AC-24, AC-26. */
export function strandCurveData(drawn: Drawn, b: Board, dart: number): string {
  const lay = drawn.layout as Layout;
  const pts = chainOf(drawn.diagram.theta, lay.chains, dart).map((v) => b.at[v]);
  const out = [`M ${fmt(pts[0])}`];
  for (let i = 1; i + 1 < pts.length; i++) out.push(corner(false, pts[i], pts[i - 1], pts[i + 1], b.unit));
  out.push(`L ${fmt(pts[pts.length - 1])}`);
  return out.join(' ');
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Even-odd: is the point inside the polygon? */
export function inside(p: Point, polygon: readonly Point[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i], polygon[j]];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1])) odd = !odd;
  }
  return odd;
}

export type Tap = { kind: 'region'; lit: LitRegion } | { kind: 'strand'; dart: number; segment: number } | { kind: 'none' };

/** The nearest point of the drawn curve: its strand, segment and distance. */
export function nearest(all: readonly Strand[], p: Point): { dart: number; segment: number; distance: number } | null {
  let best: { dart: number; segment: number; distance: number } | null = null;
  for (const s of all) {
    for (let i = 0; i + 1 < s.points.length; i++) {
      const distance = segmentDistance(p, s.points[i], s.points[i + 1]);
      if (!best || distance < best.distance) best = { dart: s.dart, segment: i, distance };
    }
  }
  return best;
}

/** How many straight pieces a rounded bend is cut into for taps: about one per 1.5 px of its length, 16 to 96. */
export function bendPieces(unit: number): number {
  return Math.min(96, Math.max(16, Math.ceil((0.4 * unit * Math.PI) / 2 / 1.5)));
}

/** A strand takes taps within 12 px of the drawn curve (AC-13); 0.05 px more absorbs the straight pieces' error. */
export const REACH = 12;
const SLACK = 0.05;

/** A bend as `corner` draws it: the quadratic from 0.4 of a unit before p to 0.4 after, with p as its control. */
export function bendPoints(p: Point, a: Point, q: Point, unit: number): Point[] {
  const s = towards(p, a, 0.4 * unit);
  const e = towards(p, q, 0.4 * unit);
  const out: Point[] = [];
  const pieces = bendPieces(unit);
  for (let k = 0; k <= pieces; k++) {
    const t = k / pieces;
    const [u, v, w] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
    out.push([u * s[0] + v * p[0] + w * e[0], u * s[1] + v * p[1] + w * e[1]]);
  }
  return out;
}

/** A short straight piece of the drawn curve: its strand, and the straight segment of the layout it belongs to. */
export interface Piece {
  a: Point;
  b: Point;
  dart: number;
  segment: number;
}

/** The strands as drawn (straight runs and rounded bends), cut into pieces for measuring taps (M1-D2). */
export function drawnPieces(drawn: Drawn, b: Board): Piece[] {
  if (!drawn.layout) return [];
  const out: Piece[] = [];
  for (const [dart, chain] of drawn.layout.chains) {
    const pts = chain.map((v) => b.at[v]);
    const path: [Point, number][] = [[pts[0], 0]];
    for (let i = 1; i + 1 < pts.length; i++) {
      const half = bendPieces(b.unit) / 2;
      bendPoints(pts[i], pts[i - 1], pts[i + 1], b.unit).forEach((q, k) => path.push([q, k <= half ? i - 1 : i]));
    }
    path.push([pts[pts.length - 1], pts.length - 2]);
    for (let j = 0; j + 1 < path.length; j++) out.push({ a: path[j][0], b: path[j + 1][0], dart, segment: path[j + 1][1] });
  }
  return out;
}

/** A region's edge as drawn (the tint's outline): crossings as corners, bends rounded. */
export function tintPolygon(drawn: Drawn, b: Board, region: readonly number[]): Point[] {
  const n = size(drawn.diagram);
  const pts = regionCorners(drawn, region);
  const len = pts.length;
  const at = (i: number) => b.at[pts[((i % len) + len) % len]];
  const out: Point[] = [];
  pts.forEach((v, i) => {
    if (v < n) out.push(at(i));
    else out.push(...bendPoints(at(i), at(i - 1), at(i + 1), b.unit));
  });
  return out;
}

/**
 * What taps take on one drawing (AC-12, AC-13; M1-D2, D-24). Distances are to the curve as drawn, rounded bends
 * included. A tap inside a lit region's drawn tint takes its move when it is more than min(a quarter unit, 12 px)
 * from the curve; any other tap within 12 px of the curve takes the nearest strand; anything else takes nothing. So
 * no band of a tint, and no point within 12 px of the line, takes nothing, however large the grid unit grows.
 */
export function tapper(drawn: Drawn, b: Board, lit: readonly LitRegion[]): (p: Point) => Tap {
  const pieces = drawnPieces(drawn, b);
  const tints = lit.map((r) => [r, tintPolygon(drawn, b, r.region)] as const);
  const band = Math.min(b.unit / 4, REACH);
  return (p) => {
    let best: Piece | null = null;
    let distance = Infinity;
    for (const piece of pieces) {
      const d = segmentDistance(p, piece.a, piece.b);
      if (d < distance) {
        distance = d;
        best = piece;
      }
    }
    if (!best) return { kind: 'none' };
    if (distance > band) {
      for (const [r, polygon] of tints) if (inside(p, polygon)) return { kind: 'region', lit: r };
    }
    if (distance <= REACH + SLACK) return { kind: 'strand', dart: best.dart, segment: best.segment };
    return { kind: 'none' };
  };
}

/** What a tap at p takes: tapper() for one point. */
export function tapAt(drawn: Drawn, b: Board, lit: readonly LitRegion[], p: Point): Tap {
  return tapper(drawn, b, lit)(p);
}

// ------------------------------------------------------------------------------------------------- the twist picker

export interface TwistChoice {
  /** The variant of the replay token (0 left/under, 1 right/under, 2 left/over, 3 right/over). */
  variant: number;
  token: string;
  /** "Loop up, left end crosses over". */
  name: string;
  /** Which way the loop goes on the board, and which end of the tapped segment crosses over. */
  loop: 'up' | 'down' | 'left' | 'right';
  over: 'left' | 'right' | 'top' | 'bottom';
  /** The region the loop goes into (its darts). */
  region: number[];
}

/**
 * The four twists of a strand, described along the tapped segment as it lies on the board (AC-13). Walking from
 * dart d, variant "left" puts the loop in the region on the left of d (the region of faceOf(theta, d)); "over"
 * means the strand from d's end crosses over.
 */
export function twistChoices(drawn: Drawn, b: Board, dart: number, segment: number): TwistChoice[] {
  const { theta } = drawn.diagram;
  const chain = (drawn.layout as Layout).chains.get(dart) as number[];
  const [a, c] = [b.at[chain[segment]], b.at[chain[segment + 1]]];
  const dx = c[0] - a[0];
  const dy = c[1] - a[1];
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  // the left of the direction a -> c on the screen (y down)
  const leftVec: Point = [dy, -dx];
  const sideName = (v: Point): TwistChoice['loop'] => (horizontal ? (v[1] < 0 ? 'up' : 'down') : v[0] < 0 ? 'left' : 'right');
  const dEnd: TwistChoice['over'] = horizontal ? (dx > 0 ? 'left' : 'right') : dy > 0 ? 'top' : 'bottom';
  const otherEnd: TwistChoice['over'] = ({ left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const)[dEnd];
  const all = faces(theta);
  const regionLeft = all.find((f) => f.includes(dart)) as number[];
  const regionRight = all.find((f) => f.includes(theta[dart])) as number[];
  const base36 = dart.toString(36);
  return [0, 1, 2, 3].map((variant) => {
    const isLeft = variant % 2 === 0;
    const loop = sideName(isLeft ? leftVec : [-leftVec[0], -leftVec[1]]);
    const over = variant >= 2 ? dEnd : otherEnd;
    const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
    return {
      variant,
      token: `t${base36}.${variant}`,
      name: `${cap(`loop ${loop}`)}, ${over} end crosses over`,
      loop,
      over,
      region: isLeft ? regionLeft : regionRight,
    };
  });
}

/**
 * A small picture of a twist (64 x 64): a horizontal strand with a loop above it and its left end over, then turned
 * so that the strand lies as the tapped segment does. The under piece is drawn first and the over piece over it,
 * on a casing of the picker's background colour.
 */
export function twistPicture(choice: Pick<TwistChoice, 'loop' | 'over'>): string {
  const horizontal = choice.loop === 'up' || choice.loop === 'down';
  // In the drawn frame: does the loop go up, and is the over piece the first (left) one?
  const flip = choice.loop === 'down' || choice.loop === 'right';
  const firstOver = choice.over === 'left' || choice.over === 'top';
  const tf = (x: number, y: number): string => {
    const yy = flip ? 54 - y : y;
    const [px, py] = horizontal ? [x, yy] : [yy, x];
    return `${px} ${py}`;
  };
  // piece 1: from the left end through the crossing to the top of the loop; piece 2: back down and on to the right
  const one = `M ${tf(4, 46)} L ${tf(24, 46)} C ${tf(34, 46)} ${tf(48, 34)} ${tf(48, 22)} C ${tf(48, 12)} ${tf(40, 8)} ${tf(32, 8)}`;
  const two = `M ${tf(32, 8)} C ${tf(24, 8)} ${tf(16, 12)} ${tf(16, 22)} C ${tf(16, 34)} ${tf(30, 46)} ${tf(40, 46)} L ${tf(60, 46)}`;
  const [under, over] = firstOver ? [two, one] : [one, two];
  return (
    `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">` +
    `<path class="pic-strand" d="${under}"/>` +
    `<path class="pic-casing" d="${over}"/>` +
    `<path class="pic-strand" d="${over}"/>` +
    `</svg>`
  );
}

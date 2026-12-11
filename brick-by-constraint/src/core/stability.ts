/**
 * Does it hold together? (SPEC section 4, "Connections", "Status of a
 * brick", "Verdict"; AC-32 to AC-35.)
 *
 * - Two bricks in adjacent layers are connected when their footprints share
 *   at least one cell (one stud); bricks in one layer never are.
 * - A union-find over the connections gives the pieces.
 * - Grounded: on layer 0, or connected to a grounded brick in the layer
 *   below. Hung: not grounded, in a piece that has a grounded brick.
 *   Floating: in a piece with no brick on layer 0. Weak join: a grounded
 *   brick above layer 0 of area `weakMinArea` or more whose shared cells
 *   with grounded bricks below add up to exactly 1.
 *
 * Linear in the cells the bricks cover. Integers only (AC-4, AC-35).
 */
import { LIMITS, type Limits } from './limits';
import { metrics } from './metrics';
import type { Model } from './model';
import { compareBricks, kindOfBrick, type Brick } from './tiling';

/** A connection: the brick below, the brick above (indices into the list given) and the cells they share. */
export interface Edge {
  readonly lower: number;
  readonly upper: number;
  readonly shared: number;
}

/** The box the bricks fill: their largest x + w, y + d and z + 1. */
function boxOf(bricks: readonly Brick[]): { W: number; D: number; H: number } {
  let W = 0;
  let D = 0;
  let H = 0;
  for (const b of bricks) {
    if (b.x + b.w > W) W = b.x + b.w;
    if (b.y + b.d > D) D = b.y + b.d;
    if (b.z + 1 > H) H = b.z + 1;
  }
  return { W, D, H };
}

/**
 * Every pair of bricks in adjacent layers whose footprints share at least one
 * cell, with the number of shared cells (AC-32). In the order of the upper
 * brick, then the lower one. Assumes a tiling: no two bricks cover one cell.
 */
export function connections(bricks: readonly Brick[]): Edge[] {
  const { W, D, H } = boxOf(bricks);
  const owner = new Int32Array(W * D * H);
  bricks.forEach((b, i) => {
    for (let y = b.y; y < b.y + b.d; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) owner[x + W * (y + D * b.z)] = i + 1;
  });
  const out: Edge[] = [];
  bricks.forEach((b, i) => {
    if (b.z === 0) return;
    // A brick covers at most 16 cells, so its neighbours below are few: a short list, not a map.
    const lower: number[] = [];
    const shared: number[] = [];
    const base = W * D * (b.z - 1);
    for (let y = b.y; y < b.y + b.d; y += 1) {
      for (let x = b.x; x < b.x + b.w; x += 1) {
        const j = owner[base + x + W * y];
        if (j === 0) continue;
        const k = lower.indexOf(j - 1);
        if (k < 0) {
          lower.push(j - 1);
          shared.push(1);
        } else shared[k] += 1;
      }
    }
    const order = lower.map((_, k) => k).sort((p, q) => lower[p] - lower[q]);
    for (const k of order) out.push({ lower: lower[k], upper: i, shared: shared[k] });
  });
  return out;
}

/** Union-find with union by size and path halving: near-constant time per call. */
export class UnionFind {
  private readonly parent: Int32Array;
  private readonly size: Int32Array;
  private sets: number;

  constructor(n: number) {
    this.parent = new Int32Array(n);
    this.size = new Int32Array(n).fill(1);
    for (let i = 0; i < n; i += 1) this.parent[i] = i;
    this.sets = n;
  }

  find(a: number): number {
    let x = a;
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }

  /** Joins the sets of a and b; false when they were one already. */
  union(a: number, b: number): boolean {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return false;
    if (this.size[ra] < this.size[rb]) [ra, rb] = [rb, ra];
    this.parent[rb] = ra;
    this.size[ra] += this.size[rb];
    this.sets -= 1;
    return true;
  }

  /** The number of sets. */
  count(): number {
    return this.sets;
  }
}

export interface Components {
  /** The number of pieces. */
  readonly count: number;
  /** Each brick's piece, 0 to count - 1, numbered in the order of each piece's first brick in the list. */
  readonly piece: Int32Array;
}

function label(n: number, uf: UnionFind): Components {
  const piece = new Int32Array(n);
  const name = new Int32Array(n).fill(-1);
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const r = uf.find(i);
    if (name[r] < 0) {
      name[r] = count;
      count += 1;
    }
    piece[i] = name[r];
  }
  return { count, piece };
}

/** The pieces (connected components) of a tiling (AC-33). */
export function components(bricks: readonly Brick[], edges: readonly Edge[] = connections(bricks)): Components {
  const uf = new UnionFind(bricks.length);
  for (const e of edges) uf.union(e.lower, e.upper);
  return label(bricks.length, uf);
}

export type Status = 'grounded' | 'hung' | 'floating';

export interface Statuses {
  readonly status: readonly Status[];
  /** True for a weak join (a grounded brick; section 4). */
  readonly weak: readonly boolean[];
  readonly pieces: Components;
  readonly edges: readonly Edge[];
}

/** Each brick's one status and whether it is a weak join (AC-34). */
export function classify(bricks: readonly Brick[], limits: Pick<Limits, 'weakMinArea'> = LIMITS): Statuses {
  const n = bricks.length;
  const edges = connections(bricks);
  const pieces = components(bricks, edges);
  // The edges under each brick, by its index.
  const firstBelow = new Int32Array(n + 1);
  for (const e of edges) firstBelow[e.upper + 1] += 1;
  for (let i = 0; i < n; i += 1) firstBelow[i + 1] += firstBelow[i];
  const below = new Int32Array(edges.length);
  const fill = firstBelow.slice(0, n);
  edges.forEach((e, k) => {
    below[fill[e.upper]] = k;
    fill[e.upper] += 1;
  });
  // Grounded, layer by layer from the bottom: a brick's bricks below are decided before it.
  let H = 0;
  for (const b of bricks) if (b.z + 1 > H) H = b.z + 1;
  const byLayer: number[][] = Array.from({ length: H }, () => []);
  bricks.forEach((b, i) => byLayer[b.z].push(i));
  const grounded = new Uint8Array(n);
  for (const layer of byLayer) {
    for (const i of layer) {
      if (bricks[i].z === 0) {
        grounded[i] = 1;
        continue;
      }
      for (let k = firstBelow[i]; k < firstBelow[i + 1]; k += 1) {
        if (grounded[edges[below[k]].lower]) {
          grounded[i] = 1;
          break;
        }
      }
    }
  }
  const pieceOnGround = new Uint8Array(pieces.count);
  bricks.forEach((b, i) => {
    if (b.z === 0) pieceOnGround[pieces.piece[i]] = 1;
  });
  const status: Status[] = [];
  const weak: boolean[] = [];
  bricks.forEach((b, i) => {
    status.push(grounded[i] ? 'grounded' : pieceOnGround[pieces.piece[i]] ? 'hung' : 'floating');
    let w = false;
    if (grounded[i] && b.z > 0 && b.w * b.d >= limits.weakMinArea) {
      let held = 0;
      for (let k = firstBelow[i]; k < firstBelow[i + 1]; k += 1) {
        const e = edges[below[k]];
        if (grounded[e.lower]) held += e.shared;
      }
      w = held === 1;
    }
    weak.push(w);
  });
  return { status, weak, pieces, edges };
}

export const VERDICTS = {
  holds: 'Holds together',
  notes: 'Holds, with notes',
  falls: 'Will fall',
} as const;

export type Verdict = (typeof VERDICTS)[keyof typeof VERDICTS];

/** A flagged brick: its index in the list given, its layer, first cell, footprint and kind. */
export interface FlaggedBrick {
  readonly index: number;
  readonly layer: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
  readonly kind: string;
}

export interface Check {
  readonly pieces: number;
  readonly floating: readonly FlaggedBrick[];
  readonly hung: readonly FlaggedBrick[];
  readonly weak: readonly FlaggedBrick[];
  readonly alignedSeams: number;
  readonly verdict: Verdict;
  /** Each brick's status and weak flag, by its index in the list given (for the views' flags). */
  readonly statuses: Statuses;
}

/**
 * The check of a model and its tiling (AC-35): the pieces, the floating,
 * hung and weak bricks with their positions, the stacked seams and one
 * verdict. Every number is a safe integer.
 */
export function checkModel(_model: Model, bricks: readonly Brick[], limits: Pick<Limits, 'weakMinArea'> = LIMITS): Check {
  const statuses = classify(bricks, limits);
  const flagged = (keep: (i: number) => boolean): FlaggedBrick[] =>
    bricks
      .map((b, i) => ({ b, i }))
      .filter(({ i }) => keep(i))
      .sort((p, q) => compareBricks(p.b, q.b))
      .map(({ b, i }) => ({ index: i, layer: b.z, x: b.x, y: b.y, w: b.w, d: b.d, kind: kindOfBrick(b)?.name ?? '?' }));
  const floating = flagged((i) => statuses.status[i] === 'floating');
  const hung = flagged((i) => statuses.status[i] === 'hung');
  const weak = flagged((i) => statuses.weak[i]);
  const pieces = statuses.pieces.count;
  const verdict: Verdict = floating.length > 0 ? VERDICTS.falls : pieces > 1 || hung.length > 0 || weak.length > 0 ? VERDICTS.notes : VERDICTS.holds;
  return { pieces, floating, hung, weak, alignedSeams: metrics(bricks).alignedSeams, verdict, statuses };
}

/**
 * A tiling the search can change one move at a time (AC-46, AC-47), with its
 * score (AC-45) kept up to date without scoring the whole model on every
 * move.
 *
 * The three moves (AC-46), each in one layer and one colour:
 * - merge: two bricks that touch along a whole side and whose union is one of
 *   the eleven kinds become that brick;
 * - split: one brick is cut along a line between cells into two bricks of the
 *   eleven kinds;
 * - retile window: up to 3 bricks that touch are taken away and their cells
 *   tiled again in the greedy visit order (section 4), taking at each cell the
 *   largest fitting area three times in four, and otherwise a fitting kind and
 *   orientation chosen by the generator.
 *
 * A move replaces a set R of bricks by a set N that covers the same cells S.
 * Its effect on the score is worked out from what touches S:
 * - the stacked seams change only on the edges of S, against the layers above
 *   and below;
 * - the bricks above and below S (B) are the same before and after, so a move
 *   whose new bricks, with B, are joined among themselves, and whose old bricks
 *   were in one piece, keeps the number of pieces; whether bricks are grounded
 *   changes only from S upward, and is followed up layer by layer; weak joins
 *   change only for the bricks whose ground or whose bricks below changed;
 * - anything else (a move that may split a piece) walks the pieces from the
 *   new bricks and B in turn, until all but one walk has ended or met another
 *   (`componentsOf`): the work is about the size of the pieces split off, not
 *   of the model (R4.1-1).
 * Both ways give the same numbers (tested against `score` after every move),
 * so which way a move takes never changes the result.
 *
 * Integers only, and the same moves in the same order on every engine (AC-4,
 * AC-47).
 */
import { KINDS, kindOf } from './kinds';
import { LIMITS, type Limits } from './limits';
import type { Model } from './model';
import type { Score } from './score';
import { sortBricks, validateTiling, type Brick } from './tiling';

/**
 * A 32-bit integer generator (mulberry32), seeded by the seed. `Math.imul`,
 * the shifts and `^` are exact 32-bit integer operations in every engine.
 */
export class Random {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** The next whole number, 0 to 2^32 - 1. */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** A whole number from 0 to n - 1 (n at least 1). */
  below(n: number): number {
    return this.next() % n;
  }
}

/** Every footprint (w along x, d along y) of the eleven kinds, both orientations, in the greedy tiler's order. */
const FOOTPRINTS: readonly (readonly [number, number])[] = KINDS.flatMap((k) => (k.short === k.long ? [[k.long, k.short] as const] : [[k.long, k.short] as const, [k.short, k.long] as const]));

/** A new brick's first cell and footprint; its layer and colour are the move's. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly d: number;
}

export type MoveKind = 'merge' | 'split' | 'retile';

/** What a move did: nothing to do (no such move here), tried and refused, or accepted. */
export type MoveResult = 'none' | 'rejected' | 'accepted';

/** The rule a move is judged by (AC-47). */
export interface Gate {
  /** How much worse the score's last part may get when the first four parts stay as they are. */
  readonly threshold: number;
  /** Called with the new score just before an accepted move is applied, while the layout is still as before. */
  readonly beforeAccept?: (next: Score) => void;
  /** Takes every move, whatever it does to the score (AC-46's property test applies moves without judging them). */
  readonly any?: boolean;
}

/** Takes every move that is possible. */
export const ANY_MOVE: Gate = { threshold: Number.MAX_SAFE_INTEGER, any: true };

interface Counts {
  floating: number;
  hung: number;
  pieces: number;
  weak: number;
}

type ScoreLimits = Pick<Limits, 'wCount' | 'wSeam' | 'weakMinArea'>;

/** The walks of `componentsOf`: each walk's bricks (merged walks share a root), and each root's counts. */
interface Split {
  readonly queue: number[][];
  readonly size: number[];
  readonly ground: number[];
  readonly loose: number[];
  readonly find: (s: number) => number;
  /** The walks that ended: the pieces split off. */
  readonly done: number[];
  /** The piece left: its bricks, its bricks on layer 0, and its bricks not grounded. */
  rest: [number, number, number];
}

export class Layout {
  readonly W: number;
  readonly D: number;
  readonly H: number;
  private readonly limits: ScoreLimits;
  private readonly cap: number;
  // The bricks by id.
  private readonly bx: Int32Array;
  private readonly by: Int32Array;
  private readonly bz: Int32Array;
  private readonly bw: Int32Array;
  private readonly bd: Int32Array;
  private readonly bc: Int32Array;
  /** Each cell's brick id + 1, 0 for an empty cell. */
  private readonly owner: Int32Array;
  // The live ids, densely, and each id's place in that list.
  private readonly list: Int32Array;
  private readonly pos: Int32Array;
  private count = 0;
  private readonly freeIds: Int32Array;
  private freeTop = 0;
  // Each brick's status and its piece's label.
  private readonly grounded: Uint8Array;
  private readonly weak: Uint8Array;
  private readonly piece: Int32Array;
  /**
   * The pieces: a union-find over labels. At a root, the piece's number of
   * bricks, its number of bricks on layer 0, and how many of its bricks are
   * not grounded. A move that joins pieces joins their labels; one that may
   * split them gives the pieces split off new labels (`componentsOf`).
   */
  private lParent: number[] = [];
  private lSize: number[] = [];
  private lGround: number[] = [];
  private lLoose: number[] = [];
  private readonly parent: Int32Array;
  // Scratch: marks by epoch.
  private readonly seen: Int32Array;
  private readonly slot: Int32Array;
  private epoch = 0;
  private counts: Counts = { floating: 0, hung: 0, pieces: 0, weak: 0 };
  private aligned = 0;
  /** How many accepted moves were scored by walking the pieces (`componentsOf`; tests). */
  relabels = 0;

  constructor(model: Model, bricks: readonly Brick[], limits: ScoreLimits = LIMITS) {
    const v = validateTiling(model, bricks);
    if (!v.ok) throw new RangeError(`Not a tiling: ${v.reason}`);
    this.W = model.w;
    this.D = model.d;
    this.H = model.h;
    this.limits = limits;
    let filled = 0;
    for (const c of model.cells) if (c !== 0) filled += 1;
    // A move holds its old and new bricks at once: at most 3 bricks of 16 cells each are new.
    this.cap = filled + 49;
    const cap = this.cap;
    this.bx = new Int32Array(cap);
    this.by = new Int32Array(cap);
    this.bz = new Int32Array(cap);
    this.bw = new Int32Array(cap);
    this.bd = new Int32Array(cap);
    this.bc = new Int32Array(cap);
    this.owner = new Int32Array(model.cells.length);
    this.list = new Int32Array(cap);
    this.pos = new Int32Array(cap);
    this.freeIds = new Int32Array(cap);
    this.grounded = new Uint8Array(cap);
    this.weak = new Uint8Array(cap);
    this.piece = new Int32Array(cap);
    this.parent = new Int32Array(cap);
    this.seen = new Int32Array(cap);
    this.slot = new Int32Array(cap);
    // Free ids handed out from the lowest up.
    for (let i = cap - 1; i >= 0; i -= 1) this.freeIds[this.freeTop++] = i;
    for (const b of sortBricks(bricks)) {
      const id = this.alloc();
      this.setBrick(id, b.x, b.y, b.z, b.w, b.d, b.c);
      this.paint(id);
      this.enlist(id);
    }
    this.counts = this.countAll();
    let aligned = 0;
    for (let z = 0; z + 1 < this.H; z += 1) {
      for (let y = 0; y < this.D; y += 1) {
        for (let x = 0; x < this.W; x += 1) aligned += this.seamE(x, y, z) * this.seamE(x, y, z + 1) + this.seamN(x, y, z) * this.seamN(x, y, z + 1);
      }
    }
    this.aligned = aligned;
  }

  // ---- The bricks.

  /** The number of bricks. */
  size(): number {
    return this.count;
  }

  /** The bricks, in canonical order. */
  bricks(): Brick[] {
    const out: Brick[] = [];
    for (let i = 0; i < this.count; i += 1) {
      const id = this.list[i];
      out.push({ x: this.bx[id], y: this.by[id], z: this.bz[id], w: this.bw[id], d: this.bd[id], c: this.bc[id] });
    }
    return sortBricks(out);
  }

  /** The score of AC-45, kept up to date. */
  score(): Score {
    const c = this.counts;
    return [c.floating, c.hung, c.pieces > 0 ? c.pieces - 1 : 0, c.weak, this.limits.wCount * this.count + this.limits.wSeam * this.aligned];
  }

  private alloc(): number {
    this.freeTop -= 1;
    return this.freeIds[this.freeTop];
  }

  private release(id: number): void {
    this.freeIds[this.freeTop++] = id;
  }

  private enlist(id: number): void {
    this.list[this.count] = id;
    this.pos[id] = this.count;
    this.count += 1;
  }

  private delist(id: number): void {
    const at = this.pos[id];
    const last = this.list[this.count - 1];
    this.list[at] = last;
    this.pos[last] = at;
    this.count -= 1;
  }

  private setBrick(id: number, x: number, y: number, z: number, w: number, d: number, c: number): void {
    this.bx[id] = x;
    this.by[id] = y;
    this.bz[id] = z;
    this.bw[id] = w;
    this.bd[id] = d;
    this.bc[id] = c;
  }

  private paint(id: number): void {
    const { W, D } = this;
    const z = this.bz[id];
    for (let y = this.by[id]; y < this.by[id] + this.bd[id]; y += 1) for (let x = this.bx[id]; x < this.bx[id] + this.bw[id]; x += 1) this.owner[x + W * (y + D * z)] = id + 1;
  }

  private at(x: number, y: number, z: number): number {
    return this.owner[x + this.W * (y + this.D * z)];
  }

  // ---- Seams (section 4): bit 1 for the edge east of a cell, bit 2 for the edge north of it.

  private seamE(x: number, y: number, z: number): number {
    if (z < 0 || z >= this.H || x + 1 >= this.W) return 0;
    const a = this.at(x, y, z);
    const b = this.at(x + 1, y, z);
    return a !== 0 && b !== 0 && a !== b ? 1 : 0;
  }

  private seamN(x: number, y: number, z: number): number {
    if (z < 0 || z >= this.H || y + 1 >= this.D) return 0;
    const a = this.at(x, y, z);
    const b = this.at(x, y + 1, z);
    return a !== 0 && b !== 0 && a !== b ? 1 : 0;
  }

  /**
   * The stacked seams on the edges east and north of the cells `xs`, `ys` of
   * layer z, with the layers above and below. A move changes only the edges
   * inside S: S is made of whole bricks, so every edge on its rim is a seam
   * (or has an empty side) before and after. The edges east and north of S's
   * cells are every edge inside S, and some of its rim, which counts the same
   * before and after.
   */
  private stackedAround(xs: readonly number[], ys: readonly number[], z: number): number {
    let n = 0;
    for (let i = 0; i < xs.length; i += 1) {
      const x = xs[i];
      const y = ys[i];
      n += this.seamE(x, y, z) * (this.seamE(x, y, z - 1) + this.seamE(x, y, z + 1));
      n += this.seamN(x, y, z) * (this.seamN(x, y, z - 1) + this.seamN(x, y, z + 1));
    }
    return n;
  }

  // ---- Status (section 4): grounded, weak join, pieces.

  /** Grounded: on layer 0, or on a cell of a grounded brick in the layer below. */
  private groundedNow(id: number, g: Uint8Array): number {
    const z = this.bz[id];
    if (z === 0) return 1;
    for (let y = this.by[id]; y < this.by[id] + this.bd[id]; y += 1) {
      for (let x = this.bx[id]; x < this.bx[id] + this.bw[id]; x += 1) {
        const k = this.at(x, y, z - 1);
        if (k !== 0 && g[k - 1] === 1) return 1;
      }
    }
    return 0;
  }

  /** A weak join: grounded, above layer 0, of area weakMinArea or more, on exactly one cell of grounded bricks. */
  private weakNow(id: number, g: Uint8Array): number {
    const z = this.bz[id];
    if (g[id] === 0 || z === 0 || this.bw[id] * this.bd[id] < this.limits.weakMinArea) return 0;
    let held = 0;
    for (let y = this.by[id]; y < this.by[id] + this.bd[id]; y += 1) {
      for (let x = this.bx[id]; x < this.bx[id] + this.bw[id]; x += 1) {
        const k = this.at(x, y, z - 1);
        if (k !== 0 && g[k - 1] === 1) held += 1;
      }
    }
    return held === 1 ? 1 : 0;
  }

  private find(a: number): number {
    const p = this.parent;
    let x = a;
    while (p[x] !== x) {
      p[x] = p[p[x]];
      x = p[x];
    }
    return x;
  }

  /** A piece label's root. */
  private root(label: number): number {
    const p = this.lParent;
    let x = label;
    while (p[x] !== x) {
      p[x] = p[p[x]];
      x = p[x];
    }
    return x;
  }

  /** A new piece label with its counts. */
  private newLabel(size: number, ground: number, loose: number): number {
    const l = this.lParent.length;
    this.lParent.push(l);
    this.lSize.push(size);
    this.lGround.push(ground);
    this.lLoose.push(loose);
    return l;
  }

  /**
   * Counts the whole model (as `checkModel` does): each brick's status and
   * piece, and the pieces' labels with their counts. Linear in the cells;
   * run once, for the layout given.
   */
  private countAll(): Counts {
    const { W, D, H } = this;
    const firsts: number[] = [];
    for (let z = 0; z < H; z += 1) {
      for (let y = 0; y < D; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const k = this.owner[x + W * (y + D * z)];
          if (k !== 0 && this.bx[k - 1] === x && this.by[k - 1] === y) firsts.push(k - 1);
        }
      }
    }
    const g = this.grounded;
    // In layer order, so every brick's bricks below are decided first.
    for (const id of firsts) {
      this.parent[id] = id;
      g[id] = this.groundedNow(id, g);
    }
    for (const id of firsts) {
      this.weak[id] = this.weakNow(id, g);
      const z = this.bz[id];
      if (z === 0) continue;
      for (let y = this.by[id]; y < this.by[id] + this.bd[id]; y += 1) {
        for (let x = this.bx[id]; x < this.bx[id] + this.bw[id]; x += 1) {
          const k = this.at(x, y, z - 1);
          if (k === 0) continue;
          const a = this.find(id);
          const b = this.find(k - 1);
          if (a !== b) this.parent[b] = a;
        }
      }
    }
    // Pieces are labelled in the order of their first brick.
    for (const id of firsts) if (this.find(id) === id) this.piece[id] = this.newLabel(0, 0, 0);
    let floating = 0;
    let hung = 0;
    let weak = 0;
    for (const id of firsts) {
      const l = this.piece[this.find(id)];
      this.piece[id] = l;
      this.lSize[l] += 1;
      if (this.bz[id] === 0) this.lGround[l] += 1;
      if (g[id] === 0) this.lLoose[l] += 1;
      weak += this.weak[id];
    }
    for (let l = 0; l < this.lParent.length; l += 1) {
      if (this.lGround[l] === 0) floating += this.lSize[l];
      else hung += this.lLoose[l];
    }
    return { floating, hung, pieces: this.lParent.length, weak };
  }

  // ---- A move.

  /**
   * Replaces the bricks `remove` (one layer z, one colour c) by the bricks
   * `add`, which cover the same cells, when the gate lets it: a move that
   * makes any of the first four parts of the score worse is refused; one that
   * makes one of them better is taken; one that keeps them is taken when the
   * last part grows by at most the threshold (AC-47). `quick` says that no
   * part of the first four can get better (a split, or a model with all four
   * at 0), so a move over the threshold is refused without counting them.
   */
  private attempt(remove: readonly number[], add: readonly Rect[], z: number, c: number, gate: Gate, quick: boolean): MoveResult {
    const { H } = this;
    // The cells S.
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of remove) {
      for (let y = this.by[r]; y < this.by[r] + this.bd[r]; y += 1) {
        for (let x = this.bx[r]; x < this.bx[r] + this.bw[r]; x += 1) {
          xs.push(x);
          ys.push(y);
        }
      }
    }
    const before = this.stackedAround(xs, ys, z);
    const ids: number[] = [];
    for (const a of add) {
      const id = this.alloc();
      this.setBrick(id, a.x, a.y, z, a.w, a.d, c);
      this.paint(id);
      ids.push(id);
    }
    const dAligned = this.stackedAround(xs, ys, z) - before;
    const dLast = this.limits.wCount * (ids.length - remove.length) + this.limits.wSeam * dAligned;
    // Changes made to the status arrays, to undo on a refusal.
    const logId: number[] = [];
    const logG: number[] = [];
    const logW: number[] = [];
    const undo = (): MoveResult => {
      for (let i = logId.length - 1; i >= 0; i -= 1) {
        this.grounded[logId[i]] = logG[i];
        this.weak[logId[i]] = logW[i];
      }
      for (const r of remove) this.paint(r);
      for (let i = ids.length - 1; i >= 0; i -= 1) this.release(ids[i]);
      return 'rejected';
    };
    if (quick && dLast > gate.threshold) return undo();

    // The bricks below and above S: the same before and after.
    this.epoch += 1;
    const ep = this.epoch;
    const belowIds: number[] = [];
    const aboveIds: number[] = [];
    for (let i = 0; i < xs.length; i += 1) {
      if (z > 0) {
        const k = this.at(xs[i], ys[i], z - 1);
        if (k !== 0 && this.seen[k - 1] !== ep) {
          this.seen[k - 1] = ep;
          belowIds.push(k - 1);
        }
      }
      if (z + 1 < H) {
        const k = this.at(xs[i], ys[i], z + 1);
        if (k !== 0 && this.seen[k - 1] !== ep) {
          this.seen[k - 1] = ep;
          aboveIds.push(k - 1);
        }
      }
    }

    // Ground: the new bricks from the layer below (unchanged), then from S upward, layer by layer, with each one's weak join.
    // `loose` counts the change in bricks that are not grounded, over the pieces the move touches.
    const cur = this.counts;
    let weak = cur.weak;
    let loose = 0;
    for (const r of remove) {
      weak -= this.weak[r];
      loose -= 1 - this.grounded[r];
    }
    for (const id of ids) this.grounded[id] = this.groundedNow(id, this.grounded);
    for (const id of ids) {
      this.weak[id] = this.weakNow(id, this.grounded);
      weak += this.weak[id];
      loose += 1 - this.grounded[id];
    }
    this.epoch += 1;
    const ep2 = this.epoch;
    const queue = aboveIds.slice();
    for (const id of queue) this.seen[id] = ep2;
    for (let h = 0; h < queue.length; h += 1) {
      const v = queue[h];
      const g = this.groundedNow(v, this.grounded);
      const wOld = this.weak[v];
      const gOld = this.grounded[v];
      if (g !== gOld) {
        this.grounded[v] = g;
        loose += gOld - g;
        const zz = this.bz[v] + 1;
        if (zz < H) {
          for (let y = this.by[v]; y < this.by[v] + this.bd[v]; y += 1) {
            for (let x = this.bx[v]; x < this.bx[v] + this.bw[v]; x += 1) {
              const k = this.at(x, y, zz);
              if (k !== 0 && this.seen[k - 1] !== ep2) {
                this.seen[k - 1] = ep2;
                queue.push(k - 1);
              }
            }
          }
        }
      }
      const w = this.weakNow(v, this.grounded);
      if (w !== wOld) {
        this.weak[v] = w;
        weak += w - wOld;
      }
      if (g !== gOld || w !== wOld) {
        logId.push(v);
        logG.push(gOld);
        logW.push(wOld);
      }
    }

    // Pieces. The old pieces the move touches (Q); every brick of B is in one of them.
    const roots: number[] = [];
    for (const r of remove) {
      const q = this.root(this.piece[r]);
      if (!roots.includes(q)) roots.push(q);
    }
    let floating = cur.floating;
    let hung = cur.hung;
    // Q's bricks after the move: their number, how many are on layer 0, and how many are not grounded.
    let size = ids.length - remove.length;
    let ground = z === 0 ? ids.length - remove.length : 0;
    let oldLoose = 0;
    for (const q of roots) {
      if (this.lGround[q] > 0) hung -= this.lLoose[q];
      else floating -= this.lSize[q];
      size += this.lSize[q];
      ground += this.lGround[q];
      oldLoose += this.lLoose[q];
    }
    const nl = oldLoose + loose;
    // The new pieces in place of Q: one, when the new bricks with B are joined among themselves; else walked (`componentsOf`).
    let split: Split | null = null;
    let pieces: number;
    if (belowIds.length + aboveIds.length > 0 && this.joined(ids, belowIds, aboveIds, xs, ys, z)) {
      // The pieces of Q stay joined through B, so they become one.
      if (ground > 0) hung += nl;
      else floating += size;
      pieces = cur.pieces - roots.length + 1;
    } else {
      split = this.componentsOf([...ids, ...belowIds, ...aboveIds]);
      // The pieces split off, walked to their end; the rest of Q is the one piece left, by subtraction.
      let restSize = size;
      let restGround = ground;
      let restLoose = nl;
      for (const f of split.done) {
        if (split.ground[f] > 0) hung += split.loose[f];
        else floating += split.size[f];
        restSize -= split.size[f];
        restGround -= split.ground[f];
        restLoose -= split.loose[f];
      }
      if (restGround > 0) hung += restLoose;
      else floating += restSize;
      split.rest = [restSize, restGround, restLoose];
      pieces = cur.pieces - roots.length + split.done.length + 1;
    }
    const next: Counts = { floating, hung, pieces, weak };

    const s = this.score();
    const nextScore: Score = [next.floating, next.hung, next.pieces > 0 ? next.pieces - 1 : 0, next.weak, s[4] + dLast];
    const worse = nextScore[0] > s[0] || nextScore[1] > s[1] || nextScore[2] > s[2] || nextScore[3] > s[3];
    const better = !worse && (nextScore[0] < s[0] || nextScore[1] < s[1] || nextScore[2] < s[2] || nextScore[3] < s[3]);
    if (!gate.any && (worse || (!better && dLast > gate.threshold))) return undo();

    gate.beforeAccept?.(nextScore);
    for (const r of remove) {
      this.delist(r);
      this.release(r);
    }
    for (const id of ids) this.enlist(id);
    // Q's labels become one, for the piece left; the pieces split off get new labels.
    const top = roots[0];
    for (const q of roots) this.lParent[q] = top;
    if (split === null) {
      this.lSize[top] = size;
      this.lGround[top] = ground;
      this.lLoose[top] = nl;
      for (const id of ids) this.piece[id] = top;
    } else {
      this.relabels += 1;
      [this.lSize[top], this.lGround[top], this.lLoose[top]] = split.rest;
      const label = new Map<number, number>();
      for (const f of split.done) label.set(f, this.newLabel(split.size[f], split.ground[f], split.loose[f]));
      for (let s = 0; s < split.queue.length; s += 1) {
        const l = label.get(split.find(s));
        if (l !== undefined) for (const id of split.queue[s]) this.piece[id] = l;
      }
      // The new bricks of the piece left (each new brick is its search's first brick, in order).
      for (let i = 0; i < ids.length; i += 1) if (!label.has(split.find(i))) this.piece[ids[i]] = top;
    }
    this.counts = next;
    this.aligned += dAligned;
    return 'accepted';
  }

  /**
   * The pieces after a move whose new bricks, with B, are not joined among
   * themselves, as the layout now stands (the new bricks in, the old ones
   * out). Every brick left of Q is reached from the new bricks or B, so a
   * walk from each of them (`seeds`) finds them all. The walks take one
   * brick each in turn, and two walks that meet become one; a walk with no
   * brick left to take has found a whole piece, split off from the rest.
   * When one walk is left, it is the rest of Q, whose counts the caller gets
   * by subtraction. So the work is about the size of the pieces split off
   * (or of the smaller sides, until the walks meet), not of Q: a move in a
   * large piece that leaves it whole does not walk it (R4.1-1).
   */
  private componentsOf(seeds: readonly number[]): Split {
    this.epoch += 1;
    const ep = this.epoch;
    const { W, D, H } = this;
    const n = seeds.length;
    const sp = new Int32Array(n);
    const queue: number[][] = [];
    const head: number[] = [];
    const size: number[] = [];
    const ground: number[] = [];
    const loose: number[] = [];
    for (let i = 0; i < n; i += 1) {
      const s = seeds[i];
      sp[i] = i;
      this.seen[s] = ep;
      this.slot[s] = i;
      queue.push([s]);
      head.push(0);
      size.push(1);
      ground.push(this.bz[s] === 0 ? 1 : 0);
      loose.push(1 - this.grounded[s]);
    }
    const find = (a: number): number => {
      let x = a;
      while (sp[x] !== x) {
        sp[x] = sp[sp[x]];
        x = sp[x];
      }
      return x;
    };
    const done: number[] = [];
    const ended = new Uint8Array(n);
    let active: number[] = [];
    for (let i = 0; i < n; i += 1) active.push(i);
    // The walks not merged away and not ended; the last one is never ended (it is the rest).
    let live = n;
    while (live > 1) {
      for (let a = 0; a < active.length && live > 1; a += 1) {
        const i = active[a];
        if (sp[i] !== i || ended[i] === 1) continue;
        const q = queue[i];
        if (head[i] === q.length) {
          ended[i] = 1;
          done.push(i);
          live -= 1;
          continue;
        }
        const v = q[head[i]];
        head[i] += 1;
        for (let zz = this.bz[v] - 1; zz <= this.bz[v] + 1; zz += 2) {
          if (zz < 0 || zz >= H) continue;
          for (let y = this.by[v]; y < this.by[v] + this.bd[v]; y += 1) {
            for (let x = this.bx[v]; x < this.bx[v] + this.bw[v]; x += 1) {
              const k = this.owner[x + W * (y + D * zz)];
              if (k === 0) continue;
              const u = k - 1;
              if (this.seen[u] !== ep) {
                this.seen[u] = ep;
                this.slot[u] = i;
                q.push(u);
                size[i] += 1;
                if (this.bz[u] === 0) ground[i] += 1;
                loose[i] += 1 - this.grounded[u];
                continue;
              }
              // Met another walk: it has not ended (it would have taken v), so the two go on as one.
              const j = find(this.slot[u]);
              if (j === i) continue;
              sp[j] = i;
              size[i] += size[j];
              ground[i] += ground[j];
              loose[i] += loose[j];
              for (let h = head[j]; h < queue[j].length; h += 1) q.push(queue[j][h]);
              head[j] = queue[j].length;
              live -= 1;
            }
          }
        }
      }
      active = active.filter((i) => sp[i] === i && ended[i] === 0);
    }
    return { queue, size, ground, loose, find, done, rest: [0, 0, 0] };
  }

  /**
   * True when the new bricks, with the bricks above and below S, are joined
   * among themselves (each brick of B touches S, so it is enough that every
   * new brick is reached).
   */
  private joined(ids: readonly number[], belowIds: readonly number[], aboveIds: readonly number[], xs: readonly number[], ys: readonly number[], z: number): boolean {
    if (ids.length === 1) return true;
    const n = ids.length + belowIds.length + aboveIds.length;
    const parent = new Int32Array(n);
    for (let i = 0; i < n; i += 1) parent[i] = i;
    const find = (a: number): number => {
      let x = a;
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const join = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };
    ids.forEach((id, i) => (this.slot[id] = i));
    belowIds.forEach((id, i) => (this.slot[id] = ids.length + i));
    aboveIds.forEach((id, i) => (this.slot[id] = ids.length + belowIds.length + i));
    for (let i = 0; i < xs.length; i += 1) {
      const me = this.slot[this.at(xs[i], ys[i], z) - 1];
      if (z > 0) {
        const k = this.at(xs[i], ys[i], z - 1);
        if (k !== 0) join(me, this.slot[k - 1]);
      }
      if (z + 1 < this.H) {
        const k = this.at(xs[i], ys[i], z + 1);
        if (k !== 0) join(me, this.slot[k - 1]);
      }
    }
    const root = find(0);
    for (let i = 1; i < ids.length; i += 1) if (find(i) !== root) return false;
    return true;
  }

  /** The first four parts of the score are all 0: no move can make one of them better. */
  private perfect(): boolean {
    const c = this.counts;
    return c.floating === 0 && c.hung === 0 && c.pieces <= 1 && c.weak === 0;
  }

  // ---- The three moves (AC-46). Each picks its brick with the generator.

  /** A random live brick's id. */
  private pick(rand: Random): number {
    return this.list[rand.below(this.count)];
  }

  /** Merge: the brick and its neighbour across one side (east, west, north or south), when they make one kind. */
  merge(rand: Random, gate: Gate): MoveResult {
    const a = this.pick(rand);
    const dir = rand.below(4);
    const { W, D } = this;
    const x = this.bx[a];
    const y = this.by[a];
    const z = this.bz[a];
    const w = this.bw[a];
    const d = this.bd[a];
    const c = this.bc[a];
    let nx: number;
    let ny: number;
    if (dir === 0) [nx, ny] = [x + w, y];
    else if (dir === 1) [nx, ny] = [x - 1, y];
    else if (dir === 2) [nx, ny] = [x, y + d];
    else [nx, ny] = [x, y - 1];
    if (nx < 0 || ny < 0 || nx >= W || ny >= D) return 'none';
    const k = this.at(nx, ny, z);
    if (k === 0) return 'none';
    const b = k - 1;
    if (this.bc[b] !== c) return 'none';
    let rect: Rect | null = null;
    if (dir === 0 && this.by[b] === y && this.bd[b] === d && this.bx[b] === x + w) rect = { x, y, w: w + this.bw[b], d };
    else if (dir === 1 && this.by[b] === y && this.bd[b] === d && this.bx[b] + this.bw[b] === x) rect = { x: this.bx[b], y, w: w + this.bw[b], d };
    else if (dir === 2 && this.bx[b] === x && this.bw[b] === w && this.by[b] === y + d) rect = { x, y, w, d: d + this.bd[b] };
    else if (dir === 3 && this.bx[b] === x && this.bw[b] === w && this.by[b] + this.bd[b] === y) rect = { x, y: this.by[b], w, d: d + this.bd[b] };
    if (!rect || !kindOf(rect.w, rect.d)) return 'none';
    return this.attempt([a, b], [rect], z, c, gate, this.perfect());
  }

  /** Split: the brick cut along one of the lines between its cells that leaves two kinds. */
  split(rand: Random, gate: Gate): MoveResult {
    const a = this.pick(rand);
    const x = this.bx[a];
    const y = this.by[a];
    const w = this.bw[a];
    const d = this.bd[a];
    const cuts: [Rect, Rect][] = [];
    for (let k = 1; k < w; k += 1) if (kindOf(k, d) && kindOf(w - k, d)) cuts.push([{ x, y, w: k, d }, { x: x + k, y, w: w - k, d }]);
    for (let k = 1; k < d; k += 1) if (kindOf(w, k) && kindOf(w, d - k)) cuts.push([{ x, y, w, d: k }, { x, y: y + k, w, d: d - k }]);
    if (cuts.length === 0) return 'none';
    const cut = cuts[rand.below(cuts.length)];
    // A split never makes the first four parts better, so over the threshold it is refused at once.
    return this.attempt([a], cut, this.bz[a], this.bc[a], gate, true);
  }

  /**
   * Retile window: 1 to 3 bricks that touch, in one layer and of one colour,
   * taken away and tiled again in the greedy visit order (section 4): at each
   * cell, the largest fitting area three times in four, otherwise a fitting
   * footprint chosen by the generator.
   */
  retile(rand: Random, gate: Gate): MoveResult {
    const { W, D } = this;
    const a = this.pick(rand);
    const z = this.bz[a];
    const c = this.bc[a];
    const want = 1 + rand.below(3);
    const group = [a];
    while (group.length < want) {
      // The bricks of the same colour that touch the group along an edge, in the order the group's edges are walked.
      this.epoch += 1;
      const ep = this.epoch;
      for (const id of group) this.seen[id] = ep;
      const touching: number[] = [];
      for (const id of group) {
        const x0 = this.bx[id];
        const y0 = this.by[id];
        const x1 = x0 + this.bw[id];
        const y1 = y0 + this.bd[id];
        const look = (x: number, y: number) => {
          if (x < 0 || y < 0 || x >= W || y >= D) return;
          const k = this.at(x, y, z);
          if (k === 0 || this.seen[k - 1] === ep || this.bc[k - 1] !== c) return;
          this.seen[k - 1] = ep;
          touching.push(k - 1);
        };
        for (let x = x0; x < x1; x += 1) {
          look(x, y0 - 1);
          look(x, y1);
        }
        for (let y = y0; y < y1; y += 1) {
          look(x0 - 1, y);
          look(x1, y);
        }
      }
      if (touching.length === 0) break;
      group.push(touching[rand.below(touching.length)]);
    }
    // The group's cells in the greedy visit order: y then x ascending on even layers, the reverse on odd ones.
    const even = z % 2 === 0;
    const cellsInWindow: number[] = [];
    for (const id of group) for (let y = this.by[id]; y < this.by[id] + this.bd[id]; y += 1) for (let x = this.bx[id]; x < this.bx[id] + this.bw[id]; x += 1) cellsInWindow.push(x + W * y);
    cellsInWindow.sort((p, q) => (even ? p - q : q - p));
    const mark = new Map<number, number>(); // cell -> 1 in the group, 2 covered
    for (const k of cellsInWindow) mark.set(k, 1);
    const rects: Rect[] = [];
    for (const k of cellsInWindow) {
      if (mark.get(k) !== 1) continue;
      const x = k % W;
      const y = (k - x) / W;
      const fits: (readonly [number, number])[] = [];
      for (const fp of FOOTPRINTS) {
        const [fw, fd] = fp;
        const x0 = even ? x : x - fw + 1;
        const y0 = even ? y : y - fd + 1;
        let ok = x0 >= 0 && y0 >= 0 && x0 + fw <= W && y0 + fd <= D;
        for (let yy = y0; yy < y0 + fd && ok; yy += 1) for (let xx = x0; xx < x0 + fw && ok; xx += 1) if (mark.get(xx + W * yy) !== 1) ok = false;
        if (ok) fits.push(fp);
      }
      let chosen = fits[0];
      if (rand.below(4) !== 0) {
        // The largest area, then the layer's preferred orientation, then the longer side (the greedy tiler's key).
        let bestKey = -1;
        for (const [fw, fd] of fits) {
          const preferred = even ? fw > fd : fd > fw;
          const key = fw * fd * 1000 + (preferred ? 100 : 0) + (fw > fd ? fw : fd);
          if (key > bestKey) {
            bestKey = key;
            chosen = [fw, fd];
          }
        }
      } else chosen = fits[rand.below(fits.length)];
      const [fw, fd] = chosen;
      const x0 = even ? x : x - fw + 1;
      const y0 = even ? y : y - fd + 1;
      for (let yy = y0; yy < y0 + fd; yy += 1) for (let xx = x0; xx < x0 + fw; xx += 1) mark.set(xx + W * yy, 2);
      rects.push({ x: x0, y: y0, w: fw, d: fd });
    }
    // The same bricks again is no move.
    if (rects.length === group.length && rects.every((r) => group.some((id) => this.bx[id] === r.x && this.by[id] === r.y && this.bw[id] === r.w && this.bd[id] === r.d))) return 'none';
    return this.attempt(group, rects, z, c, gate, this.perfect());
  }

  /** One move of a kind chosen by the generator: merge, split or retile window, one in three each. */
  move(rand: Random, gate: Gate): { kind: MoveKind; result: MoveResult } {
    const t = rand.below(3);
    if (t === 0) return { kind: 'merge', result: this.merge(rand, gate) };
    if (t === 1) return { kind: 'split', result: this.split(rand, gate) };
    return { kind: 'retile', result: this.retile(rand, gate) };
  }
}

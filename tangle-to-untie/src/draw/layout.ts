/**
 * The drawing's layout: a port of spec/research/draw.py `layout` (SPEC.md section 5.4, steps 1 to 5), which
 * test/fixtures/draw.json pins point for point. Tamassia's orthogonal layout: the fewest bends by a minimum-cost
 * flow between the regions, every region cut into rectangles, and coordinates by longest path. Every strand runs
 * along grid lines, so two points of the drawing that do not meet are at least one grid unit apart.
 *
 * Maps keep insertion order as Python's dicts do; the order decides which cut step 4 makes first, so it is kept.
 */
import { faces, type Diagram } from '../engine/engine';

/** Headings: 0 east, 1 north, 2 west, 3 south. Points are [x, y] with y up. */
export type Point = [number, number];

export interface Layout {
  /** points[v]: crossings 0 .. n-1, then the bends. */
  points: Point[];
  /** For every dart d < theta[d]: the points from d's crossing to theta[d]'s. */
  chains: Map<number, number[]>;
  /** For every inner region (index in faces(theta)): the largest rectangle of step 4, [lowX, lowY, highX, highY]. */
  rects: Map<number, [number, number, number, number]>;
}

const mod4 = (x: number) => ((x % 4) + 4) % 4;

export function minCostFlow(size: number, arcs: readonly [number, number][], supply: readonly number[]): number[] {
  const flow = new Array<number>(arcs.length).fill(0);
  const excess = supply.slice();
  for (;;) {
    const source = excess.findIndex((e) => e > 0);
    if (source < 0) return flow;
    const dist = new Array<number>(size).fill(1e9);
    const parent: ([number, number, number] | null)[] = new Array(size).fill(null);
    dist[source] = 0;
    let changed = true;
    while (changed) {
      // shortest paths in the residual graph (Bellman-Ford), cost 1 forward and -1 back along a used arc
      changed = false;
      for (let i = 0; i < arcs.length; i++) {
        const [u, v] = arcs[i];
        if (dist[u] + 1 < dist[v]) {
          dist[v] = dist[u] + 1;
          parent[v] = [i, 1, u];
          changed = true;
        }
        if (flow[i] > 0 && dist[v] - 1 < dist[u]) {
          dist[u] = dist[v] - 1;
          parent[u] = [i, -1, v];
          changed = true;
        }
      }
    }
    let sink = -1;
    for (let u = 0; u < size; u++) {
      if (excess[u] < 0 && (sink < 0 || dist[u] < dist[sink])) sink = u;
    }
    let x = sink;
    while (x !== source) {
      const [i, way, from] = parent[x] as [number, number, number];
      flow[i] += way;
      x = from;
    }
    excess[source] -= 1;
    excess[sink] += 1;
  }
}

type Adj = Map<number, Map<number, number>>;
/** [from, to, heading, turn at `to`]: turn 1 left, 0 straight, -1 right, -2 back. */
type Step = [number, number, number, number];

function onward(adj: Adj, v: number, heading: number): [number, number] {
  const out = adj.get(v) as Map<number, number>;
  for (const turn of [1, 0, -1, -2]) {
    const h = mod4(heading + turn);
    if (out.has(h)) return [h, turn];
  }
  /* c8 ignore next */
  throw new Error('a point with no way on');
}

function walkRegion(adj: Adj, v0: number, heading0: number, seen: Set<number>): Step[] {
  const region: Step[] = [];
  let v = v0;
  let heading = heading0;
  while (!seen.has(v * 4 + heading)) {
    seen.add(v * 4 + heading);
    const w = (adj.get(v) as Map<number, number>).get(heading) as number;
    const [after, turn] = onward(adj, w, heading);
    region.push([v, w, heading, turn]);
    v = w;
    heading = after;
  }
  return region;
}

function join(adj: Adj, a: number, b: number, heading: number): void {
  (adj.get(a) as Map<number, number>).set(heading, b);
  (adj.get(b) as Map<number, number>).set(mod4(heading + 2), a);
}

const pair = (a: number, b: number) => a * 65536 + b;

export function layout(diagram: Diagram): Layout {
  const theta = diagram.theta;
  const outer = diagram.outer as number;
  const n = theta.length / 4;
  const regions = faces(theta);
  const regionOf = new Array<number>(4 * n);
  regions.forEach((f, i) => f.forEach((d) => (regionOf[d] = i)));
  const outerRegion = regionOf[outer];

  // 1. bends: a region with k crossings needs 4 - k more left turns than right ones (-4 - k for the outer region);
  //    a flow of one unit between two regions is one bend
  const arcs: [number, number][] = [];
  for (let d = 0; d < 4 * n; d++) arcs.push([regionOf[d], regionOf[theta[d]]]);
  const supply = regions.map((f, i) => f.length - (i === outerRegion ? -4 : 4));
  const flow = minCostFlow(regions.length, arcs, supply);
  const left = new Array<number>(4 * n);
  for (let d = 0; d < 4 * n; d++) left[d] = flow[theta[d]] - flow[d];
  let count = n;
  const chains = new Map<number, number[]>();
  for (let d = 0; d < 4 * n; d++) {
    if (d < theta[d]) {
      const bends: number[] = [];
      for (let i = 0; i < Math.abs(left[d]); i++) bends.push(count + i);
      count += bends.length;
      chains.set(d, [Math.floor(d / 4), ...bends, Math.floor(theta[d] / 4)]);
    }
  }

  // 2. headings: slot s of crossing c leaves with heading base[c] + s
  const adj: Adj = new Map();
  for (let v = 0; v < count; v++) adj.set(v, new Map());
  const base = new Map<number, number>([[0, 0]]);
  const todo = [0];
  while (todo.length) {
    const c = todo.pop() as number;
    for (let s = 0; s < 4; s++) {
      const d = 4 * c + s;
      const e = theta[d];
      const path = chains.has(d) ? (chains.get(d) as number[]) : [...(chains.get(e) as number[])].reverse();
      let heading = mod4((base.get(c) as number) + s);
      for (let i = 0; i < path.length - 1; i++) {
        join(adj, path[i], path[i + 1], heading);
        if (i < path.length - 2) heading = mod4(heading + (left[d] > 0 ? 1 : -1));
      }
      const found = mod4(heading + 2 - (e % 4));
      const ce = Math.floor(e / 4);
      if (!base.has(ce)) {
        base.set(ce, found);
        todo.push(ce);
      }
      /* c8 ignore next */
      if (base.get(ce) !== found) throw new Error('the headings do not agree');
    }
  }
  // (a, b) -> the dart whose strand this piece is, walking from a to b
  const owner = new Map<number, number>();
  for (const [d, chain] of chains) {
    for (let i = 0; i + 1 < chain.length; i++) {
      owner.set(pair(chain[i], chain[i + 1]), d);
      owner.set(pair(chain[i + 1], chain[i]), theta[d]);
    }
  }

  // 3. a frame round the drawing, tied to one corner of the outer region
  const oc = Math.floor(outer / 4);
  const around = walkRegion(adj, oc, mod4((base.get(oc) as number) + (outer % 4)), new Set());
  const right = around.find((s) => s[3] === -1) as Step;
  const [corner, heading] = [right[1], right[2]];
  const frame = [count, count + 1, count + 2, count + 3];
  const tie = count + 4;
  let fresh = count + 5;
  for (const v of [...frame, tie]) adj.set(v, new Map());
  for (let i = 0; i < 4; i++) join(adj, frame[i], frame[(i + 1) % 4], i);
  const side = mod4(heading + 1);
  const start = frame[side];
  const end = (adj.get(start) as Map<number, number>).get(side) as number;
  join(adj, start, tie, side);
  join(adj, tie, end, side);
  join(adj, corner, tie, heading);

  // 4. cut every region into rectangles: from a right turn, go straight on to the first side reached after one net
  //    left turn
  for (;;) {
    let cut: [number, number, Step] | null = null;
    const seen = new Set<number>();
    search: for (const [v, out] of adj) {
      for (const h of out.keys()) {
        if (seen.has(v * 4 + h)) continue;
        const region = walkRegion(adj, v, h, seen);
        if (region.reduce((t, s) => t + s[3], 0) !== 4) continue; // the outside of the frame
        for (let i = 0; i < region.length; i++) {
          const [, w, into, turn] = region[i];
          if (turn !== -1) continue;
          let total = 0;
          for (let k = 0; k < region.length; k++) {
            total += region[(i + k) % region.length][3];
            if (total === 1) {
              cut = [w, into, region[(i + k + 1) % region.length]];
              break;
            }
          }
          break;
        }
        if (cut) break search;
      }
    }
    if (!cut) break;
    const [w, into, [a, b, h]] = cut;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      const o = owner.get(pair(x, y));
      if (o !== undefined) {
        owner.set(pair(x, fresh), o);
        owner.set(pair(fresh, y), o);
      }
    }
    adj.set(fresh, new Map());
    join(adj, a, fresh, h);
    join(adj, fresh, b, h);
    join(adj, w, fresh, into);
    fresh += 1;
  }

  // 5. coordinates: every segment is at least one unit long
  const coordinate = (along: [number, number], across: number): Map<number, number> => {
    const group = new Map<number, number>();
    for (const v of adj.keys()) {
      if (group.has(v)) continue;
      group.set(v, v);
      const stack = [v];
      while (stack.length) {
        const x = stack.pop() as number;
        for (const h of along) {
          const u = (adj.get(x) as Map<number, number>).get(h);
          if (u !== undefined && !group.has(u)) {
            group.set(u, v);
            stack.push(u);
          }
        }
      }
    }
    const after = new Map<number, number[]>();
    const waiting = new Map<number, number>();
    for (const g of group.values()) {
      after.set(g, []);
      waiting.set(g, 0);
    }
    for (const [v, out] of adj) {
      const u = out.get(across);
      if (u !== undefined) {
        (after.get(group.get(v) as number) as number[]).push(group.get(u) as number);
        waiting.set(group.get(u) as number, (waiting.get(group.get(u) as number) as number) + 1);
      }
    }
    const value = new Map<number, number>();
    for (const g of after.keys()) value.set(g, 0);
    const ready = [...after.keys()].filter((g) => !waiting.get(g));
    while (ready.length) {
      const g = ready.pop() as number;
      for (const h of after.get(g) as number[]) {
        value.set(h, Math.max(value.get(h) as number, (value.get(g) as number) + 1));
        waiting.set(h, (waiting.get(h) as number) - 1);
        if (!waiting.get(h)) ready.push(h);
      }
    }
    /* c8 ignore next */
    if ([...waiting.values()].some((w) => w)) throw new Error('the coordinates have a cycle');
    const out = new Map<number, number>();
    for (const v of adj.keys()) out.set(v, value.get(group.get(v) as number) as number);
    return out;
  };
  const xs = coordinate([1, 3], 0);
  const ys = coordinate([0, 2], 1);
  const points: Point[] = [];
  for (let v = 0; v < count; v++) points.push([xs.get(v) as number, ys.get(v) as number]);

  // which region each rectangle is in: join rectangles across cuts, then ask a strand piece on the edge of any
  const cells: Step[][] = [];
  const cellOf = new Map<number, number>();
  const seen = new Set<number>();
  for (const [v, out] of adj) {
    for (const h of out.keys()) {
      if (seen.has(v * 4 + h)) continue;
      const cell = walkRegion(adj, v, h, seen);
      if (cell.reduce((t, s) => t + s[3], 0) === 4) {
        for (const [a, b] of cell) cellOf.set(pair(a, b), cells.length);
        cells.push(cell);
      }
    }
  }
  const parentOf = cells.map((_, i) => i);
  const find = (i: number) => {
    while (parentOf[i] !== i) i = parentOf[i];
    return i;
  };
  for (const [ab, i] of cellOf) {
    const a = Math.floor(ab / 65536);
    const b = ab % 65536;
    const other = cellOf.get(pair(b, a));
    if (!owner.has(ab) && other !== undefined) parentOf[find(i)] = find(other);
  }
  const regionOfGroup = new Map<number, number>();
  for (const [ab, i] of cellOf) {
    const o = owner.get(ab);
    if (o !== undefined) regionOfGroup.set(find(i), regionOf[o]);
  }
  const best = new Map<number, [number, number, number, number, number]>();
  cells.forEach((cell, i) => {
    const region = regionOfGroup.get(find(i));
    if (region === undefined || region === outerRegion) return;
    const cx = cell.map((s) => xs.get(s[0]) as number);
    const cy = cell.map((s) => ys.get(s[0]) as number);
    const [lx, hx, ly, hy] = [Math.min(...cx), Math.max(...cx), Math.min(...cy), Math.max(...cy)];
    const area = (hx - lx) * (hy - ly);
    const now = best.get(region);
    if (!now || area > now[0]) best.set(region, [area, lx, ly, hx, hy]);
  });
  const rects = new Map<number, [number, number, number, number]>();
  for (const [r, [, lx, ly, hx, hy]] of best) rects.set(r, [lx, ly, hx, hy]);
  return { points, chains, rects };
}

/** The chain from dart d's crossing to theta[d]'s. */
export function chainOf(theta: readonly number[], chains: Map<number, number[]>, d: number): number[] {
  const c = chains.get(d);
  return c ? c : [...(chains.get(theta[d]) as number[])].reverse();
}

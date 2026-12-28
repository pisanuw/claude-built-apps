/**
 * M1-D2 (acceptance/m1.md, Re-check): taps are measured against the curve as drawn, at every step of the 18-move way,
 * on the 343 px board (375 wide) and the 480 px board (1280 wide). The oracle reads the drawing itself: the `d` of
 * path.strand and of each tint (lines, and quadratic bends sampled finely), not tapAt's own pieces.
 *  - within 12 px of the drawn curve, a tap never takes nothing; within min(a quarter unit, 12 px), it takes the nearest strand;
 *  - inside a lit tint, more than min(a quarter unit, 12 px) from the curve, it takes that region's move;
 *  - more than 12 px from the curve and inside no tint, it takes nothing;
 *  - and wherever the old rule (straight segments, corner polygons) gave an answer these rules allow, the new one gives it too.
 */
import { describe, expect, it } from 'vitest';
import { litMoves, size, WAY } from '../src/engine/engine';
import {
  inside,
  litRegions,
  nearest,
  onBoard,
  regionCorners,
  regionPathData,
  strandPathData,
  strands,
  tapper,
  type Board,
  type Drawn,
  type LitRegion,
  type Tap,
} from '../src/draw/board';
import type { Point } from '../src/draw/layout';
import { Game } from '../src/ui/game';

const MARGIN = 0.5; // px either side of a threshold where the oracle's sampling and the app's may differ

/** Points along an SVG path of M, L, Q, A and Z commands, as the app writes them; A (the circle) is not sampled. */
function samples(d: string, perQ = 200): Point[][] {
  const t = d.trim().split(/\s+/);
  const runs: Point[][] = [];
  let run: Point[] = [];
  let cur: Point = [0, 0];
  for (let i = 0; i < t.length; ) {
    const c = t[i++];
    if (c === 'M') {
      if (run.length) runs.push(run);
      cur = [+t[i++], +t[i++]];
      run = [cur];
    } else if (c === 'L') {
      const q: Point = [+t[i++], +t[i++]];
      const n = Math.max(1, Math.ceil(Math.hypot(q[0] - cur[0], q[1] - cur[1]) / 0.25));
      for (let k = 1; k <= n; k++) run.push([cur[0] + ((q[0] - cur[0]) * k) / n, cur[1] + ((q[1] - cur[1]) * k) / n]);
      cur = q;
    } else if (c === 'Q') {
      const ctl: Point = [+t[i++], +t[i++]];
      const q: Point = [+t[i++], +t[i++]];
      for (let k = 1; k <= perQ; k++) {
        const s = k / perQ;
        run.push([(1 - s) ** 2 * cur[0] + 2 * s * (1 - s) * ctl[0] + s * s * q[0], (1 - s) ** 2 * cur[1] + 2 * s * (1 - s) * ctl[1] + s * s * q[1]]);
      }
      cur = q;
    } else if (c === 'Z') {
      continue;
    } else throw new Error(`path command ${c}`);
  }
  if (run.length) runs.push(run);
  return runs;
}

/** The distance to the drawn strand, from dense samples in a grid of 14 px cells (it looks about 14 px around a point,
 * and answers Infinity beyond: enough for the thresholds, all at most 12.5 px). Under-crossing gaps (at most 7 px)
 * are bridged, as a tap there means the strand beside it. */
function drawnDistance(drawn: Drawn, b: Board): (p: Point) => number {
  const pts = strands(drawn, b).length ? curveOf(drawn, b) : [];
  const cell = 14;
  const grid = new Map<string, Point[]>();
  for (const p of pts) {
    const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(p);
  }
  return ([x, y]) => {
    let m = Infinity;
    const [cx, cy] = [Math.floor(x / cell), Math.floor(y / cell)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${cx + i},${cy + j}`) ?? []) m = Math.min(m, Math.hypot(q[0] - x, q[1] - y));
    return m;
  };
}

/** The drawn strand's samples, with each under-crossing gap closed by a straight bridge through the crossing. */
function curveOf(drawn: Drawn, b: Board): Point[] {
  const runs = samples(strandPathData(drawn, b));
  const out = runs.flat();
  for (let k = 0; k < runs.length; k++) {
    const end = runs[k][runs[k].length - 1];
    const next = runs[(k + 1) % runs.length][0];
    const n = Math.ceil(Math.hypot(next[0] - end[0], next[1] - end[1]) / 0.25);
    for (let i = 1; i < n; i++) out.push([end[0] + ((next[0] - end[0]) * i) / n, end[1] + ((next[1] - end[1]) * i) / n]);
  }
  return out;
}

/** The old rule (8eb60bf to 3b1b02c): straight segments, corner polygons, a quarter unit, 12 px. */
function oldTap(drawn: Drawn, b: Board, lit: readonly LitRegion[], p: Point): Tap {
  const near = nearest(strands(drawn, b), p);
  if (!near) return { kind: 'none' };
  if (near.distance > b.unit / 4) {
    for (const r of lit) if (inside(p, regionCorners(drawn, r.region).map((v) => b.at[v]))) return { kind: 'region', lit: r };
  }
  if (near.distance <= 12) return { kind: 'strand', dart: near.dart, segment: near.segment };
  return { kind: 'none' };
}

const positions = (() => {
  const g = new Game();
  const out = [g.current.drawn];
  for (const t of WAY.split('-')) {
    g.play(t);
    out.push(g.current.drawn);
  }
  return out.filter((d) => size(d.diagram) > 0); // steps 0 to 17
})();

describe.each([
  [343, 4],
  [480, 5],
])('the %i px board, a tap every %i px', (S, step) => {
  it.each(positions.map((d, k) => [k, size(d.diagram), d] as const))('step %i (%i crossings): the rules hold over the whole board', (_k, _n, drawn) => {
    const b = onBoard(drawn, S);
    const lit = litRegions(drawn, b, litMoves(drawn.diagram));
    const tap = tapper(drawn, b, lit);
    const dist = drawnDistance(drawn, b);
    const tints = lit.map((r) => samples(regionPathData(drawn, b, r.region), 50).flat());
    const band = Math.min(b.unit / 4, 12);
    const strandOf = (p: Point) => nearest(strands(drawn, b), p);
    const bad: string[] = [];
    let near = 0;
    let inTint = 0;
    let kept = 0;
    for (let x = 0.5; x < S; x += step) {
      for (let y = 0.5; y < S; y += step) {
        const p: Point = [x, y];
        const d = dist(p);
        const t = tap(p);
        const tint = tints.findIndex((poly) => inside(p, poly));
        const say = (why: string) => bad.push(`(${x},${y}) ${d.toFixed(1)} px: ${why}, got ${t.kind}`);
        if (d <= 12 - MARGIN) {
          near++;
          if (t.kind === 'none') say('within 12 px takes nothing');
          if (d <= band - MARGIN && t.kind !== 'strand') say('within the band is not a strand');
        }
        if (tint >= 0 && d > band + MARGIN) {
          inTint++;
          if (t.kind !== 'region' || t.lit.number !== lit[tint].number) say(`inside tint ${lit[tint].number} is not its move`);
        }
        if (tint < 0 && d > 12 + MARGIN && t.kind !== 'none') say('far from the curve and in no tint takes something');
        // nothing the old rule got right is given up
        const old = oldTap(drawn, b, lit, p);
        const oldRight =
          (old.kind === 'strand' && d <= 12 - MARGIN && d <= band - MARGIN && strandOf(p)?.dart === old.dart) ||
          (old.kind === 'region' && tint >= 0 && old.lit.number === lit[tint].number && d > band + MARGIN) ||
          (old.kind === 'none' && tint < 0 && d > 12 + MARGIN);
        if (oldRight) {
          kept++;
          const same = t.kind === old.kind && (t.kind !== 'region' || (old.kind === 'region' && t.lit.number === old.lit.number));
          if (!same) say(`the old rule's ${old.kind} is given up`);
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
    expect(near).toBeGreaterThan(500);
    if (lit.length) expect(inTint).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(1000);
  });
});

describe("Manager's cases at 3 and 1 crossings (steps 16 and 17), at 343 and 480 px", () => {
  const cases = [16, 17].flatMap((k) => [343, 480].map((S) => [k, S] as const));
  it.each(cases)('step %i on the %i px board', (k, S) => {
    const drawn = positions[k];
    const b = onBoard(drawn, S);
    const lit = litRegions(drawn, b, litMoves(drawn.diagram));
    const tap = tapper(drawn, b, lit);
    const dist = drawnDistance(drawn, b);
    const tints = lit.map((r) => samples(regionPathData(drawn, b, r.region), 50).flat());
    const lay = drawn.layout!;
    const n = size(drawn.diagram);
    let bends = 0;
    let outside = 0;
    for (const [dart, chain] of lay.chains) {
      for (let i = 1; i + 1 < chain.length; i++) {
        const [a, p, q] = [b.at[chain[i - 1]], b.at[chain[i]], b.at[chain[i + 1]]];
        expect(chain[i]).toBeGreaterThanOrEqual(n);
        const to = (u: Point, v: Point, l: number): Point => {
          const h = Math.hypot(v[0] - u[0], v[1] - u[1]);
          return [u[0] + ((v[0] - u[0]) / h) * l, u[1] + ((v[1] - u[1]) / h) * l];
        };
        const [s, e] = [to(p, a, 0.4 * b.unit), to(p, q, 0.4 * b.unit)];
        const mid: Point = [0.25 * s[0] + 0.5 * p[0] + 0.25 * e[0], 0.25 * s[1] + 0.5 * p[1] + 0.25 * e[1]];
        // on the drawn curve at the bend's middle, and 10 px inside it: the strand
        expect(dist(mid)).toBeLessThan(0.5);
        expect(tap(mid)).toMatchObject({ kind: 'strand', dart });
        const inward = to(mid, [2 * mid[0] - p[0], 2 * mid[1] - p[1]], 10);
        expect(tap(inward)).toMatchObject({ kind: 'strand', dart });
        bends++;
        // more than 13 px beyond the curve, towards the corner, where no tint is: nothing
        const out = to(mid, p, 14);
        if (dist(out) > 13 && !tints.some((poly) => inside(out, poly))) {
          expect(tap(out)).toEqual({ kind: 'none' });
          outside++;
        }
      }
    }
    expect(bends).toBeGreaterThan(3);
    expect(outside).toBeGreaterThan(0);
    // in each lit tint, 15 px and 30 px from the curve, on the way from its number to the curve: its move
    let regionTaps = 0;
    for (const r of lit) {
      const spot = r.spot;
      // the nearest drawn point to the number (dist() looks only about 14 px around a point)
      const curve = curveOf(drawn, b);
      const c = curve.reduce((m, q) => (Math.hypot(q[0] - spot[0], q[1] - spot[1]) < Math.hypot(m[0] - spot[0], m[1] - spot[1]) ? q : m));
      const d0 = Math.hypot(c[0] - spot[0], c[1] - spot[1]);
      for (const want of [15, 30]) {
        if (d0 < want + 1) continue;
        const f = want / d0;
        const pt: Point = [c[0] + (spot[0] - c[0]) * f, c[1] + (spot[1] - c[1]) * f];
        const exact = Math.min(...curve.map((q) => Math.hypot(q[0] - pt[0], q[1] - pt[1])));
        expect(Math.abs(exact - want)).toBeLessThan(1.5);
        expect(tap(pt)).toMatchObject({ kind: 'region', lit: { number: r.number } });
        regionTaps++;
      }
    }
    expect(regionTaps).toBeGreaterThanOrEqual(lit.length);
  });
});

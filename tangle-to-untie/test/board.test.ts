/**
 * The board: AC-7 (nothing meets, 10 px apart at 343 px), AC-9 (scaled into the board, turned not mirrored, the
 * slots round each crossing anticlockwise, the outer region outside), the taps of AC-13 and the twist choices.
 */
import { describe, expect, it } from 'vitest';
import { apply, CAP, faceOf, faces, kinks, litMoves, size, START, WAY, type Diagram } from '../src/engine/engine';
import {
  chooseTurn,
  discFont,
  discRadius,
  fit,
  frameOf,
  inside,
  knotPath,
  litRegions,
  MARGIN,
  nearest,
  onBoard,
  place,
  regionCorners,
  regionPathData,
  strandPathData,
  strands,
  tapAt,
  twistChoices,
  twistPicture,
  type Drawn,
} from '../src/draw/board';
import { chainOf, type Point } from '../src/draw/layout';
import { follow, startPosition, type Position } from '../src/ui/game';
import { heavy, walk } from './helpers';

const BOARD = 343;
const SPIRAL = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-t0.0-k1.4.2-k9.e.0-kh.m.0-kp.u.0-kx.12.0-k15.1a.0';

/** The positions along a line, each placed after the one before (stable ids, quarter turns). */
function line(text: string): Position[] {
  const out = [startPosition()];
  for (const t of text.split('-')) {
    const r = apply(out[out.length - 1].drawn.diagram, t);
    if (!r.ok) throw r.error;
    out.push(follow(out[out.length - 1], r.move));
  }
  return out;
}

const drawnOf = (d: Diagram): Drawn => place(d, Array.from({ length: size(d) }, (_, i) => i), null);

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function segsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const between = (p: Point, q: Point, r: Point) =>
    Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  const [d1, d2, d3, d4] = [cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)];
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (d1 === 0 && between(c, d, a)) || (d2 === 0 && between(c, d, b)) || (d3 === 0 && between(a, b, c)) || (d4 === 0 && between(a, b, d));
}
const segSeg = (a: Point, b: Point, c: Point, d: Point) =>
  segsMeet(a, b, c, d) ? 0 : Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));

/** What AC-7 measures: meetings on the grid, and the least distances on a 343 px board. */
function spacing(dr: Drawn) {
  const lay = dr.layout;
  if (!lay) return { meet: 0, crossings: Infinity, segments: Infinity, unit: Infinity };
  const b = onBoard(dr, BOARD);
  const segs: [number, number][] = [];
  for (const chain of lay.chains.values()) for (let i = 0; i + 1 < chain.length; i++) segs.push([chain[i], chain[i + 1]]);
  let meet = 0;
  let segments = Infinity;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const [a, c] = segs[i];
      const [e, f] = segs[j];
      if (a === e || a === f || c === e || c === f) continue;
      if (segsMeet(lay.points[a], lay.points[c], lay.points[e], lay.points[f])) meet++;
      segments = Math.min(segments, segSeg(b.at[a], b.at[c], b.at[e], b.at[f]));
    }
  }
  const n = size(dr.diagram);
  let crossings = Infinity;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) crossings = Math.min(crossings, Math.hypot(b.at[i][0] - b.at[j][0], b.at[i][1] - b.at[j][1]));
  return { meet, crossings, segments, unit: b.unit };
}

const yUp = (p: Point): Point => [p[0], -p[1]];
const area = (pts: Point[]) => pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2;

/** draw.py `faults`, turning only, on the board (y down, so read back with y up): 0 when all is well. */
function turnedWrong(dr: Drawn): number {
  const lay = dr.layout;
  if (!lay) return 0;
  const b = onBoard(dr, BOARD);
  const { theta, outer } = dr.diagram;
  let wrong = 0;
  for (const region of faces(theta)) {
    const pts = regionCorners(dr, region).map((v) => yUp(b.at[v]));
    const isOuter = region.includes(outer as number);
    if (area(pts) < 0 !== isOuter) wrong++;
  }
  for (let c = 0; c < size(dr.diagram); c++) {
    const ways = [0, 1, 2, 3].map((s) => {
      const next = chainOf(theta, lay.chains, 4 * c + s)[1];
      const [x, y] = yUp(b.at[next]);
      const [ox, oy] = yUp(b.at[c]);
      const l = Math.hypot(x - ox, y - oy);
      return [(x - ox) / l, (y - oy) / l] as Point;
    });
    for (let s = 0; s < 4; s++) {
      const [x, y] = ways[s];
      const [nx, ny] = ways[(s + 1) % 4];
      if (Math.abs(nx + y) > 1e-9 || Math.abs(ny - x) > 1e-9) wrong++; // the next slot is a quarter turn anticlockwise
    }
  }
  return wrong;
}

const way = line(WAY);
const spiral = line(SPIRAL);
const randomPositions = [...walk(500, 21).filter((_, i) => i % 5 === 4).map((s) => s.move.result), ...heavy(500, 11, CAP).filter((_, i) => i % 5 === 4)].filter(
  (d) => d.theta.length,
);

describe('AC-7 the drawing never meets itself, and on a 343 px board things are 10 px apart', () => {
  const sets: [string, Drawn[]][] = [
    ['the 18-move way', way.map((p) => p.drawn).filter((d) => d.layout)],
    ['the 24-move replay', [spiral[spiral.length - 1].drawn]],
    ['200 seeded random positions, half mostly adding', randomPositions.map(drawnOf)],
  ];

  it('uses the positions the criterion names', () => {
    expect(sets[0][1]).toHaveLength(18);
    expect(size(sets[1][1][0].diagram)).toBe(14);
    expect(sets[2][1].length).toBeGreaterThanOrEqual(198);
    expect(Math.max(...sets[2][1].map((d) => size(d.diagram)))).toBe(14);
  });

  it.each(sets)('%s', (_name, drawings) => {
    for (const dr of drawings) {
      const s = spacing(dr);
      expect(s.meet).toBe(0);
      expect(s.crossings).toBeGreaterThanOrEqual(10);
      expect(s.segments).toBeGreaterThanOrEqual(10);
    }
  });

  it('the widest drawing found has a unit of 11.4 px (grid side 28)', () => {
    const s = spacing(spiral[spiral.length - 1].drawn);
    expect(s.unit).toBeCloseTo(319 / 28, 5);
    expect(s.segments).toBeCloseTo(319 / 28, 5);
  });
});

describe('AC-9 the drawing is fitted, turned and never mirrored', () => {
  const all: Drawn[] = [...way.map((p) => p.drawn), ...spiral.map((p) => p.drawn), ...randomPositions.slice(0, 60).map(drawnOf)].filter((d) => d.layout);

  it('is scaled into the board: its longer side spans the board less 12 px margins, centred', () => {
    for (const dr of all) {
      const b = onBoard(dr, BOARD);
      const xs = b.at.map((p) => p[0]);
      const ys = b.at.map((p) => p[1]);
      const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
      expect(Math.max(w, h)).toBeCloseTo(BOARD - 2 * MARGIN, 6);
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(BOARD, 6);
      expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(BOARD, 6);
    }
  });

  it('every slot goes round its crossing anticlockwise, and the outer region is the one drawn outside', () => {
    for (const dr of all) expect(turnedWrong(dr)).toBe(0);
  });

  it('a mirrored drawing would be caught: the same check fails on one', () => {
    const dr = way[1].drawn;
    const lay = dr.layout as NonNullable<Drawn['layout']>;
    const mirrored: Drawn = { ...dr, layout: { ...lay, points: lay.points.map(([x, y]) => [-x, y] as Point) } };
    expect(turnedWrong(mirrored)).toBeGreaterThan(0);
  });

  it('turns by the quarter turn that keeps the surviving crossings nearest (least summed squared distance)', () => {
    let turned = 0;
    for (let i = 1; i < way.length; i++) {
      const [prev, now] = [way[i - 1].drawn, way[i].drawn];
      if (!now.layout) continue;
      const kept = now.ids.map((id, c) => [prev.byId.get(id), c] as const).filter(([p]) => p);
      if (kept.length < 2) {
        expect(now.frame.turn, `step ${i}`).toBe(prev.frame.turn);
        continue;
      }
      const cost = (t: number) => {
        const f = frameOf(now.layout!.points, t);
        return kept.reduce((s, [old, c]) => {
          const [x, y] = fit(now.layout!.points[c], f);
          return s + (x - old![0]) ** 2 + (y - old![1]) ** 2;
        }, 0);
      };
      const costs = [0, 1, 2, 3].map(cost);
      expect(costs[now.frame.turn], `step ${i}`).toBeCloseTo(Math.min(...costs), 12);
      if (now.frame.turn !== 0) turned++;
    }
    expect(turned).toBeGreaterThan(0);
  });

  it('with fewer than two survivors the last turn stays', () => {
    const pts: Point[] = [
      [0, 0],
      [2, 1],
    ];
    expect(chooseTurn(new Map(), pts, [0, 1], 3)).toBe(3);
    expect(chooseTurn(new Map([[0, [0, 0]]]), pts, [0, 1], 2)).toBe(2);
    // two survivors at their old places: no turn is needed
    const f = frameOf(pts, 0);
    const prev = new Map<number, Point>([
      [7, fit(pts[0], f)],
      [8, fit(pts[1], f)],
    ]);
    expect(chooseTurn(prev, pts, [7, 8], 2)).toBe(0);
    // and a half turn of them is found
    const g = frameOf(pts, 2);
    expect(chooseTurn(new Map<number, Point>([[7, fit(pts[0], g)], [8, fit(pts[1], g)]]), pts, [7, 8], 0)).toBe(2);
  });

  it('undo shows a position as it was drawn: a position keeps its drawing', () => {
    const again = line(WAY.split('-').slice(0, 5).join('-'));
    for (let i = 0; i < again.length; i++) expect(again[i].drawn.frame).toEqual(way[i].drawn.frame);
  });
});

describe('the strand path and the tint', () => {
  it('breaks the under strand at every crossing: one piece from each gap to the next', () => {
    for (const p of way) {
      const n = size(p.drawn.diagram);
      const d = strandPathData(p.drawn, onBoard(p.drawn, BOARD));
      expect((d.match(/M /g) ?? []).length).toBe(n === 0 ? 1 : n);
      if (n) expect(knotPath(p.drawn).under).toHaveLength(n);
    }
  });

  it('draws the circle as a closed path', () => {
    const d = strandPathData(way[18].drawn, onBoard(way[18].drawn, BOARD));
    expect(d).toMatch(/ A .* Z$/);
  });

  it('a region path is closed and passes its corners', () => {
    const dr = way[1].drawn;
    const b = onBoard(dr, BOARD);
    const region = faceOf(dr.diagram.theta, 0);
    const d = regionPathData(dr, b, region);
    expect(d.startsWith('M ')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
  });

  it('number discs are 0.7 of a unit across, at most 24 px; text at most 14 px', () => {
    expect(discRadius(10)).toBeCloseTo(3.5);
    expect(discRadius(100)).toBe(12);
    expect(discFont(10)).toBeCloseTo(4.55);
    expect(discFont(100)).toBe(14);
  });
});

describe('lit regions are numbered by place, and named by kind (AC-12)', () => {
  it('names every lit move of the way, numbered 1.. top to bottom, then left to right', () => {
    for (const p of way) {
      const dr = p.drawn;
      const b = onBoard(dr, BOARD);
      const lit = litRegions(dr, b, litMoves(dr.diagram));
      expect(lit.map((r) => r.number)).toEqual(lit.map((_, i) => i + 1));
      for (let i = 1; i < lit.length; i++) {
        const [a, c] = [lit[i - 1].spot, lit[i].spot];
        expect(a[1] < c[1] || (a[1] === c[1] && a[0] <= c[0])).toBe(true);
      }
      for (const r of lit) {
        expect(r.name).toMatch(r.move.kind === 'R1-' ? /^Untwist loop \d+$/ : r.move.kind === 'R2-' ? /^Pull apart region \d+$/ : /^Slide across region \d+$/);
        // the number sits inside its region
        expect(inside(r.spot, regionCorners(dr, r.region).map((v) => b.at[v]))).toBe(true);
      }
    }
    expect(litRegions(way[18].drawn, onBoard(way[18].drawn, BOARD), [])).toEqual([]);
  });
});

describe('taps (AC-13)', () => {
  const dr = way[1].drawn; // 12 crossings: an untwist and a slide are lit
  const b = onBoard(dr, BOARD);
  const lit = litRegions(dr, b, litMoves(dr.diagram));

  it('a tap at a lit region\'s number takes its move', () => {
    for (const r of lit) {
      const t = tapAt(dr, b, lit, r.spot);
      expect(t.kind).toBe('region');
      if (t.kind === 'region') expect(t.lit.move.token).toBe(r.move.token);
    }
  });

  it('a tap on or within 12 px of the curve takes the nearest strand; further away, nothing', () => {
    for (const s of strands(dr, b)) {
      const t = tapAt(dr, b, lit, s.spot);
      expect(t).toMatchObject({ kind: 'strand', dart: s.dart });
    }
    // off the board's drawing, in the margin's corner
    expect(tapAt(dr, b, lit, [1, 1])).toEqual({ kind: 'none' });
    const s = strands(dr, b)[0];
    const near = nearest(strands(dr, b), s.spot);
    expect(near?.distance).toBe(0);
  });

  it('a tap inside a lit region but within a quarter unit of the curve takes the strand, not the region', () => {
    const r = lit[0];
    const pts = regionCorners(dr, r.region).map((v) => b.at[v]);
    // a point just inside the region's first corner's edge
    const [p, q] = [pts[0], pts[1]];
    const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const towardsSpot: Point = [r.spot[0] - mid[0], r.spot[1] - mid[1]];
    const l = Math.hypot(...towardsSpot);
    const close: Point = [mid[0] + (towardsSpot[0] / l) * (b.unit / 8), mid[1] + (towardsSpot[1] / l) * (b.unit / 8)];
    expect(tapAt(dr, b, lit, close).kind).toBe('strand');
  });

  it('the circle has no strand to tap', () => {
    const c = way[18].drawn;
    expect(tapAt(c, onBoard(c, BOARD), [], [100, 100])).toEqual({ kind: 'none' });
  });
});

describe('the twist choices (AC-13)', () => {
  it('describe the four twists along the tapped segment, and name the region each loop goes into', () => {
    const dr = way[0].drawn;
    const b = onBoard(dr, BOARD);
    for (const s of strands(dr, b)) {
      const chain = dr.layout!.chains.get(s.dart)!;
      for (let seg = 0; seg + 1 < chain.length; seg++) {
        const choices = twistChoices(dr, b, s.dart, seg);
        expect(choices.map((c) => c.token)).toEqual([0, 1, 2, 3].map((v) => `t${s.dart.toString(36)}.${v}`));
        expect(new Set(choices.map((c) => c.name)).size).toBe(4);
        for (const c of choices) expect(c.name).toMatch(/^Loop (up|down|left|right), (left|right|top|bottom) end crosses over$/);
        // loops on opposite sides, the ends opposite too
        expect(choices[0].loop).not.toBe(choices[1].loop);
        expect(choices[0].over).not.toBe(choices[2].over);
        // the loop goes into the region named: that region gains two corners, the other side one
        const results = kinks(dr.diagram, s.dart);
        choices.forEach((c, v) => {
          const after = results[v].theta;
          const grown = faces(after).find((f) => f.includes(c.region[0]))!;
          expect(grown.length).toBe(c.region.length + 2);
        });
      }
    }
  });

  it('a horizontal segment walked left to right: left is up, and the variant over is d\'s end, the left one', () => {
    const dr = way[0].drawn;
    const b = onBoard(dr, BOARD);
    for (const s of strands(dr, b)) {
      const chain = dr.layout!.chains.get(s.dart)!;
      const [a, c] = [b.at[chain[0]], b.at[chain[1]]];
      if (Math.abs(a[1] - c[1]) > 1e-9 || c[0] <= a[0]) continue;
      const choices = twistChoices(dr, b, s.dart, 0);
      expect(choices[0]).toMatchObject({ loop: 'up', over: 'right', name: 'Loop up, right end crosses over' });
      expect(choices[2]).toMatchObject({ loop: 'up', over: 'left', name: 'Loop up, left end crosses over' });
      expect(choices[1].loop).toBe('down');
      return;
    }
    throw new Error('no such segment at the start');
  });

  it('pictures put the over piece last, on its casing, turned for a vertical strand', () => {
    const h = twistPicture({ loop: 'up', over: 'left' });
    expect(h.match(/<path/g)).toHaveLength(3);
    expect(h).toContain('class="pic-casing"');
    const v = twistPicture({ loop: 'left', over: 'top' });
    expect(v).not.toBe(h);
    expect(twistPicture({ loop: 'down', over: 'left' })).not.toBe(h);
    expect(twistPicture({ loop: 'up', over: 'right' })).not.toBe(h);
    expect(twistPicture({ loop: 'right', over: 'bottom' })).not.toBe(v);
  });
});

it('fixtures for the drawing keep the start position as drawn at 11 crossings', () => {
  expect(size(START)).toBe(11);
  expect(way[0].drawn.layout?.points.length).toBeGreaterThan(11);
});

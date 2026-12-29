/**
 * What the new drawing outlines for 1.5 s after a move (AC-26): for a twist, the new loop; for a push, the new region
 * with two crossings; for a slide, the region made by the same three crossings; for an untwist or a pull apart, the
 * strand or strands that ran through the removed crossings (the whole circle when none is left).
 */
import { faces, removedCrossings, size, type Diagram, type Move } from '../engine/engine';

export interface Mark {
  /** Regions of the new diagram to outline, each as its darts. */
  regions: number[][];
  /** Strands of the new diagram to outline, each by its smaller dart. */
  strands: number[];
  /** The new diagram is the circle, and the circle is what to outline. */
  circle: boolean;
}

const crossingsOf = (region: readonly number[]) => new Set(region.map((d) => Math.floor(d / 4)));
const same = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x));

export function moveMark(before: Diagram, move: Move): Mark {
  const after = move.result;
  const n = size(before);
  const mark: Mark = { regions: [], strands: [], circle: false };
  const all = faces(after.theta);
  switch (move.kind) {
    case 'R1+': {
      // kinks number the new crossing n; its loop is the one-corner region at it
      const loop = all.find((f) => f.length === 1 && Math.floor(f[0] / 4) === n);
      if (loop) mark.regions.push(loop);
      break;
    }
    case 'R2+': {
      // pokes number the new crossings n and n + 1; the new region has those two corners
      const want = new Set([n, n + 1]);
      const bigon = all.find((f) => f.length === 2 && same(crossingsOf(f), want));
      if (bigon) mark.regions.push(bigon);
      break;
    }
    case 'R3': {
      // a slide adds and removes nothing: the same three crossings make a triangle again
      const want = crossingsOf(move.where as readonly number[]);
      const triangle = all.find((f) => f.length === 3 && same(crossingsOf(f), want));
      if (triangle) mark.regions.push(triangle);
      break;
    }
    default: {
      // an untwist or a pull apart: each strand of the new diagram that a removed crossing used to cut
      if (!after.theta.length) {
        mark.circle = true;
        break;
      }
      const gone = removedCrossings(before, move);
      const kept: number[] = [];
      for (let c = 0; c < n; c++) if (!gone.has(c)) kept.push(c);
      const index = new Map(kept.map((c, i) => [c, i] as const));
      // deleteCrossings keeps each surviving dart's slot and renumbers its crossing
      const ren = (x: number) => 4 * (index.get(Math.floor(x / 4)) as number) + (x % 4);
      const seen = new Set<number>();
      for (const c of kept) {
        for (let s = 0; s < 4; s++) {
          const x = 4 * c + s;
          if (!gone.has(Math.floor(before.theta[x] / 4))) continue;
          const d = ren(x);
          const low = Math.min(d, after.theta[d]);
          if (!seen.has(low)) {
            seen.add(low);
            mark.strands.push(low);
          }
        }
      }
    }
  }
  return mark;
}

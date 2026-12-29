/**
 * Push a strand (AC-29, AC-30; SPEC.md section 5.2 "Push", section 5.3 token `k<x>.<y>.<v>`): which strands can be
 * pushed across a first one, through which region, and the choices, named from the strands the player picked.
 *
 * A strand is named by its smaller dart s (s < theta[s]); its two darts lie in the two regions on either side of it.
 * A push of two strands happens inside a region that has both on its edge: x and y are their darts in that region,
 * x before y going round it from its smallest dart; v is 0 when x is over, 1 when x is under, plus 2 when the region
 * is the outer one and the half next to y stays outside.
 *
 * Which way round, through the outer region: walking a region with it on the left (its dart order), the outer region
 * goes clockwise round the drawing (AC-9). The variants that keep x's half outside (v < 2) wrap the finger round the
 * strands between x and y in that order: from x clockwise to y. The others wrap the strands from y on to x.
 */
import { faces, type Diagram } from '../engine/engine';

export const strandOf = (theta: readonly number[], d: number) => Math.min(d, theta[d]);

export interface PushRegion {
  /** The region's darts, from its smallest. */
  face: number[];
  outer: boolean;
  /** The first strand's dart in this region, and the second's. */
  first: number;
  second: number;
}

/** The regions that have both strands on their edge (none, one or two), in the order of their smallest darts. */
export function sharedRegions(d: Diagram, a: number, b: number): PushRegion[] {
  const { theta } = d;
  if (a === b) return [];
  const outer = d.outer as number;
  const out: PushRegion[] = [];
  for (const face of faces(theta)) {
    const first = face.find((x) => strandOf(theta, x) === a);
    const second = face.find((x) => strandOf(theta, x) === b);
    if (first !== undefined && second !== undefined) out.push({ face, outer: face.includes(outer), first, second });
  }
  return out;
}

/** The strands on a region with strand a (other than a), as their smaller darts, in dart order. */
export function partners(d: Diagram, a: number): number[] {
  const { theta } = d;
  const out = new Set<number>();
  for (const face of faces(theta)) {
    if (!face.some((x) => strandOf(theta, x) === a)) continue;
    for (const x of face) if (strandOf(theta, x) !== a) out.add(strandOf(theta, x));
  }
  return [...out].sort((p, q) => p - q);
}

export interface PushChoice {
  token: string;
  variant: number;
  /** The first strand picked goes over the second. */
  over: boolean;
  /** Through the outer region: which way round the finger goes, from the first strand to the second. */
  way: 'clockwise' | 'anticlockwise' | null;
  /** "Strand 3 over strand 7", "..., clockwise round the outside". */
  name: string;
  /** The region it happens in (its darts); outlined when the choice has focus. */
  region: number[];
  /** Through the outer region: the darts of the strands the finger goes round, outlined when the choice has focus. */
  wraps: number[];
}

const b36 = (n: number) => n.toString(36);

/** The choices for a push of the first strand across the second in one region: over and under, and which way round. */
export function pushChoices(r: PushRegion, firstName: string, secondName: string): PushChoice[] {
  const { face } = r;
  const i = face.indexOf(r.first);
  const j = face.indexOf(r.second);
  const firstIsX = i < j;
  const [x, y] = firstIsX ? [r.first, r.second] : [r.second, r.first];
  const between = (from: number, to: number): number[] => {
    const out: number[] = [];
    for (let k = (from + 1) % face.length; k !== to; k = (k + 1) % face.length) out.push(face[k]);
    return out;
  };
  const out: PushChoice[] = [];
  for (const over of [true, false]) {
    const base = over === firstIsX ? 0 : 1; // v 0: x over
    const ways: ('clockwise' | 'anticlockwise' | null)[] = r.outer ? ['clockwise', 'anticlockwise'] : [null];
    for (const way of ways) {
      // clockwise from the first strand keeps x's half outside when the first is x, y's when it is y
      const plus = way === null ? 0 : (way === 'clockwise') === firstIsX ? 0 : 2;
      const variant = base + plus;
      const name = `${firstName} ${over ? 'over' : 'under'} ${secondName.toLowerCase()}${way ? `, ${way} round the outside` : ''}`;
      out.push({
        token: `k${b36(x)}.${b36(y)}.${variant}`,
        variant,
        over,
        way,
        name,
        region: face,
        wraps: way === null ? [] : way === 'clockwise' ? between(i, j) : between(j, i),
      });
    }
  }
  return out;
}

/** For a push token: the two strands (x's first), the region, and the variant; null when it is not a push. */
export function pushOfToken(d: Diagram, token: string): { region: PushRegion; variant: number } | null {
  const m = /^k([0-9a-z]+)\.([0-9a-z]+)\.([0-3])$/.exec(token);
  if (!m) return null;
  const { theta } = d;
  const [x, y] = [parseInt(m[1], 36), parseInt(m[2], 36)];
  const face = faces(theta).find((f) => f.includes(x) && f.includes(y));
  if (!face) return null;
  return { region: { face, outer: face.includes(d.outer as number), first: x, second: y }, variant: Number(m[3]) };
}

/**
 * A small picture of a push (64 x 64): the second strand upright in the middle, the first coming from the left with a
 * finger pushed across it, over or under; the piece on top is drawn on a casing of the picker's background.
 */
export function pushPicture(over: boolean): string {
  const second = 'M 40 4 L 40 60';
  const finger = 'M 4 14 L 22 14 C 58 14 58 50 22 50 L 4 50';
  const [under, top] = over ? [second, finger] : [finger, second];
  return (
    `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" focusable="false">` +
    `<path class="pic-strand" d="${under}"/>` +
    `<path class="pic-casing" d="${top}"/>` +
    `<path class="pic-strand" d="${top}"/>` +
    `</svg>`
  );
}

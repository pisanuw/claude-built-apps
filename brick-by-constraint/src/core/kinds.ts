/**
 * The eleven brick kinds (SPEC section 4, "Bricks"), one layer high. Part
 * numbers and descriptions checked against the LDraw parts library on day 1
 * (build/DECISIONS.md, D-3): each part's nominal footprint has its long side
 * along LDraw's X and its short side along Z, 20 units a stud, its origin at
 * the middle of the top face and Y pointing down through its 24-unit height.
 */

export interface Kind {
  /** `1x4`: the short side, then the long side. */
  readonly name: string;
  readonly short: number;
  readonly long: number;
  readonly part: string;
  /** "Brick 1 x 4", as a parts list shows it. */
  readonly description: string;
  readonly area: number;
}

const ROWS: readonly (readonly [number, number, string])[] = [
  [1, 1, '3005'],
  [1, 2, '3004'],
  [1, 3, '3622'],
  [1, 4, '3010'],
  [1, 6, '3009'],
  [1, 8, '3008'],
  [2, 2, '3003'],
  [2, 3, '3002'],
  [2, 4, '3001'],
  [2, 6, '2456'],
  [2, 8, '3007'],
];

export const KINDS: readonly Kind[] = ROWS.map(([short, long, part]) => ({
  name: `${short}x${long}`,
  short,
  long,
  part,
  description: `Brick ${short} x ${long}`,
  area: short * long,
}));

const BY_NAME = new Map(KINDS.map((k) => [k.name, k]));

/** The kind of a footprint w (along x) by d (along y), in either orientation, or undefined. */
export function kindOf(w: number, d: number): Kind | undefined {
  return BY_NAME.get(w <= d ? `${w}x${d}` : `${d}x${w}`);
}

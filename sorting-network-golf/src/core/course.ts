// The course: seven holes of 2 to 8 wires, each with its par, the proven
// fewest comparators that sort that many wires (SPEC.md, section 2).
// Pars for 2 to 6 wires are re-checked by test/course.test.ts (AC-2); those
// for 7 and 8 are taken from the literature.

export interface Hole {
  /** 1 to 7. */
  readonly number: number;
  /** 2 to 8: hole h has h + 1 wires. */
  readonly wires: number;
  readonly par: number;
}

export const HOLES: readonly Hole[] = [
  { number: 1, wires: 2, par: 1 },
  { number: 2, wires: 3, par: 3 },
  { number: 3, wires: 4, par: 5 },
  { number: 4, wires: 5, par: 9 },
  { number: 5, wires: 6, par: 12 },
  { number: 6, wires: 7, par: 16 },
  { number: 7, wires: 8, par: 19 },
];

/**
 * The hole a first visit opens (AC-3; CR-2): the four-wire hole, where the
 * puzzle starts, not the two-wire hole that the only possible click solves.
 */
export const OPENING_HOLE = 3;

/** AC-9: the most comparators a hole takes. */
export const MAX_COMPARATORS = 40;

export function holeByNumber(h: number): Hole | undefined {
  return HOLES.find((x) => x.number === h);
}

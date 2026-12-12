/**
 * Names and titles as the database reads them (Manager's acceptance of m1, AC-6; D-24, D-27): trimmed of Unicode
 * White_Space at both ends, and blank when nothing is left after removing White_Space and Default_Ignorable code
 * points (a U+3000 typed by a Japanese input method, a no-break space, a zero-width space). `create_group` and the
 * checks on `groups.name`, `seasons.name` and `season_puzzles.title` in 0001 use the same ranges.
 */
import { DEFAULT_IGNORABLE, WHITE_SPACE } from './unicode-ranges';

type Ranges = readonly (readonly [number, number])[];

/** Whether `cp` is in a sorted list of ranges (binary search). */
export function inRanges(cp: number, list: Ranges): boolean {
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < list[mid][0]) hi = mid - 1;
    else if (cp > list[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
}

const points = (s: string) => [...s].map((c) => c.codePointAt(0) ?? 0);

export function trimWhiteSpace(s: string): string {
  const cps = points(s);
  let a = 0;
  let b = cps.length;
  while (a < b && inRanges(cps[a], WHITE_SPACE)) a++;
  while (b > a && inRanges(cps[b - 1], WHITE_SPACE)) b--;
  return String.fromCodePoint(...cps.slice(a, b));
}

/** True when every character is White_Space or Default_Ignorable (the text draws nothing). */
export function isBlank(s: string): boolean {
  return points(s).every((cp) => inRanges(cp, WHITE_SPACE) || inRanges(cp, DEFAULT_IGNORABLE));
}

/** The trimmed name, or null when it is blank or longer than `max` characters. */
export function cleanName(raw: string, max: number): string | null {
  const n = trimWhiteSpace(raw);
  return isBlank(n) || points(n).length > max ? null : n;
}

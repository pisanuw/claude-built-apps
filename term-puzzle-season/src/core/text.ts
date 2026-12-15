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
  // Offsets in UTF-16 units: the string is sliced, never rebuilt from its code points, so a very long input cannot hit
  // the engine's limit on arguments (review R1.F1-5).
  let a = 0;
  let b = s.length;
  while (a < b) {
    const cp = s.codePointAt(a) ?? 0;
    if (!inRanges(cp, WHITE_SPACE)) break;
    a += cp > 0xffff ? 2 : 1;
  }
  while (b > a) {
    const low = s.charCodeAt(b - 1);
    const pair = b - 2 >= a && low >= 0xdc00 && low <= 0xdfff && s.charCodeAt(b - 2) >= 0xd800 && s.charCodeAt(b - 2) <= 0xdbff;
    const cp = s.codePointAt(pair ? b - 2 : b - 1) ?? 0;
    if (!inRanges(cp, WHITE_SPACE)) break;
    b -= pair ? 2 : 1;
  }
  return s.slice(a, b);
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

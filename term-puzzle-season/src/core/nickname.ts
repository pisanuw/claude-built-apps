/**
 * The nickname and join-code rules of AC-8, as the page checks them before it asks the database, which checks the
 * same again in `join_group` (supabase/migrations/0001_init.sql; D-9 as amended by D-27).
 *
 * A nickname is trimmed of Unicode White_Space, then 2 to 20 characters: the ASCII letters, digits, space, `_`, `-`
 * and `.`, and beyond ASCII exactly the letters, marks and decimal digits (general categories L, M and Nd) that are not
 * Default_Ignorable. It never starts with a mark. The ranges are generated from Unicode by
 * scripts/unicode-ranges.mjs into src/core/unicode-ranges.ts, and 0001 holds the same ranges.
 */
import limits from './limits.json' with { type: 'json' };
import { inRanges, trimWhiteSpace } from './text';
import { MARKS, NICKNAME_LETTERS } from './unicode-ranges';

/** Whether one code point may be in a nickname. */
export function nicknameChar(cp: number): boolean {
  if (cp < 0x80) return /[A-Za-z0-9 _.-]/.test(String.fromCodePoint(cp));
  return inRanges(cp, NICKNAME_LETTERS);
}

/** The trimmed nickname, or null when it breaks a rule. */
export function cleanNickname(raw: string): string | null {
  const n = trimWhiteSpace(raw);
  const points = [...n].map((c) => c.codePointAt(0) ?? 0);
  if (points.length < limits.nicknameMin || points.length > limits.nicknameMax) return null;
  if (inRanges(points[0], MARKS)) return null;
  return points.every(nicknameChar) ? n : null;
}

/** A join code as the database compares it: spaces and hyphens dropped, upper case ("abcd-2345" is "ABCD2345"). */
export function cleanCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

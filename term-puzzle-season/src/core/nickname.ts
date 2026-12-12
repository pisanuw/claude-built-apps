/**
 * The nickname and join-code rules of AC-8, as the page checks them before it asks the database, which checks the
 * same again in `join_group` (supabase/migrations/0001_init.sql; D-9).
 *
 * A nickname is trimmed, 2 to 20 characters, made of letters of any script, digits, space, `_`, `-` and `.`.
 * "Letters of any script" is read the same way in both places, without the database's locale: every ASCII character
 * but A to Z, a to z, 0 to 9, space, `_`, `-` and `.` is refused, and so are the non-ASCII ranges below, which hold
 * punctuation, symbols, spaces, controls, private use and emoji. Everything else beyond ASCII (Latin with accents,
 * Greek, Cyrillic, Arabic, Hebrew, Devanagari, Chinese, Japanese, Korean, combining marks) counts as a letter here,
 * except characters that draw nothing (the Hangul fillers, the combining grapheme joiner, the Arabic letter mark), and
 * a nickname never starts with a combining mark (U+0300 to U+036F), so none looks blank (review R1.1-4, D-23).
 */
import limits from './limits.json' with { type: 'json' };

/** Code point ranges refused beyond ASCII, in order; the SQL in join_group lists the same ranges. */
export const REFUSED_RANGES: readonly [number, number][] = [
  [0x80, 0xbf],
  [0xd7, 0xd7],
  [0xf7, 0xf7],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x2000, 0x206f],
  [0x20a0, 0x2bff],
  [0x2e00, 0x2e7f],
  [0x3000, 0x303f],
  [0x3164, 0x3164],
  [0xe000, 0xf8ff],
  [0xfe00, 0xfe1f],
  [0xfe30, 0xfe6f],
  [0xfeff, 0xfeff],
  [0xff00, 0xff0f],
  [0xff1a, 0xff20],
  [0xff3b, 0xff40],
  [0xff5b, 0xff65],
  [0xffa0, 0xffa0],
  [0xfff0, 0xffff],
  [0x1f000, 0x1fbff],
  [0xe0000, 0x10ffff],
];

function allowed(cp: number): boolean {
  if (cp < 0x80) return /[A-Za-z0-9 _.-]/.test(String.fromCodePoint(cp));
  return !REFUSED_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi);
}

/** The trimmed nickname, or null when it breaks a rule. */
export function cleanNickname(raw: string): string | null {
  const n = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  const points = [...n].map((c) => c.codePointAt(0) ?? 0);
  if (points.length < limits.nicknameMin || points.length > limits.nicknameMax) return null;
  if (points[0] >= 0x300 && points[0] <= 0x36f) return null;
  return points.every(allowed) ? n : null;
}

/** A join code as the database compares it: spaces and hyphens dropped, upper case ("abcd-2345" is "ABCD2345"). */
export function cleanCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

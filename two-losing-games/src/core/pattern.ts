/**
 * What the pattern box accepts (AC-7, AC-8): letters A and B in either case, spaces ignored, 1 to 20 letters.
 */
import { MAX_PATTERN, type Game } from './rules';

export const MESSAGES = {
  empty: 'Type a pattern, such as AB.',
  letters: 'Use only the letters A and B.',
  length: 'Use at most 20 letters.',
} as const;

export type PatternCheck = { ok: true; pattern: string } | { ok: false; message: string };

/** The box's text without spaces, in capitals. */
export function normalize(text: string): string {
  return text.replace(/\s+/g, '').toUpperCase();
}

/** Checks the box's text, in the order of AC-8: empty, then a letter other than A and B, then the length. */
export function checkPattern(text: string): PatternCheck {
  const p = normalize(text);
  if (p.length === 0) return { ok: false, message: MESSAGES.empty };
  if (!/^[AB]+$/.test(p)) return { ok: false, message: MESSAGES.letters };
  if (p.length > MAX_PATTERN) return { ok: false, message: MESSAGES.length };
  return { ok: true, pattern: p };
}

/** True for a pattern that uses both games (AC-11's "a mixed pattern"). */
export function isMixed(pattern: string): boolean {
  return pattern.includes('A') && pattern.includes('B');
}

/** True for a pattern of one letter only, repeated: it plays that game alone. */
export function onlyGame(pattern: string): Game | null {
  if (/^A+$/.test(pattern)) return 'A';
  if (/^B+$/.test(pattern)) return 'B';
  return null;
}

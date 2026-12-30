/**
 * A notebook written by a visitor (AC-24, AC-25): how each line is normalised, the rules it must pass, and the
 * sentences the AI says that are none of its lines. Pure functions; the page is `src/ui/make-view.ts`.
 */
import { MAKE_TEXT } from './messages';
import { generate, sameWords, wordsOf } from './model';

export const MIN_LINES = 3;
export const MAX_LINES = 16;
export const MIN_WORDS = 2;
export const MAX_WORDS_PER_LINE = 12;
/** In code points (`[...line].length`). */
export const MAX_CHARS = 80;

/** Letters, marks, digits, apostrophes, hyphens and spaces, with at most one final period. */
const ALLOWED = /^[\p{L}\p{M}\p{Nd}' -]+\.?$/u;

/**
 * AC-24's normalising: NFC, a typographic apostrophe (’) read as `'`, trimmed, runs of spaces made one. It runs
 * before the checks and before a line is encoded in a link.
 */
export function normaliseLine(raw: string): string {
  return raw.normalize('NFC').replace(/\u2019/g, "'").trim().replace(/ {2,}/g, ' ');
}

/** Why one normalised line breaks AC-24's rules, or null when it passes. */
export function lineProblem(line: string): string | null {
  if ([...line].length > MAX_CHARS) return MAKE_TEXT.tooLong;
  if (!ALLOWED.test(line)) return MAKE_TEXT.badCharacters;
  const words = wordsOf(line).length;
  if (words < MIN_WORDS || words > MAX_WORDS_PER_LINE) return MAKE_TEXT.wordCount(words);
  return null;
}

export type NotebookCheck = { ok: true; lines: string[] } | { ok: false; problems: string[] };

/**
 * Reads the box: each line normalised, empty lines left out, and a line named by its number in the box. Every line
 * must pass, and there must be 3 to 16 of them. An empty box has no problems to show and no lines.
 */
export function checkNotebook(text: string): NotebookCheck & { empty: boolean } {
  const lines: string[] = [];
  const problems: string[] = [];
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = normaliseLine(raw);
    if (line === '') return;
    const problem = lineProblem(line);
    if (problem) problems.push(MAKE_TEXT.lineProblem(i + 1, problem));
    lines.push(line);
  });
  if (lines.length === 0) return { ok: false, problems: [], empty: true };
  if (lines.length < MIN_LINES || lines.length > MAX_LINES) problems.unshift(MAKE_TEXT.lineCount(lines.length));
  return problems.length > 0 ? { ok: false, problems, empty: false } : { ok: true, lines, empty: false };
}

/** The first two words of a line, as written (its final period is not a word). */
export const startOf = (line: string) => wordsOf(line).slice(0, 2).join(' ');

/** One thing nobody said: the sentence and the start words that make the AI say it. */
export interface Untold {
  sentence: string;
  start: string;
}

/**
 * AC-25: the AI is asked to finish the first two words of each line, in line order; each different sentence it says
 * that ends with a period and is none of the lines is listed once, with the first start words that gave it.
 */
export function thingsNobodySaid(lines: readonly string[]): Untold[] {
  const out: Untold[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const start = startOf(line);
    const said = generate(lines, start);
    if (said.ending !== 'period') continue;
    if (lines.some((l) => sameWords(wordsOf(l), said.words))) continue;
    const key = said.words.join(' ').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ sentence: said.text, start });
  }
  return out;
}

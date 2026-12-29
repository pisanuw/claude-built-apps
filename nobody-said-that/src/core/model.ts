/**
 * The tiny AI (SPEC section 2, "The exact rules"): it looks at the last words of its sentence, finds every place in
 * the notebook where those words stand together, counts what came next (a word, or the end of the sentence) and takes
 * the most frequent. Pure and deterministic: no randomness, no clock (a test scans this folder for both).
 */

/** The answer when the start words occur in no line. */
export const UNKNOWN = "I don't know anything about that.";

/** A sentence is cut after this many words in all, unless the next pick is the end of the sentence. */
export const MAX_WORDS = 20;

/** The usual memory: the last two words. */
export const DEFAULT_MEMORY = 2;

/** How a sentence ended: at the end of a sentence (a period), cut at 20 words ("…"), or the AI knew nothing. */
export type Ending = 'period' | 'cut' | 'unknown';

export interface Completion {
  /** The sentence as the page shows it. */
  text: string;
  /** Its words, as written (no final mark); empty when the AI knew nothing. */
  words: string[];
  ending: Ending;
}

/**
 * A line's words: split at spaces; the end of the line is the end of the sentence, and its final period is not a
 * word, so "swim." and "swim" are the same last word.
 */
export function wordsOf(line: string): string[] {
  const words = line.split(' ').filter((w) => w !== '');
  const last = words.length - 1;
  if (last >= 0 && words[last].endsWith('.')) {
    words[last] = words[last].slice(0, -1);
    if (words[last] === '') words.pop();
  }
  return words;
}

const key = (word: string) => word.toLowerCase();

/** The marker for "the start of a line", which counts as a word of memory while the sentence is shorter than it. */
const START = Symbol('start');
type Token = string | typeof START;

/** One thing the AI counted after the words it looked at: a word, or the end of the sentence (`word` null). */
export interface Candidate {
  /** The word as written at its first occurrence, or null for the end of the sentence. */
  word: string | null;
  count: number;
  /** The numbers of the lines (from 1, the notebook's own numbering) where it followed those words, top first. */
  lines: number[];
}

/** One pick of the AI: what it looked at, what it counted, and what it took. */
export interface Step {
  /** The words it looked at, as written in the sentence (the last `memory` words, fewer at a line's start). */
  context: string[];
  /** Every candidate, most frequent first; equal counts in the order of first occurrence. */
  candidates: Candidate[];
  /** The candidate it took (candidates[0]). */
  chosen: Candidate;
  /** True when the top two counts are equal, so the line higher up decided. */
  tie: boolean;
  /** True when the sentence was cut here after 20 words, so `chosen` was not written. */
  cut: boolean;
}

/** A sentence and every pick that made it: one step for each word after the start words, and one for its end. */
export interface Trace {
  completion: Completion;
  steps: Step[];
}

/** A line with its number in the notebook, from 1. */
export interface NumberedLine {
  n: number;
  text: string;
}

/**
 * Counts what followed `context` in the lines, in the order of first occurrence (the line highest up, then the
 * earliest place in that line). `context` may begin with START: then it matches only at the start of a line.
 */
function count(lines: { n: number; words: string[] }[], context: Token[]): Candidate[] {
  const found = new Map<string | null, Candidate>();
  const anchored = context[0] === START;
  const want = (anchored ? context.slice(1) : context).map((w) => key(w as string));
  for (const { n, words: line } of lines) {
    const last = anchored ? 0 : line.length - want.length;
    for (let i = 0; i <= last; i++) {
      if (!want.every((w, j) => key(line[i + j] ?? '') === w)) continue;
      const next = i + want.length < line.length ? line[i + want.length] : null;
      const id = next === null ? null : key(next);
      const seen = found.get(id);
      if (!seen) found.set(id, { word: next, count: 1, lines: [n] });
      else {
        seen.count++;
        if (seen.lines[seen.lines.length - 1] !== n) seen.lines.push(n);
      }
    }
  }
  // A stable sort keeps the order of first occurrence among equal counts: the first is the AI's pick.
  return [...found.values()].sort((a, b) => b.count - a.count);
}

/** The text with its first letter made a capital, as the sentence starts. */
export const capitalise = (text: string) => {
  const first = String.fromCodePoint(text.codePointAt(0) ?? 0);
  return text === '' ? text : first.toUpperCase() + text.slice(first.length);
};

/** Finishes `start` from numbered lines, with a memory of `memory` words, and keeps every pick. */
export function trace(lines: readonly NumberedLine[], start: string, memory = DEFAULT_MEMORY): Trace {
  const notebook = lines.map((l) => ({ n: l.n, words: wordsOf(l.text) }));
  const words = wordsOf(start);
  const steps: Step[] = [];
  for (;;) {
    const context: Token[] = words.length < memory ? [START, ...words] : words.slice(words.length - memory);
    const candidates = count(notebook, context);
    // Only the start words can occur nowhere: every later context was just read, word for word, from a line.
    if (candidates.length === 0) return { completion: { text: UNKNOWN, words: [], ending: 'unknown' }, steps: [] };
    const chosen = candidates[0];
    const cut = chosen.word !== null && words.length >= MAX_WORDS;
    steps.push({
      context: context.filter((w): w is string => w !== START),
      candidates,
      chosen,
      tie: candidates.length > 1 && candidates[1].count === chosen.count,
      cut,
    });
    if (chosen.word === null) return { completion: { text: `${capitalise(words.join(' '))}.`, words, ending: 'period' }, steps };
    if (cut) return { completion: { text: `${capitalise(words.join(' '))}…`, words, ending: 'cut' }, steps };
    words.push(chosen.word);
  }
}

/** The lines of a notebook numbered from 1, without those in `crossed`. */
export function numbered(lines: readonly string[], crossed: ReadonlySet<number> = new Set()): NumberedLine[] {
  return lines.map((text, i) => ({ n: i + 1, text })).filter((l) => !crossed.has(l.n));
}

/** Finishes `start` from `lines`, with a memory of `memory` words, and tells how the sentence ended. */
export function generate(lines: readonly string[], start: string, memory = DEFAULT_MEMORY): Completion {
  return trace(numbered(lines), start, memory).completion;
}

/** The sentence the AI says: AC-1's `complete(lines, start, memory)`. */
export function complete(lines: readonly string[], start: string, memory = DEFAULT_MEMORY): string {
  return generate(lines, start, memory).text;
}

/** True when two word lists are the same words, ignoring case. */
export function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((w, i) => key(w) === key(b[i]));
}

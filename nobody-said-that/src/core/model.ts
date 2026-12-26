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
const END = Symbol('end');
type Token = string | typeof START;

interface Candidate {
  /** The word as written at its first occurrence, or END. */
  word: string | typeof END;
  count: number;
}

/**
 * Counts what followed `context` in the lines, in the order of first occurrence (the line highest up, then the
 * earliest place in that line). `context` may begin with START: then it matches only at the start of a line.
 */
function candidates(lines: string[][], context: Token[]): Candidate[] {
  const found = new Map<string | typeof END, Candidate>();
  const anchored = context[0] === START;
  const want = (anchored ? context.slice(1) : context).map((w) => key(w as string));
  for (const line of lines) {
    const last = anchored ? 0 : line.length - want.length;
    for (let i = 0; i <= last; i++) {
      if (!want.every((w, j) => key(line[i + j] ?? '') === w)) continue;
      const next = i + want.length < line.length ? line[i + want.length] : END;
      const id = next === END ? END : key(next);
      const seen = found.get(id);
      if (seen) seen.count++;
      else found.set(id, { word: next, count: 1 });
    }
  }
  return [...found.values()];
}

/** The most frequent candidate; on a tie the first occurrence wins (Map keeps insertion order). */
function pick(list: Candidate[]): Candidate | undefined {
  let best: Candidate | undefined;
  for (const c of list) if (!best || c.count > best.count) best = c;
  return best;
}

const capitalise = (text: string) => {
  const first = String.fromCodePoint(text.codePointAt(0) ?? 0);
  return text === '' ? text : first.toUpperCase() + text.slice(first.length);
};

/** Finishes `start` from `lines`, with a memory of `memory` words, and tells how the sentence ended. */
export function generate(lines: readonly string[], start: string, memory = DEFAULT_MEMORY): Completion {
  const notebook = lines.map(wordsOf);
  const words = wordsOf(start);
  for (;;) {
    const context: Token[] = words.length < memory ? [START, ...words] : words.slice(words.length - memory);
    const next = pick(candidates(notebook, context));
    // Only the start words can occur nowhere: every later context was just read, word for word, from a line.
    if (!next) return { text: UNKNOWN, words: [], ending: 'unknown' };
    if (next.word === END) return { text: `${capitalise(words.join(' '))}.`, words, ending: 'period' };
    if (words.length >= MAX_WORDS) return { text: `${capitalise(words.join(' '))}…`, words, ending: 'cut' };
    words.push(next.word);
  }
}

/** The sentence the AI says: AC-1's `complete(lines, start, memory)`. */
export function complete(lines: readonly string[], start: string, memory = DEFAULT_MEMORY): string {
  return generate(lines, start, memory).text;
}

/** True when two word lists are the same words, ignoring case. */
export function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((w, i) => key(w) === key(b[i]));
}

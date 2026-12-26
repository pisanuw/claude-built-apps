/**
 * Judging a retrained AI (AC-3, AC-7): is the case solved, and which of the five messages applies.
 */
import { RETRAIN_MESSAGES } from './messages';
import { generate, sameWords, wordsOf, type Completion } from './model';

/** Line numbers, counted from 1 as the page shows them. */
export type LineSet = ReadonlySet<number>;

export type Outcome = 'solved' | 'unknown' | 'same' | 'crossed-line' | 'other';

export interface Judgement {
  completion: Completion;
  outcome: Outcome;
  solved: boolean;
  /** The line the message names (solved, crossed-line), counted from 1. */
  line?: number;
  message: string;
}

/** The first line (counted from 1) among `numbers` whose words are the sentence's, ignoring case. */
function firstEqual(lines: readonly string[], numbers: number[], words: readonly string[]): number | undefined {
  return numbers.find((n) => sameWords(wordsOf(lines[n - 1]), words));
}

/** The lines still in the notebook, as text, top first. */
export function remaining(lines: readonly string[], crossed: LineSet): string[] {
  return lines.filter((_, i) => !crossed.has(i + 1));
}

/** The same sentence: the same words, ignoring case, and the same ending (D-26). */
function sameSentence(a: Completion, b: Completion): boolean {
  return a.ending === b.ending && sameWords(a.words, b.words);
}

/**
 * Trains on the lines not crossed out and judges the sentence. Solved only when the sentence ended at the end of a
 * sentence and equals, word for word and ignoring case, a line still in the notebook. "The same sentence as before
 * any line was crossed out" is compared the same way, with what the AI says from the whole notebook (R1.1-3).
 */
export function judge(lines: readonly string[], start: string, crossed: LineSet): Judgement {
  const completion = generate(remaining(lines, crossed), start);
  const first = generate(lines, start);
  const all = lines.map((_, i) => i + 1);
  const kept = all.filter((n) => !crossed.has(n));
  const out = all.filter((n) => crossed.has(n));
  const said = completion.ending === 'period' ? completion.words : null;
  const solvedLine = said ? firstEqual(lines, kept, said) : undefined;
  if (solvedLine !== undefined) {
    return { completion, outcome: 'solved', solved: true, line: solvedLine, message: RETRAIN_MESSAGES.solved(solvedLine) };
  }
  if (completion.ending === 'unknown') return { completion, outcome: 'unknown', solved: false, message: RETRAIN_MESSAGES.unknown };
  if (sameSentence(completion, first)) return { completion, outcome: 'same', solved: false, message: RETRAIN_MESSAGES.same };
  const crossedLine = said ? firstEqual(lines, out, said) : undefined;
  if (crossedLine !== undefined) {
    return { completion, outcome: 'crossed-line', solved: false, line: crossedLine, message: RETRAIN_MESSAGES.crossedLine(crossedLine) };
  }
  return { completion, outcome: 'other', solved: false, message: RETRAIN_MESSAGES.other };
}

/** True when the AI, trained without the `crossed` lines, says one of the lines still in the notebook. */
export function solves(lines: readonly string[], start: string, crossed: LineSet): boolean {
  const completion = generate(remaining(lines, crossed), start);
  return completion.ending === 'period' && lines.some((line, i) => !crossed.has(i + 1) && sameWords(wordsOf(line), completion.words));
}

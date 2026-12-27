/**
 * The monospace model of World 1 (SPEC section 3, "The scoring model"). Pure: no DOM, clock or randomness.
 *
 * A paragraph of n words has break positions 1 to n - 1: position k is the space after the k-th word. Position n is
 * the paragraph's end. An answer is the ascending list of the positions where lines end, without the end. A line from
 * position i to position j holds words i + 1 to j (1-based); its natural width is their characters plus one space
 * between each two; the space at a break is dropped. Over the column width W it is overfull and not allowed. Its cost
 * is the square of its slack (W minus natural width), and the last line costs 0. The score is the sum.
 */

export interface MonoLevel {
  readonly model: 'mono';
  /** The column width W, in characters. */
  readonly width: number;
  /** The words as shown, punctuation attached. */
  readonly words: readonly string[];
  /** Each word's width in characters (code points). */
  readonly lengths: readonly number[];
}

export type LineState = 'short' | 'exact' | 'over' | 'last';

export interface Line {
  /** 0-based line number. */
  readonly index: number;
  /** The break position the line starts after (0 for the first line). */
  readonly from: number;
  /** The break position the line ends at (n for the last line). */
  readonly to: number;
  readonly words: readonly string[];
  readonly natural: number;
  /** W minus the natural width; negative when overfull. */
  readonly slack: number;
  /** slack squared, 0 for an allowed last line, Infinity when overfull. */
  readonly cost: number;
  readonly state: LineState;
}

/** A scored answer: each line and the total, a refusal, or "not allowed" with the first failing line. */
export type Score<L = Line> =
  | { readonly ok: true; readonly lines: readonly L[]; readonly total: number }
  | { readonly ok: false; readonly reason: 'bad_answer' }
  | { readonly ok: false; readonly reason: 'not_allowed'; readonly line: number; readonly lines: readonly L[] };

/** A word's width: its code points (a curly quote is one character, as on the screen). */
export const charWidth = (word: string): number => [...word].length;

/** Builds the model from words and a width. */
export function monoLevel(words: readonly string[], width: number): MonoLevel {
  return { model: 'mono', width, words: [...words], lengths: words.map(charWidth) };
}

/** The paragraph's end position, n. */
export const endPosition = (level: MonoLevel): number => level.words.length;

/** Natural width of the line from position `from` to position `to` (from < to). */
export function naturalWidth(level: MonoLevel, from: number, to: number): number {
  let sum = to - from - 1;
  for (let k = from; k < to; k++) sum += level.lengths[k];
  return sum;
}

/** The line from `from` to `to`, numbered `index`. */
export function lineOf(level: MonoLevel, from: number, to: number, index: number): Line {
  const natural = naturalWidth(level, from, to);
  const slack = level.width - natural;
  const last = to === endPosition(level);
  const state: LineState = slack < 0 ? 'over' : last ? 'last' : slack === 0 ? 'exact' : 'short';
  const cost = state === 'over' ? Infinity : last ? 0 : slack * slack;
  return { index, from, to, words: level.words.slice(from, to), natural, slack, cost, state };
}

/** True when `answer` is an array of ascending integers among the level's break positions (1 to n - 1). */
export function isWellFormed(level: MonoLevel, answer: unknown): answer is number[] {
  if (!Array.isArray(answer)) return false;
  let prev = 0;
  for (const k of answer) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k <= prev || k >= endPosition(level)) return false;
    prev = k;
  }
  return true;
}

/** Every line of the setting with these breaks, the last one ending at the paragraph's end. Breaks must be well formed. */
export function linesOf(level: MonoLevel, breaks: readonly number[]): Line[] {
  const lines: Line[] = [];
  let from = 0;
  for (const to of [...breaks, endPosition(level)]) {
    lines.push(lineOf(level, from, to, lines.length));
    from = to;
  }
  return lines;
}

/** AC-11: each line and the total, or "not allowed" with the first failing line, or a refusal of a malformed answer. */
export function score(level: MonoLevel, answer: unknown): Score {
  if (!isWellFormed(level, answer)) return { ok: false, reason: 'bad_answer' };
  const lines = linesOf(level, answer);
  const bad = lines.find((l) => l.state === 'over');
  if (bad) return { ok: false, reason: 'not_allowed', line: bad.index, lines };
  return { ok: true, lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}

export interface Optimum {
  readonly total: number;
  readonly answer: readonly number[];
}

/**
 * The lowest score of any allowed answer, by dynamic programming over end positions: best[j] is the least total of a
 * setting of words 1 to j whose last line ends at j. Among equal totals the earliest previous break wins, so the answer
 * is always the same. Null when no answer is allowed (a word wider than the column).
 */
export function optimum(level: MonoLevel): Optimum | null {
  const n = endPosition(level);
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const natural = naturalWidth(level, i, j);
      if (natural > level.width) break; // a longer line only gets wider
      if (best[i] === Infinity) continue;
      const cost = j === n ? 0 : (level.width - natural) ** 2;
      if (best[i] + cost <= best[j]) {
        best[j] = best[i] + cost;
        from[j] = i;
      }
    }
  }
  if (best[n] === Infinity) return null;
  const answer: number[] = [];
  for (let j = from[n]; j > 0; j = from[j]) answer.unshift(j);
  return { total: best[n], answer };
}

/**
 * The greedy setting: line by line, the furthest break position at which the line still fits, until the rest fits.
 * Null when a word alone is wider than the column.
 */
export function greedy(level: MonoLevel): number[] | null {
  const n = endPosition(level);
  const answer: number[] = [];
  let from = 0;
  while (naturalWidth(level, from, n) > level.width) {
    let to = from + 1;
    if (naturalWidth(level, from, to) > level.width) return null;
    while (to + 1 < n && naturalWidth(level, from, to + 1) <= level.width) to++;
    answer.push(to);
    from = to;
  }
  return answer;
}

export type Mark = 'optimal' | 'better' | 'set';

/** AC-13's mark: "Optimal" at the optimum, "Better than greedy" between, "Set" at greedy or worse. */
export function markOf(total: number, best: number, greedyTotal: number): Mark {
  if (total <= best) return 'optimal';
  if (total < greedyTotal) return 'better';
  return 'set';
}

export const MARK_TEXT: Record<Mark, string> = { optimal: 'Optimal', better: 'Better than greedy', set: 'Set' };

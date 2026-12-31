/**
 * The badness model of World 2 (SPEC section 3, "The scoring model"). Pure: no DOM, clock or randomness.
 *
 * Widths are integers in font units (1000 to the em for IBM Plex Serif). A paragraph of n boxes (words) has break
 * positions 1 to n - 1, as in World 1: position k is the glue after the k-th word. A line from position i to position
 * j holds words i + 1 to j; its natural width is their widths plus one space's width between each two (the glue at a
 * break is dropped); its stretch and shrink are those of its spaces.
 *
 * The ratio r is (W - natural) / stretch for a short line and (W - natural) / shrink for a long one. Below -1 the line
 * is overfull. Badness is min(10000, floor(100 |r|^3 + 0.5)), with only + - * / and Math.floor so that every engine
 * gets the same integer; over the tolerance the line is too loose (short) or too tight (long). Demerits are
 * (10 + badness)^2. A short line with no space has badness 10000; a long one with no space is overfull. The last line
 * stretches without limit (badness 0 when it fits) and shrinks as any line does.
 */
import type { Optimum, Score } from './mono';

/** The glue of every space: its natural width, how far it may stretch and how far it may shrink, in font units. */
export interface Glue {
  readonly width: number;
  readonly stretch: number;
  readonly shrink: number;
}

export interface BadnessLevel {
  readonly model: 'badness';
  /** The column width W, in font units. */
  readonly width: number;
  /** The words as shown, punctuation attached. */
  readonly words: readonly string[];
  /** Each word's width in font units: the sum of its glyphs' advance widths, kerning off. */
  readonly widths: readonly number[];
  readonly glue: Glue;
  /** The largest badness a line may have. */
  readonly tolerance: number;
  /** Font units to the em (to draw the widths). */
  readonly unitsPerEm: number;
}

/** TeX's fitness classes (section 3): shown in words beside a line; they cost nothing in World 2. */
export type Fitness = 'tight' | 'decent' | 'loose' | 'very loose';

/** `fits`: an allowed line before the last; `last`: the allowed last line; the rest are not allowed. */
export type BadnessState = 'fits' | 'last' | 'too_loose' | 'too_tight' | 'over';

export interface BadnessLine {
  readonly index: number;
  readonly from: number;
  readonly to: number;
  readonly words: readonly string[];
  readonly natural: number;
  /** W minus the natural width: positive when the line must stretch, negative when it must shrink. */
  readonly slack: number;
  /** The line's total stretch and shrink (its spaces'). */
  readonly stretch: number;
  readonly shrink: number;
  /** How far the spaces stretch (above 0) or shrink (below 0); +-Infinity for a line with no space that is not full. */
  readonly ratio: number;
  readonly badness: number;
  /** (10 + badness)^2. */
  readonly demerits: number;
  /** The demerits of an allowed line, Infinity otherwise. */
  readonly cost: number;
  readonly state: BadnessState;
  readonly fitness: Fitness;
}

/** TeX's line penalty, added to the badness before squaring. */
export const LINE_PENALTY = 10;
export const MAX_BADNESS = 10000;

/** Badness of a ratio: min(10000, floor(100 |r|^3 + 0.5)), with + - * / and Math.floor only. */
export function badnessOf(ratio: number): number {
  const a = ratio < 0 ? -ratio : ratio;
  const b = Math.floor(100 * a * a * a + 0.5);
  return b > MAX_BADNESS ? MAX_BADNESS : b;
}

export const demeritsOf = (badness: number): number => (LINE_PENALTY + badness) * (LINE_PENALTY + badness);

/** The paragraph's end position, n. */
export const endPosition = (level: BadnessLevel): number => level.words.length;

/** Natural width of the line from position `from` to position `to` (from < to). */
export function naturalWidth(level: BadnessLevel, from: number, to: number): number {
  let sum = (to - from - 1) * level.glue.width;
  for (let k = from; k < to; k++) sum += level.widths[k];
  return sum;
}

/** TeX's fitness class of a line with this ratio and badness. */
export function fitnessOf(ratio: number, badness: number): Fitness {
  if (ratio < 0) return badness > 12 ? 'tight' : 'decent';
  if (badness <= 12) return 'decent';
  return badness < 100 ? 'loose' : 'very loose';
}

/** The line from `from` to `to`, numbered `index`. */
export function lineOf(level: BadnessLevel, from: number, to: number, index: number): BadnessLine {
  const spaces = to - from - 1;
  const natural = naturalWidth(level, from, to);
  const slack = level.width - natural;
  const stretch = spaces * level.glue.stretch;
  const shrink = spaces * level.glue.shrink;
  const last = to === endPosition(level);
  let ratio: number;
  if (slack === 0) ratio = 0;
  else if (slack > 0) ratio = last ? 0 : stretch > 0 ? slack / stretch : Infinity;
  else ratio = shrink > 0 ? slack / shrink : -Infinity;
  const badness = badnessOf(ratio);
  let state: BadnessState;
  if (ratio < -1) state = 'over';
  else if (badness > level.tolerance) state = ratio < 0 ? 'too_tight' : 'too_loose';
  else state = last ? 'last' : 'fits';
  const demerits = demeritsOf(badness);
  const allowed = state === 'fits' || state === 'last';
  return {
    index,
    from,
    to,
    words: level.words.slice(from, to),
    natural,
    slack,
    stretch,
    shrink,
    ratio,
    badness,
    demerits,
    cost: allowed ? demerits : Infinity,
    state,
    fitness: fitnessOf(ratio, badness),
  };
}

/** True when `answer` is an array of ascending integers among the level's break positions (1 to n - 1). */
export function isWellFormed(level: BadnessLevel, answer: unknown): answer is number[] {
  if (!Array.isArray(answer)) return false;
  let prev = 0;
  for (const k of answer) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k <= prev || k >= endPosition(level)) return false;
    prev = k;
  }
  return true;
}

/** Every line of the setting with these breaks, the last one ending at the paragraph's end. Breaks must be well formed. */
export function linesOf(level: BadnessLevel, breaks: readonly number[]): BadnessLine[] {
  const lines: BadnessLine[] = [];
  let from = 0;
  for (const to of [...breaks, endPosition(level)]) {
    lines.push(lineOf(level, from, to, lines.length));
    from = to;
  }
  return lines;
}

/** Each line and the total demerits, or "not allowed" with the first failing line, or a refusal of a malformed answer. */
export function score(level: BadnessLevel, answer: unknown): Score<BadnessLine> {
  if (!isWellFormed(level, answer)) return { ok: false, reason: 'bad_answer' };
  const lines = linesOf(level, answer);
  const bad = lines.find((l) => l.cost === Infinity);
  if (bad) return { ok: false, reason: 'not_allowed', line: bad.index, lines };
  return { ok: true, lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}

/**
 * Whether no line ending at the same position and starting further left can be allowed: this one is already overfull
 * or too tight, and a longer line is only tighter. One more word makes the line longer by the word and a space, and
 * lets it shrink more by that space's shrink; so the line gets tighter only while a space shrinks by no more than its
 * own width. With glue that shrinks by more (no shipped level has it: `glueOf` shrinks by half), a too long line can
 * become allowed by taking another word, and nothing is cut short (R2.1-1).
 */
export const tooLongFromHere = (level: BadnessLevel, line: BadnessLine): boolean =>
  level.glue.shrink <= level.glue.width && (line.state === 'over' || line.state === 'too_tight');

/**
 * The lowest total of any allowed answer, by dynamic programming over end positions, as World 1's: among equal totals
 * the earliest previous break wins. Null when no answer is allowed.
 */
export function optimum(level: BadnessLevel): Optimum | null {
  const n = endPosition(level);
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const line = lineOf(level, i, j, 0);
      if (tooLongFromHere(level, line)) break;
      if (best[i] === Infinity || line.cost === Infinity) continue;
      if (best[i] + line.cost <= best[j]) {
        best[j] = best[i] + line.cost;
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
 * The greedy setting (section 3): line by line, the furthest break position at which the line's natural width is at
 * most W, until the rest fits at its natural width. It never shrinks a space. Null when a word alone is wider than W.
 */
export function greedy(level: BadnessLevel): number[] | null {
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

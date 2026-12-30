/**
 * The penalties model of World 3 (SPEC section 3, "Penalty terms"). Pure: no DOM, clock or randomness.
 *
 * It is World 2's badness model with hyphenation points. A paragraph is a list of parts: a word with no hyphenation
 * point is one part, a word with k points is k + 1 parts. A paragraph of n parts has break positions 1 to n - 1:
 * position k comes after the k-th part, and is either a space (between two words) or a hyphenation point (inside a
 * word). A line from position i to position j holds parts i + 1 to j; its natural width is their widths, plus one
 * space's width for each space inside it, plus the hyphen's width when it ends at a hyphenation point. Its stretch
 * and shrink are those of its spaces. Ratio, badness, tolerance and (10 + badness)^2 are World 2's.
 *
 * A line's demerits then add, each as its own named amount (the level's numbers; TeX's plain values unless a level
 * says otherwise, and a term a level does not use is 0):
 * - `hyphen`: the line ends at a hyphenation point, the penalty's square (50 squared);
 * - `doubleHyphen`: it and the line before both end at hyphenation points (10000);
 * - `finalHyphen`: it is the last line and the line before ends at a hyphenation point (5000);
 * - `fitness`: its fitness class and the line before's are more than one apart (10000); the line before the first
 *   counts as decent;
 * - `shortLast`: it is the last line and its natural width is under a quarter of W (2500), this game's own rule.
 *
 * Only `fitness` depends on more than the line's own two ends, so the optimum is a dynamic program over a break
 * position and the fitness class of the line that ends there.
 */
import { badnessOf, demeritsOf, fitnessOf, type BadnessLine, type Fitness, type Glue } from './badness';
import type { Optimum, Score } from './mono';

/** The numbers of the five terms. `hyphen` is the penalty p of a hyphenation point; the line adds p squared. */
export interface PenaltyTerms {
  readonly hyphen: number;
  readonly doubleHyphen: number;
  readonly finalHyphen: number;
  readonly fitness: number;
  readonly shortLast: number;
}

export type TermName = keyof PenaltyTerms;

/** TeX's plain values (\hyphenpenalty, \doublehyphendemerits, \finalhyphendemerits, \adjdemerits) and this game's 2500. */
export const TEX_TERMS: PenaltyTerms = { hyphen: 50, doubleHyphen: 10000, finalHyphen: 5000, fitness: 10000, shortLast: 2500 };

/** The order the terms are introduced in, and are listed in beside a line. */
export const TERM_ORDER: readonly TermName[] = ['hyphen', 'doubleHyphen', 'finalHyphen', 'fitness', 'shortLast'];

export interface PenaltyLevel {
  readonly model: 'penalties';
  /** The column width W, in font units. */
  readonly width: number;
  /** The parts as shown (a word with no hyphenation point is one part), punctuation attached. */
  readonly words: readonly string[];
  /** Each part's width in font units. */
  readonly widths: readonly number[];
  /** Index k (1 to n - 1) is true when position k is a hyphenation point, false when it is a space. */
  readonly hyphenAt: readonly boolean[];
  /** The hyphen's width in font units, added to a line that ends at a hyphenation point. */
  readonly hyphenWidth: number;
  readonly glue: Glue;
  readonly tolerance: number;
  readonly terms: PenaltyTerms;
  readonly unitsPerEm: number;
}

/** One named amount of a line's demerits. */
export interface Term {
  readonly term: TermName;
  readonly amount: number;
}

export interface PenaltyLine extends BadnessLine {
  /** The line ends at a hyphenation point, and is drawn with a hyphen counted in its width. */
  readonly hyphen: boolean;
  /** The terms that apply to this line, each above 0, in TERM_ORDER. `cost` is `demerits` plus these, when allowed. */
  readonly terms: readonly Term[];
}

/** TeX's numbering of the fitness classes: neighbours more than one apart pay the fitness term. */
export const FITNESS_CLASS: Readonly<Record<Fitness, number>> = { 'very loose': 0, loose: 1, decent: 2, tight: 3 };
const CLASSES: readonly Fitness[] = ['very loose', 'loose', 'decent', 'tight'];

export const endPosition = (level: PenaltyLevel): number => level.words.length;

/** Whether position k is a hyphenation point (the start and the end are not). */
export const isHyphenPoint = (level: PenaltyLevel, k: number): boolean => k > 0 && k < endPosition(level) && level.hyphenAt[k] === true;

/** The spaces inside the line from `from` to `to`. */
function spacesIn(level: PenaltyLevel, from: number, to: number): number {
  let s = 0;
  for (let k = from + 1; k < to; k++) if (!level.hyphenAt[k]) s++;
  return s;
}

/** Natural width of the line from `from` to `to` (from < to), with the hyphen when it ends at a hyphenation point. */
export function naturalWidth(level: PenaltyLevel, from: number, to: number): number {
  let sum = spacesIn(level, from, to) * level.glue.width;
  for (let k = from; k < to; k++) sum += level.widths[k];
  return isHyphenPoint(level, to) ? sum + level.hyphenWidth : sum;
}

/**
 * The terms of the line from `from` to `to` whose line before has fitness class `prev` (decent for the first line),
 * given its own fitness and natural width.
 */
function termsOf(level: PenaltyLevel, from: number, to: number, fitness: Fitness, prev: Fitness, natural: number): Term[] {
  const t = level.terms;
  const last = to === endPosition(level);
  const endsHyphen = isHyphenPoint(level, to);
  const afterHyphen = isHyphenPoint(level, from);
  const amounts: Record<TermName, number> = {
    hyphen: endsHyphen ? t.hyphen * t.hyphen : 0,
    doubleHyphen: endsHyphen && afterHyphen ? t.doubleHyphen : 0,
    finalHyphen: last && afterHyphen ? t.finalHyphen : 0,
    fitness: Math.abs(FITNESS_CLASS[fitness] - FITNESS_CLASS[prev]) > 1 ? t.fitness : 0,
    shortLast: last && natural * 4 < level.width ? t.shortLast : 0,
  };
  return TERM_ORDER.filter((name) => amounts[name] > 0).map((name) => ({ term: name, amount: amounts[name] }));
}

/** The line from `from` to `to`, numbered `index`, after a line of fitness class `prev` (decent before the first). */
export function lineOf(level: PenaltyLevel, from: number, to: number, index: number, prev: Fitness = 'decent'): PenaltyLine {
  const spaces = spacesIn(level, from, to);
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
  let state: BadnessLine['state'];
  if (ratio < -1) state = 'over';
  else if (badness > level.tolerance) state = ratio < 0 ? 'too_tight' : 'too_loose';
  else state = last ? 'last' : 'fits';
  const demerits = demeritsOf(badness);
  const fitness = fitnessOf(ratio, badness);
  const terms = termsOf(level, from, to, fitness, prev, natural);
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
    cost: allowed ? terms.reduce((s, x) => s + x.amount, demerits) : Infinity,
    state,
    fitness,
    hyphen: isHyphenPoint(level, to),
    terms,
  };
}

/** True when `answer` is an array of ascending integers among the level's break positions (1 to n - 1). */
export function isWellFormed(level: PenaltyLevel, answer: unknown): answer is number[] {
  if (!Array.isArray(answer)) return false;
  let prev = 0;
  for (const k of answer) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k <= prev || k >= endPosition(level)) return false;
    prev = k;
  }
  return true;
}

/** Every line of the setting with these breaks, each after the one before it. Breaks must be well formed. */
export function linesOf(level: PenaltyLevel, breaks: readonly number[]): PenaltyLine[] {
  const lines: PenaltyLine[] = [];
  let from = 0;
  let prev: Fitness = 'decent';
  for (const to of [...breaks, endPosition(level)]) {
    const line = lineOf(level, from, to, lines.length, prev);
    lines.push(line);
    prev = line.fitness;
    from = to;
  }
  return lines;
}

/** Each line and the total demerits, or "not allowed" with the first failing line, or a refusal of a malformed answer. */
export function score(level: PenaltyLevel, answer: unknown): Score<PenaltyLine> {
  if (!isWellFormed(level, answer)) return { ok: false, reason: 'bad_answer' };
  const lines = linesOf(level, answer);
  const bad = lines.find((l) => l.cost === Infinity);
  if (bad) return { ok: false, reason: 'not_allowed', line: bad.index, lines };
  return { ok: true, lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}

/**
 * Whether no line ending at the same position and starting further left can be allowed. Taking one more part makes
 * a line longer by the part (and a space's width, when a space comes with it) and lets it shrink more by at most that
 * space's shrink, so an overfull or too tight line only gets tighter, as long as a space shrinks by no more than its
 * own width (R2.1-1). With glue that shrinks by more, nothing is cut short.
 */
export function tooLongFromHere(level: PenaltyLevel, line: BadnessLine): boolean {
  return level.glue.shrink <= level.glue.width && (line.state === 'over' || line.state === 'too_tight');
}

/** A state of the dynamic program: a line ends at `position` with this fitness class. */
export interface PenaltyCandidate {
  /** Where the line starts, and the fitness class of the line that ends there (decent at the start). */
  readonly from: number;
  readonly fromFitness: Fitness;
  /** The line, its terms counted after a line of class `fromFitness`. */
  readonly line: PenaltyLine;
  /** The best total up to (`from`, `fromFitness`) plus this line's cost. */
  readonly total: number;
  readonly best: boolean;
}

export interface PenaltyRow {
  readonly position: number;
  readonly fitness: Fitness;
  /** The line ending here ends at a hyphenation point. */
  readonly hyphen: boolean;
  /** The best total of a setting of the parts up to here whose last line ends here with this class. */
  readonly total: number;
  readonly from: number;
  readonly fromFitness: Fitness;
  readonly onPath: boolean;
  /** Every allowed line of this class ending here, from every reachable state, nearest start first. */
  readonly candidates: readonly PenaltyCandidate[];
}

export interface PenaltyTable {
  readonly rows: readonly PenaltyRow[];
  readonly answer: readonly number[];
  readonly total: number;
}

const START = FITNESS_CLASS.decent;

/**
 * The dynamic program over states (position, fitness class of the line ending there), written out. For each end
 * position j, from j - 1 leftwards, every allowed line from i to j is tried after every reachable state at i; among
 * equal totals the earliest start wins, then the earlier class in TeX's numbering (very loose first). At the end the
 * least total over the four classes wins (the same order on a tie). Null when no answer is allowed.
 */
export function table(level: PenaltyLevel): PenaltyTable | null {
  const n = endPosition(level);
  const best = Array.from({ length: n + 1 }, () => [Infinity, Infinity, Infinity, Infinity]);
  const from = Array.from({ length: n + 1 }, () => [-1, -1, -1, -1]);
  const fromClass = Array.from({ length: n + 1 }, () => [-1, -1, -1, -1]);
  const found: PenaltyCandidate[][][] = Array.from({ length: n + 1 }, () => [[], [], [], []]);
  best[0][START] = 0;
  for (let j = 1; j <= n; j++) {
    const lists: Omit<PenaltyCandidate, 'best'>[][] = [[], [], [], []];
    for (let i = j - 1; i >= 0; i--) {
      const plain = lineOf(level, i, j, 0);
      if (tooLongFromHere(level, plain)) break;
      if (plain.cost === Infinity) continue;
      const c = FITNESS_CLASS[plain.fitness];
      for (let p = 3; p >= 0; p--) {
        if (best[i][p] === Infinity) continue;
        const line = lineOf(level, i, j, 0, CLASSES[p]);
        const total = best[i][p] + line.cost;
        lists[c].push({ from: i, fromFitness: CLASSES[p], line, total });
        // Going leftwards and from the tightest class down, `<=` leaves the earliest start, then the loosest class.
        if (total <= best[j][c]) {
          best[j][c] = total;
          from[j][c] = i;
          fromClass[j][c] = p;
        }
      }
    }
    for (let c = 0; c < 4; c++)
      found[j][c] = lists[c].map((x) => ({ ...x, best: x.from === from[j][c] && FITNESS_CLASS[x.fromFitness] === fromClass[j][c] }));
  }
  let endClass = -1;
  for (let c = 0; c < 4; c++) if (best[n][c] < (endClass < 0 ? Infinity : best[n][endClass])) endClass = c;
  if (endClass < 0) return null;
  const onPath = new Set<string>([`${n}:${endClass}`]);
  const answer: number[] = [];
  for (let j = from[n][endClass], c = fromClass[n][endClass]; j > 0; ) {
    answer.unshift(j);
    onPath.add(`${j}:${c}`);
    const pj = from[j][c];
    c = fromClass[j][c];
    j = pj;
  }
  const rows: PenaltyRow[] = [];
  for (let j = 1; j <= n; j++)
    for (let c = 0; c < 4; c++) {
      if (best[j][c] === Infinity) continue;
      rows.push({
        position: j,
        fitness: CLASSES[c],
        hyphen: isHyphenPoint(level, j),
        total: best[j][c],
        from: from[j][c],
        fromFitness: CLASSES[fromClass[j][c]],
        onPath: onPath.has(`${j}:${c}`),
        candidates: found[j][c],
      });
    }
  return { rows, answer, total: best[n][endClass] };
}

/** The lowest total of any allowed answer, with an answer that scores it; null when no answer is allowed. */
export function optimum(level: PenaltyLevel): Optimum | null {
  const t = table(level);
  return t ? { total: t.total, answer: [...t.answer] } : null;
}

/**
 * The greedy setting (section 3): line by line, the furthest break position, hyphenation points included, at which
 * the line's natural width (with its hyphen) is at most W, until the rest fits at its natural width. It never
 * shrinks a space. Null when no position fits.
 */
export function greedy(level: PenaltyLevel): number[] | null {
  const n = endPosition(level);
  const answer: number[] = [];
  let from = 0;
  while (naturalWidth(level, from, n) > level.width) {
    let to = -1;
    for (let k = from + 1; k < n; k++) {
      // Without its hyphen the line only grows with k: once that is over W, no later position fits.
      if (naturalWidth(level, from, k) - (isHyphenPoint(level, k) ? level.hyphenWidth : 0) > level.width) break;
      if (naturalWidth(level, from, k) <= level.width) to = k;
    }
    if (to < 0) return null;
    answer.push(to);
    from = to;
  }
  return answer;
}

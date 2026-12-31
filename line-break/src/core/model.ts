/**
 * One face for every scoring model: the page, the editor, progress and the function call these, and each call goes to
 * the level's own model (World 1's monospace, World 2's badness or World 3's penalties). Pure. Also the
 * dynamic-programming table of the reveal (AC-46, AC-47, AC-59), built from the same lines the scorer scores.
 */
import * as mono from './mono';
import * as bad from './badness';
import * as pen from './penalties';
import type { MonoLevel, Line, Optimum, Score } from './mono';
import type { BadnessLevel, BadnessLine, Fitness } from './badness';
import type { PenaltyLevel, PenaltyLine } from './penalties';

export type Scoring = MonoLevel | BadnessLevel | PenaltyLevel;
export type AnyLine = Line | BadnessLine | PenaltyLine;
/** A level set in a proportional font with glue that stretches and shrinks: Worlds 2 and 3. */
export type Typeset = BadnessLevel | PenaltyLevel;
export type { Optimum, Score } from './mono';
export { markOf, MARK_TEXT, type Mark } from './mono';

export const isBadness = (s: Scoring): s is BadnessLevel => s.model === 'badness';
export const isPenalties = (s: Scoring): s is PenaltyLevel => s.model === 'penalties';
export const isTypeset = (s: Scoring): s is Typeset => s.model !== 'mono';
/** A line of World 2 or World 3 (it has a badness). */
export const isBadnessLine = (l: AnyLine): l is BadnessLine => 'badness' in l;
/** A line of World 3 (it has penalty terms). */
export const isPenaltyLine = (l: AnyLine): l is PenaltyLine => 'terms' in l;

export const endPosition = (s: Scoring): number => s.words.length;

export const naturalWidth = (s: Scoring, from: number, to: number): number =>
  isPenalties(s) ? pen.naturalWidth(s, from, to) : isBadness(s) ? bad.naturalWidth(s, from, to) : mono.naturalWidth(s, from, to);

/** A word's (in World 3, a part's) width in the level's units (characters or font units). */
export const advance = (s: Scoring, word: number): number => (isTypeset(s) ? s.widths[word] : s.lengths[word]);

/** A space's natural width in the level's units. */
export const spaceWidth = (s: Scoring): number => (isTypeset(s) ? s.glue.width : 1);

/** Whether break position k is a hyphenation point inside a word (only in World 3). */
export const isHyphenPoint = (s: Scoring, k: number): boolean => isPenalties(s) && pen.isHyphenPoint(s, k);

/** What comes between part k - 1 and part k as drawn at natural width: a space, or nothing at a hyphenation point. */
export const gapBefore = (s: Scoring, k: number): number => (isHyphenPoint(s, k) ? 0 : spaceWidth(s));

/**
 * The text of the parts from position `from` to position `to` as drawn: words with a space between them, a word's
 * parts joined, and a hyphen when it ends at a hyphenation point.
 */
export function lineText(s: Scoring, from: number, to: number): string {
  let t = '';
  for (let k = from; k < to; k++) t += (k > from && !isHyphenPoint(s, k) ? ' ' : '') + s.words[k];
  return isHyphenPoint(s, to) ? `${t}-` : t;
}

/** The whole word that part `i` (0-based) belongs to: in Worlds 1 and 2 the word itself. */
export function wordAround(s: Scoring, i: number): string {
  let a = i;
  let b = i + 1;
  while (isHyphenPoint(s, a)) a--;
  while (isHyphenPoint(s, b)) b++;
  return s.words.slice(a, b).join('');
}

const isLetter = (c: string) => /\p{L}/u.test(c);

/**
 * A word or a part without the punctuation before and after its letters (R4.1-3), for the hyphen-point announcements:
 * "“Whenever," is read as "Whenever". `keepEnd` keeps the end as it is (a part that ends in its hyphen). Two index
 * walks, so a long run of marks costs its length once.
 */
export function bareWord(text: string, keepEnd = false): string {
  const chars = [...text];
  let a = 0;
  let b = chars.length;
  while (a < b && !isLetter(chars[a])) a++;
  if (!keepEnd) while (b > a && !isLetter(chars[b - 1])) b--;
  return a < b ? chars.slice(a, b).join('') : text;
}

/** The line from `from` to `to`; in World 3 its terms are counted after a line of class `prev` (decent by default). */
export const lineOf = (s: Scoring, from: number, to: number, index: number, prev: Fitness = 'decent'): AnyLine =>
  isPenalties(s) ? pen.lineOf(s, from, to, index, prev) : isBadness(s) ? bad.lineOf(s, from, to, index) : mono.lineOf(s, from, to, index);

export const isWellFormed = (s: Scoring, answer: unknown): answer is number[] =>
  isPenalties(s) ? pen.isWellFormed(s, answer) : isBadness(s) ? bad.isWellFormed(s, answer) : mono.isWellFormed(s, answer);

export const linesOf = (s: Scoring, breaks: readonly number[]): AnyLine[] =>
  isPenalties(s) ? pen.linesOf(s, breaks) : isBadness(s) ? bad.linesOf(s, breaks) : mono.linesOf(s, breaks);

export const score = (s: Scoring, answer: unknown): Score<AnyLine> =>
  isPenalties(s) ? pen.score(s, answer) : isBadness(s) ? bad.score(s, answer) : mono.score(s, answer);

export const optimum = (s: Scoring): Optimum | null => (isPenalties(s) ? pen.optimum(s) : isBadness(s) ? bad.optimum(s) : mono.optimum(s));

export const greedy = (s: Scoring): number[] | null => (isPenalties(s) ? pen.greedy(s) : isBadness(s) ? bad.greedy(s) : mono.greedy(s));

/** An allowed line: it costs a finite amount. */
export const allowed = (l: AnyLine): boolean => l.cost !== Infinity;

/** No line ending at the same place but starting further left can be allowed (World 1 and World 2's table). */
const tooLongFromHere = (s: MonoLevel | BadnessLevel, l: AnyLine): boolean =>
  isBadness(s) && isBadnessLine(l) ? bad.tooLongFromHere(s, l) : l.state === 'over';

/** A line that could end at a position: where it starts, its cost, the total through it, and whether it is the best. */
export interface Candidate {
  readonly from: number;
  /** World 3: the fitness class of the line that ends at `from` (decent at the start). */
  readonly fromFitness?: Fitness;
  readonly line: AnyLine;
  /** The best total up to `from` plus this line's cost. */
  readonly total: number;
  readonly best: boolean;
}

/** One row of the table: a break position (or the paragraph's end) that some allowed setting reaches. */
export interface TableRow {
  readonly position: number;
  /** The word the line ends with. */
  readonly word: string;
  /** The best total of a setting of the words up to here whose last line ends here. */
  readonly total: number;
  /** Where that setting's last line starts (0: the paragraph's start). */
  readonly from: number;
  readonly onPath: boolean;
  /**
   * World 3: a row is a position and the fitness class of the line ending there, since the next line's fitness term
   * depends on it; whether that line ends at a hyphenation point; and the class of the row it was reached from.
   */
  readonly fitness?: Fitness;
  readonly hyphen?: boolean;
  readonly fromFitness?: Fitness;
  /** Every allowed line ending here from a reachable start, nearest start first. */
  readonly candidates: readonly Candidate[];
}

export interface DpTable {
  readonly rows: readonly TableRow[];
  /** The optimal answer, followed back through `from` from the end. */
  readonly answer: readonly number[];
  readonly total: number;
}

/**
 * The dynamic program written out position by position (AC-46): for each reachable position, the lines that could end
 * there with their costs, the best (the least total; among equal totals the earliest start, as the scorer's optimum),
 * and the path back from the end. Null when no answer is allowed.
 */
export function dpTable(s: Scoring): DpTable | null {
  if (isPenalties(s)) return penaltyTable(s);
  const n = endPosition(s);
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  const found: Candidate[][] = Array.from({ length: n + 1 }, () => []);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    const list: { from: number; line: AnyLine; total: number }[] = [];
    for (let i = j - 1; i >= 0; i--) {
      const line = lineOf(s, i, j, 0);
      if (tooLongFromHere(s, line)) break;
      if (best[i] === Infinity || !allowed(line)) continue;
      const total = best[i] + line.cost;
      list.push({ from: i, line, total });
      if (total <= best[j]) {
        best[j] = total;
        from[j] = i;
      }
    }
    found[j] = list.map((c) => ({ ...c, best: c.from === from[j] }));
  }
  if (best[n] === Infinity) return null;
  const path = new Set<number>([n]);
  const answer: number[] = [];
  for (let j = from[n]; j > 0; j = from[j]) {
    answer.unshift(j);
    path.add(j);
  }
  const rows: TableRow[] = [];
  for (let j = 1; j <= n; j++) {
    if (best[j] === Infinity) continue;
    rows.push({ position: j, word: s.words[j - 1], total: best[j], from: from[j], onPath: path.has(j), candidates: found[j] });
  }
  return { rows, answer, total: best[n] };
}

/** World 3's table (AC-59): one row for each reachable position and fitness class, as `penalties.table` finds them. */
function penaltyTable(s: PenaltyLevel): DpTable | null {
  const t = pen.table(s);
  if (!t) return null;
  return {
    total: t.total,
    answer: t.answer,
    rows: t.rows.map((r) => ({
      position: r.position,
      word: s.words[r.position - 1],
      total: r.total,
      from: r.from,
      onPath: r.onPath,
      fitness: r.fitness,
      hyphen: r.hyphen,
      fromFitness: r.fromFitness,
      candidates: r.candidates,
    })),
  };
}

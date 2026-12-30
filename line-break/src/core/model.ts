/**
 * One face for every scoring model: the page, the editor, progress and the function call these, and each call goes to
 * the level's own model (World 1's monospace or World 2's badness). Pure. Also the dynamic-programming table of the
 * reveal (AC-46, AC-47), built from the same lines the scorer scores.
 */
import * as mono from './mono';
import * as bad from './badness';
import type { MonoLevel, Line, Optimum, Score } from './mono';
import type { BadnessLevel, BadnessLine } from './badness';

export type Scoring = MonoLevel | BadnessLevel;
export type AnyLine = Line | BadnessLine;
export type { Optimum, Score } from './mono';
export { markOf, MARK_TEXT, type Mark } from './mono';

export const isBadness = (s: Scoring): s is BadnessLevel => s.model === 'badness';
export const isBadnessLine = (l: AnyLine): l is BadnessLine => 'badness' in l;

export const endPosition = (s: Scoring): number => s.words.length;

export const naturalWidth = (s: Scoring, from: number, to: number): number =>
  isBadness(s) ? bad.naturalWidth(s, from, to) : mono.naturalWidth(s, from, to);

/** A word's width in the level's units (characters or font units). */
export const advance = (s: Scoring, word: number): number => (isBadness(s) ? s.widths[word] : s.lengths[word]);

/** A space's natural width in the level's units. */
export const spaceWidth = (s: Scoring): number => (isBadness(s) ? s.glue.width : 1);

export const lineOf = (s: Scoring, from: number, to: number, index: number): AnyLine =>
  isBadness(s) ? bad.lineOf(s, from, to, index) : mono.lineOf(s, from, to, index);

export const isWellFormed = (s: Scoring, answer: unknown): answer is number[] =>
  isBadness(s) ? bad.isWellFormed(s, answer) : mono.isWellFormed(s, answer);

export const linesOf = (s: Scoring, breaks: readonly number[]): AnyLine[] =>
  isBadness(s) ? bad.linesOf(s, breaks) : mono.linesOf(s, breaks);

export const score = (s: Scoring, answer: unknown): Score<AnyLine> => (isBadness(s) ? bad.score(s, answer) : mono.score(s, answer));

export const optimum = (s: Scoring): Optimum | null => (isBadness(s) ? bad.optimum(s) : mono.optimum(s));

export const greedy = (s: Scoring): number[] | null => (isBadness(s) ? bad.greedy(s) : mono.greedy(s));

/** An allowed line: it costs a finite amount. */
export const allowed = (l: AnyLine): boolean => l.cost !== Infinity;

/** No line ending at the same place but starting further left can be allowed. */
const tooLongFromHere = (l: AnyLine): boolean => (isBadnessLine(l) ? bad.tooLongFromHere(l) : l.state === 'over');

/** A line that could end at a position: where it starts, its cost, the total through it, and whether it is the best. */
export interface Candidate {
  readonly from: number;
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
  const n = endPosition(s);
  const best = new Array<number>(n + 1).fill(Infinity);
  const from = new Array<number>(n + 1).fill(-1);
  const found: Candidate[][] = Array.from({ length: n + 1 }, () => []);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    const list: { from: number; line: AnyLine; total: number }[] = [];
    for (let i = j - 1; i >= 0; i--) {
      const line = lineOf(s, i, j, 0);
      if (tooLongFromHere(line)) break;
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

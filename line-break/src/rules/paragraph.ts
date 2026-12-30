/**
 * The rule's `p` (AC-62): what a rule may ask about the paragraph it sets. Pure.
 *
 * - `p.n`: the number of the paragraph's end position (break positions are 1 to n - 1).
 * - `p.width`: the column, in font units.
 * - `p.line(i, j)`: the line from position i to position j (0 <= i < j <= n): `allowed`, its own `demerits` ((10 +
 *   badness)^2, plus the hyphen's term when it ends at a hyphenation point and the short last line's term when it is
 *   a short last line; Infinity when not allowed), its `fitness` class (TeX's numbers: 0 very loose, 1 loose, 2
 *   decent, 3 tight), whether it ends in a `hyphen`, and its natural `width` (with the hyphen). `p.line(0, 0)` is the
 *   line before the first: allowed, no demerits, decent, no hyphen, width 0.
 * - `p.join(before, after)`: the demerits between two neighbouring lines (`before` ends where `after` starts): two
 *   hyphens in a row, a hyphen before the last line, and neighbours whose fitness classes are more than one apart.
 *
 * So a setting's total is, line by line, `p.line(i, j).demerits + p.join(previous line, this line)`, starting after
 * `p.line(0, 0)`: the same number the scorer (src/core/penalties.ts) gives, which test/rules.test.ts checks. A line's
 * facts are worked out from running sums, so each `p.line` takes the same short time whatever the line's length, and
 * one step stays one short piece of work (AC-64).
 */
import { badnessOf, demeritsOf, fitnessOf } from '../core/badness';
import { FITNESS_CLASS, isHyphenPoint, type PenaltyLevel } from '../core/penalties';

/** One line as a rule sees it. Read-only; `from` and `to` are kept for `p.join` and are not readable by a rule. */
export class LineRecord {
  constructor(
    readonly from: number,
    readonly to: number,
    readonly allowed: boolean,
    readonly demerits: number,
    readonly fitness: number,
    readonly hyphen: boolean,
    readonly width: number,
  ) {
    Object.freeze(this);
  }
}

/** The names a rule may read on a line (test/rules-language.test.ts and the reference on `#/rules` list them). */
export const LINE_FIELDS = ['allowed', 'demerits', 'fitness', 'hyphen', 'width'] as const;
export type LineField = (typeof LINE_FIELDS)[number];

export class RuleParagraph {
  readonly n: number;
  readonly width: number;
  private readonly sumWidths: number[];
  private readonly sumSpaces: number[];
  static readonly BEFORE_FIRST = new LineRecord(0, 0, true, 0, FITNESS_CLASS.decent, false, 0);

  constructor(readonly level: PenaltyLevel) {
    this.n = level.words.length;
    this.width = level.width;
    this.sumWidths = [0];
    for (let k = 0; k < this.n; k++) this.sumWidths.push(this.sumWidths[k] + level.widths[k]);
    // sumSpaces[m]: the spaces among positions 1 to m.
    this.sumSpaces = [0];
    for (let m = 1; m < this.n; m++) this.sumSpaces.push(this.sumSpaces[m - 1] + (level.hyphenAt[m] ? 0 : 1));
  }

  /** Whether (i, j) names a line: 0 <= i < j <= n, both whole numbers, or the line before the first, (0, 0). */
  validLine(i: unknown, j: unknown): boolean {
    return typeof i === 'number' && typeof j === 'number' && Number.isInteger(i) && Number.isInteger(j) && i >= 0 && j <= this.n && (i < j || (i === 0 && j === 0));
  }

  /** The line from i to j; the caller has checked `validLine(i, j)`. */
  line(i: number, j: number): LineRecord {
    if (i === 0 && j === 0) return RuleParagraph.BEFORE_FIRST;
    const level = this.level;
    const spaces = this.sumSpaces[j - 1] - this.sumSpaces[i];
    const endsHyphen = isHyphenPoint(level, j);
    const natural = this.sumWidths[j] - this.sumWidths[i] + spaces * level.glue.width + (endsHyphen ? level.hyphenWidth : 0);
    const slack = level.width - natural;
    const last = j === this.n;
    // The ratio, badness and state exactly as src/core/penalties.ts `lineOf` works them out.
    let ratio: number;
    if (slack === 0) ratio = 0;
    else if (slack > 0) ratio = last ? 0 : spaces > 0 ? slack / (spaces * level.glue.stretch) : Infinity;
    else ratio = spaces > 0 ? slack / (spaces * level.glue.shrink) : -Infinity;
    const badness = badnessOf(ratio);
    const allowed = ratio >= -1 && badness <= level.tolerance;
    const fitness = FITNESS_CLASS[fitnessOf(ratio, badness)];
    let demerits = Infinity;
    if (allowed) {
      demerits = demeritsOf(badness);
      if (endsHyphen) demerits += level.terms.hyphen * level.terms.hyphen;
      if (last && natural * 4 < level.width) demerits += level.terms.shortLast;
    }
    return new LineRecord(i, j, allowed, demerits, fitness, endsHyphen, natural);
  }

  /** Whether `after` starts where `before` ends. */
  neighbours(before: LineRecord, after: LineRecord): boolean {
    return before.to === after.from && !(after.from === 0 && after.to === 0);
  }

  /** The demerits between two neighbouring lines; the caller has checked `neighbours`. */
  join(before: LineRecord, after: LineRecord): number {
    const t = this.level.terms;
    let d = 0;
    if (before.hyphen && after.hyphen) d += t.doubleHyphen;
    if (before.hyphen && after.to === this.n) d += t.finalHyphen;
    if (Math.abs(after.fitness - before.fitness) > 1) d += t.fitness;
    return d;
  }
}

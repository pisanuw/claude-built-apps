/**
 * What a shared result says (AC-72, AC-73), pure: the facts of a reveal or a submitted rule, the share text made from
 * them, and how full each line was for the picture. The text holds "Line Break", the level (or "World 4"), the score,
 * the optimum, "Better than N% of players" when there is a histogram, and the level's link; never a break position
 * and never a word of the paragraph (a level is named by its world and number, not its title, since a title can echo
 * the paragraph).
 */
import { binOf, binsOf, type Bin, type ScoreCount } from './histogram';
import { APP_ORIGIN } from './hosts';

export interface ShareHistogram {
  readonly optimum: number;
  readonly greedy: number;
  readonly scores: readonly ScoreCount[];
  /** The player's counted score, marked in the picture's histogram. */
  readonly you: number;
  readonly betterThan: number;
}

export interface ShareFacts {
  /** "World 1, level 3", or "World 4". */
  readonly what: string;
  /** The level's (or World 4's) own address. */
  readonly link: string;
  readonly score: number;
  readonly optimum: number;
  /** "demerits" from World 2 on; nothing for World 1's costs. */
  readonly unit: string | null;
  /** World 4: the steps the run took. */
  readonly steps?: number;
  /** For each paragraph (one for a level, ten for World 4), how full each line was, from 0 to 1. */
  readonly fullness: readonly (readonly number[])[];
  /** The histogram, when there is one with the player's counted answer in it. */
  readonly histogram: ShareHistogram | null;
}

const num = (n: number) => n.toLocaleString('en-US');

/** A level's address on the live site. */
export const levelLink = (id: string): string => `${APP_ORIGIN}/#/level/${id}`;
export const RULES_LINK = `${APP_ORIGIN}/#/rules`;

/** The line widths of a setting as shares of the column: each line's natural width over W, from 0 to 1. */
export function fullnessOf(lines: readonly { readonly natural: number }[], width: number): number[] {
  return lines.map((l) => Math.max(0, Math.min(1, width > 0 ? l.natural / width : 0)));
}

export function shareText(f: ShareFacts): string {
  const unit = f.unit ? ` ${f.unit}` : '';
  const steps = f.steps !== undefined ? ` in ${num(f.steps)} steps` : '';
  const better = f.histogram ? ` Better than ${f.histogram.betterThan}% of players.` : '';
  const mark = f.score === f.optimum ? ' Optimal!' : '';
  return `Line Break, ${f.what}: ${num(f.score)}${unit}${steps}; the best possible is ${num(f.optimum)}.${mark}${better} ${f.link}`;
}

/** The histogram's ten bins and the player's bin, for the picture. */
export function pictureBins(hist: ShareHistogram): { bins: Bin[]; you: number } {
  return { bins: binsOf(hist.optimum, hist.greedy, hist.scores), you: binOf(hist.optimum, hist.greedy, hist.you) };
}

/** The file name of the picture. */
export const pictureName = (f: ShareFacts): string => `line-break-${f.what.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`;

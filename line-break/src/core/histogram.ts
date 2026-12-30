/**
 * The score histogram of a level (AC-16), pure: the optimum o, the greedy score g and the scores of every counted
 * answer go in; ten bins come out. With w = ceil((max(g, o + 8) - o) / 8), bin 0 holds the scores equal to o, bin k
 * (1 to 8) those above o + (k - 1)w up to o + kw, and bin 9 those above o + 8w. "Better than N%" is the share of
 * answers with a strictly higher score, rounded down. The page and the function both use it.
 */

export interface Bin {
  /** 0 to 9. */
  readonly index: number;
  /** The lowest score the bin holds (bin 0: o; bin k: o + (k - 1)w + 1; bin 9: o + 8w + 1). */
  readonly from: number;
  /** The highest score the bin holds, or null for bin 9, which has no top. */
  readonly to: number | null;
  readonly count: number;
}

/** A score and how many answers have it. */
export interface ScoreCount {
  readonly score: number;
  readonly count: number;
}

export const BIN_COUNT = 10;

/** The width of bins 1 to 8. */
export const binWidth = (optimum: number, greedy: number): number => Math.ceil((Math.max(greedy, optimum + 8) - optimum) / 8);

/** The bin a score falls in. Scores are never below the optimum; one below is put in bin 0 all the same. */
export function binOf(optimum: number, greedy: number, score: number): number {
  if (score <= optimum) return 0;
  const w = binWidth(optimum, greedy);
  const k = Math.ceil((score - optimum) / w);
  return Math.min(k, 9);
}

/** The ten bins, with their ranges and the number of answers in each. */
export function binsOf(optimum: number, greedy: number, scores: readonly ScoreCount[]): Bin[] {
  const w = binWidth(optimum, greedy);
  const counts = new Array<number>(BIN_COUNT).fill(0);
  for (const s of scores) counts[binOf(optimum, greedy, s.score)] += s.count;
  return counts.map((count, index) => ({
    index,
    from: index === 0 ? optimum : optimum + (index - 1) * w + 1,
    to: index === 0 ? optimum : index === 9 ? null : optimum + index * w,
    count,
  }));
}

/** "Better than N%": floor(100 * answers with a strictly higher score / all answers); 0 when there are none. */
export function betterThan(score: number, scores: readonly ScoreCount[]): number {
  let all = 0;
  let higher = 0;
  for (const s of scores) {
    all += s.count;
    if (s.score > score) higher += s.count;
  }
  return all === 0 ? 0 : Math.floor((100 * higher) / all);
}

/** The bin's range in words: "85", "86 to 97", "over 181". */
export function rangeText(bin: Bin): string {
  return rangeTextWith(bin, String);
}

/** A bin's range with its numbers written by `fmt` (World 4 groups their digits). */
export function rangeTextWith(bin: Bin, fmt: (n: number) => string): string {
  if (bin.to === null) return `over ${fmt(bin.from - 1)}`;
  return bin.from === bin.to ? fmt(bin.from) : `${fmt(bin.from)} to ${fmt(bin.to)}`;
}

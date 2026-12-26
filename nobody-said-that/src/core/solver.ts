/**
 * The solver (AC-4): the fewest lines to cross out so that the AI says one of the lines left. It tries every set of
 * 1 line, then of 2, 3 and 4, and stops at the first size that solves; beyond 4 it answers "more than 4".
 */
import { solves } from './judge';

/** The largest set the solver tries. */
export const MAX_CROSSED = 4;

export type Fewest = { best: number; sets: number[][] } | { best: 'more than 4'; sets: [] };

/** Every set of `size` numbers from 1 to `n`, each ascending, in lexicographic order. */
export function combinations(n: number, size: number): number[][] {
  const out: number[][] = [];
  const walk = (from: number, chosen: number[]) => {
    if (chosen.length === size) {
      out.push(chosen);
      return;
    }
    for (let i = from; i <= n - (size - chosen.length) + 1; i++) walk(i + 1, [...chosen, i]);
  };
  walk(1, []);
  return out;
}

/** The fewest lines to cross out and every set of that size that solves (line numbers from 1). */
export function fewest(lines: readonly string[], start: string): Fewest {
  for (let size = 1; size <= Math.min(MAX_CROSSED, lines.length); size++) {
    const sets = combinations(lines.length, size).filter((set) => solves(lines, start, new Set(set)));
    if (sets.length > 0) return { best: size, sets };
  }
  return { best: 'more than 4', sets: [] };
}

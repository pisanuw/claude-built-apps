/**
 * The sort that counts (SPEC section 4, "The sort"): quicksort with the median of three and a stable partition, no
 * cut-off to another sort. It works on any items through `less`, so the same code counts a plain arrangement and runs
 * the adversary, whose `less` makes up the numbers as it goes (src/core/adversary.ts).
 *
 * The recursion is written as a loop over an explicit stack, in the same order as the recursive description (sort
 * "smaller" fully, then "larger"), so 1,000 items on the most lopsided splits never meet the engine's call limit.
 */

export type Less<T> = (a: T, b: T) => boolean;

/** The pivot's index in `list` (L >= 2): the second item for L = 2, the median of first, middle and last otherwise. */
export function pivotIndex<T>(list: readonly T[], less: Less<T>): number {
  const L = list.length;
  if (L === 2) return 1;
  const ia = 0;
  const ib = Math.floor((L - 1) / 2);
  const ic = L - 1;
  const [a, b, c] = [list[ia], list[ib], list[ic]];
  if (less(a, b)) {
    if (less(b, c)) return ib;
    return less(a, c) ? ic : ia;
  }
  if (less(a, c)) return ia;
  return less(b, c) ? ic : ib;
}

/** Sorts `items` with `less` and returns the sorted list; `items` is not changed. */
export function quicksort<T>(items: readonly T[], less: Less<T>): T[] {
  const out: T[] = [];
  // Each frame is either a list still to sort or a pivot to emit, in the order the output takes them.
  const stack: ({ list: readonly T[] } | { pivot: T })[] = [{ list: items }];
  while (stack.length > 0) {
    const frame = stack.pop()!;
    if ('pivot' in frame) {
      out.push(frame.pivot);
      continue;
    }
    const { list } = frame;
    if (list.length < 2) {
      out.push(...list);
      continue;
    }
    const p = pivotIndex(list, less);
    const pivot = list[p];
    const smaller: T[] = [];
    const larger: T[] = [];
    for (let i = 0; i < list.length; i++) {
      if (i === p) continue;
      const x = list[i];
      if (less(x, pivot)) smaller.push(x);
      else larger.push(x);
    }
    // Popped in reverse: smaller first, then the pivot, then larger.
    stack.push({ list: larger }, { pivot }, { list: smaller });
  }
  return out;
}

/** The count of an arrangement: every comparison of one sort of it, pivot choice included. */
export function countComparisons(arrangement: readonly number[]): number {
  let n = 0;
  quicksort(arrangement, (a, b) => {
    n++;
    return a < b;
  });
  return n;
}

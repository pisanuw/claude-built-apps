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

/** One call of the sort on two or more items, as the workings panel shows it (AC-18). */
export interface SortCall<T> {
  /** 0 for the first call; a call on "smaller" or "larger" is one deeper than the call that split them. */
  depth: number;
  /** The call's items, in the order the call got them. */
  items: T[];
  /** Indexes into `items` of the three candidates (first, middle, last); empty for two items. */
  candidates: number[];
  /** Index into `items` of the pivot. */
  pivot: number;
  /** Comparisons spent choosing the pivot (0 for two items, 2 or 3 otherwise). */
  choosing: number;
  /** Comparisons spent splitting: one per item other than the pivot. */
  splitting: number;
  smaller: number;
  larger: number;
}

/**
 * Sorts `items` with `less` and returns the sorted list; `items` is not changed. `onCall`, when given, hears each
 * call on two or more items, in the order the sort makes them, after the call has split its items.
 */
export function quicksort<T>(items: readonly T[], less: Less<T>, onCall?: (call: SortCall<T>) => void): T[] {
  const out: T[] = [];
  let n = 0;
  const counted: Less<T> = (a, b) => {
    n++;
    return less(a, b);
  };
  // Each frame is either a list still to sort or a pivot to emit, in the order the output takes them.
  const stack: ({ list: readonly T[]; depth: number } | { pivot: T })[] = [{ list: items, depth: 0 }];
  while (stack.length > 0) {
    const frame = stack.pop()!;
    if ('pivot' in frame) {
      out.push(frame.pivot);
      continue;
    }
    const { list, depth } = frame;
    if (list.length < 2) {
      out.push(...list);
      continue;
    }
    const start = n;
    const p = pivotIndex(list, counted);
    const choosing = n - start;
    const pivot = list[p];
    const smaller: T[] = [];
    const larger: T[] = [];
    for (let i = 0; i < list.length; i++) {
      if (i === p) continue;
      const x = list[i];
      if (counted(x, pivot)) smaller.push(x);
      else larger.push(x);
    }
    onCall?.({
      depth,
      items: [...list],
      candidates: list.length === 2 ? [] : [0, Math.floor((list.length - 1) / 2), list.length - 1],
      pivot: p,
      choosing,
      splitting: n - start - choosing,
      smaller: smaller.length,
      larger: larger.length,
    });
    // Popped in reverse: smaller first, then the pivot, then larger.
    stack.push({ list: larger, depth: depth + 1 }, { pivot }, { list: smaller, depth: depth + 1 });
  }
  return out;
}

/** Every call of the plain sort of `arrangement` on two or more cards, in order (AC-18). */
export function workings(arrangement: readonly number[]): SortCall<number>[] {
  const calls: SortCall<number>[] = [];
  quicksort(arrangement, (a, b) => a < b, (c) => calls.push(c));
  return calls;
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

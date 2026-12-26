/**
 * McIlroy's adversary (SPEC section 4, "The adversary"; McIlroy, "A Killer Adversary for Quicksort", 1999). The items
 * are the places 1 to n, all blank, and the sort of src/core/sort.ts runs on them. A comparison of two blank places
 * gives the next number to one of them; a blank place counts as larger than any numbered one. After the sort, each
 * place still blank gets the next number, in place order. The numbers by place are the adversary's arrangement.
 *
 * The adversary page (AC-24 to AC-26, milestone 3) replays the run one comparison at a time: `adversarySteps` keeps
 * each comparison as the sort asked it, what the two places held before it, the number it gave out and its answer.
 */
import { quicksort } from './sort';

/** One comparison of the run: "is place a smaller than place b?", in the order the sort asked it. */
export interface AdversaryStep {
  /** The place (1-based) the sort asked about first. */
  a: number;
  /** The place (1-based) it was compared with. */
  b: number;
  /** The numbers the two places held before the comparison, a's then b's; 0 is blank. */
  before: [number, number];
  /** The place that got a number in this comparison, and the number; null when both already had numbers or one did. */
  given: { place: number; number: number } | null;
  /** The place the adversary answered is smaller. */
  smaller: number;
}

export interface AdversaryRun {
  /** Comparisons the sort made against the adversary. */
  comparisons: number;
  /** The numbers by place (index 0 is place 1). */
  arrangement: number[];
  /** The places (1-based) still blank when the sort ended, which got the last numbers. */
  blankAtEnd: number[];
}

/** Runs the adversary on n places; `onStep`, when given, hears each comparison in order. */
export function runAdversary(n: number, onStep?: (step: AdversaryStep) => void): AdversaryRun {
  const value = new Array<number>(n).fill(0); // 0 is blank
  let next = 1;
  let candidate = 0; // place 1
  let comparisons = 0;
  const places = Array.from({ length: n }, (_, i) => i);
  quicksort(places, (x, y) => {
    comparisons++;
    const before: [number, number] = [value[x], value[y]];
    let given: AdversaryStep['given'] = null;
    if (value[x] === 0 && value[y] === 0) {
      const to = x === candidate ? x : y;
      value[to] = next++;
      given = { place: to + 1, number: value[to] };
    }
    if (value[x] === 0) candidate = x;
    else if (value[y] === 0) candidate = y;
    // A blank place counts as larger than a numbered one.
    const less = value[x] === 0 ? false : value[y] === 0 ? true : value[x] < value[y];
    onStep?.({ a: x + 1, b: y + 1, before, given, smaller: less ? x + 1 : y + 1 });
    return less;
  });
  const blankAtEnd: number[] = [];
  for (let i = 0; i < n; i++) {
    if (value[i] === 0) {
      blankAtEnd.push(i + 1);
      value[i] = next++;
    }
  }
  return { comparisons, arrangement: value, blankAtEnd };
}

/** The run and every comparison of it, for the page that replays it. */
export function adversarySteps(n: number): AdversaryRun & { steps: AdversaryStep[] } {
  const steps: AdversaryStep[] = [];
  const run = runAdversary(n, (s) => steps.push(s));
  return { ...run, steps };
}

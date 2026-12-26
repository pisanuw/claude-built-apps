/**
 * McIlroy's adversary (SPEC section 4, "The adversary"; McIlroy, "A Killer Adversary for Quicksort", 1999). The items
 * are the places 1 to n, all blank, and the sort of src/core/sort.ts runs on them. A comparison of two blank places
 * gives the next number to one of them; a blank place counts as larger than any numbered one. After the sort, each
 * place still blank gets the next number, in place order. The numbers by place are the adversary's arrangement.
 */
import { quicksort } from './sort';

export interface AdversaryRun {
  /** Comparisons the sort made against the adversary. */
  comparisons: number;
  /** The numbers by place (index 0 is place 1). */
  arrangement: number[];
  /** The places (1-based) still blank when the sort ended, which got the last numbers. */
  blankAtEnd: number[];
}

export function runAdversary(n: number): AdversaryRun {
  const value = new Array<number>(n).fill(0); // 0 is blank
  let next = 1;
  let candidate = 0; // place 1
  let comparisons = 0;
  const places = Array.from({ length: n }, (_, i) => i);
  quicksort(places, (x, y) => {
    comparisons++;
    if (value[x] === 0 && value[y] === 0) {
      if (x === candidate) value[x] = next++;
      else value[y] = next++;
    }
    if (value[x] === 0) candidate = x;
    else if (value[y] === 0) candidate = y;
    if (value[x] === 0) return false; // a blank x is larger than a numbered y
    if (value[y] === 0) return true;
    return value[x] < value[y];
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

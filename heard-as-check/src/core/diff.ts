/**
 * A bounded diff of two lists (AC-38): Myers' O(ND) algorithm with a budget
 * of steps that is linear in the input, 64 times the longer list. The common
 * prefix and suffix are matched first; if the middle needs more steps than
 * are left, it is reported as one changed block (every line of it deleted
 * and inserted). That is the exact answer for two lists that share no line,
 * and a correct, if longer, answer otherwise. Memory is bounded by the same
 * budget. The step counter is returned so a test can read it.
 *
 * Pure and deterministic; no recursion.
 */

/** A diff compares at most this many lines of each list (AC-38). */
export const MAX_COMPARED = 5000;

/** The note a result carries when a list was cut (AC-38). */
export const COMPARED_NOTE = `Compared the first ${MAX_COMPARED} lines.`;

/** The budget's factor: at most this many steps per element of the longer list (AC-38). */
export const STEP_FACTOR = 64;

export interface DiffResult {
  /** Matched positions, increasing in both lists. */
  pairs: [number, number][];
  /** Steps taken: one per comparison of two elements and one per diagonal visited. */
  steps: number;
  /** False when the budget ran out and the middle was reported as one changed block. */
  exact: boolean;
}

/** A changed region: a[aFrom, aTo) was replaced by b[bFrom, bTo) (either may be empty). */
export interface Hunk {
  aFrom: number;
  aTo: number;
  bFrom: number;
  bTo: number;
}

export function diff(a: readonly string[], b: readonly string[], budget = STEP_FACTOR * Math.max(a.length, b.length, 1)): DiffResult {
  let steps = 0;
  const pairs: [number, number][] = [];
  let lo = 0;
  while (lo < a.length && lo < b.length && steps < budget) {
    steps++;
    if (a[lo] !== b[lo]) break;
    pairs.push([lo, lo]);
    lo++;
  }
  let hiA = a.length;
  let hiB = b.length;
  const tail: [number, number][] = [];
  while (hiA > lo && hiB > lo && steps < budget) {
    steps++;
    if (a[hiA - 1] !== b[hiB - 1]) break;
    hiA--;
    hiB--;
    tail.push([hiA, hiB]);
  }
  const mid = myers(a, b, lo, hiA, lo, hiB, budget - steps);
  steps += mid.steps;
  if (mid.pairs) pairs.push(...mid.pairs);
  tail.reverse();
  pairs.push(...tail);
  return { pairs, steps, exact: mid.pairs !== null };
}

/** Myers' greedy forward search on a[a0, a1) and b[b0, b1), with its trace kept for the walk back; null pairs when the budget runs out. */
function myers(a: readonly string[], b: readonly string[], a0: number, a1: number, b0: number, b1: number, budget: number): { pairs: [number, number][] | null; steps: number } {
  const n = a1 - a0;
  const m = b1 - b0;
  if (n === 0 || m === 0) return { pairs: [], steps: 0 };
  const max = n + m;
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let steps = 0;
  for (let d = 0; d <= max; d++) {
    // Keep V for k in [-d, d] as it was before this round (the walk back needs it).
    trace.push(v.slice(off - d, off + d + 1));
    for (let k = -d; k <= d; k += 2) {
      if (++steps > budget) return { pairs: null, steps: budget };
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m) {
        if (++steps > budget) return { pairs: null, steps: budget };
        if (a[a0 + x] !== b[b0 + y]) break;
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return { pairs: walkBack(trace, a, b, a0, b0, n, m, d, k), steps };
    }
  }
  /* c8 ignore next */
  return { pairs: [], steps };
}

function walkBack(trace: Int32Array[], a: readonly string[], b: readonly string[], a0: number, b0: number, n: number, m: number, dEnd: number, kEnd: number): [number, number][] {
  const out: [number, number][] = [];
  let x = n;
  let y = m;
  let k = kEnd;
  for (let d = dEnd; d > 0; d--) {
    const vd = trace[d]; // V before round d, for k in [-(d-1)... ] stored as [-d, d]
    const at = (kk: number) => vd[kk + d];
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX + (down ? 0 : 1) && y > prevY + (down ? 1 : 0)) {
      x--;
      y--;
      out.push([a0 + x, b0 + y]);
    }
    x = prevX;
    y = prevY;
    k = prevK;
  }
  while (x > 0 && y > 0) {
    x--;
    y--;
    /* c8 ignore next */
    if (a[a0 + x] !== b[b0 + y]) break;
    out.push([a0 + x, b0 + y]);
  }
  return out.reverse();
}

/** The changed regions between the matched pairs of a diff of lists of lengths n and m. */
export function hunks(pairs: readonly [number, number][], n: number, m: number): Hunk[] {
  const out: Hunk[] = [];
  let ia = 0;
  let ib = 0;
  for (const [pa, pb] of [...pairs, [n, m] as [number, number]]) {
    if (pa > ia || pb > ib) out.push({ aFrom: ia, aTo: pa, bFrom: ib, bTo: pb });
    ia = pa + 1;
    ib = pb + 1;
  }
  return out;
}

/** Cuts two lists to MAX_COMPARED lines each; `cut` says whether either was longer (AC-38). */
export function cutLists<A, B>(a: readonly A[], b: readonly B[], max = MAX_COMPARED): { a: A[]; b: B[]; cut: boolean } {
  return { a: a.slice(0, max), b: b.slice(0, max), cut: a.length > max || b.length > max };
}

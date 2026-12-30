/**
 * Arrangements (SPEC section 4): orders of the numbers 1 to n. The named ones, the most possible count, and the
 * seeded shuffle the tests and the size page use. The page's own random source is injected (src/ui/random.ts), so
 * nothing here reads a clock or a random source of its own.
 */

export const CARDS = 20;

/** A source of numbers in [0, 1). */
export type Random = () => number;

export const sortedCards = (n = CARDS): number[] => Array.from({ length: n }, (_, i) => i + 1);
export const reversedCards = (n = CARDS): number[] => Array.from({ length: n }, (_, i) => n - i);

/** 1, 3, 5, ... up to the largest odd number, then the even numbers downwards. */
export function organPipe(n: number): number[] {
  const odd: number[] = [];
  const even: number[] = [];
  for (let v = 1; v <= n; v++) (v % 2 === 1 ? odd : even).push(v);
  return [...odd, ...even.reverse()];
}

/** M(1) = 0, M(2) = 1, M(n) = M(n-2) + n + 2: the most comparisons the sort can make on n items. */
export function maxComparisons(n: number): number {
  if (n < 2) return 0;
  let m = n % 2 === 0 ? 1 : 0;
  for (let k = n % 2 === 0 ? 4 : 3; k <= n; k += 2) m += k + 2;
  return m;
}

/** True when `value` is an array holding each of 1 to n exactly once. */
export function isArrangement(value: unknown, n = CARDS): value is number[] {
  if (!Array.isArray(value) || value.length !== n) return false;
  const seen = new Array<boolean>(n + 1).fill(false);
  for (const v of value) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > n || seen[v]) return false;
    seen[v] = true;
  }
  return true;
}

export const sameCards = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The section 4 generator, seeded once. */
export function mulberry32(seed: number): Random {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A fresh sorted list of 1 to n, then, for i from n - 1 down to 1, swap places i and floor(r() * (i + 1)). */
export function shuffled(n: number, r: Random): number[] {
  const a = sortedCards(n);
  for (let i = n - 1; i >= 1; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

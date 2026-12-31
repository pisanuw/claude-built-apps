/**
 * The engine's seeded generator: a 32-bit mulberry32, integer arithmetic only, so the same seed gives the same
 * puzzle input on every engine (SPEC AC-9: no `Math.random`, `Date`, `Intl` or `performance` in any engine file).
 */
export interface Rng {
  /** The next unsigned 32-bit integer. */
  next(): number;
  /** An integer from `lo` to `hi`, both included, with no modulo bias (rejection sampling). */
  int(lo: number, hi: number): number;
}

export function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  const int = (lo: number, hi: number): number => {
    const span = hi - lo + 1;
    // The largest multiple of span below 2^32: values at or above it are drawn again.
    const limit = 0x100000000 - (0x100000000 % span);
    for (;;) {
      const v = next();
      if (v < limit) return lo + (v % span);
    }
  };
  return { next, int };
}

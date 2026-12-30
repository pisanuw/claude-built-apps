// AC-19: a list of real numbers to run through a solved hole.

/** A source of numbers in [0, 1), like Math.random. */
export type Random = () => number;

/**
 * n different whole numbers from 1 to 99, never already in order.
 * A partial shuffle of 1..99 always ends, whatever the source returns; a list
 * that comes out in order is reversed (its numbers differ, so then it is not).
 */
export function randomList(n: number, random: Random = Math.random): number[] {
  const pool = Array.from({ length: 99 }, (_, i) => i + 1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.min(Math.max(random(), 0), 0.999999);
    const k = i + Math.floor(r * (pool.length - i));
    [pool[i], pool[k]] = [pool[k], pool[i]];
    out.push(pool[i]);
  }
  return out.every((v, i) => i === 0 || out[i - 1] < v) ? out.reverse() : out;
}

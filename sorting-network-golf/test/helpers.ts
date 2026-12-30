import type { Comparator } from '../src/core/network';

/** "12 34 13" (wires from 1, as SPEC.md writes them) to 0-based comparators. */
export function pairs(text: string): Comparator[] {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => [Number(p[0]) - 1, Number(p[1]) - 1] as const);
}

/** SPEC.md, section 2: each sorts with exactly par comparators. */
export const FIXTURES: Record<number, string> = {
  2: '12',
  3: '12 23 12',
  4: '12 34 13 24 23',
  5: '12 34 13 24 23 15 35 23 45',
  6: '12 34 56 13 24 23 15 26 35 46 23 45',
  7: '12 34 56 13 24 57 23 67 15 26 37 35 46 23 45 67',
  8: '12 34 56 78 13 24 57 68 23 67 15 26 37 48 35 46 23 45 67',
};

/** Bubble sort's network, an easy network that sorts (not at par from 5 wires). */
export function bubble(n: number): Comparator[] {
  const out: Comparator[] = [];
  for (let end = n - 1; end > 0; end--) for (let i = 0; i < end; i++) out.push([i, i + 1]);
  return out;
}

/** A seeded source of numbers in [0, 1), so the draws are the same on every run. */
export function seeded(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

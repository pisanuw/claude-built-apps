/**
 * Today's five (SPEC section 4): day number N is the whole days since 2026-12-26 00:00 UTC, plus 1 (never under 1);
 * the set is, for tiers 1 to 5 in order, the puzzle at position (N - 1) mod (the tier's size) in that tier's list
 * sorted by id.
 */
import type { Puzzle } from './bank';

export const DAY_ONE = Date.UTC(2026, 11, 26);
const DAY_MS = 86_400_000;

export const dayNumber = (now: number): number => Math.max(1, Math.floor((now - DAY_ONE) / DAY_MS) + 1);

/** When day N ends: the next 00:00 UTC (milliseconds since 1970). */
export const dayEnd = (n: number): number => DAY_ONE + n * DAY_MS;

/** The UTC date of day N, as YYYY-MM-DD (the `day` column of `results`). */
export const dayDate = (n: number): string => new Date(DAY_ONE + (n - 1) * DAY_MS).toISOString().slice(0, 10);

/** The day number of a UTC date written YYYY-MM-DD (the inverse of dayDate). */
export const dayOfDate = (date: string): number => Math.round((Date.parse(`${date}T00:00:00Z`) - DAY_ONE) / DAY_MS) + 1;

/** The five puzzles of day N, tier 1 first. Throws when a tier has no puzzle. */
export function todaysFive(bank: readonly Puzzle[], n: number): Puzzle[] {
  const set: Puzzle[] = [];
  for (let tier = 1; tier <= 5; tier++) {
    const list = bank.filter((p) => p.tier === tier).sort((a, b) => a.id - b.id);
    if (list.length === 0) throw new Error(`the bank has no puzzle of tier ${tier}`);
    set.push(list[(n - 1) % list.length]);
  }
  return set;
}

/**
 * "More programs" (AC-30): every puzzle but today's five, in order of how long it is until it next comes up in a
 * daily set, longest first, so that past days' programs come first and tomorrow's come last; on the same day, tier
 * order. A puzzle at position k of a tier of size s comes up on day N when (N - 1) mod s = k.
 */
export function moreOrder(bank: readonly Puzzle[], n: number): Puzzle[] {
  const out: { p: Puzzle; wait: number }[] = [];
  for (let tier = 1; tier <= 5; tier++) {
    const list = bank.filter((p) => p.tier === tier).sort((a, b) => a.id - b.id);
    list.forEach((p, k) => out.push({ p, wait: (((k - (n - 1)) % list.length) + list.length) % list.length }));
  }
  return out
    .filter((x) => x.wait !== 0)
    .sort((a, b) => b.wait - a.wait || a.p.tier - b.p.tier || a.p.id - b.p.id)
    .map((x) => x.p);
}

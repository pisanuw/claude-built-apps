/**
 * "My record" (SPEC AC-41): numbers read from a person's results, daily and "More programs" (challenge bets are
 * never stored, so never counted). A day's chips are a replay of its daily rows in set order (tiers 1 to 5) from 100,
 * with the house's loan, as the day was played (core/chips.ts).
 */
import type { Puzzle } from './bank';
import { replay, STAKES } from './chips';
import { dayDate } from './day';

/** The parts of a result the numbers use. */
export interface StatRow {
  day: string;
  puzzle_id: number;
  mode: 'daily' | 'more';
  stake: number;
  correct: boolean;
  bonus_correct: boolean | null;
}

export interface Count {
  bets: number;
  right: number;
}

export interface Stats {
  /** Days with at least one daily bet. */
  daysPlayed: number;
  /** Days in a row (UTC) with all five bet, ending today or yesterday. */
  streak: number;
  /** The most chips a day ended with, or null with no daily bet. */
  bestDay: number | null;
  daily: Count;
  more: Count;
  /** Daily bets at each stake. */
  stakes: Record<10 | 25 | 50, Count>;
}

/** A whole percentage of a count, or null for no bets. */
export const percent = (c: Count): number | null => (c.bets === 0 ? null : Math.round((100 * c.right) / c.bets));

/** The numbers of AC-41 for the rows `rows`, on day `today` (SPEC section 4's day number). */
export function statsOf(rows: readonly StatRow[], bank: readonly Puzzle[], today: number): Stats {
  const tier = new Map(bank.map((p) => [p.id, p.tier]));
  const daily = rows.filter((r) => r.mode === 'daily');
  const byDay = new Map<string, StatRow[]>();
  for (const r of daily) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  const count = (list: readonly StatRow[]): Count => ({ bets: list.length, right: list.filter((r) => r.correct).length });

  let bestDay: number | null = null;
  for (const list of byDay.values()) {
    const ordered = [...list].sort((a, b) => (tier.get(a.puzzle_id) ?? 99) - (tier.get(b.puzzle_id) ?? 99) || a.puzzle_id - b.puzzle_id);
    const chips = replay(ordered.map((r) => ({ stake: r.stake, correct: r.correct, bonusCorrect: r.bonus_correct }))).after;
    bestDay = bestDay === null ? chips : Math.max(bestDay, chips);
  }

  const full = (n: number) => (byDay.get(dayDate(n))?.length ?? 0) >= 5;
  let streak = 0;
  for (let n = full(today) ? today : today - 1; full(n); n--) streak++;

  const stakes = Object.fromEntries(STAKES.map((s) => [s, count(daily.filter((r) => r.stake === s))])) as Stats['stakes'];
  return { daysPlayed: byDay.size, streak, bestDay, daily: count(daily), more: count(rows.filter((r) => r.mode === 'more')), stakes };
}

/** A bank program the crowd most often calls wrong (AC-46). */
export interface Fooler {
  id: number;
  bets: number;
  /** Bets on the side the bank says is wrong. */
  wrong: number;
}

/**
 * Up to `n` bank programs where the crowd is most often wrong: of those with at least 10 bets, by the share of bets on
 * the side the bank's verdict says is wrong, highest first, then more bets, then the lower id (AC-46).
 */
export function mostWrong(tallies: readonly { puzzle_id: number; stops: number; forever: number }[], bank: readonly Puzzle[], n = 10): Fooler[] {
  const verdict = new Map(bank.map((p) => [p.id, p.verdict]));
  const out: Fooler[] = [];
  for (const t of tallies) {
    const v = verdict.get(t.puzzle_id);
    const bets = t.stops + t.forever;
    if (!v || bets < 10) continue;
    out.push({ id: t.puzzle_id, bets, wrong: v === 'stops' ? t.forever : t.stops });
  }
  // Shares compared by cross-multiplying, so no rounding decides an order.
  out.sort((a, b) => b.wrong * a.bets - a.wrong * b.bets || b.bets - a.bets || a.id - b.id);
  return out.slice(0, n);
}

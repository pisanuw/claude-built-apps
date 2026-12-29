/**
 * Saved history (SPEC AC-40; section 5, `results` and "Saves still to send"). A signed-in player's settled bet on a
 * bank program becomes one `results` row. Each row is first put in that account's queue in this browser, then sent;
 * a row leaves the queue when it is saved, or refused as a duplicate (23505) or by the daily bound (`daily_limit`),
 * which both count as saved. A row that could not be sent stays, and is sent only while that account is signed in.
 */
import { BONUSES, type Bonus } from '../core/bonus';
import { dayDate } from '../core/day';
import type { Bet, KV, Side } from './day-store';
import type { MoreBet } from './more-store';

/** One row of `results`, as the page sends and reads it (the database adds `id`, `user_id` and `created_at`). */
export interface ResultRow {
  day: string;
  puzzle_id: number;
  mode: 'daily' | 'more';
  side: Side;
  stake: 0 | 10 | 25 | 50;
  bonus: Bonus | null;
  correct: boolean;
  bonus_correct: boolean | null;
  chips_delta: number;
  created_at?: string;
  id?: string;
}

/** The row of a settled daily bet of day N. */
export const rowOfDaily = (b: Bet, day: number): ResultRow => ({
  day: dayDate(day),
  puzzle_id: b.id,
  mode: 'daily',
  side: b.side,
  stake: b.stake as ResultRow['stake'],
  bonus: b.bonus,
  correct: b.correct,
  bonus_correct: b.bonusCorrect,
  chips_delta: b.chipsDelta,
});

/** The row of a "More programs" or shared-link bet: no stake, no bonus, no chips, on the UTC day it was placed. */
export const rowOfMore = (b: MoreBet): ResultRow => ({
  day: b.at.slice(0, 10),
  puzzle_id: b.id,
  mode: 'more',
  side: b.side,
  stake: 0,
  bonus: null,
  correct: b.correct,
  bonus_correct: null,
  chips_delta: 0,
});

/** What makes a row the one row of its kind: a daily row per day and program, a "more" row per program. */
export const rowKey = (r: Pick<ResultRow, 'mode' | 'day' | 'puzzle_id'>): string => (r.mode === 'more' ? `more:${r.puzzle_id}` : `daily:${r.day}:${r.puzzle_id}`);

/** A daily row as the browser's bet (the database's copy replaces the browser's, AC-40). */
export const betOfRow = (r: ResultRow, at: string): Bet => ({
  id: r.puzzle_id,
  side: r.side,
  stake: r.stake,
  correct: r.correct,
  bonus: r.bonus,
  bonusCorrect: r.bonus === null ? null : r.bonus_correct,
  chipsDelta: r.chips_delta,
  at: r.created_at ?? at,
});

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** A row read from the database or the queue, if it is one (anything else is dropped). */
export function asRow(x: unknown): ResultRow | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (!isDay(r.day) || !Number.isInteger(r.puzzle_id) || (r.mode !== 'daily' && r.mode !== 'more')) return null;
  if ((r.side !== 'stops' && r.side !== 'forever') || ![0, 10, 25, 50].includes(r.stake as number) || typeof r.correct !== 'boolean') return null;
  if (r.bonus !== null && !BONUSES.includes(r.bonus as Bonus)) return null;
  if (r.bonus_correct !== null && typeof r.bonus_correct !== 'boolean') return null;
  if (!Number.isInteger(r.chips_delta)) return null;
  const row: ResultRow = {
    day: r.day,
    puzzle_id: r.puzzle_id as number,
    mode: r.mode,
    side: r.side,
    stake: r.stake as ResultRow['stake'],
    bonus: r.bonus as Bonus | null,
    correct: r.correct,
    bonus_correct: r.bonus_correct as boolean | null,
    chips_delta: r.chips_delta as number,
  };
  if (typeof r.created_at === 'string') row.created_at = r.created_at;
  if (typeof r.id === 'string') row.id = r.id;
  return row;
}

/** The key of an account's saves still to send. */
export const queueKeyOf = (account: string): string => `wis.saves.${account}`;

/** The account's saves still to send, oldest first (anything unreadable is dropped). */
export function readQueue(store: KV, account: string): ResultRow[] {
  try {
    const list = JSON.parse(store.get(queueKeyOf(account)) ?? '[]');
    return Array.isArray(list) ? list.map(asRow).filter((r): r is ResultRow => r !== null) : [];
  } catch {
    return [];
  }
}

export const writeQueue = (store: KV, account: string, rows: ResultRow[]): void => store.set(queueKeyOf(account), JSON.stringify(rows));

/** Puts a row in the account's queue, unless one of its kind is already there. */
export function enqueue(store: KV, account: string, row: ResultRow): void {
  const q = readQueue(store, account);
  if (q.some((r) => rowKey(r) === rowKey(row))) return;
  writeQueue(store, account, [...q, row]);
}

/** Takes a row of this kind out of the account's queue. */
export function dequeue(store: KV, account: string, row: ResultRow): void {
  const q = readQueue(store, account);
  const left = q.filter((r) => rowKey(r) !== rowKey(row));
  if (left.length !== q.length) writeQueue(store, account, left);
}

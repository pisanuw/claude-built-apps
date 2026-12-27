/**
 * The day record in the browser (SPEC section 5, "In the browser"): `localStorage`, key prefix `wis.`, kept by
 * person. Until sign-in arrives (milestone 5) the only person is the guest, and the record carries that owner.
 * Each bet is stored as it is placed, so the day card and a reload read what was played. A blocked or failing store
 * keeps the record in memory for the open page, and nothing throws.
 */

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** `localStorage` behind try/catch, falling back to a map for the open page when it is blocked or full. */
export function browserStore(get: () => Storage = () => window.localStorage): KV {
  const memory = new Map<string, string>();
  return {
    get(key) {
      try {
        const v = get().getItem(key);
        if (v !== null) return v;
      } catch {
        /* blocked: the memory copy below */
      }
      return memory.get(key) ?? null;
    },
    set(key, value) {
      memory.set(key, value);
      try {
        get().setItem(key, value);
      } catch {
        /* blocked or full: the memory copy holds it */
      }
    },
  };
}

import { BONUSES, type Bonus } from '../core/bonus';
import { dayNumber } from '../core/day';

export type Side = 'stops' | 'forever';

export interface Bet {
  /** The puzzle's id. */
  id: number;
  side: Side;
  stake: number;
  correct: boolean;
  /** The bonus guess and whether it matched the verdict; both null for "Just run it" (or while `open`). */
  bonus: Bonus | null;
  bonusCorrect: boolean | null;
  chipsDelta: number;
  /**
   * True from the side tap until the bonus is chosen or skipped (SPEC AC-8, AC-40: a bet is settled then). Only the
   * last bet can be open; a page that loads with one settles it as "Just run it" (AC-13).
   */
  open?: true;
  /** When it was placed (ISO 8601, UTC). */
  at: string;
}

export interface DayRecord {
  v: 1;
  owner: 'guest';
  /** The day number (SPEC section 4). */
  day: number;
  /** The five puzzle ids of the day, tier 1 first, fixed when the day begins. */
  ids: number[];
  /** The bets placed, in set order (bets[i] is on ids[i]). */
  bets: Bet[];
  /** Which of the five the player is on (0 to 4), or 5 for the day card. */
  at: number;
}

export const DAY_KEY = 'wis.day.guest';

const isBet = (b: unknown, id: number): b is Bet => {
  if (!b || typeof b !== 'object') return false;
  const x = b as Record<string, unknown>;
  return (
    x.id === id &&
    (x.side === 'stops' || x.side === 'forever') &&
    typeof x.stake === 'number' &&
    typeof x.correct === 'boolean' &&
    typeof x.chipsDelta === 'number' &&
    typeof x.at === 'string' &&
    (x.bonus === null || BONUSES.includes(x.bonus as Bonus)) &&
    (x.bonusCorrect === null || typeof x.bonusCorrect === 'boolean') &&
    (x.bonus === null) === (x.bonusCorrect === null) &&
    (x.open === undefined || (x.open === true && x.bonus === null))
  );
};

/** The stored record if it is a well-formed record of `day`, else null (a record of another day, or unreadable). */
export function readDay(store: KV, day: number): DayRecord | null {
  const text = store.get(DAY_KEY);
  if (!text) return null;
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(text);
  } catch {
    return null;
  }
  if (!r || r.v !== 1 || r.owner !== 'guest' || r.day !== day) return null;
  const ids = r.ids;
  const bets = r.bets;
  if (!Array.isArray(ids) || ids.length !== 5 || !ids.every((i) => Number.isInteger(i))) return null;
  if (!Array.isArray(bets) || bets.length > 5 || !bets.every((b, i) => isBet(b, ids[i]))) return null;
  const at = r.at;
  if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at > 5 || at > bets.length || at < bets.length - 1) return null;
  // Only the last bet can be open, and only while the player is on it.
  if (bets.some((b, i) => b.open && (i !== bets.length - 1 || at !== i))) return null;
  // Five bets with the place still on the fifth (R1a.2-1): the page never writes it (the fifth settled bet moves the
  // place to the day card), so it is read as the day card, the one way on.
  if (bets.length === 5 && at === 4 && !bets[4].open) return { ...(r as unknown as DayRecord), at: 5 };
  return r as unknown as DayRecord;
}

/** The day number of the stored record, whatever its day, or null when there is none or it cannot be read. */
export function storedDay(store: KV): number | null {
  try {
    const r = JSON.parse(store.get(DAY_KEY) ?? 'null');
    return r && r.v === 1 && r.owner === 'guest' && Number.isInteger(r.day) ? r.day : null;
  } catch {
    return null;
  }
}

/**
 * Stores the record, unless the stored one is of a later day that has really begun: a tab still on yesterday's set
 * (AC-25 lets it finish there) never writes over the record of a tab that has begun today's (R1a.2-2). A stored
 * record of a day still to come by the clock `now` (a device clock that was ahead and was corrected), or one that is
 * not a readable record, is written over, and a record of such a day is never written (R2.1-4). Says whether it
 * wrote.
 */
export function writeDay(store: KV, r: DayRecord, now: number = Date.now()): boolean {
  // A record of a day that has not begun by this clock is never written: the tab that began it while the device
  // clock was ahead plays on in memory, as a tab on yesterday's set does (R2.1-4, its tab still open).
  if (r.day > dayNumber(now)) return false;
  const day = storedDay(store);
  if (day !== null && day > r.day && day <= dayNumber(now) && readDay(store, day) !== null) return false;
  store.set(DAY_KEY, JSON.stringify(r));
  return true;
}

export const freshDay = (day: number, ids: number[]): DayRecord => ({ v: 1, owner: 'guest', day, ids, bets: [], at: 0 });

/** The record with its open bet, if any, settled as "Just run it" (SPEC AC-13: a reload at the bonus step). */
export function settleOpen(r: DayRecord): DayRecord {
  const last = r.bets[r.bets.length - 1];
  if (!last?.open) return r;
  const settled: Bet = { ...last };
  delete settled.open;
  const at = r.bets.length === 5 ? 5 : r.at;
  return { ...r, bets: [...r.bets.slice(0, -1), settled], at };
}

/**
 * The day record in the browser (SPEC section 5, "In the browser"): `localStorage`, key prefix `wis.`, kept by
 * person. Until sign-in arrives (milestone 5) the only person is the guest, and the record carries that owner.
 * Each bet is stored as it is placed, so the day card and a reload read what was played. A blocked or failing store
 * keeps the record in memory for the open page, and nothing throws.
 */

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  /** Removes a key (a store without it is given an empty value, which every reader takes as nothing). */
  remove?(key: string): void;
}

/** Removes `key` from the store. */
export const drop = (store: KV, key: string): void => (store.remove ? store.remove(key) : store.set(key, ''));

/**
 * `localStorage` behind try/catch, falling back to a map for the open page when it is blocked or full. A key whose
 * last write reached `localStorage` is read from there, also when it is gone: another tab of this browser may have
 * removed it ("Delete my history", R5.1-1), and this page's own copy must not stand in for it. A key whose last write
 * failed (full) is read from the page's copy only while `localStorage` still holds what it held at that failure: any
 * other value, or none, is another tab's write or removal, which is newer (R5.2-2). No storage event is needed, so a
 * page back from the back-forward cache, which heard none, reads it too.
 */
export function browserStore(get: () => Storage = () => window.localStorage): KV {
  const memory = new Map<string, string>();
  /** Keys whose last write did not reach `localStorage`, with what `localStorage` held then (undefined: blocked). */
  const failedOver = new Map<string, string | null | undefined>();
  const stored = (key: string): string | null | undefined => {
    try {
      return get().getItem(key);
    } catch {
      return undefined; // blocked
    }
  };
  return {
    get(key) {
      const now = stored(key);
      if (failedOver.has(key)) {
        if (now === undefined || now === failedOver.get(key)) return memory.get(key) ?? null;
        failedOver.delete(key);
      }
      return now === undefined ? (memory.get(key) ?? null) : now;
    },
    set(key, value) {
      memory.set(key, value);
      try {
        get().setItem(key, value);
        failedOver.delete(key);
      } catch {
        /* blocked or full: the memory copy holds it, until another tab writes or removes the key */
        // What localStorage holds now is older than this write, whoever wrote it.
        failedOver.set(key, stored(key));
      }
    },
    remove(key) {
      memory.delete(key);
      failedOver.delete(key);
      try {
        get().removeItem(key);
      } catch {
        /* blocked: nothing stored there */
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

/**
 * Whose records (SPEC section 5, "In the browser"; AC-40, "Whose records"): the guest, or one account by its id.
 * Each person's day record, past results and "More programs" bets are kept under keys of their own.
 */
export type Owner = 'guest' | (string & {});

export interface DayRecord {
  v: 1;
  owner: Owner;
  /** The day number (SPEC section 4). */
  day: number;
  /** The five puzzle ids of the day, tier 1 first, fixed when the day begins. */
  ids: number[];
  /** The bets placed, in set order (bets[i] is on ids[i]). */
  bets: Bet[];
  /** Which of the five the player is on (0 to 4), or 5 for the day card. */
  at: number;
}

/** The key of a person's day record: `wis.day.guest`, or `wis.day.<account id>`. */
export const dayKeyOf = (owner: Owner): string => `wis.day.${owner}`;
export const DAY_KEY = dayKeyOf('guest');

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
export function readDay(store: KV, day: number, owner: Owner = 'guest'): DayRecord | null {
  const text = store.get(dayKeyOf(owner));
  if (!text) return null;
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(text);
  } catch {
    return null;
  }
  if (!r || r.v !== 1 || r.owner !== owner || r.day !== day) return null;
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
export function storedDay(store: KV, owner: Owner = 'guest'): number | null {
  try {
    const r = JSON.parse(store.get(dayKeyOf(owner)) ?? 'null');
    return r && r.v === 1 && r.owner === owner && Number.isInteger(r.day) ? r.day : null;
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
  const day = storedDay(store, r.owner);
  const stored = day === null ? null : readDay(store, day, r.owner);
  if (day !== null && day > r.day && day <= dayNumber(now) && stored !== null) {
    // A tab still on an older set: its record is not stored, but its settled bets go to the past results (R3.1-1).
    keepPast(store, r);
    return false;
  }
  // A record of another day that has begun leaves its bets in the past results before it is replaced; a bet left open
  // there counts as "Just run it", as a reload would settle it (AC-13).
  if (stored && day !== r.day && stored.day <= dayNumber(now)) keepPast(store, settleOpen(stored));
  store.set(dayKeyOf(r.owner), JSON.stringify(r));
  return true;
}

/**
 * Past results (SPEC section 5, "In the browser"): the settled daily bets of the guest's days before the stored one,
 * by day, as the day record holds them. "More programs" skips their programs and a shared link shows their result
 * (AC-30, AC-31, R3.1-1); milestone 5's saves and stats read them (AC-40, AC-41).
 */
export interface PastRecord {
  v: 1;
  owner: Owner;
  days: { day: number; bets: Bet[] }[];
}

export const pastKeyOf = (owner: Owner): string => `wis.past.${owner}`;
export const PAST_KEY = pastKeyOf('guest');

/** The stored past results, leniently: a malformed day or bet is dropped, not the rest. */
export function readPast(store: KV, owner: Owner = 'guest'): PastRecord {
  const out: PastRecord = { v: 1, owner, days: [] };
  let r: Record<string, unknown> | null;
  try {
    r = JSON.parse(store.get(pastKeyOf(owner)) ?? 'null');
  } catch {
    return out;
  }
  if (!r || r.v !== 1 || r.owner !== owner || !Array.isArray(r.days)) return out;
  for (const d of r.days as unknown[]) {
    const x = d as { day?: unknown; bets?: unknown } | null;
    if (!x || !Number.isInteger(x.day) || !Array.isArray(x.bets) || out.days.some((o) => o.day === x.day)) continue;
    const bets = (x.bets as unknown[]).filter((b): b is Bet => isBet(b, (b as Bet)?.id) && Number.isInteger((b as Bet).id) && !(b as Bet).open);
    const seen = new Set<number>();
    out.days.push({ day: x.day as number, bets: bets.filter((b) => !seen.has(b.id) && Boolean(seen.add(b.id))) });
  }
  return out;
}

/**
 * Adds the settled bets of `r` to the past results under its day. A bet already there for that program stays, unless
 * this is the same bet (same time and side) settled later by its own tab with a bonus: a day change kept it as "Just
 * run it", and the tab still on that day then chose a bonus (R3.2-3). A copy without a bonus never replaces one with
 * it, whichever tab writes last (R4.1-1).
 */
export function keepPast(store: KV, r: DayRecord): void {
  const settled = r.bets.filter((b) => !b.open);
  if (settled.length === 0) return;
  const past = readPast(store, r.owner);
  let day = past.days.find((d) => d.day === r.day);
  if (!day) past.days.push((day = { day: r.day, bets: [] }));
  let changed = false;
  for (const b of settled) {
    const i = day.bets.findIndex((k) => k.id === b.id);
    if (i < 0) day.bets.push(b);
    // Only a copy with the bonus the betting tab chose replaces one without: never the other way (R4.1-1).
    else if (day.bets[i].at === b.at && day.bets[i].side === b.side && day.bets[i].bonus === null && b.bonus !== null) day.bets[i] = b;
    else continue;
    changed = true;
  }
  if (!changed) return;
  past.days.sort((a, b) => a.day - b.day);
  store.set(pastKeyOf(r.owner), JSON.stringify(past));
}

/** Puts the database's copy of a past bet in place of the browser's (AC-40: a duplicate's row wins). */
export function putPastBet(store: KV, owner: Owner, day: number, bet: Bet): void {
  const past = readPast(store, owner);
  const d = past.days.find((x) => x.day === day);
  const i = d ? d.bets.findIndex((b) => b.id === bet.id) : -1;
  if (!d || i < 0 || JSON.stringify(d.bets[i]) === JSON.stringify(bet)) return;
  d.bets[i] = bet;
  store.set(pastKeyOf(owner), JSON.stringify(past));
}

/**
 * The latest settled daily bet on each program this browser's guest has played: the past results and the stored day
 * record (of any day; a record not yet replaced has not reached the past results).
 */
export function dailyBets(store: KV, owner: Owner = 'guest'): Map<number, Bet & { day: number }> {
  const out = new Map<number, Bet & { day: number }>();
  const add = (day: number, bets: Bet[]) => {
    for (const b of bets) if (!b.open && (out.get(b.id)?.day ?? -Infinity) <= day) out.set(b.id, { ...b, day });
  };
  for (const d of readPast(store, owner).days) add(d.day, d.bets);
  const day = storedDay(store, owner);
  const stored = day === null ? null : readDay(store, day, owner);
  if (stored) add(stored.day, stored.bets);
  return out;
}

export const freshDay = (day: number, ids: number[], owner: Owner = 'guest'): DayRecord => ({ v: 1, owner, day, ids, bets: [], at: 0 });

/** The record with its open bet, if any, settled as "Just run it" (SPEC AC-13: a reload at the bonus step). */
export function settleOpen(r: DayRecord): DayRecord {
  const last = r.bets[r.bets.length - 1];
  if (!last?.open) return r;
  const settled: Bet = { ...last };
  delete settled.open;
  const at = r.bets.length === 5 ? 5 : r.at;
  return { ...r, bets: [...r.bets.slice(0, -1), settled], at };
}

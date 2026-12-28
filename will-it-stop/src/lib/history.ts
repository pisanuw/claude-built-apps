/**
 * A person's history in this browser as rows, and the guest's bets at a sign-in (SPEC AC-40, "Guest bets"; section 5,
 * "Guest results answered No"). At a sign-in with guest results not yet asked about, the page asks once; "Yes" moves
 * them to the account (the account's own bet on a program wins) and queues their saves, "No" leaves them as guest
 * results that are not asked about again. Challenge bets are never stored, so never moved.
 */
import { dayKeyOf, drop, keepPast, pastKeyOf, readDay, readPast, storedDay, writeDay, type Bet, type DayRecord, type KV, type Owner } from './day-store';
import { moreKeyOf, readMore, writeMore } from './more-store';
import { enqueue, queueKeyOf, rowKey, rowOfDaily, rowOfMore, type ResultRow } from './saves';

/** The settled bets of a person in this browser, as rows: past days, the stored day record, "More programs". */
export function historyRows(store: KV, owner: Owner): ResultRow[] {
  const rows: ResultRow[] = [];
  for (const d of readPast(store, owner).days) rows.push(...d.bets.filter((b) => !b.open).map((b) => rowOfDaily(b, d.day)));
  const keys = new Set(rows.map(rowKey));
  const day = storedDay(store, owner);
  const stored = day === null ? null : readDay(store, day, owner);
  if (stored) rows.push(...stored.bets.filter((b) => !b.open).map((b) => rowOfDaily(b, stored.day)).filter((r) => !keys.has(rowKey(r))));
  rows.push(...readMore(store, owner).played.map(rowOfMore));
  return rows;
}

/** The guest results already asked about at a sign-in (answered "No"): their row keys. */
export const ASKED_KEY = 'wis.guest.asked';

/**
 * Drops a person's records from this browser: the day record, past results and "More programs" bets; an account's
 * saves still to send, or the guest's list of results answered "No" ("Delete my history", "Delete my account").
 */
export function dropOwner(store: KV, owner: Owner): void {
  drop(store, dayKeyOf(owner));
  drop(store, pastKeyOf(owner));
  drop(store, moreKeyOf(owner));
  drop(store, owner === 'guest' ? ASKED_KEY : queueKeyOf(owner));
}

export function readAsked(store: KV): Set<string> {
  try {
    const list = JSON.parse(store.get(ASKED_KEY) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** The guest's results not yet asked about. */
export const unaskedGuestRows = (store: KV): ResultRow[] => {
  const asked = readAsked(store);
  return historyRows(store, 'guest').filter((r) => !asked.has(rowKey(r)));
};

/** "No": these results stay the guest's and are not asked about again. */
export function markAsked(store: KV, rows: readonly ResultRow[]): void {
  const asked = readAsked(store);
  rows.forEach((r) => asked.add(rowKey(r)));
  store.set(ASKED_KEY, JSON.stringify([...asked].sort()));
}

/**
 * "Yes": the guest's results not yet asked about join the account's records in this browser, where the account has no
 * bet on that program (for that day), and their rows are queued for the account; the account's own bet wins, here and,
 * through the duplicate rule, in the database. The guest's day record ends (the guest starts a fresh one), and the
 * guest results answered "No" before stay the guest's. Returns the rows queued.
 */
export function moveGuestToAccount(store: KV, account: string, now: number = Date.now()): ResultRow[] {
  const asked = readAsked(store);
  const moving = (r: ResultRow) => !asked.has(rowKey(r));
  const queued: ResultRow[] = [];
  const stays: { day: number; bets: Bet[] }[] = [];

  /** The guest's settled bets of one day, split into those that move and those answered "No" before. */
  const split = (day: number, bets: Bet[]) => {
    const move = bets.filter((b) => !b.open && moving(rowOfDaily(b, day)));
    const keep = bets.filter((b) => !b.open && !moving(rowOfDaily(b, day)));
    if (keep.length) stays.push({ day, bets: keep });
    return move;
  };

  // Past days: the account's bet on a program wins (keepPast keeps the first).
  for (const d of readPast(store, 'guest').days) {
    const move = split(d.day, d.bets);
    if (!move.length) continue;
    const before = new Set(readPast(store, account).days.find((x) => x.day === d.day)?.bets.map((b) => b.id) ?? []);
    keepPast(store, { v: 1, owner: account, day: d.day, ids: [], bets: move, at: 0 });
    queued.push(...move.filter((b) => !before.has(b.id)).map((b) => rowOfDaily(b, d.day)));
  }

  // The guest's day record. Its moving bets take their places in the account's day record where they can: the
  // account's own bet of a program wins, and nothing is placed after the account's open bet (its bonus step goes on).
  // A moving bet that cannot take its place goes to the account's past results of that day, and is queued: none is
  // ever dropped (R5.1-3, R5.1-6).
  const gDay = storedDay(store, 'guest');
  const guest = gDay === null ? null : readDay(store, gDay, 'guest');
  if (guest) {
    const move = split(guest.day, guest.bets);
    const moving = new Set(move.map((b) => b.id));
    const theirs = (i: number) => (guest.bets[i] && moving.has(guest.bets[i].id) ? guest.bets[i] : undefined);
    const aDay = storedDay(store, account);
    const mine = aDay === null ? null : readDay(store, aDay, account);
    const placed = new Set<number>();
    const own = new Set<number>();
    if (move.length && mine && mine.day === guest.day) {
      const bets: Bet[] = [];
      for (let i = 0; i < 5; i++) {
        const b = mine.bets[i];
        if (b) {
          bets.push(b);
          own.add(b.id);
          if (b.open) break;
          continue;
        }
        const t = theirs(i);
        if (!t) break;
        bets.push(t);
        placed.add(t.id);
      }
      mine.bets.forEach((b) => own.add(b.id));
      if (placed.size) writeDay(store, { ...mine, bets, at: Math.min(5, bets.length) }, now);
    } else if (move.length && (!mine || mine.day < guest.day)) {
      // The guest's day is the newer: it becomes the account's (writeDay keeps an older account day in its past).
      const bets: Bet[] = [];
      for (let i = 0; i < 5; i++) {
        const t = theirs(i);
        if (!t) break;
        bets.push(t);
        placed.add(t.id);
      }
      if (bets.length) writeDay(store, { v: 1, owner: account, day: guest.day, ids: guest.ids, bets, at: Math.min(5, bets.length) } as DayRecord, now);
    }
    queued.push(...move.filter((b) => placed.has(b.id)).map((b) => rowOfDaily(b, guest.day)));
    const left = move.filter((b) => !placed.has(b.id) && !own.has(b.id));
    if (left.length) {
      const before = new Set(readPast(store, account).days.find((x) => x.day === guest.day)?.bets.map((b) => b.id) ?? []);
      keepPast(store, { v: 1, owner: account, day: guest.day, ids: guest.ids, bets: left, at: 0 });
      queued.push(...left.filter((b) => !before.has(b.id)).map((b) => rowOfDaily(b, guest.day)));
    }
  }

  // "More programs" bets.
  const gMore = readMore(store, 'guest');
  const aMore = readMore(store, account);
  const have = new Set(aMore.played.map((b) => b.id));
  const moreMoving = gMore.played.filter((b) => moving(rowOfMore(b)));
  const added = moreMoving.filter((b) => !have.has(b.id));
  if (added.length) writeMore(store, { ...aMore, played: [...aMore.played, ...added] });
  queued.push(...added.map(rowOfMore));
  const moreStays = gMore.played.filter((b) => !moving(rowOfMore(b)));

  // The guest keeps only what was answered "No" before, as past results; its day record starts afresh.
  drop(store, dayKeyOf('guest'));
  drop(store, pastKeyOf('guest'));
  drop(store, moreKeyOf('guest'));
  for (const d of stays) keepPast(store, { v: 1, owner: 'guest', day: d.day, ids: [], bets: d.bets, at: 0 });
  if (moreStays.length) writeMore(store, { v: 1, owner: 'guest', played: moreStays });

  for (const r of queued) enqueue(store, account, r);
  return queued;
}

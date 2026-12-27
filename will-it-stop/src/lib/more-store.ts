/**
 * "More programs" bets in the browser (SPEC AC-30, AC-31; section 5, "Past results"): kept by person (the guest
 * until sign-in), under `wis.more.guest`. A bet made from a shared link (`#/p/<id>`) counts as one of these. There
 * are no chips and no bonus: each bet is its side and whether it was right, and the streak is read from them.
 */
import type { KV, Owner, Side } from './day-store';

export interface MoreBet {
  id: number;
  side: Side;
  correct: boolean;
  /** When it was placed (ISO 8601, UTC). */
  at: string;
}

export interface MoreRecord {
  v: 1;
  owner: Owner;
  /** In the order they were placed; one per program. */
  played: MoreBet[];
}

/** A person's "More programs" bets: `wis.more.guest`, or `wis.more.<account id>`. */
export const moreKeyOf = (owner: Owner): string => `wis.more.${owner}`;
export const MORE_KEY = moreKeyOf('guest');

const isMoreBet = (b: unknown): b is MoreBet => {
  if (!b || typeof b !== 'object') return false;
  const x = b as Record<string, unknown>;
  return Number.isInteger(x.id) && (x.side === 'stops' || x.side === 'forever') && typeof x.correct === 'boolean' && typeof x.at === 'string';
};

/** The stored record, or an empty one when there is none or it cannot be read; a malformed bet, or a second bet on one program, is dropped. */
export function readMore(store: KV, owner: Owner = 'guest'): MoreRecord {
  const empty: MoreRecord = { v: 1, owner, played: [] };
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(store.get(moreKeyOf(owner)) ?? 'null');
  } catch {
    return empty;
  }
  if (!r || r.v !== 1 || r.owner !== owner || !Array.isArray(r.played)) return empty;
  const seen = new Set<number>();
  const played = (r.played as unknown[]).filter((b): b is MoreBet => isMoreBet(b) && !seen.has(b.id) && Boolean(seen.add(b.id)));
  return { v: 1, owner, played };
}

export const writeMore = (store: KV, r: MoreRecord): void => store.set(moreKeyOf(r.owner), JSON.stringify(r));

/** "Right calls in a row": the right calls since the last wrong one. */
export function streakOf(r: MoreRecord): number {
  let n = 0;
  for (let i = r.played.length - 1; i >= 0 && r.played[i].correct; i--) n++;
  return n;
}

/**
 * A round's plan (AC-50) and the cross-ladder budget (AC-86), in TypeScript on the hub so that a hub day can fix them
 * without a migration (SPEC section 5).
 *
 * - Every pair of entries plays on each map with sides swapped: 6 matches a pair on the three maps.
 * - A match's seed is derived from the round id, the pair and the map (both sides of a pair on a map share it).
 * - The plan for the same round id and entries is the same every time.
 * - When every pair would make more than `roundMatchCap` matches, a subset of the pairs is chosen from the round id, so
 *   that every entry still plays at least 6 matches (D-101).
 */
import { LIMITS, MAP_IDS, sha256 } from '../../bot-ladder/src/core/index.ts';

/** An entry as `start_round_with_key` returns it. */
export interface RoundEntry {
  entry_id: string;
  version_id: string;
  rating: number;
  wins: number;
  draws: number;
  losses: number;
  rounds: number;
  house_key: string | null;
  source: string | null;
}

export interface PlannedMatch {
  /** The pair: `x` is the entry with the lower id, recorded as the match's `a` version (D-102). */
  x: RoundEntry;
  y: RoundEntry;
  mapId: string;
  seed: number;
  /** True when `x` plays side A (it moves first on even ticks); the other match of the pair on the map has it false. */
  xFirst: boolean;
}

export const LADDER_MAPS: readonly string[] = MAP_IDS;
export const MATCHES_PER_PAIR = 2 * LADDER_MAPS.length;

/** A 31-bit seed from a text's SHA-256. */
function seedOf(text: string): number {
  return parseInt(sha256(text).slice(0, 8), 16) >>> 1;
}

/** A seed for the pair (by entry id) on a map in a round. */
export function matchSeed(roundId: string, x: string, y: string, mapId: string): number {
  return seedOf(`bot-ladder round ${roundId} pair ${x} ${y} map ${mapId}`);
}

/** mulberry32, seeded from the round id: the order in which pairs are taken when the round is capped. */
function rngOf(roundId: string): () => number {
  let s = seedOf(`bot-ladder round ${roundId} order`) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many pairs a round of `n` entries plays: all of them, or as many as the cap holds, but never too few to give every entry a pair. */
export function pairsFor(n: number, cap: number = LIMITS.ladder.roundMatchCap): number {
  const all = (n * (n - 1)) / 2;
  if (all * MATCHES_PER_PAIR <= cap) return all;
  return Math.min(all, Math.max(Math.floor(cap / MATCHES_PER_PAIR), Math.ceil(n / 2)));
}

/** The number of matches a round of `n` entries plays. */
export function roundSize(n: number, cap: number = LIMITS.ladder.roundMatchCap): number {
  return n < 2 ? 0 : pairsFor(n, cap) * MATCHES_PER_PAIR;
}

/**
 * The pairs, in the round-robin "circle" order of the entries shuffled by the round id: each turn of the circle pairs
 * every entry once (one sits out when the count is odd, a different one each turn), so the first pairs taken cover
 * every entry before any plays twice.
 */
function circlePairs(ids: string[], roundId: string): [string, string][] {
  const rnd = rngOf(roundId);
  const order = [...ids];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const ring: (string | null)[] = order.length % 2 ? [...order, null] : order;
  const n = ring.length;
  const out: [string, string][] = [];
  for (let turn = 0; turn < n - 1; turn++) {
    for (let k = 0; k < n / 2; k++) {
      const a = ring[k];
      const b = ring[n - 1 - k];
      if (a !== null && b !== null) out.push(a < b ? [a, b] : [b, a]);
    }
    // Keep the first in place and turn the rest by one.
    ring.splice(1, 0, ring.pop() as string | null);
  }
  // The pairs that give an entry its first pair come first (with an odd count, the one that sat out the first turn
  // gets its pair next), so ceil(n / 2) pairs cover every entry; the others follow in the circle's order.
  const seen = new Set<string>();
  const first: [string, string][] = [];
  const rest: [string, string][] = [];
  for (const p of out) {
    if (!seen.has(p[0]) || !seen.has(p[1])) {
      first.push(p);
      seen.add(p[0]);
      seen.add(p[1]);
    } else rest.push(p);
  }
  return [...first, ...rest];
}

/** The round's matches in the order they are played: pair after pair, each on every map, sides swapped. */
export function planRound(roundId: string, entries: readonly RoundEntry[], cap: number = LIMITS.ladder.roundMatchCap): PlannedMatch[] {
  const byId = new Map(entries.map((e) => [e.entry_id, e]));
  if (byId.size !== entries.length) throw new Error('an entry is listed twice');
  const ids = [...byId.keys()].sort();
  if (ids.length < 2) return [];
  const take = pairsFor(ids.length, cap);
  let pairs: [string, string][];
  if (take === (ids.length * (ids.length - 1)) / 2) {
    pairs = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j]]);
  } else pairs = circlePairs(ids, roundId).slice(0, take);
  const out: PlannedMatch[] = [];
  for (const [xi, yi] of pairs) {
    const x = byId.get(xi) as RoundEntry;
    const y = byId.get(yi) as RoundEntry;
    for (const mapId of LADDER_MAPS) {
      const seed = matchSeed(roundId, xi, yi, mapId);
      out.push({ x, y, mapId, seed, xFirst: true }, { x, y, mapId, seed, xFirst: false });
    }
  }
  return out;
}

/** A ladder as `due_ladders_with_key` returns it. */
export interface DueRow {
  ladder_id: string;
  kind: 'public' | 'class';
  non_house_entries: number;
  last_change: string | null;
  last_round: string | null;
  day_matches: number;
  last_round_status: 'running' | 'done' | 'failed' | null;
}

/** How long after a failed round's start its ladder is due again (D-103): not at every look of the scheduler. */
export const FAILED_RETRY_MS = 60 * 60_000;
/** A ladder with no change is due again this long after its last round (SPEC section 6). */
export const STALE_MS = 7 * 24 * 60 * 60_000;
/** The anchors every ladder has (Rusher, Turtler, Scout and counter), counted into a round's size. */
export const ANCHORS = 3;

/**
 * Whether a ladder is due (AC-57): at least two non-house entries (pending or active), and either a change since its
 * last round, a last round more than 7 days old, or no round yet; never while its round runs; a failed last round
 * makes it due again an hour after that round started (AC-55).
 */
export function isDue(l: DueRow, now: number): boolean {
  if (l.non_house_entries < 2) return false;
  if (l.last_round === null) return true;
  if (l.last_round_status === 'running') return false;
  const last = Date.parse(l.last_round);
  if (l.last_round_status === 'failed') return now - last >= FAILED_RETRY_MS;
  if (l.last_change !== null && Date.parse(l.last_change) > last) return true;
  return now - last > STALE_MS;
}

/**
 * The ladders to queue now, in order (AC-86): the due ladders, the two public ones first, then the class ladders by
 * their oldest change first; each takes its round's size from what is left of the day's budget, and one that does
 * not fit is left for the next day (a smaller one after it may still fit). `day_matches` is each ladder's count of
 * ladder matches in this UTC day, so what was spent today is their sum.
 */
export function chooseLadders(rows: readonly DueRow[], now: number, budget: number = LIMITS.ladder.dailyMatchBudget, cap: number = LIMITS.ladder.roundMatchCap): { ladderId: string; size: number }[] {
  let left = budget - rows.reduce((s, r) => s + Math.max(0, r.day_matches), 0);
  const due = rows.filter((r) => isDue(r, now));
  const changed = (r: DueRow) => (r.last_change === null ? Number.POSITIVE_INFINITY : Date.parse(r.last_change));
  due.sort((a, b) => (a.kind === b.kind ? (a.kind === 'class' ? changed(a) - changed(b) || (a.ladder_id < b.ladder_id ? -1 : 1) : 0) : a.kind === 'public' ? -1 : 1));
  const out: { ladderId: string; size: number }[] = [];
  for (const r of due) {
    const size = roundSize(r.non_house_entries + ANCHORS, cap);
    if (size > left) continue;
    out.push({ ladderId: r.ladder_id, size });
    left -= size;
  }
  return out;
}

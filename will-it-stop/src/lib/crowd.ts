/**
 * The crowd counts (SPEC AC-27 to AC-29, section 5): two numbers per bank program, with nothing about who bet.
 *
 * `record_bet(puzzle, side)` adds one bet and answers the counts after it; `puzzle_tally(puzzle)` answers them. Both
 * are called over the Data API with the anon key as the only authorization, also when a player is signed in
 * (AC-28): a plain `fetch` with no session and no cookies, so a sign-in token can never ride along. Without the
 * build's Supabase values (tests, `vite preview`, the Playwright walkthrough) the page counts in memory instead.
 *
 * Which programs this browser has already counted is kept in `localStorage` (section 5: "Ids already counted in the
 * crowd" belong to the browser, not to a person), so a program is counted once, whatever reloads and reopens follow.
 */
import type { KV, Side } from './day-store';

export interface Tally {
  stops: number;
  forever: number;
}

export interface Crowd {
  record(puzzle: number, side: Side, signal: AbortSignal): Promise<Tally>;
  tally(puzzle: number, signal: AbortSignal): Promise<Tally>;
}

export const CROWD_SCHEMA = 'app_will_it_stop';

/** One row `(stops, forever)` from the Data API (an array of one row, or the row), or an error. */
export function tallyOf(json: unknown): Tally {
  const row = (Array.isArray(json) ? json[0] : json) as Record<string, unknown> | undefined;
  const stops = Number(row?.stops);
  const forever = Number(row?.forever);
  if (!Number.isSafeInteger(stops) || !Number.isSafeInteger(forever) || stops < 0 || forever < 0) throw new Error('not a tally');
  return { stops, forever };
}

/** The two functions over the Data API at `url`, with `anonKey` as the only authorization. */
export function httpCrowd(url: string, anonKey: string, fetchFn: typeof fetch = (...a) => fetch(...a)): Crowd {
  const call = async (fn: string, body: Record<string, unknown>, signal: AbortSignal): Promise<Tally> => {
    const res = await fetchFn(`${url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Content-Profile': CROWD_SCHEMA,
        'Accept-Profile': CROWD_SCHEMA,
      },
      body: JSON.stringify(body),
      credentials: 'omit',
      signal,
    });
    if (!res.ok) throw new Error(`${fn}: ${res.status}`);
    return tallyOf(await res.json());
  };
  return {
    record: (puzzle, side, signal) => call('record_bet', { puzzle, side }, signal),
    tally: (puzzle, signal) => call('puzzle_tally', { puzzle }, signal),
  };
}

/** Counts kept in the open page only: the stand-in when the build has no Supabase values. */
export function memoryCrowd(): Crowd {
  const counts = new Map<number, Tally>();
  const get = (puzzle: number) => counts.get(puzzle) ?? { stops: 0, forever: 0 };
  return {
    record: async (puzzle, side) => {
      const t = { ...get(puzzle), [side]: get(puzzle)[side] + 1 };
      counts.set(puzzle, t);
      return { ...t };
    },
    tally: async (puzzle) => ({ ...get(puzzle) }),
  };
}

/** The crowd for this build: the Data API when both public values are set, else counts in memory. */
export function crowdFor(env: Record<string, unknown>): Crowd {
  const url = env.VITE_SUPABASE_URL;
  const key = env.VITE_SUPABASE_ANON_KEY;
  return typeof url === 'string' && url && typeof key === 'string' && key ? httpCrowd(url, key) : memoryCrowd();
}

export const COUNTED_KEY = 'wis.counted';

/** The programs this browser has counted (an unreadable list counts as none). */
export function readCounted(store: KV): Set<number> {
  try {
    const list = JSON.parse(store.get(COUNTED_KEY) ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x) => Number.isInteger(x)) : []);
  } catch {
    return new Set();
  }
}

export function writeCounted(store: KV, ids: Set<number>): void {
  store.set(COUNTED_KEY, JSON.stringify([...ids].sort((a, b) => a - b)));
}

export const SAID_KEY = 'wis.crowd.said';

/**
 * The answer to the last `record_bet` a tab of this browser sent: the counts with that bet in them, or that the call
 * failed. A tab that follows the bet shows these counts instead of asking `puzzle_tally` a few milliseconds after
 * the bet left, before the server may have counted it (R2.2-1). `n` makes each write a change, so every one wakes
 * the other tabs.
 */
export type Said = { id: number; n: number } & ({ stops: number; forever: number } | { failed: true });

export function writeSaid(store: KV, said: Said): void {
  store.set(SAID_KEY, JSON.stringify(said));
}

/** The last answer written, or null when there is none or it cannot be read. */
export function readSaid(store: KV): Said | null {
  try {
    const s = JSON.parse(store.get(SAID_KEY) ?? 'null');
    if (!s || !Number.isInteger(s.id) || typeof s.n !== 'number') return null;
    if (s.failed === true) return { id: s.id, n: s.n, failed: true };
    const t = tallyOf(s);
    return { id: s.id, n: s.n, ...t };
  } catch {
    return null;
  }
}

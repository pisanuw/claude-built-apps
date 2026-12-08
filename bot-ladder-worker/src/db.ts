/**
 * The hub's calls of the database (AC-53, AC-54, AC-57): Supabase's Data API (PostgREST) on schema `app_bot_ladder`,
 * with the app's public anon key. Two kinds of call:
 * - `isAdmin(token)`: `is_admin()` as the caller, with the caller's own token, for the admin routes;
 * - the four runner-key functions, as `anon`, with the hub's runner key as an argument.
 * No service key, no table access: the functions check and store (SPEC section 5). Every answer is read with a size cap
 * before it is parsed, and every call has a time limit.
 */
export const SCHEMA = 'app_bot_ladder';
/**
 * The largest answer read: `start_round_with_key` returns up to 16 people's sources of at most 65,536 bytes each, as
 * JSON text, where a control character is written as six characters (`\u0001`): 16 x 6 x 65,536 = 6,291,456 bytes
 * at worst, with the other fields and the anchors' house keys well under 8 MB (TR4-2). The bound is the JSON text,
 * not the sources' bytes (D-107 counted the bytes).
 */
export const MAX_ANSWER_BYTES = 8 * 1024 * 1024;
export const CALL_TIMEOUT_MS = 20_000;
/**
 * A replay above this is not sent (AC-88): the database would keep the match and drop the replay anyway. In its
 * place the hub sends the mark below (CR-20, D-126).
 */
export const REPLAY_CAP_BYTES = 102_400;

/**
 * What the hub stores in place of a replay over the cap (AC-88, CR-20, D-126): that it was too large, and its size in
 * bytes as JSON text. It goes where the replay would (`replays.replay`, through `record_match_with_key`'s `p_replay`;
 * no new migration), so `match_replay` returns it, and AC-56's retention removes it as it removes a replay. A replay
 * always has `v` and `ticks`, which the mark never has.
 */
export interface TooLargeMark {
  tooLarge: true;
  bytes: number;
}

export function tooLargeMark(bytes: number): TooLargeMark {
  return { tooLarge: true, bytes };
}

/** Whether a stored replay is the hub's mark (for M5's page, AC-61): exactly the mark's two keys. */
export function isTooLargeMark(v: unknown): v is TooLargeMark {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).length === 2 && o.tooLarge === true && Number.isSafeInteger(o.bytes) && (o.bytes as number) > REPLAY_CAP_BYTES;
}

/** The replay as sent: itself up to the cap, the mark with its size above it, none for none. */
export function replayToSend(replay: unknown): unknown {
  if (replay === null || replay === undefined) return null;
  const bytes = Buffer.byteLength(JSON.stringify(replay));
  return bytes <= REPLAY_CAP_BYTES ? replay : tooLargeMark(bytes);
}

export interface DbConfig {
  url: string;
  anonKey: string;
  fetch?: typeof fetch;
  /** Where the client says, once, that is_admin was refused with 403 (R4.2-4 (1)). */
  log?: (line: string) => void;
}

/** A refusal or failure of a call, with PostgREST's code when it gave one (`55006` is "a round is running"). */
export class DbError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = 'DbError';
    this.status = status;
    this.code = code;
  }
}

/** Reads a response body, stopping at `max` bytes (the rest is not read). */
export async function readCapped(res: Response, max: number = MAX_ANSWER_BYTES): Promise<string> {
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > max) {
    await res.body?.cancel();
    throw new DbError(`the answer is over ${max} bytes`, res.status, null);
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await reader.cancel();
      throw new DbError(`the answer is over ${max} bytes`, res.status, null);
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString('utf8');
}

export interface MatchRecord {
  round: string;
  aVersion: string;
  bVersion: string;
  mapId: string;
  seed: number;
  aSideFirst: boolean;
  winner: 'a' | 'b' | 'draw';
  ticks: number;
  forfeit: 'a' | 'b' | 'both' | null;
  /** The replay, or null for none; one over the cap is sent as its mark (CR-20). */
  replay: unknown;
}

export interface FinishItem {
  entry_id: string;
  rating?: number;
  wins?: number;
  draws?: number;
  losses?: number;
  rounds?: number;
  reject_reason?: string;
}

export interface Db {
  isAdmin(token: string): Promise<boolean>;
  startRound(key: string, ladderId: string, total: number): Promise<{ round_id: string; entries: unknown[] }>;
  recordMatch(key: string, m: MatchRecord): Promise<string>;
  finishRound(key: string, roundId: string, results: FinishItem[]): Promise<unknown>;
  dueLadders(key: string): Promise<unknown[]>;
}

export function createDb(cfg: DbConfig): Db {
  const f = cfg.fetch ?? fetch;
  const base = cfg.url.replace(/\/+$/, '');
  let said403 = false;
  const call = async (fn: string, args: Record<string, unknown>, token: string): Promise<unknown> => {
    let res: Response;
    try {
      res = await f(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, authorization: `Bearer ${token}`, 'content-type': 'application/json', 'content-profile': SCHEMA, 'accept-profile': SCHEMA },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
    } catch (e) {
      throw new DbError(`${fn}: the database did not answer (${e instanceof Error ? e.message : String(e)})`, 0, null);
    }
    const text = await readCapped(res);
    if (!res.ok) {
      let code: string | null = null;
      let message = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { code?: unknown; message?: unknown };
        if (typeof j.code === 'string') code = j.code;
        if (typeof j.message === 'string') message = j.message.slice(0, 300);
      } catch {
        // not JSON: the text's start is the message
      }
      throw new DbError(`${fn}: ${message}`, res.status, code);
    }
    return text === '' ? null : (JSON.parse(text) as unknown);
  };
  const asList = (v: unknown, fn: string): unknown[] => {
    if (!Array.isArray(v)) throw new DbError(`${fn}: the answer is not a list`, 200, null);
    return v;
  };
  return {
    async isAdmin(token) {
      try {
        return (await call('is_admin', {}, token)) === true;
      } catch (e) {
        // A token the Data API refuses (not a JWT, expired) is not an admin's: 401, not an outage (R4.1-4). A 403 is
        // the anon key, or a grant the database lost: also "not an admin", but said once in the log, so that a lost
        // grant shows (R4.2-4 (1)). No answer, or a 5xx, still throws.
        if (e instanceof DbError && e.status === 401) return false;
        if (e instanceof DbError && e.status === 403) {
          if (!said403) cfg.log?.(`bot-ladder: is_admin answered 403 (${e.message}); read as not an admin. If no admin can run a round, check that authenticated may execute is_admin.`.slice(0, 300));
          said403 = true;
          return false;
        }
        throw e;
      }
    },
    async startRound(key, ladderId, total) {
      const v = (await call('start_round_with_key', { p_key: key, p_ladder: ladderId, p_total: total }, cfg.anonKey)) as { round_id?: unknown; entries?: unknown };
      if (!v || typeof v.round_id !== 'string') throw new DbError('start_round_with_key: no round id in the answer', 200, null);
      return { round_id: v.round_id, entries: asList(v.entries, 'start_round_with_key') };
    },
    async recordMatch(key, m) {
      const replay = replayToSend(m.replay);
      const v = await call('record_match_with_key', {
        p_key: key,
        p_round: m.round,
        p_a_version: m.aVersion,
        p_b_version: m.bVersion,
        p_map: m.mapId,
        p_seed: m.seed,
        p_a_side_first: m.aSideFirst,
        p_winner: m.winner,
        p_ticks: m.ticks,
        p_forfeit: m.forfeit,
        p_replay: replay,
      }, cfg.anonKey);
      return String(v);
    },
    async finishRound(key, roundId, results) {
      return call('finish_round_with_key', { p_key: key, p_round: roundId, p_results: results }, cfg.anonKey);
    },
    async dueLadders(key) {
      return asList(await call('due_ladders_with_key', { p_key: key }, cfg.anonKey), 'due_ladders_with_key');
    },
  };
}

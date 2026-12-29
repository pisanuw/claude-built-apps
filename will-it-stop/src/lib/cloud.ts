/**
 * The signed-in person's history in the database (SPEC section 5; AC-40 to AC-43, AC-45, AC-46), through the
 * signed-in supabase-js client: the person's own `results` rows (row level security lets them read, add and delete
 * only their own), `touch_person()`, their `people` row, and the three admin functions. A person's rows are read in
 * pages ordered by `created_at`, then `id`, asking for 1,000 at a time and stopping only at an empty page, so a Data
 * API capped at fewer rows than asked still gives every row (S3-1).
 */
import { asRow, type ResultRow } from './saves';

/** The columns of `results` the page reads (no `user_id`: every row read is the person's own). */
export const ROW_COLUMNS = 'id,day,puzzle_id,mode,side,stake,bonus,correct,bonus_correct,chips_delta,created_at';
/** Rows asked for in one page. */
export const PAGE = 1000;
/** A bound on pages, so a Data API that never answers with an empty page cannot keep the page reading for ever. */
export const MAX_PAGES = 500;

/**
 * How a save ended: saved; a duplicate (23505) with the database's row when it could be read; the daily bound
 * (P0001 `daily_limit`); a row the database can never take (any other SQLSTATE of class 22, data, or 23, a
 * constraint); or failed (the network, the session, anything else), to be sent again.
 */
export type SaveAnswer = { kind: 'saved' } | { kind: 'duplicate'; row: ResultRow | null } | { kind: 'limit' } | { kind: 'rejected' } | { kind: 'failed' };

export interface AdminStats {
  people: number;
  new_7_days: number;
  saved_bets: number;
  crowd_bets: number;
}
export interface AdminUser {
  user_id: string;
  email: string | null;
  display_name: string | null;
  first_seen: string;
  last_seen: string;
  days_played: number;
  bets: number;
}
export interface AdminTally {
  puzzle_id: number;
  stops: number;
  forever: number;
}

/** Thrown by an admin call for a caller who is not an admin (SQLSTATE 42501, `not_admin`). */
export class NotAdmin extends Error {
  constructor() {
    super('not_admin');
  }
}

export interface Cloud {
  /** `touch_person()`: at sign-in, and once on each page load with a session (AC-40). */
  touch(): Promise<void>;
  save(row: ResultRow): Promise<SaveAnswer>;
  /** The person's daily rows of one day (YYYY-MM-DD). Throws when the read fails. */
  daily(day: string): Promise<ResultRow[]>;
  /** Every row of the person, read in pages (S3-1). Throws when a read fails. */
  all(): Promise<ResultRow[]>;
  /** The person's `people` row. Throws when the read fails. */
  person(): Promise<{ first_seen: string; last_seen: string } | null>;
  /** Deletes every row of the person (AC-43). Throws when it fails. */
  deleteAll(): Promise<void>;
  adminStats(): Promise<AdminStats>;
  adminUsers(): Promise<AdminUser[]>;
  adminTallies(): Promise<AdminTally[]>;
}

type DbError = { code?: string; message?: string } | null;
type Answer = { data: unknown; error: DbError };

/** The parts of a supabase-js query builder used here (so a test can give a fake). */
export interface Query extends PromiseLike<Answer> {
  select(columns: string): Query;
  insert(row: unknown): Query;
  delete(): Query;
  eq(column: string, value: unknown): Query;
  order(column: string, opts?: { ascending: boolean }): Query;
  range(from: number, to: number): Query;
  limit(n: number): Query;
  maybeSingle(): Query;
}
export interface DbClient {
  from(table: string): Query;
  rpc(fn: string): PromiseLike<Answer>;
}

const rows = (data: unknown): ResultRow[] => (Array.isArray(data) ? data.map(asRow).filter((r): r is ResultRow => r !== null) : []);

/** Every row a page reader gives, reading pages of PAGE from `from` until a page is empty. */
export async function readPaged(page: (from: number, to: number) => PromiseLike<Answer>): Promise<ResultRow[]> {
  const out: ResultRow[] = [];
  let offset = 0;
  for (let n = 0; n < MAX_PAGES; n++) {
    const { data, error } = await page(offset, offset + PAGE - 1);
    if (error) throw new Error(error.message ?? 'read failed');
    const list = Array.isArray(data) ? data : [];
    if (list.length === 0) return out;
    offset += list.length;
    out.push(...rows(list));
  }
  throw new Error('too many pages');
}

/** The person's history through `client` (the app's signed-in supabase-js client; `account` is their id). */
export function supabaseCloud(client: DbClient, account: string): Cloud {
  const results = () => client.from('results');
  /** The person's rows, named by account as well as by row level security: a read sent under another session gets none. */
  const mineOnly = () => results().select(ROW_COLUMNS).eq('user_id', account);
  const admin = async (fn: string): Promise<unknown> => {
    const { data, error } = await client.rpc(fn);
    if (error?.code === '42501') throw new NotAdmin();
    if (error) throw new Error(error.message ?? fn);
    return data;
  };
  return {
    async touch() {
      await client.rpc('touch_person');
    },
    async save(row) {
      let error: DbError;
      // The row names its account: a row of one account sent under another's session fails the insert policy.
      const sent = {
        user_id: account,
        day: row.day,
        puzzle_id: row.puzzle_id,
        mode: row.mode,
        side: row.side,
        stake: row.stake,
        bonus: row.bonus,
        correct: row.correct,
        bonus_correct: row.bonus_correct,
        chips_delta: row.chips_delta,
      };
      try {
        ({ error } = await results().insert(sent));
      } catch {
        return { kind: 'failed' };
      }
      if (!error) return { kind: 'saved' };
      if (error.code === 'P0001' && /daily_limit/.test(error.message ?? '')) return { kind: 'limit' };
      if (error.code !== '23505') return /^2[23]/.test(error.code ?? '') ? { kind: 'rejected' } : { kind: 'failed' };
      try {
        let q = mineOnly().eq('mode', row.mode).eq('puzzle_id', row.puzzle_id);
        if (row.mode === 'daily') q = q.eq('day', row.day);
        const { data } = await q.limit(1);
        return { kind: 'duplicate', row: rows(data)[0] ?? null };
      } catch {
        return { kind: 'duplicate', row: null };
      }
    },
    async daily(day) {
      const { data, error } = await mineOnly().eq('mode', 'daily').eq('day', day).order('created_at').order('id');
      if (error) throw new Error(error.message ?? 'read failed');
      return rows(data);
    },
    all: () => readPaged((from, to) => mineOnly().order('created_at').order('id').range(from, to)),
    async person() {
      const { data, error } = await client.from('people').select('first_seen,last_seen').eq('user_id', account).maybeSingle();
      if (error) throw new Error(error.message ?? 'read failed');
      const p = data as { first_seen?: unknown; last_seen?: unknown } | null;
      return p && typeof p.first_seen === 'string' && typeof p.last_seen === 'string' ? { first_seen: p.first_seen, last_seen: p.last_seen } : null;
    },
    async deleteAll() {
      const { error } = await results().delete().eq('user_id', account);
      if (error) throw new Error(error.message ?? 'delete failed');
    },
    adminStats: async () => admin('admin_stats') as Promise<AdminStats>,
    adminUsers: async () => ((await admin('admin_users')) as AdminUser[] | null) ?? [],
    adminTallies: async () => ((await admin('admin_tallies')) as AdminTally[] | null) ?? [],
  };
}

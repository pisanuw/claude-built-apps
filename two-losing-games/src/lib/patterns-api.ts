/**
 * A signed-in person's data in `app_two_losing_games` (SPEC section 6, "The contract of 0001"), through the Data API:
 * the patterns they tried (strategy forms), when they first and last used the app, and the admin's list. The page
 * talks to this interface only, so its tests use a fake and the Supabase one is tested against a real Postgres
 * (test/patterns-api.test.ts, test/pglite-rest.ts).
 *
 * Every call is made with the client's current session; row level security keeps it to that person's rows. Nothing
 * here is called while nobody is signed in (AC-28).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

/** What "Download my data" saves (AC-33): the patterns with their dates, and the first and last visit. */
export interface MyData {
  patterns: { pattern: string; created_at: string }[];
  first_seen: string | null;
  last_seen: string | null;
}

/** One row of `admin_users()` (AC-35). */
export interface AdminRow {
  email: string | null;
  name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  patterns: number;
}

export interface AccountApi {
  /** The person's saved patterns, oldest first. */
  load(): Promise<string[]>;
  /**
   * Saves strategy forms; a repeat changes nothing. `full` when the 500 trigger refused them (none is saved then).
   * With `owner`, each row names that person, so a session that has meanwhile become another person's is refused by
   * the row level security of `0001` (`with check (user_id = auth.uid())`) instead of saving to them (R5.1-4).
   */
  save(forms: readonly string[], owner?: string): Promise<'saved' | 'full'>;
  /** Deletes one saved pattern; one already gone counts as deleted. */
  remove(form: string): Promise<void>;
  /** Records this visit (first seen once, last seen at most once an hour). */
  touchVisit(): Promise<void>;
  /** The person's data, read by select. */
  myData(): Promise<MyData>;
  /** Deletes the person's patterns and visit row; answers how many patterns were deleted. */
  deleteMyData(): Promise<number>;
  isAdmin(): Promise<boolean>;
  adminUsers(): Promise<AdminRow[]>;
}

/** A refused or failed call; `code` is the SQLSTATE or PostgREST code when there is one. */
export class AccountError extends Error {
  constructor(
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

/** The trigger's answer to a 501st pattern (SQLSTATE P0001, message `pattern limit`). */
export function isPatternLimit(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  return Boolean(error && error.code === 'P0001' && /pattern limit/.test(error.message ?? ''));
}

type PgError = { code?: string; message: string } | null;

/** At most this many rows of the admin's list (AC-35, the function's own limit). */
export const ADMIN_LIMIT = 2000;
/** At most this many saved patterns (the 500 trigger). */
const PATTERN_LIMIT = 500;
/** Rows asked for per request. */
const PAGE = 1000;

/**
 * Reads a list in pages, from offset 0, until a page comes back empty or `limit` rows are in (R4.1-8): the Data API's
 * row cap (`max_rows`, unread on the shared project) may answer fewer rows than asked, so a short page proves
 * nothing; only an empty one ends the list. `page(from, to)` must ask for rows `from` to `to` in a total order.
 */
async function readAll<T>(limit: number, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: PgError }>, what: string): Promise<T[]> {
  const out: T[] = [];
  while (out.length < limit) {
    const from = out.length;
    const { data, error } = await page(from, Math.min(from + PAGE, limit) - 1);
    if (error) fail(what, error);
    const rows = (data ?? []) as T[];
    if (rows.length === 0) break;
    out.push(...rows.slice(0, limit - from));
  }
  return out;
}
type DataClient = Pick<SupabaseClient, 'from' | 'rpc'>;

const fail = (what: string, error: NonNullable<PgError>): never => {
  throw new AccountError(`${what}: ${error.message}`, error.code ?? null);
};

/** The Data API over the app's client (created with `db: { schema: 'app_two_losing_games' }`). */
export function supabaseAccountApi(client: DataClient): AccountApi {
  return {
    async load() {
      const rows = await readAll<{ pattern: unknown }>(
        PATTERN_LIMIT,
        (from, to) => client.from('patterns').select('pattern').order('created_at', { ascending: true }).order('pattern', { ascending: true }).range(from, to),
        'load',
      );
      return rows.map((r) => r.pattern).filter((p): p is string => typeof p === 'string');
    },
    async save(forms, owner) {
      if (forms.length === 0) return 'saved';
      const { error } = await client.from('patterns').upsert(
        forms.map((pattern) => (owner ? { pattern, user_id: owner } : { pattern })),
        { onConflict: 'user_id,pattern', ignoreDuplicates: true },
      );
      if (isPatternLimit(error)) return 'full';
      if (error) fail('save', error);
      return 'saved';
    },
    async remove(form) {
      const { error } = await client.from('patterns').delete().eq('pattern', form);
      if (error) fail('remove', error);
    },
    async touchVisit() {
      const { error } = await client.rpc('touch_visit');
      if (error) fail('touch_visit', error);
    },
    async myData() {
      const [patterns, v] = await Promise.all([
        readAll<{ pattern: string; created_at: string }>(
          PATTERN_LIMIT,
          (from, to) => client.from('patterns').select('pattern, created_at').order('created_at', { ascending: true }).order('pattern', { ascending: true }).range(from, to),
          'patterns',
        ),
        client.from('visits').select('first_seen, last_seen').maybeSingle(),
      ]);
      if (v.error) fail('visits', v.error);
      const visit = v.data as { first_seen: string; last_seen: string } | null;
      return {
        patterns: patterns.map((r) => ({ pattern: r.pattern, created_at: r.created_at })),
        first_seen: visit?.first_seen ?? null,
        last_seen: visit?.last_seen ?? null,
      };
    },
    async deleteMyData() {
      const { data, error } = await client.rpc('delete_my_data');
      if (error) fail('delete_my_data', error);
      const n = Number(data);
      if (!Number.isInteger(n) || n < 0) throw new AccountError('delete_my_data: unexpected answer');
      return n;
    },
    async isAdmin() {
      const { data, error } = await client.rpc('is_admin');
      if (error) fail('is_admin', error);
      return data === true;
    },
    async adminUsers() {
      // The function's order is total (first seen, email, id), so pages neither repeat nor skip a person.
      const rows = await readAll<Record<string, unknown>>(ADMIN_LIMIT, (from, to) => client.rpc('admin_users').range(from, to), 'admin_users');
      return rows.map((r) => ({
        email: r.email == null ? null : String(r.email),
        name: r.name == null ? null : String(r.name),
        first_seen: r.first_seen == null ? null : String(r.first_seen),
        last_seen: r.last_seen == null ? null : String(r.last_seen),
        patterns: Number(r.patterns) || 0,
      }));
    },
  };
}

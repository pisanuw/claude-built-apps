/**
 * A signed-in person's data in `app_two_losing_games` (SPEC section 6, "The contract of 0001"), through the Data API:
 * the patterns they tried (strategy forms), when they first and last used the app, and the admin's list. The page
 * talks to this interface only, so its tests use a fake and the Supabase one is tested against a real Postgres
 * (test/patterns-api.test.ts, test/pglite-rest.ts).
 *
 * Every call names the person it is for, and its request carries that person's token as its own `Authorization`
 * header (RTR-1, D-81): the client's stored session may already be another person's, or nobody's, when another tab
 * has signed in, so the token is chosen for the person (`TokenFor`, src/signin.ts), never taken from whatever the
 * client holds. With no token for that person nothing is sent and the call fails. Row level security keeps each call
 * to that person's rows. Nothing here is called while nobody is signed in (AC-28).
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

/** Each call's first argument is the id of the person it is for; the request goes with that person's token (D-81). */
export interface AccountApi {
  /** The person's saved patterns, oldest first. */
  load(user: string): Promise<string[]>;
  /**
   * Saves strategy forms; a repeat changes nothing. `full` when the 500 trigger refused them (none is saved then).
   * Each row names its person, so a token that is not theirs is refused by the row level security of `0001`
   * (`with check (user_id = auth.uid())`) instead of saving to someone else (R5.1-4).
   */
  save(user: string, forms: readonly string[]): Promise<'saved' | 'full'>;
  /** Deletes one of the person's saved patterns; one already gone counts as deleted. */
  remove(user: string, form: string): Promise<void>;
  /** Records this visit (first seen once, last seen at most once an hour). */
  touchVisit(user: string): Promise<void>;
  /** The person's data, read by select. */
  myData(user: string): Promise<MyData>;
  /** Deletes the person's patterns and visit row; answers how many patterns were deleted. */
  deleteMyData(user: string): Promise<number>;
  isAdmin(user: string): Promise<boolean>;
  adminUsers(user: string): Promise<AdminRow[]>;
}

/** The token for a request of `user`'s, or null when there is none for them (src/signin.ts, `sessionTokens`). */
export type TokenFor = (user: string) => Promise<string | null>;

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

/** The message of a call refused before it is sent: there is no token for its person (D-81). */
export const NO_SESSION = 'no session for this person';

const fail = (what: string, error: NonNullable<PgError>): never => {
  throw new AccountError(`${what}: ${error.message}`, error.code ?? null);
};

/**
 * The Data API over the app's client (created with `db: { schema: 'app_two_losing_games' }`). `tokenFor` chooses each
 * request's token for the person the call is for; each page of a read asks again (the library may refresh the session
 * between pages). supabase-js keeps an `Authorization` header that a request already has.
 */
export function supabaseAccountApi(client: DataClient, tokenFor: TokenFor): AccountApi {
  /** The header for a request of `user`'s; throws, so that nothing is sent, when there is no token for them. */
  const bearer = async (user: string, what: string): Promise<string> => {
    const token = await tokenFor(user);
    if (!token) throw new AccountError(`${what}: ${NO_SESSION}`);
    return `Bearer ${token}`;
  };
  return {
    async load(user) {
      const rows = await readAll<{ pattern: unknown }>(
        PATTERN_LIMIT,
        async (from, to) =>
          client
            .from('patterns')
            .select('pattern')
            .order('created_at', { ascending: true })
            .order('pattern', { ascending: true })
            .range(from, to)
            .setHeader('Authorization', await bearer(user, 'load')),
        'load',
      );
      return rows.map((r) => r.pattern).filter((p): p is string => typeof p === 'string');
    },
    async save(user, forms) {
      if (forms.length === 0) return 'saved';
      const auth = await bearer(user, 'save');
      const { error } = await client
        .from('patterns')
        .upsert(
          forms.map((pattern) => ({ pattern, user_id: user })),
          { onConflict: 'user_id,pattern', ignoreDuplicates: true },
        )
        .setHeader('Authorization', auth);
      if (isPatternLimit(error)) return 'full';
      if (error) fail('save', error);
      return 'saved';
    },
    async remove(user, form) {
      const auth = await bearer(user, 'remove');
      const { error } = await client.from('patterns').delete().eq('user_id', user).eq('pattern', form).setHeader('Authorization', auth);
      if (error) fail('remove', error);
    },
    async touchVisit(user) {
      const auth = await bearer(user, 'touch_visit');
      const { error } = await client.rpc('touch_visit').setHeader('Authorization', auth);
      if (error) fail('touch_visit', error);
    },
    async myData(user) {
      const [patterns, v] = await Promise.all([
        readAll<{ pattern: string; created_at: string }>(
          PATTERN_LIMIT,
          async (from, to) =>
            client
              .from('patterns')
              .select('pattern, created_at')
              .order('created_at', { ascending: true })
              .order('pattern', { ascending: true })
              .range(from, to)
              .setHeader('Authorization', await bearer(user, 'patterns')),
          'patterns',
        ),
        bearer(user, 'visits').then((auth) => client.from('visits').select('first_seen, last_seen').maybeSingle().setHeader('Authorization', auth)),
      ]);
      if (v.error) fail('visits', v.error);
      const visit = v.data as { first_seen: string; last_seen: string } | null;
      return {
        patterns: patterns.map((r) => ({ pattern: r.pattern, created_at: r.created_at })),
        first_seen: visit?.first_seen ?? null,
        last_seen: visit?.last_seen ?? null,
      };
    },
    async deleteMyData(user) {
      const auth = await bearer(user, 'delete_my_data');
      const { data, error } = await client.rpc('delete_my_data').setHeader('Authorization', auth);
      if (error) fail('delete_my_data', error);
      const n = Number(data);
      if (!Number.isInteger(n) || n < 0) throw new AccountError('delete_my_data: unexpected answer');
      return n;
    },
    async isAdmin(user) {
      const auth = await bearer(user, 'is_admin');
      const { data, error } = await client.rpc('is_admin').setHeader('Authorization', auth);
      if (error) fail('is_admin', error);
      return data === true;
    },
    async adminUsers(user) {
      // The function's order is total (first seen, email, id), so pages neither repeat nor skip a person.
      const rows = await readAll<Record<string, unknown>>(ADMIN_LIMIT, async (from, to) => client.rpc('admin_users').range(from, to).setHeader('Authorization', await bearer(user, 'admin_users')), 'admin_users');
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

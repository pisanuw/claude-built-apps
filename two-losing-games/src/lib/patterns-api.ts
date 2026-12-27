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
  /** Saves strategy forms; a repeat changes nothing. `full` when the 500 trigger refused them (none is saved then). */
  save(forms: readonly string[]): Promise<'saved' | 'full'>;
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
type DataClient = Pick<SupabaseClient, 'from' | 'rpc'>;

const fail = (what: string, error: NonNullable<PgError>): never => {
  throw new AccountError(`${what}: ${error.message}`, error.code ?? null);
};

/** The Data API over the app's client (created with `db: { schema: 'app_two_losing_games' }`). */
export function supabaseAccountApi(client: DataClient): AccountApi {
  return {
    async load() {
      const { data, error } = await client.from('patterns').select('pattern').order('created_at', { ascending: true }).order('pattern', { ascending: true });
      if (error) fail('load', error);
      return ((data ?? []) as { pattern: unknown }[]).map((r) => r.pattern).filter((p): p is string => typeof p === 'string');
    },
    async save(forms) {
      if (forms.length === 0) return 'saved';
      const { error } = await client.from('patterns').upsert(
        forms.map((pattern) => ({ pattern })),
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
      const [p, v] = await Promise.all([
        client.from('patterns').select('pattern, created_at').order('created_at', { ascending: true }).order('pattern', { ascending: true }),
        client.from('visits').select('first_seen, last_seen').maybeSingle(),
      ]);
      if (p.error) fail('patterns', p.error);
      if (v.error) fail('visits', v.error);
      const visit = v.data as { first_seen: string; last_seen: string } | null;
      return {
        patterns: ((p.data ?? []) as { pattern: string; created_at: string }[]).map((r) => ({ pattern: r.pattern, created_at: r.created_at })),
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
      const { data, error } = await client.rpc('admin_users');
      if (error) fail('admin_users', error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        email: r.email == null ? null : String(r.email),
        name: r.name == null ? null : String(r.name),
        first_seen: r.first_seen == null ? null : String(r.first_seen),
        last_seen: r.last_seen == null ? null : String(r.last_seen),
        patterns: Number(r.patterns) || 0,
      }));
    },
  };
}

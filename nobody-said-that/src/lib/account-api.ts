/**
 * The account's data, through the Data API (SPEC section 5): the person's `people` row and `solves` rows, and the
 * schema's three functions. Row level security decides what each call may read or write; the page only asks.
 *
 * supabase-js retries a failed read (GET) up to three times, after 1, 2 and 4 seconds, and never retries a write or a
 * function call (knowledge/README.md, 2026-12-24). So a function call that fails is reported at once, and the page
 * says so (AC-33); a read that fails is reported after about seven seconds.
 *
 * Each call names the person it is for, and its request carries that person's token as its own `Authorization`
 * header (R5.3-1, D-100). The client would otherwise take the token from `localStorage` when the request leaves, and
 * with two tabs that is not always the person the page was told about: another tab's sign-in reaches this one as a
 * change of the stored session and as the sign-in library's broadcast, in either order. With no token for that
 * person, nothing is sent and the call fails as any failed request does.
 */
import type { AppClient } from './supabase';
import { validSolve, type Solve } from '../core/progress';

/** A `solves` row, as `record_solve` returns it and as the export lists it. */
export interface SolveRow {
  case_id: string;
  lines: number;
  tries: number;
  solved_at: string;
}

/** The person's `people` row. */
export interface PersonRow {
  user_id: string;
  first_seen: string;
  last_seen: string;
}

/** One person in the admin list (section 5, `admin_users()`). */
export interface AdminUser {
  user_id: string;
  email: string | null;
  name: string | null;
  first_seen: string;
  last_seen: string;
  solved: number;
}

/** What `record_solve` answered: the row it kept, or a refusal (`invalid`: SQLSTATE 22023, never worth sending again). */
export type RecordAnswer = { ok: true; row: SolveRow } | { ok: false; invalid: boolean };

export type AdminAnswer = { ok: true; users: AdminUser[] } | { ok: false };

export interface AccountApi {
  /** `touch_person()` for `user`. Never throws: a failure changes nothing on the page (AC-32). */
  touch(user: string): Promise<void>;
  /** `record_solve(case_id, lines, tries)` for `user`. Never throws. */
  record(user: string, id: string, solve: Solve): Promise<RecordAnswer>;
  /** Every `solves` row of `user`. Throws when the rows could not be read. */
  solves(user: string): Promise<SolveRow[]>;
  /** The `people` row of `user`, or null. Throws when it could not be read. */
  person(user: string): Promise<PersonRow | null>;
  /** Deletes every `solves` row of `user`. Throws when it failed. */
  deleteSolves(user: string): Promise<void>;
  /** `admin_users()`, asked by `user`. Throws when it failed. */
  adminUsers(user: string): Promise<AdminAnswer>;
}

/** The access token of `user`'s session, or null when this page holds none for them (src/signin.ts, `sessionTokens`). */
export type TokenFor = (user: string) => Promise<string | null>;

/** A row as the page uses it, or null when it is not one (a damaged answer is treated as a failure). */
export function toSolveRow(value: unknown): SolveRow | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.case_id !== 'string' || typeof v.solved_at !== 'string' || !validSolve(v.case_id, v)) return null;
  return { case_id: v.case_id, lines: v.lines as number, tries: v.tries as number, solved_at: v.solved_at };
}

function toPersonRow(value: unknown): PersonRow | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.user_id !== 'string' || typeof v.first_seen !== 'string' || typeof v.last_seen !== 'string') return null;
  return { user_id: v.user_id, first_seen: v.first_seen, last_seen: v.last_seen };
}

const text = (v: unknown) => (typeof v === 'string' ? v : null);

function toAdminUser(value: unknown): AdminUser | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.user_id !== 'string' || typeof v.first_seen !== 'string' || typeof v.last_seen !== 'string' || typeof v.solved !== 'number') return null;
  return { user_id: v.user_id, email: text(v.email), name: text(v.name), first_seen: v.first_seen, last_seen: v.last_seen, solved: v.solved };
}

/** Reads `admin_users()`'s object; anything else is a failure. */
export function toAdminAnswer(data: unknown): AdminAnswer {
  const d = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  if (d.ok === false) return { ok: false };
  if (d.ok !== true || !Array.isArray(d.users)) throw new Error('admin_users answered something else');
  const users = d.users.map(toAdminUser);
  if (users.some((u) => u === null)) throw new Error('admin_users answered something else');
  return { ok: true, users: users as AdminUser[] };
}

/** Rows are read a page at a time, ordered by case, until a page comes back empty (knowledge/README.md, 2026-12-26). */
export const PAGE = 1000;

export function supabaseAccountApi(client: AppClient, tokenFor: TokenFor): AccountApi {
  /** The header for a request of `user`'s; throws, so that nothing is sent, when there is no token for them. */
  const bearer = async (user: string): Promise<string> => {
    const token = await tokenFor(user);
    if (!token) throw new Error('no session for this person');
    return `Bearer ${token}`;
  };
  return {
    async touch(user) {
      try {
        const auth = await bearer(user);
        await client.rpc('touch_person').setHeader('Authorization', auth);
      } catch {
        /* ignored: AC-32 */
      }
    },
    async record(user, id, solve) {
      try {
        const auth = await bearer(user);
        const { data, error } = await client.rpc('record_solve', { case_id: id, lines: solve.lines, tries: solve.tries }).setHeader('Authorization', auth);
        if (error) return { ok: false, invalid: error.code === '22023' };
        const row = toSolveRow(data);
        return row ? { ok: true, row } : { ok: false, invalid: false };
      } catch {
        return { ok: false, invalid: false };
      }
    },
    async solves(user) {
      const rows: SolveRow[] = [];
      // The next page starts after the rows received, so a server cap below PAGE loses nothing.
      for (let from = 0; ; ) {
        const auth = await bearer(user);
        const { data, error } = await client.from('solves').select('case_id,lines,tries,solved_at').order('case_id').range(from, from + PAGE - 1).setHeader('Authorization', auth);
        if (error || !Array.isArray(data)) throw new Error('solves could not be read');
        if (data.length === 0) return rows;
        from += data.length;
        for (const value of data) {
          const row = toSolveRow(value);
          if (row) rows.push(row);
        }
      }
    },
    async person(user) {
      const auth = await bearer(user);
      const { data, error } = await client.from('people').select('user_id,first_seen,last_seen').limit(1).setHeader('Authorization', auth);
      if (error || !Array.isArray(data)) throw new Error('people could not be read');
      return data.length ? toPersonRow(data[0]) : null;
    },
    async deleteSolves(user) {
      const auth = await bearer(user);
      const { error } = await client.from('solves').delete().eq('user_id', user).setHeader('Authorization', auth);
      if (error) throw new Error('solves could not be deleted');
    },
    async adminUsers(user) {
      const auth = await bearer(user);
      const { data, error } = await client.rpc('admin_users').setHeader('Authorization', auth);
      if (error) throw new Error('admin_users failed');
      return toAdminAnswer(data);
    },
  };
}

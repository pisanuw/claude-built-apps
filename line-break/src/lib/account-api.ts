/**
 * The signed-in person's calls to the database (SPEC section 5): `touch_person`, their `progress` rows (read, and
 * written as an upsert with `updated_at`, R1a.T-2), their rule (milestone 5 reads it), `export_my_data`,
 * `delete_my_data`, and the admin functions. Each call runs as the signed-in person through supabase-js, so row level
 * security and the functions' own checks decide. Every failure throws an `AccountError`; the callers say it in words.
 *
 * The rows carry the person's `user_id`, so a write that somehow went out with another person's token is refused by
 * row level security instead of landing in the wrong account (AC-50).
 */
import { rowsOf, type ProgressRow } from '../core/sync';

export class AccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountError';
  }
}

export interface DeleteCounts {
  readonly progress: number;
  readonly rules: number;
  readonly classes: number;
}

export interface AdminUser {
  readonly user_id: string;
  readonly email: string | null;
  readonly display_name: string | null;
  readonly first_seen: string;
  readonly last_seen: string;
}

export interface AdminStats {
  readonly keys: readonly { readonly level_key: string; readonly rows: number; readonly players: number }[];
  readonly other_keys: number;
  readonly other_rows: number;
  readonly total_rows: number;
  readonly class_rows: number;
  readonly today_rows: number;
  readonly classes: number;
  readonly members: number;
}

export interface AccountApi {
  touch(): Promise<void>;
  loadProgress(userId: string): Promise<ProgressRow[]>;
  saveProgress(userId: string, rows: readonly ProgressRow[]): Promise<void>;
  saveRule(userId: string, source: string): Promise<void>;
  /** `export_my_data`'s whole answer, the file "Download my data" saves (AC-27, AC-53). */
  exportData(): Promise<Record<string, unknown>>;
  deleteData(): Promise<DeleteCounts>;
  adminUsers(): Promise<readonly AdminUser[] | 'not_admin'>;
  adminStats(): Promise<AdminStats | 'not_admin'>;
}

/** A request on its way: awaited for its answer, and given a header first (the person's own token, R3.1-14). */
export interface Query extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  setHeader(name: string, value: string): Query;
}
type Result = Query;

/** The part of the app's Supabase client these calls use. */
export interface DataClient {
  rpc(fn: string): Result;
  from(table: string): {
    select(columns: string): { eq(column: string, value: string): Result };
    upsert(rows: readonly Record<string, unknown>[], opts: { onConflict: string }): Result;
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Whether a JWT's `exp` is more than a minute after `at`; a token that cannot be read counts as not fresh. */
export function fresh(jwt: string, at: Date): boolean {
  try {
    const part = jwt.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' && exp * 1000 - 60_000 > at.getTime();
  } catch {
    return false;
  }
}

async function send(p: Result, what: string): Promise<unknown> {
  let r: Awaited<Result>;
  try {
    r = await p;
  } catch {
    throw new AccountError(`${what}: could not reach the database`);
  }
  if (r.error) throw new AccountError(`${what}: ${r.error.message}`);
  return r.data;
}

/** A function's `{ ok: true, … }` answer, or 'not_admin', or an error. */
function okOf(data: unknown, what: string): Record<string, unknown> | 'not_admin' {
  const d = obj(data);
  if (d.ok === true) return d;
  if (d.ok === false && d.error === 'not_admin') return 'not_admin';
  throw new AccountError(`${what}: unexpected answer`);
}

function okOnly(data: unknown, what: string): Record<string, unknown> {
  const d = okOf(data, what);
  if (d === 'not_admin') throw new AccountError(`${what}: unexpected answer`);
  return d;
}

/**
 * `token` gives the access token of the session the page's person comes from (onAuth's), sent with every request in
 * place of the stored one. Another tab's sign-in can reach this tab before the stored session changes (knowledge/README.md,
 * 28 December 2026), so a request made for the new person never leaves with the old person's token (R3.1-14, D-86).
 */
export function supabaseAccount(client: DataClient, now: () => Date = () => new Date(), token: () => string | null = () => null): AccountApi {
  const run = (q: Query, what: string) => {
    const t = token();
    // Only while it has more than a minute left: an expired one would replace the token supabase-js has just
    // refreshed for this request (R3.2-2, D-90). With no header, supabase-js sends its own.
    return send(t && fresh(t, now()) ? q.setHeader('Authorization', `Bearer ${t}`) : q, what);
  };
  // "Delete my data" and "Download my data" act on whoever owns the token, so they carry onAuth's token whatever its
  // age, and are not sent without one: supabase-js's own token, read later from storage, can be another tab's person
  // (R3.F1-1, D-99). An expired token is refused by the server, nothing is deleted, and the person presses again.
  const own = (q: () => Query, what: string) => {
    const t = token();
    if (!t) return Promise.reject(new AccountError(`${what}: not signed in on this page`));
    return send(q().setHeader('Authorization', `Bearer ${t}`), what);
  };
  return {
    async touch() {
      okOnly(await run(client.rpc('touch_person'), 'touch_person'), 'touch_person');
    },
    async loadProgress(userId) {
      const data = await run(client.from('progress').select('level_id,level_key,answer,moves').eq('user_id', userId), 'progress');
      if (!Array.isArray(data)) throw new AccountError('progress: unexpected answer');
      return rowsOf(data);
    },
    async saveProgress(userId, rows) {
      if (rows.length === 0) return;
      const updated_at = now().toISOString();
      await run(client.from('progress').upsert(rows.map((r) => ({ user_id: userId, ...r, updated_at })), { onConflict: 'user_id,level_id' }), 'progress');
    },
    async saveRule(userId, source) {
      await run(client.from('rules').upsert([{ user_id: userId, source, updated_at: now().toISOString() }], { onConflict: 'user_id' }), 'rules');
    },
    async exportData() {
      const d = okOnly(await own(() => client.rpc('export_my_data'), 'export_my_data'), 'export_my_data');
      if (d.format !== 'line-break-export-1') throw new AccountError('export_my_data: unexpected answer');
      return d;
    },
    async deleteData() {
      const d = okOnly(await own(() => client.rpc('delete_my_data'), 'delete_my_data'), 'delete_my_data');
      if (!isNum(d.progress) || !isNum(d.rules) || !isNum(d.classes)) throw new AccountError('delete_my_data: unexpected answer');
      return { progress: d.progress, rules: d.rules, classes: d.classes };
    },
    async adminUsers() {
      const d = okOf(await run(client.rpc('admin_users'), 'admin_users'), 'admin_users');
      if (d === 'not_admin') return d;
      if (!Array.isArray(d.users)) throw new AccountError('admin_users: unexpected answer');
      return (d.users as unknown[]).map((u) => {
        const r = obj(u);
        return {
          user_id: String(r.user_id ?? ''),
          email: typeof r.email === 'string' ? r.email : null,
          display_name: typeof r.display_name === 'string' ? r.display_name : null,
          first_seen: String(r.first_seen ?? ''),
          last_seen: String(r.last_seen ?? ''),
        };
      });
    },
    async adminStats() {
      const d = okOf(await run(client.rpc('admin_stats'), 'admin_stats'), 'admin_stats');
      if (d === 'not_admin') return d;
      const nums = ['other_keys', 'other_rows', 'total_rows', 'class_rows', 'today_rows', 'classes', 'members'] as const;
      if (!Array.isArray(d.keys) || nums.some((k) => !isNum(d[k]))) throw new AccountError('admin_stats: unexpected answer');
      const keys = (d.keys as unknown[]).map((k) => {
        const r = obj(k);
        return { level_key: String(r.level_key ?? ''), rows: isNum(r.rows) ? r.rows : 0, players: isNum(r.players) ? r.players : 0 };
      });
      return {
        keys,
        other_keys: d.other_keys as number,
        other_rows: d.other_rows as number,
        total_rows: d.total_rows as number,
        class_rows: d.class_rows as number,
        today_rows: d.today_rows as number,
        classes: d.classes as number,
        members: d.members as number,
      };
    },
  };
}

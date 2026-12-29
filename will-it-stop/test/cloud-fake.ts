/**
 * A fake of the app's Supabase client for page tests: one client, as in the browser, whose session can change
 * (`db.session`), over an in-memory `results` and `people` with the rules of 0001_init.sql that the page meets: a row
 * is read, added and deleted only by its own person (an insert naming another account is refused, 42501), one row per
 * (person, mode, day, program) and one "more" row per (person, program) (23505), at most five daily rows per person
 * and day (P0001 `daily_limit`), the Data API's row cap on a range, and the admin functions for `admins` only.
 * `db.hold(op)` holds the answers of one kind until released; `db.fail(op)` makes them fail.
 */
import type { DbClient, Query } from '../src/lib/cloud';
import type { ResultRow } from '../src/lib/saves';

export type Op = 'insert' | 'select' | 'daily' | 'delete' | 'people' | 'touch' | 'admin';
type Answer = { data: unknown; error: { code?: string; message?: string } | null };
export type StoredRow = ResultRow & { user_id: string; id: string; created_at: string };

export function memDb(opts: { cap?: number } = {}) {
  const cap = opts.cap ?? 1000;
  const rows: StoredRow[] = [];
  const people = new Map<string, { first_seen: string; last_seen: string }>();
  const admins = new Set<string>();
  const log: { op: Op; user: string | null; detail?: unknown }[] = [];
  const held = new Map<Op, (() => void)[]>();
  const holding = new Set<Op>();
  const failing = new Set<Op>();
  let n = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 26, 12) + n++ * 1000).toISOString();

  const db = {
    session: null as string | null,
    rows,
    people,
    admins,
    log,
    adminData: { users: [] as unknown[], tallies: [] as unknown[], stats: { people: 0, new_7_days: 0, saved_bets: 0, crowd_bets: 0 } },
    /** Adds a row as if saved earlier (on another device). */
    put(user: string, r: ResultRow): StoredRow {
      const s = { ...r, user_id: user, id: `row-${n}`, created_at: r.created_at ?? stamp() };
      rows.push(s);
      return s;
    },
    mine: (user: string) => rows.filter((r) => r.user_id === user),
    hold(op: Op) {
      holding.add(op);
    },
    /** Lets the held answers of `op` go, and stops holding. */
    release(op: Op) {
      holding.delete(op);
      const list = held.get(op) ?? [];
      held.delete(op);
      list.forEach((go) => go());
    },
    fail(op: Op, on = true) {
      if (on) failing.add(op);
      else failing.delete(op);
    },
    calls: (op: Op) => log.filter((l) => l.op === op),
    client: null as unknown as DbClient,
  };

  const wait = async (op: Op) => {
    if (holding.has(op)) await new Promise<void>((go) => held.set(op, [...(held.get(op) ?? []), go]));
  };
  const failed: Answer = { data: null, error: { message: 'Failed to fetch' } };

  function insert(user: string | null, x: Record<string, unknown>): Answer {
    // user_id defaults to auth.uid(), as in the table: a row that does not name its account is the session's.
    if (!user || (x.user_id ?? user) !== user) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
    const r = x as unknown as StoredRow;
    const clash = rows.some(
      (o) => o.user_id === user && o.puzzle_id === r.puzzle_id && o.mode === r.mode && (r.mode === 'more' || o.day === r.day),
    );
    if (clash) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
    if (r.mode === 'daily' && rows.filter((o) => o.user_id === user && o.mode === 'daily' && o.day === r.day).length >= 5)
      return { data: null, error: { code: 'P0001', message: 'daily_limit' } };
    rows.push({ ...(x as unknown as ResultRow), user_id: user, id: `row-${n}`, created_at: stamp() });
    return { data: null, error: null };
  }

  function query(table: string): Query {
    const calls: [string, unknown[]][] = [];
    const q: Query = {
      select: (...a) => (calls.push(['select', a]), q),
      insert: (...a) => (calls.push(['insert', a]), q),
      delete: (...a) => (calls.push(['delete', a]), q),
      eq: (...a) => (calls.push(['eq', a]), q),
      order: (...a) => (calls.push(['order', a]), q),
      range: (...a) => (calls.push(['range', a]), q),
      limit: (...a) => (calls.push(['limit', a]), q),
      maybeSingle: (...a) => (calls.push(['maybeSingle', a]), q),
      then: (ok, bad) => run().then(ok, bad),
    };
    const has = (name: string) => calls.some(([c]) => c === name);
    const eqs = () => calls.filter(([c]) => c === 'eq').map(([, a]) => a as [string, unknown]);
    async function run(): Promise<Answer> {
      const user = db.session;
      if (table === 'people') {
        log.push({ op: 'people', user });
        await wait('people');
        if (failing.has('people')) return failed;
        return { data: (user && people.get(user)) ?? null, error: null };
      }
      if (has('insert')) {
        const x = calls.find(([c]) => c === 'insert')![1][0] as Record<string, unknown>;
        log.push({ op: 'insert', user, detail: x });
        await wait('insert');
        if (failing.has('insert')) return failed;
        return insert(db.session, x);
      }
      const visible = () => rows.filter((r) => r.user_id === db.session && eqs().every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v));
      if (has('delete')) {
        log.push({ op: 'delete', user, detail: eqs() });
        await wait('delete');
        if (failing.has('delete')) return failed;
        const gone = new Set(visible());
        for (let i = rows.length - 1; i >= 0; i--) if (gone.has(rows[i])) rows.splice(i, 1);
        return { data: null, error: null };
      }
      const op: Op = eqs().some(([k, v]) => k === 'mode' && v === 'daily') && eqs().some(([k]) => k === 'day') && !has('limit') ? 'daily' : 'select';
      log.push({ op, user, detail: calls });
      await wait(op);
      if (failing.has(op)) return failed;
      const list = visible().sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      const range = calls.find(([c]) => c === 'range')?.[1] as [number, number] | undefined;
      const limit = calls.find(([c]) => c === 'limit')?.[1][0] as number | undefined;
      const out = range ? list.slice(range[0], Math.min(range[1] + 1, range[0] + cap)) : list.slice(0, Math.min(limit ?? cap, cap));
      return { data: out.map((r) => ({ ...r, user_id: undefined })), error: null };
    }
    return q;
  }

  db.client = {
    from: (table) => query(table),
    rpc: (fn) =>
      (async (): Promise<Answer> => {
        const user = db.session;
        const op: Op = fn === 'touch_person' ? 'touch' : 'admin';
        log.push({ op, user, detail: fn });
        await wait(op);
        if (failing.has(op)) return failed;
        if (fn === 'touch_person') {
          if (!user) return { data: null, error: { code: '42501', message: 'permission denied' } };
          const at = stamp();
          people.set(user, { first_seen: people.get(user)?.first_seen ?? at, last_seen: at });
          return { data: null, error: null };
        }
        if (!user || !admins.has(user)) return { data: null, error: { code: '42501', message: 'not_admin' } };
        const d = db.adminData;
        return { data: fn === 'admin_stats' ? d.stats : fn === 'admin_users' ? d.users : d.tallies, error: null };
      })(),
  };
  return db;
}

/** shared/0019_llm_reservations.sql on a real Postgres: the locks, the sums, the decision, settling and expiry. */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { decide, type Limits, type Spend } from '../src/gateway/caps.ts';
import { createDb, PG_URL, type TestDb } from './gateway-db.ts';

type Row = Spend & { reservation_id: string | null; scope: string | null };

describe.skipIf(!PG_URL)('0019_llm_reservations.sql', () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await createDb();
  }, 60_000);
  afterAll(() => db?.drop());

  type Q = pg.Pool | pg.PoolClient;
  const reserve = async (app: string, user: string, amount = 1, credit = false, q: Q = db.service): Promise<Row> =>
    (await q.query('select * from platform.llm_reserve($1, $2, $3, $4)', [app, user, amount, credit])).rows[0];
  const spend = async (app: string, user: string): Promise<Record<string, unknown>> =>
    (await db.service.query('select * from platform.llm_spend_and_held($1, $2)', [app, user])).rows[0];
  const before = async (app: string, user: string): Promise<Record<string, unknown>> =>
    (await db.service.query('select * from platform.llm_spend_and_calls($1, $2)', [app, user])).rows[0];
  const settle = (id: string | null, row: unknown) => db.service.query('select platform.llm_settle($1, $2)', [id, row === null ? null : JSON.stringify(row)]);
  const use = (app: string, user: string, cost: number, over: Record<string, unknown> = {}) => {
    const r = { app, user_id: user, model: 'm', cost_usd: cost, ...over };
    const c = Object.keys(r);
    return db.root.query(`insert into platform.llm_usage (${c.join(', ')}) values (${c.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(r));
  };
  const numbers = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'held_until' ? v : Number(v)]));

  it('can be applied again, and leaves what is there', async () => {
    const [app, user] = [await db.app(), await db.user()];
    const r = await reserve(app, user);
    await db.root.query(db.shared('0019_llm_reservations.sql'));
    expect(Number((await spend(app, user)).held_app)).toBe(1);
    await settle(r.reservation_id, null);
  });

  // Two transactions, the second begun while the first has reserved but not committed.
  async function overlap(first: [string, string], second: [string, string]): Promise<Row & { waited: boolean }> {
    const [a, b] = [await db.service.connect(), await db.service.connect()];
    try {
      await a.query('begin');
      expect((await reserve(...first, 1, false, a)).reservation_id).not.toBeNull();
      const pid = (await b.query('select pg_backend_pid() as pid')).rows[0].pid as number;
      let done = false;
      const pending = reserve(...second, 1, false, b).finally(() => (done = true));
      await vi.waitFor(async () => {
        const w = (await db.root.query("select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'", [pid])).rowCount;
        expect(done || w === 1).toBe(true);
      }, { timeout: 10_000, interval: 5 });
      const waited = !done;
      await a.query('commit');
      return { ...(await pending), waited };
    } finally {
      a.release();
      b.release();
    }
  }
  it('waits for another person\'s reservation in the same app, then counts it', async () => {
    const app = await db.app({ cap_day_usd: 1 });
    expect(await overlap([app, await db.user()], [app, await db.user()])).toMatchObject({ reservation_id: null, scope: 'app-day' });
  });
  it('waits for the same person\'s reservation in another app, then counts it', async () => {
    const user = await db.user();
    expect(await overlap([await db.app(), user], [await db.app({ cap_user_day_usd: 1 }), user])).toMatchObject({ reservation_id: null, scope: 'user-day' });
  });
  it('does not make strangers in different apps wait for each other', async () => {
    expect(await overlap([await db.app(), await db.user()], [await db.app(), await db.user()])).toMatchObject({ scope: null, waited: false });
  });

  it('sums the ledger exactly as llm_spend_and_calls when nothing is in flight', async () => {
    const [a, b, u, v] = [await db.app(), await db.app(), await db.user(), await db.user()];
    const day = 86_400_000;
    for (const [app, user, cost, over] of [
      [a, u, 1, {}], [a, u, 2, { paid_with_credit: true }], [a, u, 4, { ok: false }], [a, v, 8, {}], [b, u, 16, {}], [b, v, 32, {}],
      ...Array.from({ length: 40 }, (_, i) => [a, u, 64 + i, { created_at: new Date(Date.now() - (i * day) / 2) }]),
    ] as [string, string, number, Record<string, unknown>][]) await use(app, user, cost, over);
    const { held_app, held_user, held_app_user, held_app_user_calls, held_until, ...sums } = await spend(a, u);
    expect(sums).toEqual(await before(a, u));
    expect([held_app, held_user, held_app_user, held_app_user_calls].map(Number)).toEqual([0, 0, 0, 0]);
    expect(held_until).toBeNull();
  });

  it('adds each reservation to the sums its llm_usage row would join', async () => {
    const [a, b, u, v] = [await db.app(), await db.app(), await db.user(), await db.user()];
    await use(a, u, 0.5);
    await reserve(a, u, 1);
    await reserve(a, u, 2, true);
    await reserve(a, v, 4);
    await reserve(b, u, 8);
    await reserve(b, v, 16);
    expect(numbers(await spend(a, u))).toMatchObject({
      app_day: 7.5, app_week: 7.5, app_month: 7.5, user_day: 9.5, app_user_day: 1.5, app_user_week: 1.5, app_user_day_calls: 2, app_user_week_calls: 2,
      held_app: 7, held_user: 9, held_app_user: 1, held_app_user_calls: 1,
    });
    // Made before midnight, still counted today: its row will be dated when it ends.
    await db.root.query("update platform.llm_reservations set created_at = now() - interval '40 days' where app = $1", [a]);
    expect(numbers(await spend(a, u))).toMatchObject({ app_day: 7.5 });
  });

  it('replaces a reservation by its row, keeps every column, and writes the row even without a reservation', async () => {
    const [app, user] = [await db.app(), await db.user()];
    const row = { app, user_id: user, model: 'm', input_tokens: 1, output_tokens: 2, cache_read_tokens: 3, cache_write_tokens: 4, cost_usd: 0.25, ok: false, error: 'x', paid_with_credit: true };
    const other = await reserve(app, user, 7);
    const r = await reserve(app, user, 1);
    await settle(r.reservation_id, row);
    const rows = async () => (await db.root.query('select app, user_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd::float as cost_usd, ok, error, paid_with_credit from platform.llm_usage where app = $1', [app])).rows;
    expect(await rows()).toEqual([row]);
    expect(numbers(await spend(app, user))).toMatchObject({ app_day: 7.25, held_app: 7 });
    await settle(r.reservation_id, row);
    expect(await rows()).toHaveLength(2);
    await settle(other.reservation_id, null);
    expect(numbers(await spend(app, user))).toMatchObject({ app_day: 0.5, held_app: 0 });
    expect(await rows()).toHaveLength(2);
  });

  it('stops counting a reservation when it expires, ten minutes on, and clears it away', async () => {
    const [app, user] = [await db.app({ cap_app_user_day_calls: 1 }), await db.user()];
    const { reservation_id: id } = await reserve(app, user);
    const life = (await db.root.query('select extract(epoch from expires_at - clock_timestamp())::float as s from platform.llm_reservations where id = $1', [id])).rows[0].s as number;
    expect(life).toBeGreaterThan(540);
    expect(life).toBeLessThanOrEqual(600);
    expect((await reserve(app, user)).scope).toBe('app-user-day-calls');
    await db.root.query('update platform.llm_reservations set expires_at = clock_timestamp() where id = $1', [id]);
    expect(numbers(await spend(app, user))).toMatchObject({ app_day: 0, app_user_day_calls: 0, held_app: 0 });
    expect((await reserve(app, user)).reservation_id).not.toBeNull();
  });

  it('clears expired reservations when any app\'s call settles, without waiting for a locked one', async () => {
    const [quiet, busy, user] = [await db.app(), await db.app(), await db.user()];
    const [free, locked, live] = [await reserve(quiet, user), await reserve(quiet, user), await reserve(quiet, user)];
    const expire = 'update platform.llm_reservations set expires_at = clock_timestamp() where id = any($1)';
    await db.root.query(expire, [[free.reservation_id, locked.reservation_id]]);
    const left = async () => (await db.root.query('select id from platform.llm_reservations where app = $1 order by id', [quiet])).rows.map((r) => r.id);
    const other = await db.root.connect();
    try {
      await other.query('begin');
      await other.query('select 1 from platform.llm_reservations where id = $1 for update', [locked.reservation_id]);
      await settle((await reserve(busy, user)).reservation_id, null);
      await other.query('rollback');
    } finally {
      other.release();
    }
    expect(await left()).toEqual([locked.reservation_id, live.reservation_id]);
    await settle((await reserve(busy, user)).reservation_id, null);
    expect(await left()).toEqual([live.reservation_id]);
  });

  const usageRow = (app: string, user: string) => ({ app, user_id: user, model: 'm', cost_usd: 0.25, ok: true, paid_with_credit: false });
  // The deletion holds the person's auth.users row and has not reached the reservations yet: the settle must be
  // waiting for that row, and hold nothing the deletion wants.
  it('settles a call while its account is being deleted: no deadlock, and the row stays without the person', async () => {
    const [app, user] = [await db.app(), await db.user()];
    const r = await reserve(app, user);
    const [deleting, settling] = [await db.root.connect(), await db.service.connect()];
    try {
      await deleting.query('begin');
      await deleting.query('select 1 from auth.users where id = $1 for update', [user]);
      const pid = (await settling.query('select pg_backend_pid() as pid')).rows[0].pid as number;
      const pending = settling.query('select platform.llm_settle($1, $2)', [r.reservation_id, JSON.stringify(usageRow(app, user))]);
      pending.catch(() => undefined);
      await vi.waitFor(async () => {
        expect((await db.root.query("select 1 from pg_stat_activity where pid = $1 and wait_event_type = 'Lock'", [pid])).rowCount).toBe(1);
      }, { timeout: 10_000, interval: 5 });
      await deleting.query('delete from auth.users where id = $1', [user]);
      await deleting.query('commit');
      await pending;
    } finally {
      deleting.release(true);
      settling.release(true);
    }
    expect((await db.root.query('select user_id, cost_usd::float as cost from platform.llm_usage where app = $1', [app])).rows).toEqual([{ user_id: null, cost: 0.25 }]);
    expect((await db.root.query('select 1 from platform.llm_reservations where app = $1', [app])).rowCount).toBe(0);
  });
  it('deletes accounts with six calls settling at once, 40 times, without a deadlock or a lost row', async () => {
    const app = await db.app();
    for (let i = 0; i < 40; i += 1) {
      const user = await db.user();
      const held = await Promise.all(Array.from({ length: 6 }, () => reserve(app, user)));
      await Promise.all([db.root.query('delete from auth.users where id = $1', [user]), ...held.map((r) => settle(r.reservation_id, usageRow(app, user)))]);
    }
    expect((await db.root.query('select count(*)::int as n, count(user_id)::int as people from platform.llm_usage where app = $1', [app])).rows).toEqual([{ n: 240, people: 0 }]);
    expect((await db.root.query('select 1 from platform.llm_reservations where app = $1', [app])).rowCount).toBe(0);
  }, 60_000);
  it('still fails for an app that is gone', async () => {
    await expect(settle(null, { ...usageRow('no-such-app', await db.user()) })).rejects.toThrow(/foreign key/);
  });

  it('has the windows of llm_spend_and_calls at every boundary, a week across two months included (clock replaced)', async () => {
    for (const [fn, copy, clock] of [['llm_spend_and_held', 'clock_new', 'clock_timestamp()'], ['llm_spend_and_calls', 'clock_old', 'now()']] as const) {
      const def = (await db.root.query('select pg_get_functiondef($1::regprocedure) as def', [`platform.${fn}(text,uuid)`])).rows[0].def as string;
      expect(def).toContain(clock);
      await db.root.query(def.replaceAll(fn, copy).replaceAll(clock, "current_setting('test.now')::timestamptz"));
    }
    const [app, user] = [await db.app(), await db.user()];
    // The week of Monday 28 September 2026 began in the month before.
    const at = ['2026-09-27T23:59:59.999Z', '2026-09-28T00:00:00Z', '2026-09-30T23:59:59.999Z', '2026-10-01T00:00:00Z', '2026-10-04T23:59:59.999Z', '2026-10-05T00:00:00Z', '2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00Z', '2027-01-04T00:00:00Z'];
    for (const [i, t] of at.entries()) await use(app, user, 2 ** i / 1000, { created_at: t });
    const c = await db.root.connect();
    try {
      const sums = async (fn: string) => (await c.query(`select app_day, app_week, app_month, user_day, app_user_day, app_user_week, app_user_day_calls, app_user_week_calls from platform.${fn}($1, $2)`, [app, user])).rows[0];
      const weeks: number[] = [];
      for (const t of at) {
        await c.query("select set_config('test.now', $1, false)", [t]);
        const now = await sums('clock_new');
        expect([t, now]).toEqual([t, await sums('clock_old')]);
        weeks.push(Math.round(Number(now.app_week) * 1000));
      }
      expect(weeks[3]).toBe(2 + 4 + 8 + 16 + 32 + 64 + 128 + 256); // on 1 October: from 28 September on, later rows included
    } finally {
      c.release(true);
    }
  });

  it('says when the last reservation expires, and goes by the clock, not by when the transaction began', async () => {
    const [app, user] = [await db.app(), await db.user()];
    const [first, last] = [await reserve(app, user), await reserve(app, user)];
    const until = (id: string | null) => db.root.query('select expires_at from platform.llm_reservations where id = $1', [id]).then((r) => r.rows[0].expires_at as Date);
    expect((await spend(app, user)).held_until).toEqual(await until(last.reservation_id));
    const c = await db.service.connect();
    try {
      await c.query('begin');
      await c.query('select now()');
      await db.root.query('update platform.llm_reservations set expires_at = clock_timestamp() where id = $1', [first.reservation_id]);
      expect(Number((await c.query('select held_app from platform.llm_spend_and_held($1, $2)', [app, user])).rows[0].held_app)).toBe(1);
      await c.query('rollback');
    } finally {
      c.release();
    }
  });

  it('checks only the app\'s caps for a call paid with a credit', async () => {
    const user = await db.user();
    const none = { cap_user_day_usd: 0, cap_app_user_day_usd: 0, cap_app_user_week_usd: 0, cap_app_user_day_calls: 0, cap_app_user_week_calls: 0 };
    expect((await reserve(await db.app(none), user, 1, true)).reservation_id).not.toBeNull();
    for (const cap of ['cap_day_usd', 'cap_week_usd', 'cap_month_usd']) expect((await reserve(await db.app({ ...none, [cap]: 0 }), user, 1, true)).reservation_id).toBeNull();
  });

  it('refuses an app that is not registered', async () => {
    expect(await reserve('no-such-app', await db.user())).toMatchObject({ reservation_id: null, scope: 'app-month' });
  });

  it('decides as decide() does, on random caps at, under and over the sums', async () => {
    let seed = 7;
    const pick = <T>(xs: readonly T[]): T => xs[(seed = (seed * 48271) % 2147483647) % xs.length];
    const seen = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const cap = () => pick([0.1, 0.2, 0.3, 0.7, 5, 5, 5]);
      const opt = () => pick([null, null, 0.1, 0.3, 5]);
      const limits: Limits = {
        cap_day_usd: cap(), cap_week_usd: cap(), cap_month_usd: cap(), cap_user_day_usd: cap(),
        cap_app_user_day_usd: opt(), cap_app_user_week_usd: opt(), cap_app_user_day_calls: pick([null, null, 1, 2, 3]), cap_app_user_week_calls: pick([null, null, 2, 4]),
      };
      const [app, user] = [await db.app(limits), await db.user()];
      for (let k = pick([0, 1, 2]); k > 0; k -= 1) await use(app, user, pick([0.1, 0.2]), { ok: pick([true, true, false]), paid_with_credit: pick([false, false, true]), created_at: new Date(Date.now() - pick([0, 0, 3, 20]) * 86_400_000) });
      for (let k = pick([0, 1, 2]); k > 0; k -= 1) await reserve(app, user, 0.1);
      const row = await reserve(app, user, 0.1);
      const d = decide(row, limits);
      expect([i, row.scope, row.reservation_id === null]).toEqual([i, d.allowed ? null : d.scope, !d.allowed]);
      seen.add(row.scope ?? 'allowed');
    }
    expect([...seen].sort()).toEqual(['allowed', 'app-day', 'app-month', 'app-user-day', 'app-user-day-calls', 'app-user-week', 'app-user-week-calls', 'app-week', 'user-day']);
  }, 60_000);

  it('is for the service role alone, and keeps an app\'s hold when the account is deleted', async () => {
    for (const fn of ['llm_reserve(text, uuid, numeric, boolean)', 'llm_settle(bigint, jsonb)', 'llm_spend_and_held(text, uuid)']) {
      const may = async (role: string) => (await db.root.query('select has_function_privilege($1, $2, $3) as ok', [role, `platform.${fn}`, 'execute'])).rows[0].ok;
      expect([fn, await may('anon'), await may('authenticated'), await may('service_role')]).toEqual([fn, false, false, true]);
    }
    for (const role of ['anon', 'authenticated']) {
      expect((await db.root.query("select has_table_privilege($1, 'platform.llm_reservations', 'select, insert, update, delete') as ok", [role])).rows[0].ok).toBe(false);
    }
    expect((await db.root.query("select relrowsecurity as rls from pg_class where oid = 'platform.llm_reservations'::regclass")).rows[0].rls).toBe(true);
    const [app, user] = [await db.app(), await db.user()];
    await reserve(app, user);
    await db.root.query('delete from auth.users where id = $1', [user]);
    expect(Number((await spend(app, user)).held_app)).toBe(1);
  });
});

/**
 * The cases that need separate connections, on a real Postgres (PGlite has one): AC-7 (two people accepting one code
 * at the same moment: exactly one joins), AC-25 (the 10,000-mark cap when two set_marks calls, or a set_marks and a
 * tap_marks, run at once), R2.1-9 (the purge takes the catalog lock only when something is old), AC-44 (the cap with an
 * import beside a set_marks call), R1.1-6 (set_together and answer_together beside remove_partner and leave_group) and D-116
 * (set_sharing with the partner's key beside a leaving). It needs a
 * throwaway server, for example:
 *   docker run -d --rm -e POSTGRES_PASSWORD=race -p 127.0.0.1:55441:5432 postgres:17
 *   MR_PG_URL=postgres://postgres:race@127.0.0.1:55441/postgres npx vitest run test/schema-race.test.ts
 * The app's CI job starts one (.github/actions/postgres) and passes MR_PG_URL; there a missing address fails the run
 * instead of skipping it. Outside CI the test is skipped without the address. It makes a database of its own and
 * drops it at the end. The order of two transactions is fixed by waiting until the later one is blocked on a lock
 * (pg_stat_activity), never on the clock.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS, S, STAND_IN, uid } from './db';

const URL_ = process.env.MR_PG_URL;
const IN_CI = Boolean(process.env.CI);

describe('the race test has its Postgres in CI', () => {
  it.runIf(IN_CI)('MR_PG_URL is set (the CI job starts its Postgres and names it)', () => {
    expect(URL_, 'MR_PG_URL is missing: the CI job must start .github/actions/postgres and pass its address').toBeTruthy();
  });
});

describe.skipIf(!URL_)('concurrent calls on a real Postgres', () => {
  const dbName = `mr_race_${randomUUID().replace(/-/g, '')}`;
  let admin: pg.Client;
  let setup: pg.Client;
  const clients: pg.Client[] = [];
  let next = 0x100;

  const connect = async () => {
    const u = new URL(URL_!);
    u.pathname = `/${dbName}`;
    const c = new pg.Client({ connectionString: u.toString() });
    c.on('error', () => undefined);
    await c.connect();
    clients.push(c);
    return c;
  };
  const begin = async (c: pg.Client, who: string) => {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
  };
  const call = async (c: pg.Client, fn: string, args: unknown[]) =>
    (await c.query<{ r: Record<string, unknown> }>(`select ${S}.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`,
      args.map((a) => (a !== null && typeof a === 'object' ? JSON.stringify(a) : a)))).rows[0].r;
  const rpc = async (who: string, fn: string, args: unknown[]) => {
    await begin(setup, who);
    const r = await call(setup, fn, args);
    await setup.query('commit');
    return r;
  };
  const pidOf = async (c: pg.Client) => (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
  /** Waits until backend `pid` waits on a lock; a bounded number of looks. */
  const waitsOnLock = async (pid: number): Promise<string> => {
    for (let look = 0; look < 5000; look++) {
      const r = await admin.query(`select wait_event_type, wait_event from pg_stat_activity where pid = $1`, [pid]);
      if (r.rows[0]?.wait_event_type === 'Lock') return r.rows[0].wait_event as string;
      await new Promise((res) => setImmediate(res));
    }
    throw new Error(`backend ${pid} never waited on a lock`);
  };
  const person = async (admin_ = false) => {
    const id = uid(next++);
    await setup.query('insert into auth.users (id) values ($1)', [id]);
    if (admin_) await setup.query('insert into platform.admins (user_id) values ($1)', [id]);
    return id;
  };
  const pair = async () => {
    const a = await person(true);
    const b = await person();
    expect(await rpc(a, 'start_group', [a])).toEqual({ ok: true });
    const inv = await rpc(a, 'create_invite', [a]);
    expect(await rpc(b, 'accept_invite', [b, inv.code])).toEqual({ ok: true });
    return { a, b };
  };
  const marksOf = async (who: string) => Number((await setup.query(`select count(*)::int n from ${S}.marks where user_id = $1`, [who])).rows[0].n);
  const items = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ media: 'movie', id: from + i, seen: true, rating: null, skipped: false, title: null }));

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    setup = await connect();
    // the roles belong to the server, so a second run finds them there
    for (const role of ['anon', 'authenticated']) await setup.query(`do $x$ begin create role ${role} nologin; exception when duplicate_object then null; end $x$`);
    await setup.query(STAND_IN.split('\n').filter((l) => !l.startsWith('create role')).join('\n'));
    for (const m of MIGRATIONS) await setup.query(m);
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.end().catch(() => undefined);
    if (admin) {
      await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => undefined);
      await admin.end();
    }
  });

  it('AC-7: two people accepting one code at the same moment: exactly one joins, the other gets invalid_code', async () => {
    const a = await person(true);
    const [b, c] = [await person(), await person()];
    await rpc(a, 'start_group', [a]);
    const { code } = await rpc(a, 'create_invite', [a]);
    const [t1, t2] = [await connect(), await connect()];
    await begin(t1, b);
    await begin(t2, c);
    expect(await call(t1, 'accept_invite', [b, code])).toEqual({ ok: true });
    // t2 blocks on the group row t1 holds, then finds the invitation gone
    const p2 = call(t2, 'accept_invite', [c, code]);
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'invalid_code' });
    await t2.query('commit');
    const members = (await setup.query(`select user_id from ${S}.members order by user_id`)).rows.map((r) => r.user_id);
    expect(members.sort()).toEqual([a, b].sort());
  });

  it('AC-7: the later acceptance waits on the group row, so the order is fixed by the lock, not the clock', async () => {
    const a = await person(true);
    const [b, c] = [await person(), await person()];
    await rpc(a, 'start_group', [a]);
    const { code } = await rpc(a, 'create_invite', [a]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, b);
    await begin(t2, c);
    await call(t1, 'accept_invite', [b, code]);
    const p2 = call(t2, 'accept_invite', [c, code]);
    // a row lock shows as the holder's transaction id (or the tuple)
    expect(await waitsOnLock(pid2)).toMatch(/^(transactionid|tuple)$/);
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'invalid_code' });
    await t2.query('commit');
    expect((await setup.query(`select count(*)::int n from ${S}.members m join ${S}.groups g on g.id = m.group_id where g.started_by = $1`, [a])).rows[0].n).toBe(2);
  });

  it('AC-25: two set_marks calls at once cannot take a person past 10,000 marks', async () => {
    const { a } = await pair();
    await setup.query(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 9950) g`, [a]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, a);
    await begin(t2, a);
    expect(await call(t1, 'set_marks', [a, items(40, 1)])).toEqual({ ok: true, saved: 40 });
    const p2 = call(t2, 'set_marks', [a, items(40, 1001)]);
    // t2 waits for the person's lock (an advisory lock) until t1 commits, then counts t1's rows
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'too_many' });
    await t2.query('commit');
    expect(await marksOf(a)).toBe(9990);
  });

  it('AC-25: a tap_marks batch beside a set_marks call at once: the cap holds, and a batch that fits after the other passes', async () => {
    const { b } = await pair();
    await setup.query(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 9970) g`, [b]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, b);
    await begin(t2, b);
    expect(await call(t1, 'tap_marks', [b, items(20, 1).map(({ media, id, seen }) => ({ media, id, seen, title: null }))])).toEqual({ ok: true, saved: 20 });
    const p2 = call(t2, 'set_marks', [b, items(20, 501)]);
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'too_many' });
    await t2.query('rollback');
    expect(await marksOf(b)).toBe(9990);
    // ten more fit, one at a time, from two connections
    await begin(t1, b);
    await begin(t2, b);
    expect(await call(t1, 'set_marks', [b, items(5, 501)])).toEqual({ ok: true, saved: 5 });
    const p3 = call(t2, 'set_marks', [b, items(5, 601)]);
    await waitsOnLock(pid2);
    await t1.query('commit');
    expect(await p3).toEqual({ ok: true, saved: 5 });
    await t2.query('commit');
    expect(await marksOf(b)).toBe(10000);
  });

  it('AC-44: an import beside a set_marks call at once cannot take a person past 10,000 marks, in either order', async () => {
    const { a } = await pair();
    await setup.query(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 9950) g`, [a]);
    const imports = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ media: 'movie', id: from + i, source: 'netflix', episodes: null, title: null }));
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, a);
    await begin(t2, a);
    expect(await call(t1, 'set_marks', [a, items(40, 1)])).toEqual({ ok: true, saved: 40 });
    const p2 = call(t2, 'import_marks', [a, imports(40, 1001)]);
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'too_many' });
    await t2.query('commit');
    expect(await marksOf(a)).toBe(9990);
    // the other order: the import holds the lock, the rating card's call waits and is refused
    await begin(t1, a);
    await begin(t2, a);
    expect(await call(t1, 'import_marks', [a, imports(10, 2001)])).toEqual({ ok: true, saved: 10 });
    const p3 = call(t2, 'set_marks', [a, items(1, 3001)]);
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await p3).toEqual({ ok: false, error: 'too_many' });
    await t2.query('commit');
    expect(await marksOf(a)).toBe(10000);
  });

  it('R1.1-6: a press beside remove_partner waits on the group row, then finds no partner; no together row is left', async () => {
    const { a, b } = await pair();
    await rpc(b, 'set_marks', [b, items(1, 1)]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, a);
    await begin(t2, b);
    expect(await call(t1, 'remove_partner', [a])).toEqual({ ok: true });
    const p2 = call(t2, 'set_together', [b, 'movie', 1, true]);
    // B waits on the group row that remove_partner holds for update (a row lock shows as the holder's transaction)
    expect(await waitsOnLock(pid2)).toMatch(/^(transactionid|tuple)$/);
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'not_member' });
    await t2.query('commit');
    expect(Number((await setup.query(`select count(*)::int n from ${S}.together`)).rows[0].n)).toBe(0);
  });

  it('R1.1-6: an answer beside remove_partner waits on the group row, then writes nothing; a press beside the starter leaving does the same', async () => {
    const { a, b } = await pair();
    await rpc(a, 'set_marks', [a, items(2, 1)]);
    expect(await rpc(a, 'set_together', [a, 'movie', 1, true])).toEqual({ ok: true });
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, a);
    await begin(t2, b);
    expect(await call(t1, 'remove_partner', [a])).toEqual({ ok: true });
    const p2 = call(t2, 'answer_together', [b, 'movie', 1, true]);
    expect(await waitsOnLock(pid2)).toMatch(/^(transactionid|tuple)$/);
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'not_member' });
    await t2.query('commit');
    expect(await marksOf(b)).toBe(0);
    // the starter leaving deletes the group: B's press waits, then finds no group
    const inv = await rpc(a, 'create_invite', [a]);
    expect(await rpc(b, 'accept_invite', [b, inv.code])).toEqual({ ok: true });
    await rpc(b, 'set_marks', [b, items(1, 5)]);
    await begin(t1, a);
    await begin(t2, b);
    expect(await call(t1, 'leave_group', [a])).toEqual({ ok: true });
    const p3 = call(t2, 'set_together', [b, 'movie', 5, true]);
    expect(await waitsOnLock(pid2)).toMatch(/^(transactionid|tuple)$/);
    await t1.query('commit');
    expect(await p3).toEqual({ ok: false, error: 'not_member' });
    await t2.query('commit');
    expect(Number((await setup.query(`select count(*)::int n from ${S}.together`)).rows[0].n)).toBe(0);
  });

  it('R3.1-2: a press and "Keep to myself" at once run one after the other and never leave both on, in either order', async () => {
    const state = async (who: string) => (await setup.query(`select m.private, exists (select 1 from ${S}.together t where t.user_id = m.user_id and t.tmdb_id = m.tmdb_id) as pressed
      from ${S}.marks m where m.user_id = $1 and m.tmdb_id = 1`, [who])).rows[0];
    for (const first of ['press', 'keep'] as const) {
      const { a } = await pair();
      await rpc(a, 'set_marks', [a, items(1, 1)]);
      const [t1, t2] = [await connect(), await connect()];
      const pid2 = await pidOf(t2);
      await begin(t1, a);
      await begin(t2, a);
      const press = (c: pg.Client) => call(c, 'set_together', [a, 'movie', 1, true]);
      const keep = (c: pg.Client) => call(c, 'set_private', [a, 'movie', 1, true]);
      expect(await (first === 'press' ? press(t1) : keep(t1))).toEqual({ ok: true });
      const p2 = first === 'press' ? keep(t2) : press(t2);
      // the second waits for the person's lock the first holds
      expect(await waitsOnLock(pid2)).toBe('advisory');
      await t1.query('commit');
      expect(await p2).toEqual({ ok: true });
      await t2.query('commit');
      // the later of the two wins, and the two are never both on
      expect(await state(a)).toEqual(first === 'press' ? { private: true, pressed: false } : { private: false, pressed: true });
    }
  });

  it('R1.1-6, the nearest right case: a press with the pair unchanged takes the group row for share and does not wait for another press', async () => {
    const { a, b } = await pair();
    await rpc(a, 'set_marks', [a, items(1, 1)]);
    await rpc(b, 'set_marks', [b, items(1, 1)]);
    const [t1, t2] = [await connect(), await connect()];
    await begin(t1, a);
    await begin(t2, b);
    expect(await call(t1, 'set_together', [a, 'movie', 1, true])).toEqual({ ok: true });
    // for share does not block another for share: B's press answers while A's transaction is still open
    expect(await call(t2, 'set_together', [b, 'movie', 1, true])).toEqual({ ok: true });
    await t1.query('commit');
    await t2.query('commit');
    expect(Number((await setup.query(`select count(*)::int n from ${S}.together where user_id in ($1, $2)`, [a, b])).rows[0].n)).toBe(2);
  });

  it('D-56, D-116: a switch turned on with the key shown waits while the partner is leaving, then answers partner_changed and writes nothing', async () => {
    const { a, b } = await pair();
    await begin(setup, a);
    const key = ((await call(setup, 'my_status', [])).partner as { key: string }).key;
    await setup.query('commit');
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, b);
    await begin(t2, a);
    expect(await call(t1, 'leave_group', [b])).toEqual({ ok: true });
    const p2 = call(t2, 'set_sharing', [a, null, true, key]);
    // A waits on the group row that the leaving holds for update, so it reads the partner after the leaving
    expect(await waitsOnLock(pid2)).toMatch(/^(transactionid|tuple)$/);
    await t1.query('commit');
    expect(await p2).toEqual({ ok: false, error: 'partner_changed' });
    await t2.query('commit');
    expect((await setup.query(`select share_loved from ${S}.members where user_id = $1`, [a])).rows[0].share_loved).toBe(false);
  });

  it('D-116, the nearest right case: both switching on at once with the right keys do not wait for each other', async () => {
    const { a, b } = await pair();
    const keyOf = async (who: string) => {
      await begin(setup, who);
      const k = ((await call(setup, 'my_status', [])).partner as { key: string }).key;
      await setup.query('commit');
      return k;
    };
    const [ka, kb] = [await keyOf(a), await keyOf(b)];
    const [t1, t2] = [await connect(), await connect()];
    await begin(t1, a);
    await begin(t2, b);
    expect(await call(t1, 'set_sharing', [a, null, true, ka])).toMatchObject({ ok: true });
    expect(await call(t2, 'set_sharing', [b, null, true, kb])).toMatchObject({ ok: true });
    await t1.query('commit');
    await t2.query('commit');
    expect(Number((await setup.query(`select count(*)::int n from ${S}.members where share_loved and user_id in ($1, $2)`, [a, b])).rows[0].n)).toBe(2);
  });

  it('R2.1-9: with nothing older than 180 days, anon\'s purge takes no catalog lock; with something old, it waits for it', async () => {
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    // t1 holds the catalog lock, as a tap or a rating with a title does
    await t1.query('begin');
    await t1.query(`select pg_advisory_xact_lock(hashtextextended('app_movie_recommender:catalog', 0))`);
    await t2.query('begin');
    await t2.query('set local role anon');
    expect(await call(t2, 'purge_stale_titles', [])).toEqual({ ok: true });
    await t2.query('commit');
    await setup.query(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) values ('movie', 990001, 'Old Invented', 'Old Invented', now() - interval '200 days')`);
    await t2.query('begin');
    await t2.query('set local role anon');
    const p2 = call(t2, 'purge_stale_titles', []);
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await p2).toEqual({ ok: true });
    await t2.query('commit');
    expect((await setup.query(`select count(*)::int n from ${S}.titles where tmdb_id = 990001`)).rows[0].n).toBe(0);
  });
});

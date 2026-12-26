/**
 * The concurrent cases on a real Postgres with separate connections (PGlite has one): AC-18's 20 record_bet calls at
 * once add exactly 20, and S3-2's daily bound under two inserts at once (the advisory lock, and the repeat check
 * after it). It needs a throwaway server, for example:
 *   docker run -d --rm --name wis-pg -e POSTGRES_PASSWORD=race -p 127.0.0.1:55437:5432 postgres:17.6
 *   WIS_PG_URL=postgres://postgres:race@127.0.0.1:55437/postgres npx vitest run test/schema-race.test.ts
 * The app's CI job runs it on every push with a Postgres service, and there a missing WIS_PG_URL fails the run
 * instead of skipping it, so a lost service cannot pass silently. Outside CI it is skipped without the address.
 * It creates a database of its own and drops it at the end. The order of two transactions is fixed by waiting until
 * the later one is blocked on a lock (pg_stat_activity), never on the clock.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INSERT_SQL, MIGRATION, row, rowParams, S, STAND_IN, uid } from './db';

const URL_ = process.env.WIS_PG_URL;
const IN_CI = Boolean(process.env.CI);

describe('the race test has its Postgres in CI', () => {
  it.runIf(IN_CI)('WIS_PG_URL is set (the CI job names its Postgres service)', () => {
    expect(URL_, 'WIS_PG_URL is missing: the CI job must start its Postgres service and pass its address').toBeTruthy();
  });
});

describe.skipIf(!URL_)('concurrent calls on a real Postgres', () => {
  const dbName = `wis_race_${randomUUID().replace(/-/g, '')}`;
  let admin: pg.Client;
  let setup: pg.Client;
  const clients: pg.Client[] = [];
  let next = 0x100;

  const connect = async () => {
    const u = new URL(URL_!);
    u.pathname = `/${dbName}`;
    const c = new pg.Client({ connectionString: u.toString() });
    // A connection the server ends at the drop below must not fail the run as an unhandled error.
    c.on('error', () => undefined);
    await c.connect();
    clients.push(c);
    return c;
  };
  const begin = async (c: pg.Client, who: string | null) => {
    await c.query('begin');
    await c.query(`set local role ${who ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
  };
  const pidOf = async (c: pg.Client) => (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
  /** Waits until backend `pid` waits on a lock (and says which kind); a bounded number of looks. */
  const waitsOnLock = async (pid: number): Promise<string> => {
    for (let look = 0; look < 5000; look++) {
      const r = await admin.query(`select wait_event_type, wait_event from pg_stat_activity where pid = $1`, [pid]);
      if (r.rows[0]?.wait_event_type === 'Lock') return r.rows[0].wait_event as string;
      await new Promise((res) => setImmediate(res));
    }
    throw new Error(`backend ${pid} never waited on a lock`);
  };
  const person = async () => {
    const id = uid(next++);
    await setup.query('insert into auth.users (id) values ($1)', [id]);
    return id;
  };
  const fill = async (who: string, day: string, puzzles: number[]) => {
    for (const p of puzzles) {
      await begin(setup, who);
      await setup.query(INSERT_SQL, rowParams(row({ day, puzzle_id: p })));
      await setup.query('commit');
    }
  };
  const errorOf = async (p: Promise<unknown>) => {
    try {
      await p;
      return 'no error';
    } catch (e) {
      const err = e as { code?: string; message?: string };
      return `${err.code} ${err.message}`;
    }
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    setup = await connect();
    await setup.query(STAND_IN);
    await setup.query(MIGRATION);
  }, 60_000);

  afterAll(async () => {
    for (const c of clients) await c.end().catch(() => undefined);
    if (admin) {
      await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => undefined);
      await admin.end();
    }
  });

  it('AC-18: 20 record_bet calls at once on separate connections add exactly 20', async () => {
    const conns = await Promise.all(Array.from({ length: 20 }, () => connect()));
    const who = await person();
    await Promise.all(
      conns.map(async (c, i) => {
        await begin(c, i % 2 ? who : null);
        await c.query(`select * from ${S}.record_bet(77, $1)`, [i < 15 ? 'stops' : 'forever']);
        await c.query('commit');
      }),
    );
    const r = await setup.query(`select stops::int, forever::int from ${S}.tallies where puzzle_id = 77`);
    expect(r.rows).toEqual([{ stops: 15, forever: 5 }]);
    // And again, on a program that already has a row.
    await Promise.all(
      conns.map(async (c) => {
        await begin(c, null);
        await c.query(`select * from ${S}.record_bet(77, 'stops')`);
        await c.query('commit');
      }),
    );
    expect((await setup.query(`select stops::int, forever::int from ${S}.tallies where puzzle_id = 77`)).rows).toEqual([{ stops: 35, forever: 5 }]);
  }, 60_000);

  it('S3-2: two new daily rows at once at four: the second waits on the advisory lock and gets daily_limit', async () => {
    const who = await person();
    const day = '2026-12-20';
    await fill(who, day, [1, 2, 3, 4]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, who);
    await t1.query(INSERT_SQL, rowParams(row({ day, puzzle_id: 5 })));
    await begin(t2, who);
    const second = errorOf(t2.query(INSERT_SQL, rowParams(row({ day, puzzle_id: 6 }))));
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await second).toBe('P0001 daily_limit');
    await t2.query('rollback');
    expect((await setup.query(`select count(*)::int as n from ${S}.results where user_id = $1 and day = $2`, [who, day])).rows).toEqual([{ n: 5 }]);
  }, 60_000);

  it('S3-2: the same new row twice at once at four: the second is the duplicate (23505), not the limit', async () => {
    const who = await person();
    const day = '2026-12-21';
    await fill(who, day, [1, 2, 3, 4]);
    const [t1, t2] = [await connect(), await connect()];
    const pid2 = await pidOf(t2);
    await begin(t1, who);
    await t1.query(INSERT_SQL, rowParams(row({ day, puzzle_id: 5 })));
    await begin(t2, who);
    const second = errorOf(t2.query(INSERT_SQL, rowParams(row({ day, puzzle_id: 5 }))));
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect(await second).toMatch(/^23505 .*results_once/);
    await t2.query('rollback');
    // With "on conflict do nothing" the same race is no row and no error.
    const day2 = '2026-12-22';
    await fill(who, day2, [1, 2, 3, 4]);
    await begin(t1, who);
    await t1.query(INSERT_SQL, rowParams(row({ day: day2, puzzle_id: 5 })));
    await begin(t2, who);
    const quiet = t2.query(`${INSERT_SQL} on conflict do nothing returning id`, rowParams(row({ day: day2, puzzle_id: 5 })));
    expect(await waitsOnLock(pid2)).toBe('advisory');
    await t1.query('commit');
    expect((await quiet).rows).toEqual([]);
    await t2.query('commit');
  }, 60_000);

  it('S3-2: the lock is per person and day: another day of the same person does not wait', async () => {
    const who = await person();
    const [t1, t2] = [await connect(), await connect()];
    await begin(t1, who);
    await t1.query(INSERT_SQL, rowParams(row({ day: '2026-12-23', puzzle_id: 1 })));
    await begin(t2, who);
    const r = await t2.query(`${INSERT_SQL} returning id`, rowParams(row({ day: '2026-12-24', puzzle_id: 1 })));
    expect(r.rows).toHaveLength(1);
    await t1.query('commit');
    await t2.query('commit');
  }, 60_000);
});

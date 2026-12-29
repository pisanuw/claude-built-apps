/**
 * The 500 limit with two inserts at once, on a real Postgres with separate connections (PGlite has one): section 6's
 * per-person lock means two new patterns sent together at 499 cannot both pass the count, a repeat sent while the
 * same pattern's first insert waits is still let through (S2-7), and a pattern re-saved while its delete is open
 * cannot open a gap for a new one (review R1.1-1: the lock comes before the repeat check). It needs a throwaway server, for example:
 *   docker run -d --rm --name tlg-pg -e POSTGRES_PASSWORD=race -p 127.0.0.1:55434:5432 postgres:17.6
 *   TLG_PG_URL=postgres://postgres:race@127.0.0.1:55434/postgres npx vitest run test/schema-race.test.ts
 * The app's CI job runs it on every push with a Postgres service, and there a missing TLG_PG_URL fails the run
 * instead of skipping it. Outside CI it is skipped without the address. It creates a database of its own and drops it
 * at the end. The order of two transactions is fixed by waiting until the later one waits on a lock
 * (pg_stat_activity), never on the clock.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MONOREPO } from './monorepo';
import { MIGRATION, nthPattern, S, STAND_IN, uid } from './db';

const URL_ = process.env.TLG_PG_URL;
const IN_CI = Boolean(process.env.CI);

describe('the race test has its Postgres in CI', () => {
  // Only the monorepo's CI job has the Postgres service; the mirror's has none, and the race test skips there (R6.1-3).
  it.runIf(IN_CI && MONOREPO)('TLG_PG_URL is set (the CI job names its Postgres service)', () => {
    expect(URL_, 'TLG_PG_URL is missing: the CI job must start its Postgres service and pass its address').toBeTruthy();
  });
});

describe.skipIf(!URL_)('the 500 limit with two inserts at once on a real Postgres', () => {
  const dbName = `tlg_race_${randomUUID().replace(/-/g, '')}`;
  let admin: pg.Client;
  let setup: pg.Client;
  let c1: pg.Client;
  let c2: pg.Client;
  let c3: pg.Client;
  let pid2 = 0;
  let pid3 = 0;
  let next = 0x100;

  const connect = async () => {
    const u = new URL(URL_!);
    u.pathname = `/${dbName}`;
    const c = new pg.Client({ connectionString: u.toString() });
    await c.connect();
    return c;
  };
  const begin = async (c: pg.Client, who: string) => {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
  };
  const save = (c: pg.Client, pattern: string) => c.query(`insert into ${S}.patterns (pattern) values ($1) on conflict do nothing`, [pattern]);
  /** Waits until backend `pid` waits on a lock; a bounded number of looks, so a missing lock fails quickly. */
  const waitsOnLock = async (pid: number) => {
    for (let look = 0; look < 5000; look++) {
      const r = await admin.query(`select wait_event_type from pg_stat_activity where pid = $1`, [pid]);
      if (r.rows[0]?.wait_event_type === 'Lock') return;
      await new Promise((res) => setImmediate(res));
    }
    throw new Error(`backend ${pid} never waited on a lock`);
  };
  /** True if backend `pid` comes to wait on a lock before `done` settles. */
  const waitsBefore = async (pid: number, done: Promise<unknown>) => {
    let settledFirst = false;
    void done.then(() => (settledFirst = true));
    while (!settledFirst) {
      const r = await admin.query(`select wait_event_type from pg_stat_activity where pid = $1`, [pid]);
      if (r.rows[0]?.wait_event_type === 'Lock') return true;
      await new Promise((res) => setImmediate(res));
    }
    return false;
  };
  const count = async (who: string) => (await setup.query<{ n: number }>(`select count(*)::int as n from ${S}.patterns where user_id = $1`, [who])).rows[0].n;
  /** A person holding 499 patterns. */
  const almostFull = async () => {
    const id = uid(next++);
    await setup.query('insert into auth.users (id) values ($1)', [id]);
    await begin(setup, id);
    await setup.query(`insert into ${S}.patterns (pattern) select unnest($1::text[])`, [Array.from({ length: 499 }, (_, i) => nthPattern(i))]);
    await setup.query('commit');
    return id;
  };
  const settled = async (p: Promise<unknown>) => {
    try {
      const r = (await p) as pg.QueryResult;
      return `ok ${r.rowCount}`;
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
    await setup.query(STAND_IN.replace(/create role (\w+) nologin;/g, (_, r) => `do $$ begin if not exists (select 1 from pg_roles where rolname = '${r}') then create role ${r} nologin; end if; end $$;`));
    await setup.query(MIGRATION);
    c1 = await connect();
    c2 = await connect();
    pid2 = (await c2.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
    c3 = await connect();
    pid3 = (await c3.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
  }, 60_000);

  afterAll(async () => {
    for (const c of [c1, c2, c3, setup]) await c?.end().catch(() => undefined);
    if (admin) {
      await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => undefined);
      await admin.end();
    }
  });

  it('two different new patterns at 499: the second waits for the first one\'s lock and is refused with "pattern limit"', async () => {
    const who = await almostFull();
    await begin(c1, who);
    expect((await save(c1, nthPattern(800))).rowCount).toBe(1);
    await begin(c2, who);
    const second = settled(save(c2, nthPattern(801)));
    await waitsOnLock(pid2);
    await c1.query('commit');
    expect(await second).toBe('P0001 pattern limit');
    await c2.query('rollback');
    expect(await count(who)).toBe(500);
  });

  it('the same new pattern twice at 499: the second waits, then sees the first and adds nothing, with no error', async () => {
    const who = await almostFull();
    await begin(c1, who);
    expect((await save(c1, nthPattern(900))).rowCount).toBe(1);
    await begin(c2, who);
    const second = settled(save(c2, nthPattern(900)));
    await waitsOnLock(pid2);
    await c1.query('commit');
    expect(await second).toBe('ok 0');
    await c2.query('commit');
    expect(await count(who)).toBe(500);
  });

  it('R1.1-1: a pattern re-saved while its delete is still open cannot let a new pattern past 500', async () => {
    const who = await almostFull();
    await begin(setup, who);
    await setup.query(`insert into ${S}.patterns (pattern) values ($1)`, [nthPattern(499)]);
    await setup.query('commit');
    expect(await count(who)).toBe(500);
    // 1. A delete of one pattern, left open.
    await begin(c1, who);
    expect((await c1.query(`delete from ${S}.patterns where pattern = $1`, [nthPattern(3)])).rowCount).toBe(1);
    // 2. The same pattern saved again: it waits for the delete.
    await begin(c2, who);
    const resave = settled(save(c2, nthPattern(3)));
    await waitsOnLock(pid2);
    // 3. The delete commits; the re-save goes in and stays open.
    await c1.query('commit');
    expect(await resave).toBe('ok 1');
    // 4. A new pattern now: it must wait for the re-save's lock, then meet 500.
    await begin(c3, who);
    const fresh = settled(save(c3, nthPattern(990)));
    const waited = await waitsBefore(pid3, fresh);
    await c2.query('commit');
    const answer = await fresh;
    await c3.query(answer.startsWith('ok') ? 'commit' : 'rollback');
    expect(waited).toBe(true);
    expect(answer).toBe('P0001 pattern limit');
    expect(await count(who)).toBe(500);
  });

  it('two people at 499 do not wait for each other', async () => {
    const a = await almostFull();
    const b = await almostFull();
    await begin(c1, a);
    await save(c1, nthPattern(950));
    await begin(c2, b);
    expect((await save(c2, nthPattern(950))).rowCount).toBe(1);
    await c2.query('commit');
    await c1.query('commit');
    expect([await count(a), await count(b)]).toEqual([500, 500]);
  });
});

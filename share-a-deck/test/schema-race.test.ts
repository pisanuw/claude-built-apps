/**
 * AC-14's race on a real Postgres with separate connections (PGlite has one): three reports sent at once by three
 * reporters hide the deck every time, because report_deck counts with the deck's row locked. Also the 50-deck limit
 * with two inserts at once (decks_guard's advisory lock). It needs a throwaway server, for example:
 *   docker run -d --rm --name sad-pg -e POSTGRES_PASSWORD=race -p 127.0.0.1:55433:5432 postgres:17.6
 *   SAD_PG_URL=postgres://postgres:race@127.0.0.1:55433/postgres npx vitest run test/schema-race.test.ts
 * The app's CI job runs it on every push with a Postgres service (AC-19), and there a missing SAD_PG_URL fails the
 * run instead of skipping it, so a lost service cannot pass silently. Outside CI it is skipped without the address.
 * It creates a database of its own and drops it at the end. The order of two transactions is fixed by waiting until
 * the later one is blocked on a lock (pg_stat_activity), never on the clock.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LIMITS } from '../src/core/limits';
import { MIGRATION, S, STAND_IN, uid } from './db';

const URL_ = process.env.SAD_PG_URL;
const IN_CI = Boolean(process.env.CI);

describe('the race test has its Postgres in CI', () => {
  it.runIf(IN_CI)('SAD_PG_URL is set (the CI job names its Postgres service)', () => {
    expect(URL_, 'SAD_PG_URL is missing: the CI job must start its Postgres service and pass its address').toBeTruthy();
  });
});

describe.skipIf(!URL_)('AC-14 three reports at once on a real Postgres', () => {
  const dbName = `sad_race_${randomUUID().replace(/-/g, '')}`;
  let admin: pg.Client;
  let setup: pg.Client;
  const clients: pg.Client[] = [];
  const pids: number[] = [];
  let next = 0x100;

  const connect = async () => {
    const u = new URL(URL_!);
    u.pathname = `/${dbName}`;
    const c = new pg.Client({ connectionString: u.toString() });
    await c.connect();
    return c;
  };
  /** Begins a transaction on `c` as `who` (authenticated) or anon. */
  const begin = async (c: pg.Client, who: string | null) => {
    await c.query('begin');
    await c.query(`set local role ${who ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
  };
  const pidOf = async (c: pg.Client) => (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0].pid;
  /** Waits until the backend `pid` waits on a lock; a bounded number of looks, so a missing lock fails quickly. */
  const waitsOnLock = async (pid: number) => {
    for (let look = 0; look < 5000; look++) {
      const r = await admin.query(`select wait_event_type from pg_stat_activity where pid = $1`, [pid]);
      if (r.rows[0]?.wait_event_type === 'Lock') return;
      await new Promise((res) => setImmediate(res));
    }
    throw new Error(`backend ${pid} never waited on a lock`);
  };
  const call = async (c: pg.Client, who: string | null, fn: string, args: unknown[]) => {
    await begin(c, who);
    const r = await c.query(`select ${S}.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
    await c.query('commit');
    return r.rows[0].r as Record<string, unknown>;
  };
  const adult = async () => {
    const id = uid(next++);
    await setup.query('insert into auth.users (id) values ($1)', [id]);
    await call(setup, id, 'confirm_adult', []);
    return id;
  };
  const sharedDeck = async () => {
    const owner = await adult();
    await begin(setup, owner);
    const ins = await setup.query(`insert into ${S}.decks (title, cards, source) values ('Race', $1, 'typed') returning id`, [
      JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ t: `W${i}` }))),
    ]);
    await setup.query('commit');
    const id = ins.rows[0].id as string;
    const r = await call(setup, owner, 'share_deck', [id]);
    return { id, code: r.share_code as string };
  };
  const reporter = (n: number) => n.toString(16).padStart(32, 'b');

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    setup = await connect();
    await setup.query(STAND_IN.replace(/create role (\w+) nologin;/g, (_, r) => `do $$ begin if not exists (select 1 from pg_roles where rolname = '${r}') then create role ${r} nologin; end if; end $$;`));
    await setup.query(MIGRATION);
    for (let i = 0; i < 3; i++) {
      const c = await connect();
      clients.push(c);
      pids.push(await pidOf(c));
    }
  }, 60_000);

  afterAll(async () => {
    for (const c of [...clients, setup]) await c?.end().catch(() => undefined);
    if (admin) {
      await admin.query(`drop database if exists ${dbName} with (force)`).catch(() => undefined);
      await admin.end();
    }
  });

  it('the second and third reports wait for the first one\'s lock, and the third hides the deck', async () => {
    const deck = await sharedDeck();
    const [c1, c2, c3] = clients;
    await begin(c1, null);
    expect((await c1.query(`select ${S}.report_deck($1, $2, 'spam', null) as r`, [deck.code, reporter(1)])).rows[0].r).toEqual({ ok: true });
    const p2 = (async () => {
      await begin(c2, null);
      const r = await c2.query(`select ${S}.report_deck($1, $2, 'spam', null) as r`, [deck.code, reporter(2)]);
      await c2.query('commit');
      return r.rows[0].r;
    })();
    await waitsOnLock(pids[1]);
    const p3 = (async () => {
      await begin(c3, null);
      const r = await c3.query(`select ${S}.report_deck($1, $2, 'spam', null) as r`, [deck.code, reporter(3)]);
      await c3.query('commit');
      return r.rows[0].r;
    })();
    await waitsOnLock(pids[2]);
    await c1.query('commit');
    expect(await Promise.all([p2, p3])).toEqual([{ ok: true }, { ok: true }]);
    const row = (await setup.query(`select status, hidden_reason from ${S}.decks where id = $1`, [deck.id])).rows[0];
    expect(row).toEqual({ status: 'hidden', hidden_reason: 'reports' });
  });

  it('three reports sent at once hide the deck every time (20 decks)', async () => {
    for (let round = 0; round < 20; round++) {
      const deck = await sharedDeck();
      const answers = await Promise.all(clients.map((c, i) => call(c, null, 'report_deck', [deck.code, reporter(10 + i), 'unsafe', null])));
      expect(answers).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
      const row = (await setup.query(`select status from ${S}.decks where id = $1`, [deck.id])).rows[0];
      expect(row.status, `round ${round}`).toBe('hidden');
      const open = (await setup.query(`select count(*)::int as n from ${S}.reports where deck_id = $1`, [deck.id])).rows[0].n;
      expect(open).toBe(LIMITS.hideAfterReporters);
    }
  }, 60_000);

  it(`two inserts at once by a person with ${LIMITS.decksPerPerson - 1} decks: one is the ${LIMITS.decksPerPerson}th, the other is refused`, async () => {
    const owner = await adult();
    await setup.query(
      `insert into ${S}.decks (user_id, title, cards, source) select $1, 'D' || g, '[]', 'typed' from generate_series(1, ${LIMITS.decksPerPerson - 1}) g`,
      [owner],
    );
    const [c1, c2] = clients;
    await begin(c1, owner);
    await c1.query(`insert into ${S}.decks (title, cards, source) values ('First', '[]', 'typed')`);
    const second = (async () => {
      await begin(c2, owner);
      try {
        await c2.query(`insert into ${S}.decks (title, cards, source) values ('Second', '[]', 'typed')`);
        await c2.query('commit');
        return 'no error';
      } catch (e) {
        await c2.query('rollback');
        return (e as Error).message;
      }
    })();
    await waitsOnLock(pids[1]);
    await c1.query('commit');
    expect(await second).toBe('You have 50 saved decks. Delete one to save another.');
    const n = (await setup.query(`select count(*)::int as n from ${S}.decks where user_id = $1`, [owner])).rows[0].n;
    expect(n).toBe(LIMITS.decksPerPerson);
  });
});

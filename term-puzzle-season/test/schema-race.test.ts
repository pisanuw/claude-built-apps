/**
 * AC-11's race on a real Postgres with two connections (PGlite has one): two members ask `assign_input` for the last
 * free pool row at once; exactly one wins and the other gets `no_input_left`. Also two members and two rows at once,
 * and the per-user limits of `join_group` and `record_answer` held under two connections. Skipped unless TPS_PG_URL
 * names a throwaway server, for example:
 *   docker run -d --rm --name tps-pg -e POSTGRES_PASSWORD=race -p 127.0.0.1:55432:5432 postgres:17.6
 *   TPS_PG_URL=postgres://postgres:race@127.0.0.1:55432/postgres npx vitest run test/schema-race.test.ts
 * The app's CI job runs it on every push with a postgres:17.6 service (S2-4). It creates a database of its own and
 * drops it at the end. The order of the two transactions is fixed by waiting until the second is blocked on a lock
 * (pg_stat_activity), never on the clock. heard-as-check's test/schema-race.test.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { poolFixtures } from './db';

const URL_ = process.env.TPS_PG_URL;
const S = 'app_term_puzzle_season';
const MIGRATIONS = path.join('supabase', 'migrations');
const STAND_IN = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade);
`;
const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ORG = uid(0x1);

describe.skipIf(!URL_)('AC-11 and the limits on a real Postgres with two connections', () => {
  const dbName = `tps_race_${randomUUID().replace(/-/g, '')}`;
  let admin: pg.Client;
  let setup: pg.Client;
  let c1: pg.Client;
  let c2: pg.Client;
  let pid2 = 0;
  let next = 0x100;

  /** Waits until c2's backend waits on a lock: the order of the two transactions is then fixed. */
  const blocked = async () => {
    for (;;) {
      const r = await admin.query(`select wait_event_type from pg_stat_activity where pid = $1`, [pid2]);
      if (r.rows[0]?.wait_event_type === 'Lock') return;
      await new Promise((res) => setImmediate(res));
    }
  };
  const asUser = async (c: pg.Client, who: string) => {
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who })]);
  };
  /** Calls a function in its own committed transaction as `who`. */
  const call = async <R>(c: pg.Client, who: string, fn: string, args: unknown[]): Promise<R> => {
    await c.query('begin');
    await asUser(c, who);
    const r = await c.query(`select ${S}.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
    await c.query('commit');
    return r.rows[0].r as R;
  };
  const person = async () => {
    const id = uid(next++);
    await setup.query('insert into auth.users (id) values ($1)', [id]);
    return id;
  };
  /** A group with `rows` pool rows and two members who have not asked for an input yet. */
  const scene = async (rows: number) => {
    const g = await call<{ group_id: string; season_puzzle_id: string; join_code: string }>(setup, ORG, 'create_group', ['Race', 'UTC', true]);
    for (const r of await poolFixtures('p01', Array.from({ length: rows }, (_, i) => 1000 + next * 10 + i)))
      await setup.query(`insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1, hash2) values ($1, $2, $3, $4, $5, $6, $7)`, [g.season_puzzle_id, ORG, r.idx, r.seed, r.salt, r.hash1, r.hash2]);
    const m1 = await person();
    const m2 = await person();
    expect(await call(setup, m1, 'join_group', [g.join_code, 'One', true])).toMatchObject({ ok: true });
    expect(await call(setup, m2, 'join_group', [g.join_code, 'Two', true])).toMatchObject({ ok: true });
    return { ...g, m1, m2 };
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const url = new URL(URL_!);
    url.pathname = `/${dbName}`;
    setup = new pg.Client({ connectionString: url.toString() });
    await setup.connect();
    await setup.query(STAND_IN);
    for (const f of fs.readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
      await setup.query(sql);
      await setup.query(sql); // AC-2: twice, on a real Postgres too
    }
    await setup.query('insert into auth.users (id) values ($1)', [ORG]);
    c1 = new pg.Client({ connectionString: url.toString() });
    c2 = new pg.Client({ connectionString: url.toString() });
    await c1.connect();
    await c2.connect();
    pid2 = (await c2.query('select pg_backend_pid() as p')).rows[0].p;
  }, 60_000);

  afterAll(async () => {
    await c1?.end();
    await c2?.end();
    await setup?.end();
    await admin?.query(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  it('two members race for the last pool row: exactly one wins, the other gets no_input_left', async () => {
    const g = await scene(1);
    await c1.query('begin');
    await asUser(c1, g.m1);
    const first = (await c1.query(`select ${S}.assign_input($1) as r`, [g.season_puzzle_id])).rows[0].r;
    await c2.query('begin');
    await asUser(c2, g.m2);
    const second = c2.query(`select ${S}.assign_input($1) as r`, [g.season_puzzle_id]);
    await blocked(); // c2 waits for c1's lock on the season puzzle's pool
    await c1.query('commit');
    const r2 = (await second).rows[0].r;
    await c2.query('commit');
    expect(first).toMatchObject({ ok: true, kind: 'seed' });
    expect(r2).toEqual({ ok: false, code: 'no_input_left' });
    const claims = await setup.query(`select count(*)::int as n from ${S}.assignments where season_puzzle_id = $1`, [g.season_puzzle_id]);
    expect(claims.rows[0].n).toBe(1);
  });

  it('with two rows, two members at once get two different rows', async () => {
    const g = await scene(2);
    await c1.query('begin');
    await asUser(c1, g.m1);
    const first = (await c1.query(`select ${S}.assign_input($1) as r`, [g.season_puzzle_id])).rows[0].r;
    await c2.query('begin');
    await asUser(c2, g.m2);
    const second = c2.query(`select ${S}.assign_input($1) as r`, [g.season_puzzle_id]);
    await blocked();
    await c1.query('commit');
    const r2 = (await second).rows[0].r;
    await c2.query('commit');
    expect(first.ok && r2.ok).toBe(true);
    expect(first.seed).not.toBe(r2.seed);
  });

  it('two joins at once for the last place in a group: one joins, the other gets group_full', async () => {
    const g = await call<{ group_id: string; join_code: string }>(setup, ORG, 'create_group', ['Full', 'UTC', true]);
    await setup.query(`update ${S}.groups set max_players = 1 where id = $1`, [g.group_id]);
    const [p1, p2] = [await person(), await person()];
    await c1.query('begin');
    await asUser(c1, p1);
    const first = (await c1.query(`select ${S}.join_group($1, 'First', true) as r`, [g.join_code])).rows[0].r;
    await c2.query('begin');
    await asUser(c2, p2);
    const second = c2.query(`select ${S}.join_group($1, 'Second', true) as r`, [g.join_code]);
    await blocked();
    await c1.query('commit');
    const r2 = (await second).rows[0].r;
    await c2.query('commit');
    expect(first).toMatchObject({ ok: true });
    expect(r2).toEqual({ ok: false, code: 'group_full' });
  });

  it('the fifth and sixth wrong answers at once: the sixth waits', async () => {
    const g = await scene(1);
    await call(setup, g.m1, 'assign_input', [g.season_puzzle_id]);
    for (let i = 0; i < 4; i++) expect(await call(setup, g.m1, 'record_answer', [g.season_puzzle_id, 1, `w${i}`])).toEqual({ ok: true, correct: false });
    await c1.query('begin');
    await asUser(c1, g.m1);
    const fifth = (await c1.query(`select ${S}.record_answer($1, 1, 'w4') as r`, [g.season_puzzle_id])).rows[0].r;
    await c2.query('begin');
    await asUser(c2, g.m1);
    const sixth = c2.query(`select ${S}.record_answer($1, 1, 'w5') as r`, [g.season_puzzle_id]);
    await blocked();
    await c1.query('commit');
    const r6 = (await sixth).rows[0].r;
    await c2.query('commit');
    expect(fifth).toEqual({ ok: true, correct: false });
    expect(r6).toMatchObject({ ok: false, code: 'wait' });
  });

  describe('review R3.1-2, round 3: an answer and a leave or a deletion at once (D-75)', () => {
    const memberId = async (who: string, group: string) => (await setup.query(`select id from ${S}.members where user_id = $1 and group_id = $2`, [who, group])).rows[0]?.id as string | undefined;
    const attempts = async (who: string) => (await setup.query(`select count(*)::int as n from ${S}.attempts where user_id = $1`, [who])).rows[0].n as number;

    it('answers held behind the member-and-puzzle lock while the leave commits: not_member, unjudged, nothing that tells right from wrong', async () => {
      const g = await scene(1);
      const fixture = Number((await setup.query(`select seed from ${S}.pool where season_puzzle_id = $1`, [g.season_puzzle_id])).rows[0].seed);
      const [right] = (await poolFixtures('p01', [fixture])).map((f) => f.answers[0]);
      for (const answer of ['wrong', right]) {
        if (!(await memberId(g.m1, g.group_id))) expect(await call(setup, g.m1, 'join_group', [g.join_code, 'One', true])).toMatchObject({ ok: true });
        expect(await call(setup, g.m1, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true, seed: fixture });
        const mid = await memberId(g.m1, g.group_id);
        // c1, as the database owner, holds record_answer's own lock for this member and puzzle.
        await c1.query('begin');
        await c1.query(`select pg_advisory_xact_lock(hashtextextended('tps-answers:' || $1 || ':' || $2, 0))`, [mid, g.season_puzzle_id]);
        await c2.query('begin');
        await asUser(c2, g.m1);
        const pending = c2.query(`select ${S}.record_answer($1, 1, $2) as r`, [g.season_puzzle_id, answer]).then(
          (r) => r.rows[0].r,
          (e: Error) => ({ error: e.message }),
        );
        await blocked(); // the answer has read its member and waits for the lock
        expect(await call(setup, g.m1, 'leave_group', [g.group_id])).toEqual({ ok: true });
        await c1.query('commit');
        const r = await pending;
        await c2.query('commit');
        expect(r, answer).toEqual({ ok: false, code: 'not_member' });
        expect(await attempts(g.m1)).toBe(0);
        expect((await setup.query(`select count(*)::int as n from ${S}.solves where user_id = $1`, [g.m1])).rows[0].n).toBe(0);
      }
    });

    it('an answer sent while delete_my_data holds the member row waits for it, then finds no member', async () => {
      const g = await scene(1);
      expect(await call(setup, g.m1, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true });
      await c1.query('begin');
      await asUser(c1, g.m1);
      expect((await c1.query(`select ${S}.delete_my_data() as r`)).rows[0].r).toMatchObject({ ok: true, memberships: 1 });
      await c2.query('begin');
      await asUser(c2, g.m1);
      const pending = c2.query(`select ${S}.record_answer($1, 1, 'guess') as r`, [g.season_puzzle_id]).then(
        (r) => r.rows[0].r,
        (e: Error) => ({ error: e.message }),
      );
      await blocked(); // the answer waits for the deletion's hold on the member row
      await c1.query('commit');
      const r = await pending;
      await c2.query('commit');
      expect(r).toEqual({ ok: false, code: 'not_member' });
      expect(await attempts(g.m1)).toBe(0);
    });

    it('the nearest case: an answer that holds the row first is stored, and the leave waiting behind it answers wait', async () => {
      const g = await scene(1);
      expect(await call(setup, g.m1, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: true });
      await c1.query('begin');
      await asUser(c1, g.m1);
      expect((await c1.query(`select ${S}.record_answer($1, 1, 'guess') as r`, [g.season_puzzle_id])).rows[0].r).toEqual({ ok: true, correct: false });
      await c2.query('begin');
      await asUser(c2, g.m1);
      const leave = c2.query(`select ${S}.leave_group($1) as r`, [g.group_id]);
      await blocked(); // the leave waits for the answer's hold on the member row
      await c1.query('commit');
      const r = (await leave).rows[0].r;
      await c2.query('commit');
      expect(r).toMatchObject({ ok: false, code: 'wait' });
      expect(await attempts(g.m1)).toBe(1);
      expect(await memberId(g.m1, g.group_id)).toBeTruthy();
    });
  });
});

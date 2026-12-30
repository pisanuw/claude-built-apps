/**
 * Migration 0001 on Postgres (PGlite with Supabase's stand-ins, test/db.ts): AC-16 (tables, row level security,
 * grants, a second run), AC-17 (two people's rows, and the bound on rows per person of S3-2), AC-18 (record_bet and
 * puzzle_tally), AC-19 (touch_person and the admin functions) and AC-20 (deletion, search_path, the schema only).
 * test/schema-race.test.ts runs the concurrent cases on a real Postgres.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { failure, MIGRATION, S, startDb, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);
const ADMIN = uid(3);

const utcDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** Everything the migration defines that a second run could change. */
async function snapshot(db: Db) {
  return db.su(`
    select 'table' as k, c.relname || ' rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity || ' acl=' || coalesce(c.relacl::text, '') as v
      from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = '${S}'
    union all select 'column', table_name || '.' || column_name || ' ' || data_type || ' ' || coalesce(column_default, '') || ' ' || is_nullable
      from information_schema.columns where table_schema = '${S}'
    union all select 'constraint', conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
      from pg_constraint where connamespace = '${S}'::regnamespace
    union all select 'index', indexname || ' ' || indexdef from pg_indexes where schemaname = '${S}'
    union all select 'policy', tablename || ' ' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '')
      from pg_policies where schemaname = '${S}'
    union all select 'function', p.proname || ' ' || pg_get_function_identity_arguments(p.oid) || ' ' || md5(pg_get_functiondef(p.oid)) || ' acl=' || coalesce(p.proacl::text, '')
      from pg_proc p where p.pronamespace = '${S}'::regnamespace
    union all select 'trigger', tgname || ' ' || pg_get_triggerdef(oid) from pg_trigger where tgrelid in (select oid from pg_class where relnamespace = '${S}'::regnamespace) and not tgisinternal
    union all select 'schema', coalesce(nspacl::text, '') from pg_namespace where nspname = '${S}'
    order by 1, 2`);
}

describe('AC-16 the schema, applied twice', () => {
  let db: Db;
  beforeAll(async () => {
    db = await startDb();
  });

  it('has people, results and tallies, each with row level security on and none forced', async () => {
    const tables = await db.su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = '${S}'::regnamespace and relkind = 'r' order by relname`,
    );
    expect(tables).toEqual([
      { relname: 'people', relrowsecurity: true, relforcerowsecurity: false },
      { relname: 'results', relrowsecurity: true, relforcerowsecurity: false },
      { relname: 'tallies', relrowsecurity: true, relforcerowsecurity: false },
    ]);
  });

  it('the columns of section 5', async () => {
    const cols = await db.su<{ t: string; c: string; ty: string; n: string }>(
      `select table_name as t, column_name as c, data_type as ty, is_nullable as n from information_schema.columns where table_schema = '${S}' order by table_name, ordinal_position`,
    );
    expect(cols.map((r) => `${r.t}.${r.c} ${r.ty}${r.n === 'YES' ? ' null' : ''}`)).toEqual([
      'people.user_id uuid',
      'people.first_seen timestamp with time zone',
      'people.last_seen timestamp with time zone',
      'results.id uuid',
      'results.user_id uuid',
      'results.day date',
      'results.puzzle_id integer',
      'results.mode text',
      'results.side text',
      'results.stake integer',
      'results.bonus text null',
      'results.correct boolean',
      'results.bonus_correct boolean null',
      'results.chips_delta integer',
      'results.created_at timestamp with time zone',
      'tallies.puzzle_id integer',
      'tallies.stops bigint',
      'tallies.forever bigint',
    ]);
  });

  it('anon has no right on any table; authenticated has exactly select on people and select, insert, delete on results', async () => {
    const grants = await db.su<{ grantee: string; t: string; p: string }>(
      `select grantee, table_name as t, string_agg(privilege_type, ',' order by privilege_type) as p from information_schema.role_table_grants
       where table_schema = '${S}' and grantee in ('anon', 'authenticated', 'PUBLIC') group by grantee, table_name order by grantee, table_name`,
    );
    expect(grants).toEqual([
      { grantee: 'authenticated', t: 'people', p: 'SELECT' },
      { grantee: 'authenticated', t: 'results', p: 'DELETE,INSERT,SELECT' },
    ]);
    for (const t of ['people', 'results', 'tallies']) expect(await failure(db.as(null, `select * from ${S}.${t}`)), t).toMatch(/^42501 permission denied/);
    expect(await failure(db.as(A, `select * from ${S}.tallies`))).toMatch(/^42501 permission denied/);
  });

  it('lists every function with who may execute it: anon exactly record_bet and puzzle_tally; authenticated those, touch_person and the admin three', async () => {
    const fns = await db.su<{ name: string; anon: boolean; auth: boolean; pub: boolean }>(`
      select p.proname as name,
        has_function_privilege('anon', p.oid, 'execute') as anon,
        has_function_privilege('authenticated', p.oid, 'execute') as auth,
        coalesce(p.proacl::text like '%"=X/%' or p.proacl::text like '%,=X/%' or p.proacl::text like '{=X/%', true) as pub
      from pg_proc p where p.pronamespace = '${S}'::regnamespace order by p.proname`);
    expect(fns).toEqual([
      { name: 'admin_stats', anon: false, auth: true, pub: false },
      { name: 'admin_tallies', anon: false, auth: true, pub: false },
      { name: 'admin_users', anon: false, auth: true, pub: false },
      { name: 'puzzle_tally', anon: true, auth: true, pub: false },
      { name: 'record_bet', anon: true, auth: true, pub: false },
      { name: 'results_daily_limit', anon: false, auth: false, pub: false },
      { name: 'touch_person', anon: false, auth: true, pub: false },
    ]);
  });

  it('a second run changes nothing, fails nothing, and keeps the rows', async () => {
    await db.addUser(A);
    await db.insert(A);
    await db.as(null, `select * from ${S}.record_bet(7, 'stops')`);
    const before = await snapshot(db);
    expect(before.length).toBeGreaterThan(40);
    await db.db.exec(MIGRATION);
    expect(await snapshot(db)).toEqual(before);
    expect(await db.su(`select count(*)::int as n from ${S}.results`)).toEqual([{ n: 1 }]);
    expect(await db.su(`select stops::int from ${S}.tallies where puzzle_id = 7`)).toEqual([{ stops: 1 }]);
  });
});

describe('AC-17 two people, and the bound on rows per person (S3-2)', () => {
  let db: Db;
  beforeAll(async () => {
    db = await startDb();
    await db.addUser(A);
    await db.addUser(B);
  });

  it('A selects, inserts and deletes only A\'s results rows, and can update none', async () => {
    const a = await db.insert(A, { puzzle_id: 1 });
    expect(a[0].user_id).toBe(A);
    const b = await db.insert(B, { puzzle_id: 2 });
    expect((await db.as(A, `select puzzle_id from ${S}.results`)).map((r) => r.puzzle_id)).toEqual([1]);
    expect(await db.as(A, `delete from ${S}.results where id = $1 returning id`, [b[0].id])).toEqual([]);
    expect(await db.su(`select count(*)::int as n from ${S}.results where id = $1`, [b[0].id])).toEqual([{ n: 1 }]);
    expect(await failure(db.as(A, `update ${S}.results set stake = 50 where id = $1`, [a[0].id]))).toMatch(/^42501 permission denied/);
    expect(await failure(db.as(B, `update ${S}.results set stake = 50`))).toMatch(/^42501 permission denied/);
    expect(await db.as(A, `delete from ${S}.results where id = $1 returning id`, [a[0].id])).toHaveLength(1);
  });

  it("A reads only A's people row, and nobody writes people directly", async () => {
    await db.as(A, `select ${S}.touch_person()`);
    await db.as(B, `select ${S}.touch_person()`);
    expect((await db.as(A, `select user_id from ${S}.people`)).map((r) => r.user_id)).toEqual([A]);
    expect(await failure(db.as(A, `insert into ${S}.people (user_id) values ($1)`, [A]))).toMatch(/^42501/);
    expect(await failure(db.as(A, `update ${S}.people set first_seen = now()`))).toMatch(/^42501/);
    expect(await failure(db.as(A, `delete from ${S}.people`))).toMatch(/^42501/);
  });

  it.each([
    ["another person's user_id", (db: Db) => db.as(A, `insert into ${S}.results (user_id, day, puzzle_id, mode, side, stake, correct, chips_delta) values ($1, '2026-12-26', 3, 'daily', 'stops', 10, true, 10)`, [B]), /^42501 new row violates row-level security/],
    ['a day after tomorrow (UTC)', (db: Db) => db.insert(A, { day: utcDay(2), puzzle_id: 4 }), /^42501 new row violates row-level security/],
    ['a day before 2026-12-01', (db: Db) => db.insert(A, { day: '2026-11-30', puzzle_id: 4 }), /^42501 new row violates row-level security/],
    ['puzzle 0', (db: Db) => db.insert(A, { puzzle_id: 0 }), /^23514 .*results_puzzle_check/],
    ['puzzle 5001', (db: Db) => db.insert(A, { puzzle_id: 5001 }), /^23514 .*results_puzzle_check/],
    ['mode "weekly"', (db: Db) => db.insert(A, { mode: 'weekly' as never, puzzle_id: 5 }), /^23514 .*results_mode_check/],
    ['side "maybe"', (db: Db) => db.insert(A, { side: 'maybe' as never, puzzle_id: 5 }), /^23514 .*results_side_check/],
    ['stake 20', (db: Db) => db.insert(A, { stake: 20, puzzle_id: 5 }), /^23514 .*results_stake_check/],
    ['bonus "huge"', (db: Db) => db.insert(A, { bonus: 'huge', puzzle_id: 5 }), /^23514 .*results_bonus_check/],
    ['chips_delta 61', (db: Db) => db.insert(A, { chips_delta: 61, puzzle_id: 5 }), /^23514 .*results_chips_check/],
    ['chips_delta -51', (db: Db) => db.insert(A, { chips_delta: -51, puzzle_id: 5 }), /^23514 .*results_chips_check/],
    ['a missing correct', (db: Db) => db.as(A, `insert into ${S}.results (day, puzzle_id, mode, side, stake, chips_delta) values ('2026-12-26', 5, 'daily', 'stops', 10, 10)`), /^23502/],
  ])('refuses %s', async (_, make, error) => {
    expect(await failure(make(db))).toMatch(error);
  });

  it('accepts tomorrow (UTC), 2026-12-01, and each value at the ends of the checks', async () => {
    await db.insert(A, { day: utcDay(1), puzzle_id: 9 });
    await db.insert(A, { day: '2026-12-01', puzzle_id: 9 });
    await db.insert(A, { day: '2026-12-02', puzzle_id: 5000, stake: 50, chips_delta: 60, bonus: 'grows', bonus_correct: true });
    await db.insert(A, { day: '2026-12-02', puzzle_id: 1, mode: 'more', stake: 0, chips_delta: 0, side: 'forever', correct: false });
    await db.insert(A, { day: '2026-12-03', puzzle_id: 1, stake: 50, chips_delta: -50, correct: false, bonus: 'short', bonus_correct: false });
  });

  it('refuses a second row for the same (mode, day, puzzle_id) as 23505, and "on conflict do nothing" makes it nothing', async () => {
    expect(await failure(db.insert(A, { day: '2026-12-01', puzzle_id: 9 }))).toMatch(/^23505 .*results_once/);
    expect(await db.insert(A, { day: '2026-12-01', puzzle_id: 9 }, 'on conflict do nothing')).toEqual([]);
    // B may hold the same program and day: the key holds user_id.
    expect(await db.insert(B, { day: '2026-12-01', puzzle_id: 9 })).toHaveLength(1);
  });

  it('S3-2: one "more" row per person and program, whatever the day', async () => {
    expect(await failure(db.insert(A, { day: '2026-12-05', puzzle_id: 1, mode: 'more', stake: 0, chips_delta: 0 }))).toMatch(/^23505 .*results_more_once/);
    expect(await db.insert(A, { day: '2026-12-05', puzzle_id: 1, mode: 'more', stake: 0, chips_delta: 0 }, 'on conflict do nothing')).toEqual([]);
    expect(await db.insert(A, { day: '2026-12-05', puzzle_id: 2, mode: 'more', stake: 0, chips_delta: 0 })).toHaveLength(1);
    expect(await db.insert(B, { day: '2026-12-05', puzzle_id: 1, mode: 'more', stake: 0, chips_delta: 0 })).toHaveLength(1);
    // The same program as a daily bet is another row.
    expect(await db.insert(A, { day: '2026-12-05', puzzle_id: 1 })).toHaveLength(1);
  });

  describe('S3-2: five daily rows a day', () => {
    const DAY = '2026-12-10';
    beforeAll(async () => {
      for (const p of [11, 12, 13, 14, 15]) await db.insert(A, { day: DAY, puzzle_id: p });
    });

    it('a sixth daily row for the day is refused with P0001 daily_limit, and changes nothing', async () => {
      expect(await failure(db.insert(A, { day: DAY, puzzle_id: 16 }))).toBe('P0001 daily_limit');
      expect(await failure(db.insert(A, { day: DAY, puzzle_id: 16 }, 'on conflict do nothing'))).toBe('P0001 daily_limit');
      expect(await db.su(`select count(*)::int as n from ${S}.results where user_id = $1 and day = $2`, [A, DAY])).toEqual([{ n: 5 }]);
    });

    it('a repeat of a saved row at the bound is the duplicate (23505), and nothing with "on conflict do nothing"', async () => {
      expect(await failure(db.insert(A, { day: DAY, puzzle_id: 13 }))).toMatch(/^23505 .*results_once/);
      expect(await db.insert(A, { day: DAY, puzzle_id: 13 }, 'on conflict do nothing')).toEqual([]);
    });

    it('another day, a "more" row the same day, and another person are not counted', async () => {
      expect(await db.insert(A, { day: '2026-12-11', puzzle_id: 16 })).toHaveLength(1);
      expect(await db.insert(A, { day: DAY, puzzle_id: 16, mode: 'more', stake: 0, chips_delta: 0 })).toHaveLength(1);
      for (const p of [11, 12, 13, 14, 15]) await db.insert(B, { day: DAY, puzzle_id: p });
      expect(await failure(db.insert(B, { day: DAY, puzzle_id: 17 }))).toBe('P0001 daily_limit');
    });

    it('after a delete, the day has room again', async () => {
      await db.as(A, `delete from ${S}.results where day = $1 and puzzle_id = 15 and mode = 'daily'`, [DAY]);
      expect(await db.insert(A, { day: DAY, puzzle_id: 16 })).toHaveLength(1);
      expect(await failure(db.insert(A, { day: DAY, puzzle_id: 17 }))).toBe('P0001 daily_limit');
    });

    it('a batch past the bound is refused whole (rows earlier in the statement count)', async () => {
      const values = [21, 22, 23, 24, 25, 26].map((p) => `('2026-12-12', ${p}, 'daily', 'stops', 10, true, 10)`).join(', ');
      expect(await failure(db.as(A, `insert into ${S}.results (day, puzzle_id, mode, side, stake, correct, chips_delta) values ${values}`))).toBe('P0001 daily_limit');
      expect(await db.su(`select count(*)::int as n from ${S}.results where day = '2026-12-12'`)).toEqual([{ n: 0 }]);
    });

    it("a row sent with another person's id counts nothing about them: row level security refuses it, not the limit", async () => {
      // B is at the bound for DAY; A sends a row with B's id.
      expect(
        await failure(db.as(A, `insert into ${S}.results (user_id, day, puzzle_id, mode, side, stake, correct, chips_delta) values ($1, $2, 18, 'daily', 'stops', 10, true, 10)`, [B, DAY])),
      ).toMatch(/^42501 new row violates row-level security/);
    });
  });
});

describe('AC-18 record_bet and puzzle_tally', () => {
  let db: Db;
  beforeAll(async () => {
    db = await startDb();
    await db.addUser(A);
  });

  it('each returns exactly one row (stops bigint, forever bigint)', async () => {
    const sig = await db.su<{ name: string; args: string; result: string; retset: boolean }>(
      `select proname as name, pg_get_function_arguments(oid) as args, pg_get_function_result(oid) as result, proretset as retset
       from pg_proc where pronamespace = '${S}'::regnamespace and proname in ('record_bet', 'puzzle_tally') order by proname`,
    );
    expect(sig).toEqual([
      { name: 'puzzle_tally', args: 'puzzle integer', result: 'TABLE(stops bigint, forever bigint)', retset: true },
      { name: 'record_bet', args: 'puzzle integer, side text', result: 'TABLE(stops bigint, forever bigint)', retset: true },
    ]);
    const res = await db.db.query(`select * from ${S}.puzzle_tally(1)`);
    expect(res.fields.map((f) => [f.name, f.dataTypeID])).toEqual([
      ['stops', 20],
      ['forever', 20],
    ]);
    expect(res.rows).toHaveLength(1);
  });

  it('puzzle_tally gives 0 and 0 for a puzzle never bet; record_bet adds exactly one to that side, for anon and signed in', async () => {
    expect(await db.as(null, `select * from ${S}.puzzle_tally(42)`)).toEqual([{ stops: 0n, forever: 0n }].map(num));
    expect(await db.as(null, `select * from ${S}.record_bet(42, 'stops')`)).toEqual([{ stops: 1, forever: 0 }]);
    expect(await db.as(A, `select * from ${S}.record_bet(42, 'forever')`)).toEqual([{ stops: 1, forever: 1 }]);
    expect(await db.as(A, `select * from ${S}.record_bet(42, 'forever')`)).toEqual([{ stops: 1, forever: 2 }]);
    expect(await db.as(A, `select * from ${S}.puzzle_tally(42)`)).toEqual([{ stops: 1, forever: 2 }]);
    expect(await db.as(null, `select * from ${S}.puzzle_tally(42)`)).toEqual([{ stops: 1, forever: 2 }]);
    expect(await db.as(null, `select * from ${S}.record_bet(1, 'stops')`)).toEqual([{ stops: 1, forever: 0 }]);
    expect(await db.as(null, `select * from ${S}.record_bet(5000, 'stops')`)).toEqual([{ stops: 1, forever: 0 }]);
  });

  it.each([
    ['record_bet(0, stops)', `record_bet(0, 'stops')`],
    ['record_bet(5001, stops)', `record_bet(5001, 'stops')`],
    ['record_bet(null, stops)', `record_bet(null, 'stops')`],
    ['record_bet(3, maybe)', `record_bet(3, 'maybe')`],
    ['record_bet(3, null)', `record_bet(3, null)`],
    ['record_bet(3, Stops)', `record_bet(3, 'Stops')`],
    ['puzzle_tally(0)', `puzzle_tally(0)`],
    ['puzzle_tally(5001)', `puzzle_tally(5001)`],
    ['puzzle_tally(null)', `puzzle_tally(null)`],
  ])('%s raises 22023 and changes nothing', async (_, call) => {
    const before = await db.su(`select * from ${S}.tallies order by puzzle_id`);
    for (const who of [null, A]) expect(await failure(db.as(who, `select * from ${S}.${call}`))).toMatch(/^22023 bad_(puzzle|side)$/);
    expect(await db.su(`select * from ${S}.tallies order by puzzle_id`)).toEqual(before);
  });
});

/** PGlite returns bigint columns as numbers when they fit; the expected rows are written the same way. */
function num(r: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v]));
}

describe('AC-19 touch_person and the admin functions', () => {
  let db: Db;
  beforeAll(async () => {
    db = await startDb();
    await db.addUser(A, 'a@example.com', 'Ada');
    await db.addUser(B, 'b@example.com');
    await db.makeAdmin(ADMIN);
  });

  it('a signed-in non-admin gets 42501 not_admin from each admin function; anon cannot call them at all', async () => {
    for (const fn of ['admin_users', 'admin_stats', 'admin_tallies']) {
      expect(await failure(db.as(A, `select ${S}.${fn}()`)), fn).toBe('42501 not_admin');
      expect(await failure(db.as(null, `select ${S}.${fn}()`)), fn).toMatch(/^42501 permission denied for function/);
    }
    expect(await failure(db.as(null, `select ${S}.touch_person()`))).toMatch(/^42501 permission denied for function/);
  });

  it('empty tables give [] and zeros', async () => {
    expect(await db.as(ADMIN, `select ${S}.admin_users() as r`)).toEqual([{ r: [] }]);
    expect(await db.as(ADMIN, `select ${S}.admin_stats() as r`)).toEqual([{ r: { people: 0, new_7_days: 0, saved_bets: 0, crowd_bets: 0 } }]);
    expect(await db.as(ADMIN, `select ${S}.admin_tallies() as r`)).toEqual([{ r: [] }]);
  });

  it("touch_person makes the caller's row on first call and moves only last_seen after", async () => {
    await db.as(A, `select ${S}.touch_person()`);
    const [first] = await db.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.people where user_id = $1`, [A]);
    expect(first.first_seen.getTime()).toBe(first.last_seen.getTime());
    await db.su(`update ${S}.people set first_seen = first_seen - interval '3 days', last_seen = last_seen - interval '2 days' where user_id = $1`, [A]);
    await db.as(A, `select ${S}.touch_person()`);
    const [after] = await db.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.people where user_id = $1`, [A]);
    expect(after.first_seen.getTime()).toBe(first.first_seen.getTime() - 3 * 86_400_000);
    expect(after.last_seen.getTime()).toBeGreaterThan(first.last_seen.getTime() - 86_400_000);
    expect(await db.su(`select count(*)::int as n from ${S}.people`)).toEqual([{ n: 1 }]);
    const sig = await db.su(`select pg_get_function_result(oid) as r from pg_proc where proname = 'touch_person'`);
    expect(sig).toEqual([{ r: 'void' }]);
  });

  it('admin_users: keys and types, newest first, days_played and bets counted as section 5 says; a person with no rows has 0 and 0', async () => {
    await db.as(B, `select ${S}.touch_person()`);
    // B is newer than A (A's first_seen was moved 3 days back above).
    for (const [day, p] of [['2026-12-20', 1], ['2026-12-20', 2], ['2026-12-21', 3]] as const) await db.insert(A, { day, puzzle_id: p });
    await db.insert(A, { day: '2026-12-22', puzzle_id: 7, mode: 'more', stake: 0, chips_delta: 0 });
    await db.insert(A, { day: '2026-12-23', puzzle_id: 8, mode: 'more', stake: 0, chips_delta: 0 });
    const [{ r }] = await db.as<{ r: Record<string, unknown>[] }>(ADMIN, `select ${S}.admin_users() as r`);
    expect(r.map((x) => Object.keys(x).sort())).toEqual([
      ['bets', 'days_played', 'display_name', 'email', 'first_seen', 'last_seen', 'user_id'],
      ['bets', 'days_played', 'display_name', 'email', 'first_seen', 'last_seen', 'user_id'],
    ]);
    expect(r.map((x) => ({ ...x, first_seen: typeof x.first_seen, last_seen: typeof x.last_seen }))).toEqual([
      { user_id: B, email: 'b@example.com', display_name: null, first_seen: 'string', last_seen: 'string', days_played: 0, bets: 0 },
      { user_id: A, email: 'a@example.com', display_name: 'Ada', first_seen: 'string', last_seen: 'string', days_played: 2, bets: 5 },
    ]);
    expect(new Date(r[1].first_seen as string).toString()).not.toBe('Invalid Date');
  });

  it('admin_stats: people, new in 7 days (one just inside, one just outside), saved bets, crowd bets', async () => {
    const C = uid(4);
    await db.addUser(C);
    await db.as(C, `select ${S}.touch_person()`);
    await db.su(`update ${S}.people set first_seen = now() - interval '7 days' + interval '1 minute' where user_id = $1`, [B]);
    await db.su(`update ${S}.people set first_seen = now() - interval '7 days' - interval '1 minute' where user_id = $1`, [C]);
    await db.as(null, `select ${S}.record_bet(3, 'stops')`);
    await db.as(null, `select ${S}.record_bet(3, 'forever')`);
    await db.as(null, `select ${S}.record_bet(1, 'forever')`);
    // A was moved 3 days back: inside. B just inside, C just outside.
    expect(await db.as(ADMIN, `select ${S}.admin_stats() as r`)).toEqual([{ r: { people: 3, new_7_days: 2, saved_bets: 5, crowd_bets: 3 } }]);
  });

  it('admin_tallies: every row by puzzle_id, as integers', async () => {
    expect(await db.as(ADMIN, `select ${S}.admin_tallies() as r`)).toEqual([
      {
        r: [
          { puzzle_id: 1, stops: 0, forever: 1 },
          { puzzle_id: 3, stops: 1, forever: 1 },
        ],
      },
    ]);
  });

  it('admin_users with 2,001 people gives the 2,000 newest, by first_seen and then user_id', async () => {
    const fresh = await startDb();
    await fresh.makeAdmin(ADMIN);
    await fresh.su(`insert into auth.users (id, email) select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid, 'p' || g || '@example.com' from generate_series(1, 2001) g`);
    // Person g first seen g minutes after a fixed time; persons 1999 and 2000 share a time (tie broken by user_id).
    await fresh.su(`insert into ${S}.people (user_id, first_seen, last_seen)
      select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid, timestamptz '2026-12-26 00:00Z' + (least(g, 1999) || ' minutes')::interval, now() from generate_series(1, 2001) g`);
    const [{ r }] = await fresh.as<{ r: { email: string }[] }>(ADMIN, `select ${S}.admin_users() as r`);
    expect(r).toHaveLength(2000);
    expect(r.slice(0, 3).map((x) => x.email)).toEqual(['p1999@example.com', 'p2000@example.com', 'p2001@example.com']);
    expect(r[1999].email).toBe('p2@example.com');
    expect(r.some((x) => x.email === 'p1@example.com')).toBe(false);
  });
});

describe('AC-20 deletion, search_path and the schema only', () => {
  it("deleting a person's auth.users row takes their people and results rows and leaves tallies", async () => {
    const db = await startDb();
    await db.addUser(A);
    await db.addUser(B);
    await db.as(A, `select ${S}.touch_person()`);
    await db.as(B, `select ${S}.touch_person()`);
    await db.insert(A, { puzzle_id: 1 });
    await db.insert(A, { puzzle_id: 2, mode: 'more', stake: 0, chips_delta: 0 });
    await db.insert(B, { puzzle_id: 1 });
    await db.as(A, `select * from ${S}.record_bet(1, 'stops')`);
    await db.su('delete from auth.users where id = $1', [A]);
    expect(await db.su(`select count(*)::int as n from ${S}.people where user_id = $1`, [A])).toEqual([{ n: 0 }]);
    expect(await db.su(`select count(*)::int as n from ${S}.results where user_id = $1`, [A])).toEqual([{ n: 0 }]);
    expect(await db.su(`select count(*)::int as n from ${S}.results`)).toEqual([{ n: 1 }]);
    expect(await db.su(`select stops::int from ${S}.tallies`)).toEqual([{ stops: 1 }]);
  });

  it('every security definer function has an empty search_path, and so does the trigger function', async () => {
    const db = await startDb();
    const fns = await db.su<{ name: string; definer: boolean; config: string[] | null }>(
      `select proname as name, prosecdef as definer, proconfig as config from pg_proc where pronamespace = '${S}'::regnamespace order by proname`,
    );
    expect(fns.filter((f) => f.definer).map((f) => f.name)).toEqual(['admin_stats', 'admin_tallies', 'admin_users', 'puzzle_tally', 'record_bet', 'touch_person']);
    for (const f of fns) expect(f.config, f.name).toEqual(['search_path=""']);
  });

  it('the migration creates, alters, grants and revokes only in app_will_it_stop', () => {
    const sql = MIGRATION.replace(/--[^\n]*/g, '').replace(/\$\$[\s\S]*?\$\$/g, '$$body$$');
    const statements = sql
      .split(';')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const ddl = statements.filter((s) => /^(create|alter|grant|revoke|drop|comment)\b/i.test(s));
    expect(ddl.length).toBeGreaterThan(25);
    for (const s of ddl) expect(s, s).toMatch(/\bapp_will_it_stop\b/);
    // Nothing names another schema as the object of a statement.
    for (const s of ddl) expect(s, s).not.toMatch(/\b(?:on|table|function|schema|into|index)\s+(?:public|auth|platform|extensions)\./i);
    expect(sql).not.toMatch(/create extension/i);
    // The bodies write only this schema's tables.
    for (const body of MIGRATION.match(/\$\$[\s\S]*?\$\$/g) ?? []) expect(body).not.toMatch(/\b(?:insert into|update|delete from)\s+(?!app_will_it_stop\.)\w+\./i);
  });
});

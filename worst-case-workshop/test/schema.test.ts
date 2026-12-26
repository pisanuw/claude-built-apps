/**
 * Migration 0001 in a real Postgres (PGlite) with Supabase's stand-ins (test/db.ts): AC-12 (the schema, its grants
 * and its functions), AC-13 (who may do what, and what admin_users() answers), AC-14 (the constraints and the
 * 50-row limit) and AC-15 (touch_visit). Milestone 5's pages read what these tests pin, so no later release needs a
 * migration.
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { failure, MIGRATION, pgArray, S, STAND_IN, startDb, uid, type Db } from './db';

let d: Db;
let next = 0x100;
const person = async (email?: string, name?: string) => {
  const id = uid(next++);
  await d.addUser(id, email ?? `p${next}@example.com`, name);
  return id;
};
/** The k-th different arrangement: sorted with places 0 and (k mod 19) + 1 swapped, rotated by floor(k / 19). */
const nth = (k: number) => {
  const a = sortedCards();
  const j = (k % 19) + 1;
  [a[0], a[j]] = [a[j], a[0]];
  const r = Math.floor(k / 19);
  return [...a.slice(r), ...a.slice(0, r)];
};
const rows = (who: string | null, table: string) => d.as<{ user_id: string }>(who, `select user_id from ${S}.${table}`);

beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('AC-12 the schema, its grants and its functions', () => {
  it('applies a second time without an error', async () => {
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
  });

  it('creates only the tables and functions of section 5, all in app_worst_case_workshop', async () => {
    // A clean database with the stand-ins alone, then the migration: what is new outside the schema is nothing.
    const clean = new PGlite();
    await clean.exec(STAND_IN);
    const objects = async () =>
      (
        await clean.query<{ o: string }>(
          `select n.nspname || '.' || c.relname || ':' || c.relkind::text as o from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
           union all select n.nspname || '.' || p.proname || '()' from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname not in ('pg_catalog', 'information_schema')
           union all select 'schema ' || nspname from pg_namespace where nspname not like 'pg_%' and nspname <> 'information_schema'
           union all select 'extension ' || extname from pg_extension
           order by 1`,
        )
      ).rows.map((r) => r.o);
    const before = await objects();
    await clean.exec(MIGRATION);
    const added = (await objects()).filter((o) => !before.includes(o));
    expect(added.filter((o) => !o.startsWith(`${S}.`) && o !== `schema ${S}`)).toEqual([]);
    expect(added.filter((o) => o.endsWith(':r') || o.endsWith('()')).sort()).toEqual([
      `${S}.admin_users()`,
      `${S}.arrangements:r`,
      `${S}.arrangements_limit()`,
      `${S}.is_admin()`,
      `${S}.touch_visit()`,
      `${S}.visits:r`,
    ]);
    await clean.close();
  });

  it('has the columns of section 5', async () => {
    const cols = await d.su<{ t: string; c: string; type: string; nullable: string; def: string | null }>(
      `select table_name as t, column_name as c, udt_name as type, is_nullable as nullable, column_default as def
       from information_schema.columns where table_schema = $1 order by table_name, ordinal_position`,
      [S],
    );
    expect(cols.map((r) => `${r.t}.${r.c} ${r.type} ${r.nullable === 'NO' ? 'not null' : 'null'} ${r.def ?? ''}`.trim())).toEqual([
      'arrangements.id uuid not null gen_random_uuid()',
      'arrangements.user_id uuid not null auth.uid()',
      'arrangements.cards _int2 not null',
      'arrangements.created_at timestamptz not null now()',
      'visits.user_id uuid not null',
      'visits.first_seen timestamptz not null now()',
      'visits.last_seen timestamptz not null now()',
    ]);
    const keys = await d.su<{ t: string; def: string }>(
      `select conrelid::regclass::text as t, pg_get_constraintdef(oid) as def from pg_constraint
       where connamespace = $1::regnamespace and contype in ('p', 'u', 'f') order by 1, 2`,
      [S],
    );
    expect(keys.map((k) => `${k.t.replace(`${S}.`, '')}: ${k.def}`)).toEqual([
      'arrangements: FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE',
      'arrangements: PRIMARY KEY (id)',
      'arrangements: UNIQUE (user_id, cards)',
      'visits: FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE',
      'visits: PRIMARY KEY (user_id)',
    ]);
  });

  it('has row level security on both tables', async () => {
    const t = await d.su<{ relname: string; on: boolean }>(
      `select c.relname, c.relrowsecurity as on from pg_class c where c.relnamespace = $1::regnamespace and c.relkind = 'r' order by 1`,
      [S],
    );
    expect(t).toEqual([
      { relname: 'arrangements', on: true },
      { relname: 'visits', on: true },
    ]);
  });

  it('gives anon no privilege on the schema, a table, a column or a function', async () => {
    const r = await d.su<{ usage: boolean; create: boolean; tables: number; cols: number; fns: number }>(
      `select has_schema_privilege('anon', $1, 'usage') as usage, has_schema_privilege('anon', $1, 'create') as create,
        (select count(*)::int from pg_class c, unnest(array['select','insert','update','delete','truncate','references','trigger']) p
           where c.relnamespace = $1::regnamespace and has_table_privilege('anon', c.oid, p)) as tables,
        (select count(*)::int from information_schema.column_privileges where table_schema = $1 and grantee in ('anon', 'PUBLIC')) as cols,
        (select count(*)::int from pg_proc p where p.pronamespace = $1::regnamespace and has_function_privilege('anon', p.oid, 'execute')) as fns`,
      [S],
    );
    expect(r[0]).toEqual({ usage: false, create: false, tables: 0, cols: 0, fns: 0 });
    expect((await d.su<{ u: boolean }>(`select has_schema_privilege('authenticated', $1, 'usage') as u`, [S]))[0].u).toBe(true);
  });

  it('lists each function with the roles that may execute it, as section 5 does; each has an empty search_path', async () => {
    const fns = await d.su<{ fn: string; anon: boolean; auth: boolean; pub: boolean; definer: boolean; config: string[] | null }>(
      `select p.proname as fn, has_function_privilege('anon', p.oid, 'execute') as anon,
          has_function_privilege('authenticated', p.oid, 'execute') as auth,
          exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) as pub,
          p.prosecdef as definer, p.proconfig as config
       from pg_proc p where p.pronamespace = $1::regnamespace order by p.proname`,
      [S],
    );
    const roles = Object.fromEntries(fns.map((f) => [f.fn, [f.pub && 'public', f.anon && 'anon', f.auth && 'authenticated'].filter(Boolean).join(', ') || 'none']));
    expect(roles).toEqual({ admin_users: 'authenticated', arrangements_limit: 'none', is_admin: 'authenticated', touch_visit: 'authenticated' });
    for (const f of fns) {
      expect(f.definer, f.fn).toBe(f.fn !== 'arrangements_limit');
      expect(f.config, f.fn).toEqual(['search_path=""']);
    }
  });

  it('table privileges are exactly those of section 5', async () => {
    const privs = await d.su<{ t: string; p: string }>(
      `select table_name as t, string_agg(privilege_type, ', ' order by privilege_type) as p from information_schema.role_table_grants
       where table_schema = $1 and grantee = 'authenticated' group by table_name order by table_name`,
      [S],
    );
    expect(privs).toEqual([
      { t: 'arrangements', p: 'DELETE, INSERT, SELECT' },
      { t: 'visits', p: 'DELETE, SELECT' },
    ]);
  });
});

describe('AC-13 who may do what', () => {
  let A: string;
  let B: string;
  let admin: string;
  let a1: string;

  beforeAll(async () => {
    A = await person('a@example.com');
    B = await person('b@example.com');
    admin = uid(0xad);
    await d.makeAdmin(admin, 'admin@example.com');
    a1 = await d.save(A, sortedCards());
    await d.save(B, reversedCards());
    await d.rpc(A, 'touch_visit');
    await d.rpc(B, 'touch_visit');
  });

  it("A reads, inserts and deletes only A's arrangements; B sees and deletes nothing of A's", async () => {
    expect((await rows(A, 'arrangements')).map((r) => r.user_id)).toEqual([A]);
    expect((await rows(B, 'arrangements')).map((r) => r.user_id)).toEqual([B]);
    expect(await d.as(B, `delete from ${S}.arrangements where id = $1 returning id`, [a1])).toEqual([]);
    expect(await d.as(B, `select id from ${S}.arrangements where id = $1`, [a1])).toEqual([]);
    expect(await d.su(`select id from ${S}.arrangements where id = $1`, [a1])).toEqual([{ id: a1 }]);
    const a2 = await d.save(A, organPipe(20));
    expect(await d.as(A, `delete from ${S}.arrangements where id = $1 returning id`, [a2])).toEqual([{ id: a2 }]);
  });

  it("B's delete with no filter removes nothing of A's, in either table; A's removes A's own only (R1.1-3)", async () => {
    // A filter or `returning` brings in the select policy too; a bare delete tests the delete policy alone.
    const X = await person();
    const Y = await person();
    await d.save(X, organPipe(20));
    await d.save(Y, organPipe(20));
    await d.rpc(X, 'touch_visit');
    await d.rpc(Y, 'touch_visit');
    const owned = async (who: string) => ({
      arrangements: (await d.su<{ n: number }>(`select count(*)::int as n from ${S}.arrangements where user_id = $1`, [who]))[0].n,
      visits: (await d.su<{ n: number }>(`select count(*)::int as n from ${S}.visits where user_id = $1`, [who]))[0].n,
    });
    const before = await owned(X);
    expect(before.arrangements).toBeGreaterThan(0);
    await d.as(Y, `delete from ${S}.arrangements`);
    await d.as(Y, `delete from ${S}.visits`);
    expect(await owned(X)).toEqual(before);
    expect(await owned(Y)).toEqual({ arrangements: 0, visits: 0 });
    await d.as(X, `delete from ${S}.arrangements`);
    expect((await owned(X)).arrangements).toBe(0);
    expect((await owned(A)).arrangements).toBeGreaterThan(0);
  });

  it('the policies are exactly those of section 5 (pg_policies)', async () => {
    const policies = await d.su<{ t: string; name: string; cmd: string; roles: string[]; qual: string | null; check: string | null }>(
      `select tablename as t, policyname as name, cmd, roles, qual, with_check as check from pg_policies where schemaname = $1 order by tablename, policyname`,
      [S],
    );
    const own = '(user_id = auth.uid())';
    expect(policies.map((p) => `${p.t} ${p.name} ${p.cmd} ${p.roles} using ${p.qual} check ${p.check}`)).toEqual([
      `arrangements arrangements_delete_own DELETE authenticated using ${own} check null`,
      `arrangements arrangements_insert_own INSERT authenticated using null check ${own}`,
      `arrangements arrangements_select_own SELECT authenticated using ${own} check null`,
      `visits visits_delete_own DELETE authenticated using ${own} check null`,
      `visits visits_select_own SELECT authenticated using ${own} check null`,
    ]);
  });

  it("an insert with another person's user_id is refused", async () => {
    expect(await failure(d.as(A, `insert into ${S}.arrangements (user_id, cards) values ($1, $2::smallint[])`, [B, pgArray(organPipe(20))]))).toMatch(
      /^42501 new row violates row-level security policy/,
    );
  });

  it('nobody updates an arrangement, not even its owner', async () => {
    expect(await failure(d.as(A, `update ${S}.arrangements set cards = $1::smallint[] where id = $2`, [pgArray(organPipe(20)), a1]))).toMatch(
      /^42501 permission denied for table arrangements/,
    );
    expect(await failure(d.as(A, `update ${S}.arrangements set created_at = now() where id = $1`, [a1]))).toMatch(/^42501/);
  });

  it("A reads and deletes only A's visits row; nobody writes visits except through touch_visit()", async () => {
    expect((await rows(A, 'visits')).map((r) => r.user_id)).toEqual([A]);
    expect((await rows(B, 'visits')).map((r) => r.user_id)).toEqual([B]);
    expect(await d.as(B, `delete from ${S}.visits where user_id = $1 returning user_id`, [A])).toEqual([]);
    expect(await d.su(`select user_id from ${S}.visits where user_id = $1`, [A])).toEqual([{ user_id: A }]);
    expect(await failure(d.as(A, `insert into ${S}.visits (user_id) values ($1)`, [A]))).toMatch(/^42501 permission denied for table visits/);
    expect(await failure(d.as(A, `update ${S}.visits set first_seen = now() where user_id = $1`, [A]))).toMatch(/^42501 permission denied for table visits/);
    const C = await person();
    await d.rpc(C, 'touch_visit');
    expect(await d.as(C, `delete from ${S}.visits where user_id = $1 returning user_id`, [C])).toEqual([{ user_id: C }]);
    expect(await d.su(`select user_id from ${S}.visits where user_id = $1`, [C])).toEqual([]);
  });

  it('anon gets nothing: no table, no function', async () => {
    for (const t of ['arrangements', 'visits']) expect(await failure(d.as(null, `select * from ${S}.${t}`))).toMatch(/^42501 permission denied for schema/);
    for (const fn of ['touch_visit', 'is_admin', 'admin_users', 'arrangements_limit']) expect(await failure(d.rpc(null, fn)), fn).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(null, `insert into ${S}.arrangements (cards) values ($1::smallint[])`, [pgArray(sortedCards())]))).toMatch(/^42501/);
  });

  it('the trigger function cannot be called by a signed-in person', async () => {
    expect(await failure(d.rpc(A, 'arrangements_limit'))).toMatch(/^42501 permission denied for function arrangements_limit/);
  });

  it('is_admin() is true for the admin and false for A', async () => {
    expect(await d.rpc(admin, 'is_admin')).toBe(true);
    expect(await d.rpc(A, 'is_admin')).toBe(false);
  });

  it('admin_users() refuses A with P0001 not_admin', async () => {
    expect(await failure(d.rpc(A, 'admin_users'))).toBe('P0001 not_admin');
    expect(await failure(d.rpc(B, 'admin_users'))).toBe('P0001 not_admin');
  });
});

describe("AC-13 what admin_users() answers (section 5's value)", () => {
  type Entry = { email: string; display_name: string | null; first_seen: string | null; last_seen: string | null; cards: number[][] };
  let fresh: Db;

  beforeAll(async () => {
    fresh = await startDb();
  }, 60_000);

  it('lists visit-only people with no cards, arrangement-only people last with null dates, cards newest first', async () => {
    const admin = uid(1);
    const visitOnly = uid(2);
    const savedOnly = uid(3);
    const both = uid(4);
    const savedOnly2 = uid(5);
    await fresh.makeAdmin(admin, 'admin@example.com');
    await fresh.addUser(visitOnly, 'visit@example.com', 'Vera Visit');
    await fresh.addUser(savedOnly, 'saved@example.com');
    await fresh.addUser(both, 'both@example.com', 'Bo');
    await fresh.addUser(savedOnly2, 'another@example.com');
    for (const id of [admin, visitOnly, both]) await fresh.rpc(id, 'touch_visit');
    const t = (h: number) => `2026-12-26T${String(h).padStart(2, '0')}:00:00+00:00`;
    const setVisit = (id: string, first: number, last: number) =>
      fresh.su(`update ${S}.visits set first_seen = $2, last_seen = $3 where user_id = $1`, [id, t(first), t(last)]);
    await setVisit(admin, 9, 12);
    await setVisit(visitOnly, 11, 11);
    await setVisit(both, 10, 13);
    // Cards with set times: oldest, newest, and two with the same time (ordered by id).
    const s1 = await fresh.save(savedOnly, sortedCards());
    const s2 = await fresh.save(savedOnly, reversedCards());
    const s3 = await fresh.save(savedOnly, organPipe(20));
    const s4 = await fresh.save(savedOnly, nth(5));
    await fresh.su(`update ${S}.arrangements set created_at = $2 where id = $1`, [s1, t(1)]);
    await fresh.su(`update ${S}.arrangements set created_at = $2 where id = $1`, [s2, t(3)]);
    await fresh.su(`update ${S}.arrangements set created_at = $2 where id = any($1::uuid[])`, [[s3, s4], t(2)]);
    await fresh.save(both, nth(7));
    await fresh.save(savedOnly2, nth(8));

    const answer = await fresh.rpc<{ users: Entry[] }>(admin, 'admin_users');
    expect(Object.keys(answer)).toEqual(['users']);
    for (const u of answer.users) expect(Object.keys(u).sort()).toEqual(['cards', 'display_name', 'email', 'first_seen', 'last_seen']);
    expect(answer.users.map((u) => u.email)).toEqual(['visit@example.com', 'both@example.com', 'admin@example.com', 'another@example.com', 'saved@example.com']);
    const by = Object.fromEntries(answer.users.map((u) => [u.email, u]));
    expect(by['visit@example.com']).toEqual({ email: 'visit@example.com', display_name: 'Vera Visit', first_seen: t(11), last_seen: t(11), cards: [] });
    expect(by['both@example.com']).toEqual({ email: 'both@example.com', display_name: 'Bo', first_seen: t(10), last_seen: t(13), cards: [nth(7)] });
    expect(by['admin@example.com']).toEqual({ email: 'admin@example.com', display_name: null, first_seen: t(9), last_seen: t(12), cards: [] });
    const tied = [s3, s4].sort();
    const cardsOf: Record<string, number[]> = { [s3]: organPipe(20), [s4]: nth(5) };
    expect(by['saved@example.com']).toEqual({
      email: 'saved@example.com',
      display_name: null,
      first_seen: null,
      last_seen: null,
      cards: [reversedCards(), cardsOf[tied[0]], cardsOf[tied[1]], sortedCards()],
    });
    expect(by['another@example.com'].first_seen).toBeNull();
  });

  it('answers an empty list as {"users": []}', async () => {
    const empty = await startDb();
    await empty.makeAdmin(uid(9));
    expect(await empty.rpc(uid(9), 'admin_users')).toEqual({ users: [] });
    await empty.db.close();
  });

  it('2,001 people give 2,000 entries: the one left out is the oldest first visit', async () => {
    const big = await startDb();
    await big.makeAdmin(uid(1), 'admin@example.com');
    await big.db.exec(
      `insert into auth.users (id, email) select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, 'u' || i || '@example.com' from generate_series(1, 2000) i;
       insert into ${S}.visits (user_id, first_seen, last_seen)
         select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, timestamptz '2026-12-01' + i * interval '1 minute', timestamptz '2026-12-25'
         from generate_series(1, 2000) i;`,
    );
    await big.rpc(uid(1), 'touch_visit');
    await big.su(`update ${S}.visits set first_seen = '2026-11-01', last_seen = '2026-12-26' where user_id = $1`, [uid(1)]);
    const answer = await big.rpc<{ users: Entry[] }>(uid(1), 'admin_users');
    expect(answer.users).toHaveLength(2000);
    expect(answer.users[0].email).toBe('u2000@example.com');
    expect(answer.users[1999].email).toBe('u1@example.com');
    expect(answer.users.some((u) => u.email === 'admin@example.com')).toBe(false);
    await big.db.close();
  }, 60_000);

  it('at the cap, a person without a visit is the one left out: they come last, after the oldest visit (R1.1-4)', async () => {
    const big = await startDb();
    await big.makeAdmin(uid(1), 'admin@example.com');
    await big.db.exec(
      `insert into auth.users (id, email) select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, 'u' || i || '@example.com' from generate_series(1, 1999) i;
       insert into ${S}.visits (user_id, first_seen, last_seen)
         select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, timestamptz '2026-12-01' + i * interval '1 minute', timestamptz '2026-12-25'
         from generate_series(1, 1999) i;`,
    );
    await big.rpc(uid(1), 'touch_visit');
    await big.su(`update ${S}.visits set first_seen = '2026-11-01', last_seen = '2026-12-26' where user_id = $1`, [uid(1)]);
    // An arrangement-only person, whose email sorts first: only the order "without a visit last" cuts them.
    await big.addUser(uid(2), 'aaa-saved-only@example.com');
    await big.save(uid(2), sortedCards());
    const answer = await big.rpc<{ users: Entry[] }>(uid(1), 'admin_users');
    expect(answer.users).toHaveLength(2000);
    expect(answer.users[0].email).toBe('u1999@example.com');
    expect(answer.users[1999].email).toBe('admin@example.com');
    expect(answer.users.some((u) => u.email === 'aaa-saved-only@example.com')).toBe(false);
    expect(answer.users.every((u) => u.first_seen !== null)).toBe(true);
    await big.db.close();
  }, 60_000);
});

describe('AC-14 the constraints of 0001', () => {
  let P: string;
  beforeAll(async () => {
    P = await person();
  });

  it('stores a valid arrangement', async () => {
    const id = await d.save(P, organPipe(20));
    expect((await d.as<{ cards: number[] }>(P, `select cards from ${S}.arrangements where id = $1`, [id]))[0].cards).toEqual(organPipe(20));
  });

  const refused: [string, string][] = [
    ['19 numbers', pgArray(sortedCards(19))],
    ['21 numbers', pgArray(sortedCards(21))],
    ['a repeat', pgArray([...sortedCards(19), 19])],
    ['a 0', pgArray([...sortedCards(19), 0])],
    ['a 21', pgArray([21, ...sortedCards(20).slice(1)])],
    ['a null', pgArray([null, ...sortedCards(20).slice(1)])],
    ['two dimensions', `{${pgArray(sortedCards(10))},${pgArray(sortedCards(20).slice(10))}}`],
    ['a lower bound other than 1', `[0:19]=${pgArray(sortedCards())}`],
  ];
  it.each(refused)('refuses %s', async (_, value) => {
    expect(await failure(d.as(P, `insert into ${S}.arrangements (cards) values ($1::smallint[])`, [value]))).toMatch(
      /^23514 new row for relation "arrangements" violates check constraint "arrangements_cards_check"/,
    );
  });

  it('refuses a null arrangement', async () => {
    expect(await failure(d.as(P, `insert into ${S}.arrangements (cards) values (null)`))).toMatch(/^23502/);
  });

  it('refuses the same arrangement twice for one user with 23505, also at 50; the 51st different one with P0001 arrangement_limit', async () => {
    const U = await person();
    const V = await person();
    await d.save(U, nth(0));
    expect(await failure(d.save(U, nth(0)))).toMatch(/^23505 duplicate key value violates unique constraint "arrangements_user_cards_key"/);
    // Another person may save the same cards.
    await d.save(V, nth(0));
    for (let k = 1; k < 50; k++) await d.save(U, nth(k));
    expect((await d.su<{ n: number }>(`select count(*)::int as n from ${S}.arrangements where user_id = $1`, [U]))[0].n).toBe(50);
    expect(new Set(Array.from({ length: 51 }, (_, k) => nth(k).join())).size).toBe(51);
    expect(await failure(d.save(U, nth(0)))).toMatch(/^23505 /);
    expect(await failure(d.save(U, nth(49)))).toMatch(/^23505 /);
    expect(await failure(d.save(U, nth(50)))).toBe('P0001 arrangement_limit');
    // After a delete there is room for one more.
    await d.as(U, `delete from ${S}.arrangements where cards = $1::smallint[]`, [pgArray(nth(3))]);
    await d.save(U, nth(50));
    expect(await failure(d.save(U, nth(3)))).toBe('P0001 arrangement_limit');
  });

  it('the trigger takes pg_advisory_xact_lock on the user id before it looks for a repeat and before it counts', async () => {
    const source = (await d.su<{ src: string }>(`select prosrc as src from pg_proc where proname = 'arrangements_limit' and pronamespace = $1::regnamespace`, [S]))[0].src;
    // Comments out: a commented-out lock must not count (R1.1-4).
    const body = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    const lock = body.search(/pg_advisory_xact_lock\([^;]*new\.user_id/);
    const repeat = body.search(/if exists \(select 1 from app_worst_case_workshop\.arrangements a where a\.user_id = new\.user_id and a\.cards = new\.cards\)/);
    const count = body.search(/select count\(\*\) into n/);
    expect(lock).toBeGreaterThan(-1);
    expect(repeat).toBeGreaterThan(lock);
    expect(count).toBeGreaterThan(repeat);
    expect(body.indexOf('return new', repeat)).toBeLessThan(count);
    const trig = await d.su<{ def: string }>(`select pg_get_triggerdef(oid) as def from pg_trigger where tgrelid = '${S}.arrangements'::regclass and not tgisinternal`);
    expect(trig.map((t) => t.def)).toEqual([`CREATE TRIGGER arrangements_limit BEFORE INSERT ON ${S}.arrangements FOR EACH ROW EXECUTE FUNCTION ${S}.arrangements_limit()`]);
  });

  it('an insert holds an advisory lock until its transaction ends; a select takes none (R1.1-4)', async () => {
    const L = await person();
    const advisory = (tx: { query: <R>(q: string) => Promise<{ rows: R[] }> }) =>
      tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`).then((r) => r.rows[0].n);
    const inTx = (fn: (tx: Parameters<Parameters<typeof d.db.transaction>[0]>[0]) => Promise<number>) =>
      d.db.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: L, role: 'authenticated' })]);
        return fn(tx);
      });
    expect(await inTx(async (tx) => (await tx.query(`select 1 from ${S}.arrangements`), advisory(tx)))).toBe(0);
    expect(await inTx(async (tx) => (await tx.query(`insert into ${S}.arrangements (cards) values ($1::smallint[])`, [pgArray(organPipe(20))]), advisory(tx)))).toBe(1);
    // A repeat takes it too: the lock comes before the repeat check.
    expect(
      await inTx(async (tx) => (await tx.query(`insert into ${S}.arrangements (cards) values ($1::smallint[]) on conflict do nothing`, [pgArray(organPipe(20))]), advisory(tx))),
    ).toBe(1);
    expect(await d.su<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory'`)).toEqual([{ n: 0 }]);
  });

  it("deleting the auth.users row removes that user's rows in both tables", async () => {
    const G = await person();
    await d.save(G, sortedCards());
    await d.save(G, reversedCards());
    await d.rpc(G, 'touch_visit');
    await d.su('delete from auth.users where id = $1', [G]);
    expect(await d.su(`select 1 from ${S}.arrangements where user_id = $1`, [G])).toEqual([]);
    expect(await d.su(`select 1 from ${S}.visits where user_id = $1`, [G])).toEqual([]);
  });
});

describe('AC-15 touch_visit()', () => {
  const visit = async (who: string) =>
    (await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [who]))[0];
  const shift = (who: string, minutes: number) =>
    d.su(`update ${S}.visits set first_seen = first_seen - $2 * interval '1 minute', last_seen = last_seen - $2 * interval '1 minute' where user_id = $1`, [who, minutes]);

  it('creates the row with first_seen equal to last_seen and returns nothing', async () => {
    const W = await person();
    expect(await d.rpc(W, 'touch_visit')).toBe('');
    const v = await visit(W);
    expect(v.first_seen.getTime()).toBe(v.last_seen.getTime());
    const ret = await d.su<{ t: string }>(`select pg_get_function_result('${S}.touch_visit'::regproc) as t`);
    expect(ret[0].t).toBe('void');
  });

  it('a second call within the hour changes nothing; a later one moves last_seen only', async () => {
    const W = await person();
    await d.rpc(W, 'touch_visit');
    await shift(W, 59);
    const before = await visit(W);
    await d.rpc(W, 'touch_visit');
    expect(await visit(W)).toEqual(before);
    await shift(W, 2);
    const older = await visit(W);
    await d.rpc(W, 'touch_visit');
    const after = await visit(W);
    expect(after.first_seen).toEqual(older.first_seen);
    expect(after.last_seen.getTime()).toBeGreaterThan(older.last_seen.getTime() + 60 * 60 * 1000);
  });

  it('touches only the caller', async () => {
    const X = await person();
    const Y = await person();
    await d.rpc(X, 'touch_visit');
    expect(await visit(Y)).toBeUndefined();
  });
});

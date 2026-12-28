/**
 * AC-39: migration 0001 in a real Postgres (PGlite) with Supabase's stand-ins (test/db.ts). Acting as anon, user A,
 * user B, an admin and a person with no solves, every row of section 5.6's contract table holds; anon reaches
 * nothing; B cannot read or delete A's rows; nobody can update a solve; row level security is on for every table
 * and every security definer function has a fixed search_path.
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { failure, MIGRATION, S, STAND_IN, startDb, uid, type Db } from './db';

let d: Db;
let next = 0x100;
const person = async (email?: string) => {
  const id = uid(next++);
  await d.addUser(id, email);
  return id;
};
const replay = (i: number) => `t0.0-u${i.toString(36)}`;
type Solve = { id: string; user_id: string; replay: string; moves: number; created_at: string };

beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('the schema, its grants and its functions', () => {
  it('applies a second time without an error, and the grants are the same', async () => {
    const grants = () =>
      d.su(`select grantee, privilege_type, column_name from information_schema.column_privileges where table_schema = $1 order by 1, 2, 3`, [S]);
    const before = await grants();
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
    expect(await grants()).toEqual(before);
  });

  it('has the two tables of section 5.6, row level security on and not forced', async () => {
    const rows = await d.su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind = 'r' order by c.relname`,
      [S],
    );
    expect(rows.map((r) => r.relname)).toEqual(['solves', 'visits']);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true);
      expect(r.relforcerowsecurity, r.relname).toBe(false);
    }
  });

  it('every function is security definer with an empty search_path; execute is for authenticated only', async () => {
    const rows = await d.su<{ fn: string; anon: boolean; auth: boolean; pub: boolean; definer: boolean; config: string[] | null }>(
      `select p.proname as fn, has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) as pub,
              p.prosecdef as definer, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by p.proname`,
      [S],
    );
    expect(rows.map((r) => r.fn)).toEqual(['admin_people', 'is_admin', 'keep_newest_solves', 'record_visit']);
    for (const r of rows) {
      expect(r.definer, r.fn).toBe(true);
      expect(r.config, r.fn).toEqual(['search_path=""']);
      expect(r.anon, r.fn).toBe(false);
      expect(r.pub, r.fn).toBe(false);
      expect(r.auth, r.fn).toBe(r.fn !== 'keep_newest_solves');
    }
  });

  it('anon reaches nothing: no usage of the schema, no table, no function', async () => {
    const usage = await d.su<{ u: boolean }>(`select has_schema_privilege('anon', $1, 'usage') as u`, [S]);
    expect(usage[0].u).toBe(false);
    const t = await d.su<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where n.nspname = $1 and c.relkind = 'r' and has_table_privilege('anon', c.oid, p)`,
      [S],
    );
    expect(t[0].n).toBe(0);
    const cols = await d.su<{ n: number }>(`select count(*)::int as n from information_schema.column_privileges where table_schema = $1 and grantee in ('anon', 'PUBLIC')`, [S]);
    expect(cols[0].n).toBe(0);
    for (const sql of [`select * from ${S}.solves`, `select * from ${S}.visits`, `select ${S}.record_visit()`, `select ${S}.is_admin()`, `select ${S}.admin_people()`]) {
      expect(await failure(d.as(null, sql)), sql).toMatch(/^42501/);
    }
    expect(await failure(d.as(null, `insert into ${S}.solves (puzzle, replay, moves, peak) values ('goeritz', 'x', 1, 1)`))).toMatch(/^42501/);
  });

  it('creates and grants nothing outside its own schema', async () => {
    const outside = (db: PGlite) =>
      db.query(
        `select 'ns' k, nspname::text a, coalesce(nspacl::text, '') b from pg_namespace where nspname <> '${S}'
         union all select 'rel', n.nspname || '.' || c.relname, coalesce(c.relacl::text, '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname not in ('${S}', 'pg_toast')
         union all select 'fn', n.nspname || '.' || p.proname, coalesce(p.proacl::text, '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname <> '${S}'
         union all select 'role', rolname::text, '' from pg_roles
         union all select 'policy', schemaname || '.' || tablename || '.' || policyname, '' from pg_policies where schemaname <> '${S}'
         union all select 'default', coalesce(defaclnamespace::text, ''), defaclacl::text from pg_default_acl
         order by 1, 2, 3`,
      );
    const a = new PGlite();
    await a.exec(STAND_IN);
    const before = (await outside(a)).rows;
    await a.exec(MIGRATION);
    expect((await outside(a)).rows).toEqual(before);
  }, 60_000);
});

describe('solves: the person inserts, reads and deletes their own; nobody updates', () => {
  it('A saves a line; the database fills user_id, id and created_at', async () => {
    const A = await person();
    const [row] = await d.save(A, { replay: 'tr.2-sq-sk' });
    expect(row).toMatchObject({ user_id: A, puzzle: 'goeritz', replay: 'tr.2-sq-sk', moves: 18, peak: 12, hints: 0 });
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await d.as(A, `select replay from ${S}.solves`)).toEqual([{ replay: 'tr.2-sq-sk' }]);
  });

  it('may insert only puzzle, replay, moves, peak and hints', async () => {
    const A = await person();
    const B = await person();
    const base = `insert into ${S}.solves (puzzle, replay, moves, peak, hints`;
    for (const [col, val] of [
      ['user_id', `'${B}'`],
      ['id', `gen_random_uuid()`],
      ['created_at', `now() - interval '1 day'`],
    ]) {
      expect(await failure(d.as(A, `${base}, ${col}) values ('goeritz', 'x${col}', 1, 1, 0, ${val})`)), col).toMatch(/^42501 permission denied/);
    }
    expect(await d.as(B, `select * from ${S}.solves`)).toEqual([]);
  });

  it('B cannot read or delete A\'s rows, and nobody can update a solve', async () => {
    const A = await person();
    const B = await person();
    const [row] = await d.save(A);
    expect(await d.as(B, `select id from ${S}.solves where id = $1`, [row.id])).toEqual([]);
    expect(await d.as(B, `delete from ${S}.solves where id = $1 returning id`, [row.id])).toEqual([]);
    for (const who of [A, B]) {
      expect(await failure(d.as(who, `update ${S}.solves set moves = 1 where id = $1`, [row.id]))).toMatch(/^42501 permission denied/);
    }
    expect(await d.su(`select moves from ${S}.solves where id = $1`, [row.id])).toEqual([{ moves: 18 }]);
    expect(await d.as(A, `delete from ${S}.solves where id = $1 returning id`, [row.id])).toEqual([{ id: row.id }]);
  });

  it('a repeat insert of the same line is SQLSTATE 23505 and deletes nothing; another person may save the same line', async () => {
    const A = await person();
    const B = await person();
    await d.save(A, { replay: 'same' });
    expect(await failure(d.save(A, { replay: 'same' }))).toMatch(/^23505/);
    await d.save(A, { replay: 'same', puzzle: 'warmup' });
    await d.save(B, { replay: 'same' });
    expect(await d.as(A, `select count(*)::int as n from ${S}.solves`)).toEqual([{ n: 2 }]);
  });

  it('refuses values outside the ranges of section 5.6, and takes them at the edges', async () => {
    const A = await person();
    const bad: [string, Record<string, unknown>][] = [
      ['puzzle', { puzzle: 'other' }],
      ['replay empty', { replay: '' }],
      ['replay 6001', { replay: 'x'.repeat(6001) }],
      ['moves 0', { moves: 0 }],
      ['moves 601', { moves: 601 }],
      ['peak -1', { peak: -1 }],
      ['peak 15', { peak: 15 }],
      ['hints -1', { hints: -1 }],
    ];
    for (const [name, row] of bad) expect(await failure(d.save(A, { replay: name, ...row })), name).toMatch(/^23514/);
    for (const row of [{ replay: 'x'.repeat(6000), moves: 600, peak: 14, hints: 0 }, { replay: 'y', moves: 1, peak: 0, hints: 99 }]) {
      expect(await d.save(A, row)).toHaveLength(1);
    }
  });

  it('keeps the newest 100 per person, by created_at then id; reading gives at most 100 rows, newest first', async () => {
    const A = await person();
    const B = await person();
    await d.save(B, { replay: 'b' });
    for (let i = 0; i < 100; i++) await d.save(A, { replay: replay(i) });
    // distinct times in order of the replay text (each save above had its own now(), but they may be equal)
    await d.su(
      `update ${S}.solves s set created_at = timestamptz '2026-01-01' + make_interval(mins => x.i::int) from (
         select id, row_number() over (order by replay) as i from ${S}.solves where user_id = $1) x where s.id = x.id`,
      [A],
    );
    const oldest = (await d.su<Solve>(`select * from ${S}.solves where user_id = $1 order by created_at, id limit 1`, [A]))[0];
    await d.save(A, { replay: 'the 101st' });
    const rows = await d.as<Solve>(A, `select * from ${S}.solves order by created_at desc, id desc`);
    expect(rows).toHaveLength(100);
    expect(rows[0].replay).toBe('the 101st');
    expect(rows.map((r) => r.id)).not.toContain(oldest.id);
    expect(await d.as(B, `select replay from ${S}.solves`)).toEqual([{ replay: 'b' }]);
    // a refused repeat at the cap deletes nothing
    expect(await failure(d.save(A, { replay: 'the 101st' }))).toMatch(/^23505/);
    expect(await d.as(A, `select count(*)::int as n from ${S}.solves`)).toEqual([{ n: 100 }]);
  });

  it('a save of two rows at once keeps 100, ties at one created_at broken by id', async () => {
    const A = await person();
    for (let i = 0; i < 99; i++) await d.save(A, { replay: `p${i}` });
    await d.as(A, `insert into ${S}.solves (puzzle, replay, moves, peak) values ('goeritz', 'q1', 1, 1), ('goeritz', 'q2', 1, 1)`);
    const rows = await d.as<Solve>(A, `select * from ${S}.solves`);
    expect(rows).toHaveLength(100);
  });

  it('the cap takes a transaction lock on the person', () => {
    expect(MIGRATION).toMatch(/pg_advisory_xact_lock\(hashtextextended\('app_tangle_to_untie\.solves:' \|\| new\.user_id::text, 0\)\)/);
  });

  it('a person with no solves reads none', async () => {
    const C = await person();
    expect(await d.as(C, `select * from ${S}.solves`)).toEqual([]);
  });
});

describe('visits: record_visit() only', () => {
  it('inserts the row, moves last_seen only when over an hour old, and never moves first_seen', async () => {
    const A = await person();
    await d.rpc(A, 'record_visit');
    const [first] = await d.as<{ first_seen: string; last_seen: string }>(A, `select first_seen, last_seen from ${S}.visits`);
    await d.su(`update ${S}.visits set first_seen = first_seen - interval '3 days', last_seen = last_seen - interval '30 minutes' where user_id = $1`, [A]);
    await d.rpc(A, 'record_visit');
    const [soon] = await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [A]);
    expect(new Date(first.last_seen).getTime() - soon.last_seen.getTime()).toBe(30 * 60 * 1000);
    await d.su(`update ${S}.visits set last_seen = last_seen - interval '31 minutes' where user_id = $1`, [A]);
    await d.rpc(A, 'record_visit');
    const [later] = await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [A]);
    expect(later.last_seen.getTime()).toBeGreaterThan(soon.last_seen.getTime());
    expect(later.first_seen.getTime()).toBe(soon.first_seen.getTime());
  });

  it('the person reads only their own row and cannot write it directly', async () => {
    const A = await person();
    const B = await person();
    await d.rpc(A, 'record_visit');
    await d.rpc(B, 'record_visit');
    expect((await d.as<{ user_id: string }>(A, `select user_id from ${S}.visits`)).map((r) => r.user_id)).toEqual([A]);
    for (const sql of [
      `insert into ${S}.visits (user_id) values ('${A}')`,
      `update ${S}.visits set first_seen = now()`,
      `delete from ${S}.visits`,
    ]) {
      expect(await failure(d.as(A, sql)), sql).toMatch(/^42501 permission denied/);
    }
  });

  it('with no person in the claims it writes nothing', async () => {
    const before = await d.su<{ n: number }>(`select count(*)::int as n from ${S}.visits`);
    await d.db.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      await tx.query(`select ${S}.record_visit()`);
    });
    expect(await d.su(`select count(*)::int as n from ${S}.visits`)).toEqual(before);
  });

  it('deleting the account removes its visits and solves (cascade)', async () => {
    const A = await person();
    await d.rpc(A, 'record_visit');
    await d.save(A);
    await d.su('delete from auth.users where id = $1', [A]);
    expect(await d.su(`select * from ${S}.visits where user_id = $1`, [A])).toEqual([]);
    expect(await d.su(`select * from ${S}.solves where user_id = $1`, [A])).toEqual([]);
  });
});

describe('is_admin() and admin_people()', () => {
  it('is_admin() is true only for platform.admins', async () => {
    const admin = uid(0xa000);
    await d.makeAdmin(admin);
    const A = await person();
    expect(await d.rpc(admin, 'is_admin')).toBe(true);
    expect(await d.rpc(A, 'is_admin')).toBe(false);
  });

  it('a non-admin gets SQLSTATE 42501', async () => {
    const A = await person();
    expect(await failure(d.rpc(A, 'admin_people'))).toMatch(/^42501 This page is for HintWise admins\./);
  });

  it('lists everyone with a visit or a solve: name, Goeritz solves, fewest moves; newest last_seen first, nulls last, then email', async () => {
    const db = await startDb();
    const admin = uid(1);
    await db.makeAdmin(admin);
    const [p, q, r, s, t] = [uid(2), uid(3), uid(4), uid(5), uid(6)];
    await db.addUser(p, 'p@example.com', { full_name: 'Pat Full', name: 'Pat' }, 'Patricia');
    await db.addUser(q, 'q@example.com', { full_name: 'Quinn Full', name: 'Quinn' }, '');
    await db.addUser(r, 'r@example.com', { name: 'Robin' });
    await db.addUser(s, 's@example.com');
    await db.addUser(t, 't@example.com'); // never used the app
    for (const who of [p, q, r]) await db.rpc(who, 'record_visit');
    await db.su(`update ${S}.visits set last_seen = timestamptz '2026-12-20' where user_id = $1`, [p]);
    await db.su(`update ${S}.visits set last_seen = timestamptz '2026-12-22' where user_id = $1`, [q]);
    await db.su(`update ${S}.visits set last_seen = timestamptz '2026-12-22' where user_id = $1`, [r]);
    await db.save(p, { replay: 'a', moves: 30 });
    await db.save(p, { replay: 'b', moves: 18 });
    await db.save(p, { replay: 'c', moves: 5, puzzle: 'warmup' });
    await db.save(s, { replay: 'd', moves: 25 }); // a solve but no visit row
    const out = await db.rpc<{ ok: boolean; people: Record<string, unknown>[] }>(admin, 'admin_people');
    expect(out.ok).toBe(true);
    expect(out.people.map((x) => x.email)).toEqual(['q@example.com', 'r@example.com', 'p@example.com', 's@example.com']);
    const by = Object.fromEntries(out.people.map((x) => [x.email, x]));
    expect(by['p@example.com']).toMatchObject({ name: 'Patricia', solves: 2, fewest: 18 });
    expect(by['q@example.com']).toMatchObject({ name: 'Quinn Full', solves: 0, fewest: null });
    expect(by['r@example.com']).toMatchObject({ name: 'Robin', solves: 0, fewest: null });
    expect(by['s@example.com']).toMatchObject({ name: null, solves: 1, fewest: 25, first_seen: null, last_seen: null });
    expect(Object.keys(by['p@example.com']).sort()).toEqual(['email', 'fewest', 'first_seen', 'last_seen', 'name', 'solves']);
  });

  it('returns at most 2,000 people', async () => {
    const db = await startDb();
    const admin = uid(1);
    await db.makeAdmin(admin);
    await db.su(`insert into auth.users (id, email) select ('00000000-0000-4000-9000-' || lpad(to_hex(i), 12, '0'))::uuid, 'u' || i || '@example.com' from generate_series(1, 2001) i`);
    await db.su(`insert into ${S}.visits (user_id) select id from auth.users where email like 'u%'`);
    const out = await db.rpc<{ people: unknown[] }>(admin, 'admin_people');
    expect(out.people).toHaveLength(2000);
  }, 60_000);
});

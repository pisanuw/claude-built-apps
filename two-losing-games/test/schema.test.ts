/**
 * Migration 0001 on Postgres (PGlite) with Supabase's stand-ins (test/db.ts): AC-26 (the schema, its grants, run
 * twice, only in its schema) and AC-27 (what each person and an admin can do, and every function and error of section
 * 6's contract, pinned so that no later page needs a migration). Two inserts at once on separate connections are in
 * test/schema-race.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { failure, MIGRATION, nthPattern, S, startDb, uid, type Db } from './db';

let d: Db;
let next = 0x100;
const person = async (email?: string, meta?: Record<string, unknown>, displayName?: string) => {
  const id = uid(next++);
  await d.addUser(id, email, meta, displayName);
  return id;
};
const own = async (who: string) => (await d.as<{ pattern: string }>(who, `select pattern from ${S}.patterns order by pattern`)).map((r) => r.pattern);
const all = async (who: string) => (await d.su<{ pattern: string }>(`select pattern from ${S}.patterns where user_id = $1 order by pattern`, [who])).map((r) => r.pattern);
const visit = async (who: string) =>
  (await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [who]))[0];

beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('AC-26 the schema and its grants', () => {
  it('applies a second time without an error, and changes nothing', async () => {
    const a = await person();
    await d.save(a, ['ABB']);
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
    expect(await all(a)).toEqual(['ABB']);
  });

  it('holds the two tables of section 6, each with row level security on, and their columns', async () => {
    const rows = await d.su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind = 'r' order by c.relname`,
      [S],
    );
    expect(rows.map((r) => r.relname)).toEqual(['patterns', 'visits']);
    for (const r of rows) expect(r.relrowsecurity, r.relname).toBe(true);
    const cols = await d.su<{ table_name: string; column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
      `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = $1 order by table_name, ordinal_position`,
      [S],
    );
    expect(cols.map((c) => `${c.table_name}.${c.column_name} ${c.data_type} ${c.is_nullable}`)).toEqual([
      'patterns.user_id uuid NO',
      'patterns.pattern text NO',
      'patterns.created_at timestamp with time zone NO',
      'visits.user_id uuid NO',
      'visits.first_seen timestamp with time zone NO',
      'visits.last_seen timestamp with time zone NO',
    ]);
    expect(cols.find((c) => c.table_name === 'patterns' && c.column_name === 'user_id')!.column_default).toBe('auth.uid()');
    const keys = await d.su<{ conname: string; def: string }>(
      `select conname, pg_get_constraintdef(oid) as def from pg_constraint where connamespace = $1::regnamespace and contype in ('c', 'p', 'f', 'u', 'x') order by conname`,
      [S],
    );
    expect(keys.map((k) => `${k.conname}: ${k.def}`)).toEqual([
      'patterns_pattern_check: CHECK ((pattern ~ \'^[AB]{1,20}$\'::text))',
      'patterns_pkey: PRIMARY KEY (user_id, pattern)',
      'patterns_user_id_fkey: FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE',
      'visits_pkey: PRIMARY KEY (user_id)',
      'visits_user_id_fkey: FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE',
    ]);
  });

  it('gives anon nothing: no usage on the schema, no privilege on a table or column, no execute on a function', async () => {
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
    const fns = await d.su<{ n: number }>(
      `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and has_function_privilege('anon', p.oid, 'execute')`,
      [S],
    );
    expect(fns[0].n).toBe(0);
    expect(await failure(d.as(null, `select * from ${S}.patterns`))).toMatch(/^42501/);
    expect(await failure(d.as(null, `select ${S}.touch_visit()`))).toMatch(/^42501/);
    expect(await failure(d.as(null, `select * from ${S}.admin_users()`))).toMatch(/^42501/);
  });

  it('gives authenticated exactly the grants of section 6', async () => {
    const privs = await d.su<{ t: string; p: string }>(
      `select c.relname as t, p from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
       where n.nspname = $1 and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, p) order by 1, 2`,
      [S],
    );
    expect(privs.map((r) => `${r.t} ${r.p}`)).toEqual(['patterns DELETE', 'patterns INSERT', 'patterns SELECT', 'visits SELECT']);
    const cols = await d.su<{ n: number }>(
      `select count(*)::int as n from information_schema.column_privileges where table_schema = $1 and grantee = 'authenticated' and privilege_type in ('UPDATE', 'REFERENCES')`,
      [S],
    );
    expect(cols[0].n).toBe(0);
    const fns = await d.su<{ fn: string; auth: boolean; pub: boolean }>(
      `select p.proname as fn, has_function_privilege('authenticated', p.oid, 'execute') as auth,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0) as pub
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by p.proname`,
      [S],
    );
    expect(fns.map((f) => `${f.fn} ${f.auth ? 'authenticated' : 'none'}${f.pub ? ' PUBLIC' : ''}`)).toEqual([
      'admin_users authenticated',
      'delete_my_data authenticated',
      'is_admin authenticated',
      'patterns_limit none',
      'touch_visit authenticated',
    ]);
  });

  it('every security definer function sets search_path to empty, and the trigger function is not one', async () => {
    const rows = await d.su<{ fn: string; definer: boolean; config: string[] | null }>(
      `select p.proname as fn, p.prosecdef as definer, p.proconfig as config from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = $1 order by p.proname`,
      [S],
    );
    expect(rows.filter((r) => r.definer).map((r) => r.fn)).toEqual(['admin_users', 'delete_my_data', 'is_admin', 'touch_visit']);
    for (const r of rows) expect(r.config, r.fn).toEqual(['search_path=""']);
  });

  it('creates, alters, grants and revokes only in app_two_losing_games, creates no extension and writes nothing outside it', () => {
    const sql = MIGRATION.replace(/--[^\n]*/g, '')
      .replace(/\$\$[\s\S]*?\$\$/g, '$$ body $$')
      .replace(/'(?:[^']|'')*'/g, "'text'");
    const statements = sql
      .split(';')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThan(25);
    for (const st of statements) {
      const lower = st.toLowerCase();
      expect(lower, st).not.toMatch(/create extension|force row level security|\bpublic\.|\bplatform\.|\bauth\.(?!uid\(\)|users\(id\))/);
      expect(lower, st).toMatch(/^(create|alter|grant|revoke|comment|drop)\b/);
      expect(lower, st).toMatch(/app_two_losing_games/);
    }
    const bodies = MIGRATION.match(/\$\$[\s\S]*?\$\$/g) ?? [];
    expect(bodies.length).toBe(5);
    for (const b of bodies) expect(b.toLowerCase(), b.slice(0, 80)).not.toMatch(/(insert into|update|delete from)\s+(platform|auth|public)\./);
    expect(MIGRATION).not.toMatch(/llm_apps/);
  });
});

describe('AC-27 each person sees and changes only their own patterns', () => {
  it('reads, adds and deletes only their own; cannot update one or write another person\'s', async () => {
    const a = await person();
    const b = await person();
    expect(await d.save(a, ['ABB', 'AAB'])).toBe(2);
    expect(await d.save(b, ['ABABB'])).toBe(1);
    expect(await own(a)).toEqual(['AAB', 'ABB']);
    expect(await own(b)).toEqual(['ABABB']);
    // user_id comes from the session: a row sent with another person's id is refused.
    expect(await failure(d.as(b, `insert into ${S}.patterns (user_id, pattern) values ($1, 'AB')`, [a]))).toMatch(/^42501 new row violates row-level security/);
    // b's delete of a's row deletes nothing.
    expect(await d.as(b, `delete from ${S}.patterns where user_id = $1 returning pattern`, [a])).toEqual([]);
    expect(await all(a)).toEqual(['AAB', 'ABB']);
    // No update, not even of one's own row.
    expect(await failure(d.as(a, `update ${S}.patterns set pattern = 'AB' where pattern = 'ABB'`))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(a, `update ${S}.patterns set created_at = now()`))).toMatch(/^42501 permission denied/);
    // Remove is a delete.
    expect(await d.as(a, `delete from ${S}.patterns where pattern = 'AAB' returning pattern`)).toEqual([{ pattern: 'AAB' }]);
    expect(await all(a)).toEqual(['ABB']);
  });

  it('refuses a pattern outside ^[AB]{1,20}$', async () => {
    const a = await person();
    for (const bad of ['', 'ABC', 'abb', 'A B', 'A'.repeat(21), 'ABB\n', 'AB\u0000'.slice(0, 2) + 'C']) {
      expect(await failure(d.as(a, `insert into ${S}.patterns (pattern) values ($1)`, [bad])), JSON.stringify(bad)).toMatch(/^23514/);
    }
    expect(await d.save(a, ['B'.repeat(20), 'A'])).toBe(2);
  });

  it('cannot write visits directly, and reads only their own visit', async () => {
    const a = await person();
    const b = await person();
    await d.as(a, `select ${S}.touch_visit()`);
    await d.as(b, `select ${S}.touch_visit()`);
    expect(await failure(d.as(a, `insert into ${S}.visits (user_id) values ($1)`, [a]))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(a, `update ${S}.visits set first_seen = now()`))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(a, `delete from ${S}.visits`))).toMatch(/^42501 permission denied/);
    const seen = await d.as<{ user_id: string }>(a, `select user_id from ${S}.visits`);
    expect(seen).toEqual([{ user_id: a }]);
  });
});

describe('AC-27 the 500 limit (section 6 and S2-7)', () => {
  it('refuses the 501st different pattern with P0001 "pattern limit", lets a repeat through, and counts again after a remove', async () => {
    const a = await person();
    const five = Array.from({ length: 500 }, (_, i) => nthPattern(i));
    expect(await d.save(a, five)).toBe(500);
    expect(await failure(d.save(a, [nthPattern(500)]))).toBe('P0001 pattern limit');
    // A repeat of a saved pattern is not refused: `on conflict do nothing` adds nothing.
    expect(await d.save(a, [nthPattern(7)])).toBe(0);
    expect(await failure(d.save(a, [nthPattern(7), nthPattern(499)]))).toBe('no error');
    // A plain insert of a repeat meets the key, not the limit.
    expect(await failure(d.as(a, `insert into ${S}.patterns (pattern) values ($1)`, [nthPattern(7)]))).toMatch(/^23505/);
    // A batch that holds one new pattern among repeats is refused whole.
    expect(await failure(d.save(a, [nthPattern(1), nthPattern(501)]))).toBe('P0001 pattern limit');
    expect((await all(a)).length).toBe(500);
    await d.as(a, `delete from ${S}.patterns where pattern = $1`, [nthPattern(0)]);
    expect(await d.save(a, [nthPattern(600)])).toBe(1);
    expect(await failure(d.save(a, [nthPattern(601)]))).toBe('P0001 pattern limit');
  });

  it('counts each person apart, and a batch that would pass 500 is refused whole', async () => {
    const a = await person();
    const b = await person();
    expect(await failure(d.save(a, Array.from({ length: 501 }, (_, i) => nthPattern(i))))).toBe('P0001 pattern limit');
    expect(await all(a)).toEqual([]);
    expect(await d.save(a, Array.from({ length: 499 }, (_, i) => nthPattern(i)))).toBe(499);
    expect(await d.save(b, Array.from({ length: 500 }, (_, i) => nthPattern(i)))).toBe(500);
    expect(await d.save(a, [nthPattern(1000)])).toBe(1);
    expect(await failure(d.save(a, [nthPattern(1001)]))).toBe('P0001 pattern limit');
  });

  it('a row sent for a person at the limit by someone else tells them nothing: the row is refused by row level security', async () => {
    const full = await person();
    const other = await person();
    await d.save(full, Array.from({ length: 500 }, (_, i) => nthPattern(i)));
    expect(await failure(d.as(other, `insert into ${S}.patterns (user_id, pattern) values ($1, $2)`, [full, nthPattern(900)]))).toMatch(
      /^42501 new row violates row-level security/,
    );
  });
});

describe("AC-27 section 6's functions", () => {
  it('touch_visit() returns nothing, keeps first_seen and moves last_seen at most once an hour', async () => {
    const a = await person();
    const r = await d.as<{ t: string; v: unknown }>(a, `select pg_typeof(${S}.touch_visit())::text as t`);
    expect(r).toEqual([{ t: 'void' }]);
    const first = await visit(a);
    expect(first.first_seen.getTime()).toBe(first.last_seen.getTime());
    // Within the hour: nothing moves.
    await d.su(`update ${S}.visits set first_seen = now() - interval '3 days', last_seen = now() - interval '59 minutes' where user_id = $1`, [a]);
    const before = await visit(a);
    await d.as(a, `select ${S}.touch_visit()`);
    expect(await visit(a)).toEqual(before);
    // After an hour: last_seen moves to now, first_seen stays.
    await d.su(`update ${S}.visits set last_seen = now() - interval '61 minutes' where user_id = $1`, [a]);
    await d.as(a, `select ${S}.touch_visit()`);
    const after = await visit(a);
    expect(after.first_seen).toEqual(before.first_seen);
    expect(after.last_seen.getTime()).toBeGreaterThan(before.last_seen.getTime() + 59 * 60_000);
    // Exactly one row per person.
    const n = await d.su<{ n: number }>(`select count(*)::int as n from ${S}.visits where user_id = $1`, [a]);
    expect(n[0].n).toBe(1);
  });

  it('is_admin() returns true or false, never null', async () => {
    const a = await person();
    const admin = uid(next++);
    await d.makeAdmin(admin);
    const r = await d.as<{ v: boolean; t: string }>(a, `select ${S}.is_admin() as v, pg_typeof(${S}.is_admin())::text as t`);
    expect(r).toEqual([{ v: false, t: 'boolean' }]);
    expect(await d.as(admin, `select ${S}.is_admin() as v`)).toEqual([{ v: true }]);
  });

  it("delete_my_data() returns how many patterns it deleted, and removes only the caller's patterns and visit", async () => {
    const a = await person();
    const b = await person();
    await d.save(a, ['ABB', 'AAB', 'ABABB']);
    await d.save(b, ['ABB']);
    await d.as(a, `select ${S}.touch_visit()`);
    await d.as(b, `select ${S}.touch_visit()`);
    const r = await d.as<{ n: number; t: string }>(a, `select ${S}.delete_my_data() as n, pg_typeof(${S}.delete_my_data())::text as t`);
    // The second call in the same statement sees nothing left, so the first is the count.
    expect(r[0].t).toBe('integer');
    expect(await all(a)).toEqual([]);
    expect(await visit(a)).toBeUndefined();
    expect(await all(b)).toEqual(['ABB']);
    expect(await visit(b)).toBeDefined();
    await d.save(a, ['AB', 'BA']);
    expect(await d.as(a, `select ${S}.delete_my_data() as n`)).toEqual([{ n: 2 }]);
    expect(await d.as(a, `select ${S}.delete_my_data() as n`)).toEqual([{ n: 0 }]);
  });

  it("deleting a user's auth.users row removes their patterns and visit", async () => {
    const a = await person();
    await d.save(a, ['ABB']);
    await d.as(a, `select ${S}.touch_visit()`);
    await d.su('delete from auth.users where id = $1', [a]);
    expect(await all(a)).toEqual([]);
    expect(await visit(a)).toBeUndefined();
  });
});

describe('AC-27 admin_users()', () => {
  it('returns exactly the five columns of section 6', async () => {
    const cols = await d.su<{ args: string; result: string }>(
      `select pg_get_function_arguments(p.oid) as args, pg_get_function_result(p.oid) as result from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = $1 and p.proname = 'admin_users'`,
      [S],
    );
    expect(cols).toEqual([{ args: '', result: 'TABLE(email text, name text, first_seen timestamp with time zone, last_seen timestamp with time zone, patterns integer)' }]);
  });

  it('raises 42501 for a signed-in person who is not an admin', async () => {
    const a = await person();
    expect(await failure(d.as(a, `select * from ${S}.admin_users()`))).toBe('42501 admins only');
  });

  it('gives each person with a visit or a pattern, with a count and no pattern, newest first seen first, nulls last', async () => {
    // A database of its own, so the order is checked on known people only.
    const e = await startDb();
    const admin = uid(1);
    await e.makeAdmin(admin);
    const p1 = uid(2);
    const p2 = uid(3);
    const p3 = uid(4);
    const p4 = uid(5);
    await e.addUser(p1, 'one@example.com', { full_name: 'Google Name' }, 'Profile Name');
    await e.addUser(p2, 'two@example.com', { full_name: 'Sign-in Name' });
    await e.addUser(p3, 'three@example.com', {}, '');
    await e.addUser(p4, 'four@example.com');
    await e.addUser(uid(6), 'never@example.com');
    for (const p of [p1, p2, p3]) await e.as(p, `select ${S}.touch_visit()`);
    await e.su(`update ${S}.visits set first_seen = now() - interval '3 days' where user_id = $1`, [p1]);
    await e.su(`update ${S}.visits set first_seen = now() - interval '1 day' where user_id = $1`, [p2]);
    await e.save(p1, ['ABB', 'AAB']);
    await e.save(p4, ['ABABB']);
    const rows = await e.as<{ email: string; name: string | null; first_seen: Date | null; last_seen: Date | null; patterns: number }>(
      admin,
      `select * from ${S}.admin_users()`,
    );
    expect(rows.map((r) => [r.email, r.name, r.patterns, r.first_seen === null])).toEqual([
      ['three@example.com', null, 0, false],
      ['two@example.com', 'Sign-in Name', 0, false],
      ['one@example.com', 'Profile Name', 2, false],
      ['four@example.com', null, 1, true],
    ]);
    expect(Object.keys(rows[0])).toEqual(['email', 'name', 'first_seen', 'last_seen', 'patterns']);
    expect(JSON.stringify(rows)).not.toMatch(/ABB|AAB|ABABB/);
  }, 60_000);

  it('gives at most 2,000 rows (2,001 people)', async () => {
    const e = await startDb();
    const admin = uid(1);
    await e.makeAdmin(admin);
    await e.su(`insert into auth.users (id, email) select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, 'p' || i || '@example.com' from generate_series(1, 2001) i`);
    await e.su(
      `insert into ${S}.visits (user_id, first_seen, last_seen) select ('00000000-0000-4000-8000-' || lpad(to_hex(1000 + i), 12, '0'))::uuid, now() - make_interval(secs => i), now() from generate_series(1, 2001) i`,
    );
    const rows = await e.as<{ email: string }>(admin, `select * from ${S}.admin_users()`);
    expect(rows).toHaveLength(2000);
    expect(rows[0].email).toBe('p1@example.com');
    expect(rows[1999].email).toBe('p2000@example.com');
  }, 60_000);
});

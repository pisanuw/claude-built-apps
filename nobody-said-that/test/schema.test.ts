/**
 * Migration 0001 in a real Postgres (PGlite) with Supabase's stand-ins (test/db.ts): AC-11 (the schema, its checks,
 * its policies, applied twice, only in its own schema) and AC-12 (two people through the Data API roles, and what
 * each function returns, fixed here because milestone 5's pages read it and a later change would be a migration).
 */
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { failure, MIGRATION, S, STAND_IN, startDb, uid, type Db } from './db';

interface Solve {
  case_id: string;
  lines: number;
  tries: number;
  solved_at: string;
}
interface AdminUser {
  user_id: string;
  email: string;
  name: string | null;
  first_seen: string;
  last_seen: string;
  solved: number;
}
type AdminAnswer = { ok: false; code: string } | { ok: true; users: AdminUser[] };

let d: Db;
let next = 0x100;
const person = async (name?: string) => {
  const id = uid(next++);
  await d.addUser(id, undefined, name);
  return id;
};
const solvesOf = (id: string) => d.su<Solve & { user_id: string }>(`select * from ${S}.solves where user_id = $1 order by case_id`, [id]);
const record = (who: string, caseId: unknown, lines: unknown, tries: unknown) => d.rpc<Solve>(who, 'record_solve', [caseId, lines, tries]);

beforeAll(async () => {
  d = await startDb();
}, 60_000);

/** What exists outside the app's schema: namespaces, relations, functions, roles and their privileges. */
async function outside(db: PGlite) {
  const q = async (sql: string) => JSON.stringify((await db.query(sql)).rows);
  return [
    await q(`select nspname, nspacl::text from pg_namespace where nspname <> '${S}' order by nspname`),
    await q(`select n.nspname, c.relname, c.relkind, c.relacl::text, c.relrowsecurity, c.relforcerowsecurity
             from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname not in ('${S}', 'pg_toast') order by 1, 2`),
    await q(`select n.nspname, p.proname, p.proacl::text, p.prosecdef, p.proconfig::text
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname <> '${S}' order by 1, 2, 3`),
    await q(`select rolname, rolsuper, rolinherit, rolcanlogin from pg_roles order by rolname`),
    await q(`select defaclrole::regrole::text, defaclnamespace, defaclobjtype, defaclacl::text from pg_default_acl order by 1, 2, 3`),
    await q(`select polname, polrelid::regclass::text from pg_policy p join pg_class c on c.oid = p.polrelid
             join pg_namespace n on n.oid = c.relnamespace where n.nspname <> '${S}' order by 1`),
  ];
}

/** The migration's statements, comments removed, split at semicolons outside dollar-quoted bodies. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inBody = false;
  let inQuote = false;
  for (const line of sql.split('\n')) {
    const code = inBody || inQuote ? line : line.replace(/--.*$/, '');
    for (let i = 0; i < code.length; i++) {
      if (code[i] === "'" && !inBody) inQuote = !inQuote;
      if (code.startsWith('$$', i) && !inQuote) {
        inBody = !inBody;
        cur += '$$';
        i++;
        continue;
      }
      if (code[i] === ';' && !inBody && !inQuote) {
        if (cur.trim()) out.push(cur.trim().replace(/\s+/g, ' '));
        cur = '';
        continue;
      }
      cur += code[i];
    }
    cur += '\n';
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

describe('AC-11 the first migration', () => {
  it('applies twice: the second time succeeds and changes nothing', async () => {
    const before = await outside(d.db);
    const tables = await d.su(`select * from pg_policies where schemaname = $1 order by policyname`, [S]);
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
    expect(await outside(d.db)).toEqual(before);
    expect(await d.su(`select * from pg_policies where schemaname = $1 order by policyname`, [S])).toEqual(tables);
  });

  it('creates, alters and grants only in app_nobody_said_that: nothing outside it changes', async () => {
    const db = new PGlite();
    await db.exec(STAND_IN);
    const before = await outside(db);
    await db.exec(MIGRATION);
    expect(await outside(db)).toEqual(before);
    await db.close();
  });

  it('every statement names app_nobody_said_that as what it creates, alters, comments on or grants on', () => {
    const list = statements(MIGRATION);
    const allowed = [
      /^create schema if not exists app_nobody_said_that$/,
      /^comment on (schema app_nobody_said_that|table app_nobody_said_that\.\w+|function app_nobody_said_that\.\w+\([^)]*\)) is '/,
      /^create table if not exists app_nobody_said_that\.\w+ \(/,
      /^alter table app_nobody_said_that\.\w+ enable row level security$/,
      /^(drop policy if exists|create policy) \w+ on app_nobody_said_that\.\w+( |$)/,
      /^create or replace function app_nobody_said_that\.\w+\(/,
      /^revoke all on (schema app_nobody_said_that|all (tables|sequences|functions) in schema app_nobody_said_that) from public, anon, authenticated$/,
      /^grant usage on schema app_nobody_said_that to authenticated$/,
      /^grant [a-z, ]+ on (app_nobody_said_that\.\w+|function app_nobody_said_that\.\w+\([^)]*\)) to authenticated$/,
    ];
    expect(list.length).toBeGreaterThan(20);
    for (const st of list) expect(allowed.some((re) => re.test(st)), st).toBe(true);
    expect(MIGRATION).not.toMatch(/create extension|force row level security|\bpublic\.|to anon/i);
  });

  it('has the tables people and solves, with row level security on and not forced', async () => {
    const rows = await d.su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind = 'r' order by c.relname`,
      [S],
    );
    expect(rows).toEqual([
      { relname: 'people', relrowsecurity: true, relforcerowsecurity: false },
      { relname: 'solves', relrowsecurity: true, relforcerowsecurity: false },
    ]);
  });

  it('grants anon nothing: no table, column, schema or function privilege', async () => {
    const t = await d.su<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where n.nspname = $1 and c.relkind = 'r' and has_table_privilege('anon', c.oid, p)`,
      [S],
    );
    expect(t[0].n).toBe(0);
    const cols = await d.su<{ n: number }>(
      `select count(*)::int as n from information_schema.column_privileges where table_schema = $1 and grantee in ('anon', 'PUBLIC')`,
      [S],
    );
    expect(cols[0].n).toBe(0);
    expect((await d.su<{ u: boolean }>(`select has_schema_privilege('anon', $1, 'usage') as u`, [S]))[0].u).toBe(false);
    expect(await failure(d.as(null, `select * from ${S}.solves`))).toMatch(/^42501/);
    expect(await failure(d.as(null, `select * from ${S}.people`))).toMatch(/^42501/);
  });

  it('grants authenticated select on people, and select, insert, update and delete on solves, nothing more', async () => {
    const rows = await d.su<{ t: string; p: string }>(
      `select c.relname as t, p from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where n.nspname = $1 and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, p) order by 1, 2`,
      [S],
    );
    expect(rows.map((r) => `${r.t} ${r.p}`)).toEqual(['people select', 'solves delete', 'solves insert', 'solves select', 'solves update']);
  });

  it('gives each table a user_id that references auth.users(id) on delete cascade', async () => {
    const rows = await d.su<{ t: string; def: string }>(
      `select c.conrelid::regclass::text as t, pg_get_constraintdef(c.oid) as def from pg_constraint c
       join pg_namespace n on n.oid = c.connamespace where n.nspname = $1 and c.contype = 'f' order by 1`,
      [S],
    );
    expect(rows).toEqual([
      { t: `${S}.people`, def: 'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE' },
      { t: `${S}.solves`, def: 'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE' },
    ]);
    const cols = await d.su<{ t: string; nullable: string; def: string }>(
      `select table_name as t, is_nullable as nullable, column_default as def from information_schema.columns
       where table_schema = $1 and column_name = 'user_id' order by 1`,
      [S],
    );
    expect(cols).toEqual([
      { t: 'people', nullable: 'NO', def: 'auth.uid()' },
      { t: 'solves', nullable: 'NO', def: 'auth.uid()' },
    ]);
  });

  it("gives solves the table checks of section 5 and the key (user_id, case_id)", async () => {
    const rows = await d.su<{ name: string; def: string }>(
      `select conname as name, pg_get_constraintdef(oid) as def from pg_constraint where conrelid = '${S}.solves'::regclass and contype in ('c', 'p') order by 1`,
    );
    expect(rows).toEqual([
      { name: 'solves_case_id_check', def: "CHECK ((case_id ~ '^[0-9]{2}$'::text))" },
      { name: 'solves_lines_check', def: 'CHECK (((lines >= 1) AND (lines <= 16)))' },
      { name: 'solves_pkey', def: 'PRIMARY KEY (user_id, case_id)' },
      { name: 'solves_tries_check', def: 'CHECK (((tries >= 1) AND (tries <= 999)))' },
    ]);
  });

  it('has own-row policies; insert and update on solves also check user_id = auth.uid()', async () => {
    const rows = await d.su<{ tablename: string; cmd: string; roles: string; qual: string | null; with_check: string | null }>(
      `select tablename, cmd, roles::text, qual, with_check from pg_policies where schemaname = $1 order by tablename, cmd`,
      [S],
    );
    const own = '(user_id = auth.uid())';
    expect(rows).toEqual([
      { tablename: 'people', cmd: 'SELECT', roles: '{authenticated}', qual: own, with_check: null },
      { tablename: 'solves', cmd: 'DELETE', roles: '{authenticated}', qual: own, with_check: null },
      { tablename: 'solves', cmd: 'INSERT', roles: '{authenticated}', qual: null, with_check: own },
      { tablename: 'solves', cmd: 'SELECT', roles: '{authenticated}', qual: own, with_check: null },
      { tablename: 'solves', cmd: 'UPDATE', roles: '{authenticated}', qual: own, with_check: own },
    ]);
  });

  it("deleting an auth.users row removes that person's rows from both tables, and no one else's", async () => {
    const A = await person();
    const B = await person();
    for (const who of [A, B]) {
      await d.rpc(who, 'touch_person');
      await record(who, '01', 1, 3);
      await record(who, '07', 2, 4);
    }
    await d.su('delete from auth.users where id = $1', [A]);
    expect(await d.su(`select * from ${S}.people where user_id = $1`, [A])).toEqual([]);
    expect(await solvesOf(A)).toEqual([]);
    expect(await d.su(`select * from ${S}.people where user_id = $1`, [B])).toHaveLength(1);
    expect(await solvesOf(B)).toHaveLength(2);
  });
});

describe('AC-12 two people through the Data API roles', () => {
  it('each selects only their own rows of people and solves', async () => {
    const A = await person();
    const B = await person();
    for (const who of [A, B]) {
      await d.rpc(who, 'touch_person');
      await record(who, '01', 1, 1);
    }
    expect((await d.as<{ user_id: string }>(A, `select user_id from ${S}.people`)).map((r) => r.user_id)).toEqual([A]);
    expect((await d.as<{ user_id: string }>(B, `select user_id from ${S}.people`)).map((r) => r.user_id)).toEqual([B]);
    expect((await d.as<{ user_id: string }>(A, `select user_id from ${S}.solves`)).map((r) => r.user_id)).toEqual([A]);
    expect((await d.as<{ user_id: string }>(B, `select user_id from ${S}.solves`)).map((r) => r.user_id)).toEqual([B]);
    expect(await d.as(A, `select * from ${S}.solves where user_id = $1`, [B])).toEqual([]);
  });

  it('neither can write people directly', async () => {
    const A = await person();
    await d.rpc(A, 'touch_person');
    expect(await failure(d.as(A, `insert into ${S}.people (user_id) values ($1)`, [A]))).toMatch(/^42501 permission denied for table people/);
    expect(await failure(d.as(A, `update ${S}.people set first_seen = now() - interval '9 days'`))).toMatch(/^42501 permission denied for table people/);
    expect(await failure(d.as(A, `delete from ${S}.people`))).toMatch(/^42501 permission denied for table people/);
    expect(await d.su(`select * from ${S}.people where user_id = $1`, [A])).toHaveLength(1);
  });

  describe('touch_person()', () => {
    const row = async (id: string) =>
      (await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.people where user_id = $1`, [id]))[0];

    it("returns nothing and creates the caller's row", async () => {
      const A = await person();
      const type = await d.su<{ t: string }>(`select pg_get_function_result('${S}.touch_person()'::regprocedure) as t`);
      expect(type).toEqual([{ t: 'void' }]);
      expect(await row(A)).toBeUndefined();
      // PGlite reads a void result as ''; PostgREST answers it with an empty body.
      expect(await d.rpc(A, 'touch_person')).toBe('');
      const r = await row(A);
      expect(r.first_seen).toEqual(r.last_seen);
      expect(await d.su(`select * from ${S}.people where user_id = $1`, [A])).toHaveLength(1);
    });

    it('within the hour moves nothing; after more than an hour moves only last_seen', async () => {
      const A = await person();
      await d.rpc(A, 'touch_person');
      await d.su(`update ${S}.people set first_seen = '2026-01-01T00:00:00Z', last_seen = now() - interval '59 minutes' where user_id = $1`, [A]);
      const before = await row(A);
      expect(await d.rpc(A, 'touch_person')).toBe('');
      expect(await row(A)).toEqual(before);
      await d.su(`update ${S}.people set last_seen = now() - interval '61 minutes' where user_id = $1`, [A]);
      const old = (await row(A)).last_seen;
      expect(await d.rpc(A, 'touch_person')).toBe('');
      const after = await row(A);
      expect(after.first_seen).toEqual(new Date('2026-01-01T00:00:00Z'));
      expect(after.last_seen.getTime()).toBeGreaterThan(old.getTime() + 60 * 60 * 1000);
    });

    it("touches only the caller's row", async () => {
      const A = await person();
      const B = await person();
      await d.rpc(B, 'touch_person');
      await d.su(`update ${S}.people set last_seen = '2026-01-01T00:00:00Z' where user_id = $1`, [B]);
      await d.rpc(A, 'touch_person');
      expect((await row(B)).last_seen).toEqual(new Date('2026-01-01T00:00:00Z'));
    });
  });

  describe('record_solve(case_id, lines, tries)', () => {
    const FIXED = '2026-01-02T03:04:05+00:00';
    const pinTime = (id: string, caseId: string) => d.su(`update ${S}.solves set solved_at = $3 where user_id = $1 and case_id = $2`, [id, caseId, FIXED]);

    it('returns the kept row with exactly case_id, lines, tries and solved_at', async () => {
      const A = await person();
      const r = await record(A, '01', 2, 5);
      expect(Object.keys(r).sort()).toEqual(['case_id', 'lines', 'solved_at', 'tries']);
      expect(r).toMatchObject({ case_id: '01', lines: 2, tries: 5 });
      const [stored] = await solvesOf(A);
      expect(new Date(r.solved_at).getTime()).toBe(new Date(stored.solved_at).getTime());
      expect(stored).toMatchObject({ user_id: A, case_id: '01', lines: 2, tries: 5 });
    });

    it('a better record (fewer lines; or equal lines and fewer tries) replaces the row and its solved_at', async () => {
      const A = await person();
      await record(A, '07', 3, 2);
      await pinTime(A, '07');
      // Fewer lines, more tries: better.
      let r = await record(A, '07', 2, 9);
      expect(r).toMatchObject({ case_id: '07', lines: 2, tries: 9 });
      expect(new Date(r.solved_at).getTime()).not.toBe(new Date(FIXED).getTime());
      await pinTime(A, '07');
      // Equal lines, fewer tries: better.
      r = await record(A, '07', 2, 4);
      expect(r).toMatchObject({ lines: 2, tries: 4 });
      expect(new Date(r.solved_at).getTime()).not.toBe(new Date(FIXED).getTime());
      expect(await solvesOf(A)).toHaveLength(1);
    });

    it('an equal record keeps the stored row, its solved_at unchanged, and returns it (S3-3)', async () => {
      const A = await person();
      await record(A, '13', 2, 3);
      await pinTime(A, '13');
      const r = await record(A, '13', 2, 3);
      expect(r).toEqual({ case_id: '13', lines: 2, tries: 3, solved_at: FIXED });
      const [stored] = await solvesOf(A);
      expect(new Date(stored.solved_at).toISOString()).toBe(new Date(FIXED).toISOString());
    });

    it('a worse record (more lines; or equal lines and more tries) keeps the stored row and returns it', async () => {
      const A = await person();
      await record(A, '01', 1, 6);
      await pinTime(A, '01');
      // More lines, fewer tries: worse.
      expect(await record(A, '01', 2, 1)).toEqual({ case_id: '01', lines: 1, tries: 6, solved_at: FIXED });
      // Equal lines, more tries: worse.
      expect(await record(A, '01', 1, 7)).toEqual({ case_id: '01', lines: 1, tries: 6, solved_at: FIXED });
      expect(await solvesOf(A)).toMatchObject([{ lines: 1, tries: 6 }]);
    });

    it('keeps one row per case and person; another person\'s record of the same case is theirs', async () => {
      const A = await person();
      const B = await person();
      await record(A, '01', 1, 1);
      await record(B, '01', 3, 9);
      await record(A, '07', 2, 2);
      expect((await solvesOf(A)).map((s) => [s.case_id, s.lines, s.tries])).toEqual([
        ['01', 1, 1],
        ['07', 2, 2],
      ]);
      expect((await solvesOf(B)).map((s) => [s.case_id, s.lines, s.tries])).toEqual([['01', 3, 9]]);
    });

    it('accepts the limits: case "00" and "99", lines 1 and 16, tries 1 and 999', async () => {
      const A = await person();
      expect(await record(A, '00', 1, 1)).toMatchObject({ case_id: '00', lines: 1, tries: 1 });
      expect(await record(A, '99', 16, 999)).toMatchObject({ case_id: '99', lines: 16, tries: 999 });
    });

    it.each([
      ['a case_id of one digit', '1', 1, 1],
      ['a case_id of three digits', '001', 1, 1],
      ['a case_id with a letter', '0a', 1, 1],
      ['a case_id with a newline after two digits', '01\n', 1, 1],
      ['an empty case_id', '', 1, 1],
      ['lines 0', '01', 0, 1],
      ['lines 17', '01', 17, 1],
      ['lines -1', '01', -1, 1],
      ['tries 0', '01', 1, 0],
      ['tries 1000', '01', 1, 1000],
      ['a null case_id', null, 1, 1],
      ['null lines', '01', null, 1],
      ['null tries', '01', 1, null],
    ])('refuses %s with SQLSTATE 22023 and the message invalid_solve', async (_, caseId, lines, tries) => {
      const A = await person();
      expect(await failure(record(A, caseId, lines, tries))).toBe('22023 invalid_solve');
      expect(await solvesOf(A)).toEqual([]);
    });
  });

  it("A can delete A's solves and not B's", async () => {
    const A = await person();
    const B = await person();
    await record(A, '01', 1, 1);
    await record(B, '01', 1, 1);
    expect(await d.as(A, `delete from ${S}.solves where user_id = $1 returning case_id`, [B])).toEqual([]);
    expect(await d.as(A, `delete from ${S}.solves where case_id = '01' returning user_id`)).toEqual([{ user_id: A }]);
    expect(await solvesOf(A)).toEqual([]);
    expect(await solvesOf(B)).toHaveLength(1);
  });

  it('refuses A\'s direct insert with lines 0, an insert with B\'s user_id, and an update that sets user_id to B\'s', async () => {
    const A = await person();
    const B = await person();
    expect(await failure(d.as(A, `insert into ${S}.solves (case_id, lines, tries) values ('01', 0, 1)`))).toMatch(/^23514 .*solves_lines_check/);
    expect(await failure(d.as(A, `insert into ${S}.solves (case_id, lines, tries) values ('01', 1, 1000)`))).toMatch(/^23514 .*solves_tries_check/);
    expect(await failure(d.as(A, `insert into ${S}.solves (case_id, lines, tries) values ('1', 1, 1)`))).toMatch(/^23514 .*solves_case_id_check/);
    expect(await failure(d.as(A, `insert into ${S}.solves (user_id, case_id, lines, tries) values ($1, '01', 1, 1)`, [B]))).toMatch(
      /^42501 new row violates row-level security policy/,
    );
    await d.as(A, `insert into ${S}.solves (case_id, lines, tries) values ('01', 1, 1)`);
    expect(await failure(d.as(A, `update ${S}.solves set user_id = $1 where case_id = '01'`, [B]))).toMatch(/^42501 new row violates row-level security policy/);
    expect(await solvesOf(B)).toEqual([]);
    expect(await solvesOf(A)).toMatchObject([{ user_id: A, case_id: '01' }]);
    // The direct write is held to the same limits as record_solve: an update past them is refused too.
    expect(await failure(d.as(A, `update ${S}.solves set lines = 17 where case_id = '01'`))).toMatch(/^23514/);
  });

  it('anon can execute none of the three functions', async () => {
    const rows = await d.su<{ fn: string; anon: boolean; auth: boolean; pub: boolean }>(
      `select p.proname as fn, has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth,
              coalesce(p.proacl::text like '%=X/%' and p.proacl::text ~ '(^|[{,])=X', false) as pub
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by p.proname`,
      [S],
    );
    expect(rows).toEqual([
      { fn: 'admin_users', anon: false, auth: true, pub: false },
      { fn: 'record_solve', anon: false, auth: true, pub: false },
      { fn: 'touch_person', anon: false, auth: true, pub: false },
    ]);
    expect(await failure(d.rpc(null, 'touch_person'))).toMatch(/^42501/);
    expect(await failure(d.rpc(null, 'record_solve', ['01', 1, 1]))).toMatch(/^42501/);
    expect(await failure(d.rpc(null, 'admin_users'))).toMatch(/^42501/);
  });

  it('every security definer function has an empty search_path; record_solve runs as the caller', async () => {
    const rows = await d.su<{ fn: string; definer: boolean; config: string[] | null }>(
      `select p.proname as fn, p.prosecdef as definer, p.proconfig as config from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by p.proname`,
      [S],
    );
    expect(rows).toEqual([
      { fn: 'admin_users', definer: true, config: ['search_path=""'] },
      { fn: 'record_solve', definer: false, config: ['search_path=""'] },
      { fn: 'touch_person', definer: true, config: ['search_path=""'] },
    ]);
  });
});

describe('AC-12 admin_users()', () => {
  // A database of its own, so the list holds exactly the people made here.
  let a: Db;
  beforeAll(async () => {
    a = await startDb();
  }, 60_000);
  const admin = uid(0xa0);

  it('returns exactly {"ok": false, "code": "not_admin"} to a person who is not an admin', async () => {
    const X = uid(0xa1);
    await a.addUser(X);
    await a.rpc(X, 'touch_person');
    expect(await a.rpc(X, 'admin_users')).toEqual({ ok: false, code: 'not_admin' });
  });

  it('returns to an admin each person with exactly the six keys, the email, the name or null, the count of solves, in order', async () => {
    await a.makeAdmin(admin);
    const P = uid(0xb1);
    const Q = uid(0xb2);
    const R = uid(0xb3);
    await a.addUser(P, 'p@example.com', 'Pat');
    await a.addUser(Q, 'q@example.com');
    await a.addUser(R, 'r@example.com', 'Ray');
    for (const who of [P, Q, R]) await a.rpc(who, 'touch_person');
    await a.rpc(P, 'record_solve', ['01', 1, 2]);
    await a.rpc(P, 'record_solve', ['07', 2, 3]);
    // First seen: R newest, then P and Q at the same time (then by user_id), then the earlier person of the test above.
    await a.su(`update ${S}.people set first_seen = '2026-12-20T00:00:00Z' where user_id = $1`, [R]);
    await a.su(`update ${S}.people set first_seen = '2026-12-10T00:00:00Z' where user_id = any($1)`, [[P, Q]]);
    await a.su(`update ${S}.people set first_seen = '2026-12-01T00:00:00Z' where user_id = $1`, [uid(0xa1)]);
    const answer = await a.rpc<AdminAnswer>(admin, 'admin_users');
    expect(answer.ok).toBe(true);
    expect(Object.keys(answer).sort()).toEqual(['ok', 'users']);
    const users = (answer as { users: AdminUser[] }).users;
    for (const u of users) expect(Object.keys(u).sort()).toEqual(['email', 'first_seen', 'last_seen', 'name', 'solved', 'user_id']);
    expect(users.map((u) => [u.user_id, u.email, u.name, u.solved])).toEqual([
      [R, 'r@example.com', 'Ray', 0],
      [P, 'p@example.com', 'Pat', 2],
      [Q, 'q@example.com', null, 0],
      [uid(0xa1), `${uid(0xa1).slice(-4)}@example.com`, null, 0],
    ]);
    expect(new Date(users[0].first_seen).toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(typeof users[0].last_seen).toBe('string');
    // The admin has not used the app, so is not listed; a person in auth.users without a people row is not listed.
    expect(users.map((u) => u.user_id)).not.toContain(admin);
  });

  it('lists at most 2,000 people: 2,001 give 2,000, the newest', async () => {
    await a.su(`insert into auth.users (id, email) select gen_random_uuid(), 'bulk' || g || '@example.com' from generate_series(1, 2001) g`);
    await a.su(
      `insert into ${S}.people (user_id, first_seen, last_seen)
       select u.id, timestamptz '2027-01-01' + regexp_replace(u.email, '[^0-9]', '', 'g')::int * interval '1 minute', now()
       from auth.users u where u.email like 'bulk%'`,
    );
    const answer = (await a.rpc<AdminAnswer>(admin, 'admin_users')) as { users: AdminUser[] };
    expect(answer.users).toHaveLength(2000);
    // Newest first: bulk2001 first, bulk2 last; bulk1 and the four people above fall outside.
    expect(answer.users[0].email).toBe('bulk2001@example.com');
    expect(answer.users[1999].email).toBe('bulk2@example.com');
  });

  it('an admin who signs in is listed too, and losing admin answers not_admin again', async () => {
    await a.rpc(admin, 'touch_person');
    // Newer than the 2,000 people above (their first_seen is in 2027).
    await a.su(`update ${S}.people set first_seen = '2030-01-01T00:00:00Z' where user_id = $1`, [admin]);
    const answer = (await a.rpc<AdminAnswer>(admin, 'admin_users')) as { users: AdminUser[] };
    expect(answer.users[0].user_id).toBe(admin);
    await a.su('delete from platform.admins where user_id = $1', [admin]);
    expect(await a.rpc(admin, 'admin_users')).toEqual({ ok: false, code: 'not_admin' });
  });
});

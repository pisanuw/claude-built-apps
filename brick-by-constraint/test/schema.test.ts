/**
 * AC-18 to AC-22: migration 0001 on a real Postgres (PGlite, Postgres 17),
 * applied twice, with stand-ins for what the shared project already has:
 * the roles `anon` and `authenticated`, `auth.users`, `auth.uid()` (reading
 * `request.jwt.claims`, as Supabase's does), `platform.admins`,
 * `platform.profiles`, and pgcrypto in the schema `extensions` (review r3,
 * S3-4 (a)). Each step runs in a transaction as a role with a person's claims,
 * so row level security, the grants and the functions are exercised as the
 * Data API would.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { beforeAll, describe, expect, it } from 'vitest';

const SQL_FILE = path.join('supabase', 'migrations', '0001_init.sql');
const MIGRATION = fs.readFileSync(SQL_FILE, 'utf8');
const S = 'app_brick_by_constraint';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const A = uid(0xa);
const B = uid(0xb);
const C = uid(0xc);
const ADM = uid(0xad);
const BLOCKED = uid(0xbb);
const LONER = uid(0x10); // models and no visit

const STAND_IN = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table platform.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, display_name text);
create schema extensions;
create extension pgcrypto with schema extensions;
`;

let db: PGlite;

async function inTx<T>(who: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
    return fn(tx);
  });
}
const as = async <R = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []): Promise<R[]> => inTx(who, async (tx) => (await tx.query<R>(sql, params)).rows);
/** As the migration's role (the database owner): stands in for a race, or reads what row level security hides. */
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<R[]> => (await db.query<R>(sql, params)).rows;
async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return `${err.code ?? ''} ${err.message ?? ''}`;
  }
  return 'no error';
}
async function newModel(who: string, name = 'Castle', extra: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { name, source_kind: 'sample', voxels: 'layer 0\n1\n', ...extra };
  const cols = Object.keys(row);
  const ph = cols.map((_, i) => `$${i + 1}`).join(', ');
  return (await as<{ id: string }>(who, `insert into ${S}.models (${cols.join(', ')}) values (${ph}) returning id`, Object.values(row)))[0].id;
}
const share = async (who: string, model: string) => (await as<{ c: string }>(who, `select ${S}.share_model($1) as c`, [model]))[0].c;
const shared = (code: string, who: string | null = null) => as(who, `select * from ${S}.shared_model($1)`, [code]);
const blockShare = async (code: string, who: string | null = ADM) => (await as<{ r: boolean }>(who, `select ${S}.admin_block_share($1) as r`, [code]))[0]?.r;
const unblock = async (user: string, who: string | null = ADM) => (await as<{ r: boolean }>(who, `select ${S}.admin_unblock($1) as r`, [user]))[0]?.r;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(STAND_IN);
  await db.exec(MIGRATION);
  // AC-18: the second application raises no error.
  await db.exec(MIGRATION);
  const people: [string, string, Record<string, string>][] = [
    [A, 'a@example.com', { full_name: 'Ann Google' }],
    [B, 'b@example.com', { name: 'Bo' }],
    [C, 'c@example.com', {}],
    [ADM, 'admin@example.com', {}],
    [BLOCKED, 'blocked@example.com', {}],
    [LONER, 'loner@example.com', {}],
  ];
  for (const [id, email, meta] of people) await su('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, email, JSON.stringify(meta)]);
  await su('insert into platform.admins (user_id) values ($1)', [ADM]);
  await su('insert into platform.profiles (id, email, display_name) values ($1, $2, $3)', [A, 'a@example.com', 'Ann']);
}, 60_000);

/** The SQL with comments and string literals blanked, so a scan sees code only. */
function codeOnly(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, '')
    .replace(/'(?:[^']|'')*'/g, "''");
}

describe('AC-18: migration 0001 stays inside its schema', () => {
  const code = codeOnly(MIGRATION);
  // Every schema-qualified name in the file, and what it may be.
  const ALLOWED: Record<string, RegExp> = {
    app_brick_by_constraint: /.*/,
    auth: /^(uid|users)$/,
    platform: /^(admins|profiles)$/,
    extensions: /^gen_random_bytes$/,
    pg_catalog: /^(pg_advisory_xact_lock|hashtextextended|encode)$/,
  };

  it('names nothing outside the schema but auth.uid(), auth.users, platform.admins, platform.profiles, extensions.gen_random_bytes and pg_catalog built-ins', () => {
    const qualified = [...code.matchAll(/\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\b/gi)]
      // Table aliases (m.user_id, s.code, ...) are one or two letters, and a trigger's rows are new and old.
      .filter((m) => m[1].length > 2 && !['new', 'old'].includes(m[1].toLowerCase()))
      .map((m) => `${m[1]}.${m[2]}`);
    const bad = qualified.filter((q) => {
      const [schema, name] = q.split('.');
      return !(schema in ALLOWED) || !ALLOWED[schema].test(name);
    });
    expect(bad).toEqual([]);
    expect(qualified).toContain('extensions.gen_random_bytes');
    expect(qualified).toContain('platform.profiles');
  });

  it('creates, alters, grants, drops and writes only in app_brick_by_constraint (the foreign keys to auth.users apart)', () => {
    const statements = code.split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    for (const st of statements) {
      if (/^(create|alter|grant|revoke|drop|comment|insert|update|delete)\b/i.test(st)) {
        // The object a statement acts on is the schema, or something in it.
        const target = /\b(?:schema|table|function|policy \w+ on|trigger \w+ on|on|into|from|update|in schema)\s+(?:if (?:not )?exists\s+)?([a-z_][a-z0-9_]*)/i.exec(st);
        expect(target, st.slice(0, 120)).not.toBeNull();
      }
      // No statement names another schema as its object: auth and platform appear only in references and reads.
      expect(st, st.slice(0, 160)).not.toMatch(/\b(create|alter|drop|grant|revoke|comment on|insert into|update|delete from|truncate)\b[^(]*\b(auth|platform|public|extensions|storage)\.\w+/i);
    }
    expect(code).not.toMatch(/llm_apps/);
    expect(code).not.toMatch(/\bpublic\.\w+/);
  });

  it('the scan finds a write outside the schema when there is one', () => {
    const bad = codeOnly(`${MIGRATION}\ninsert into platform.llm_apps (slug) values ('x');`);
    expect(bad).toMatch(/llm_apps/);
    const st = "insert into platform.llm_apps (slug) values ('')";
    expect(st).toMatch(/\b(create|alter|drop|grant|revoke|comment on|insert into|update|delete from|truncate)\b[^(]*\b(auth|platform|public|extensions|storage)\.\w+/i);
  });

  it('the database holds every table and function of SPEC section 5 after two applications', async () => {
    const tables = (await su<{ t: string }>(`select tablename as t from pg_tables where schemaname = $1 order by 1`, [S])).map((r) => r.t);
    expect(tables).toEqual(['models', 'share_blocks', 'shares', 'visits']);
    const fns = (await su<{ f: string }>(`select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by 1`, [S])).map((r) => r.f);
    expect(fns).toEqual(
      expect.arrayContaining(['share_model', 'unshare_model', 'shared_model', 'touch_visit', 'delete_my_data', 'is_admin', 'admin_users', 'admin_shares', 'admin_block_share', 'admin_unblock']),
    );
    // Nothing was created twice.
    expect(new Set(fns).size).toBe(fns.length);
  });
});

describe('AC-19: row level security, grants and functions', () => {
  it('every table has row level security on, not forced, and no view exists', async () => {
    const rows = await su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r' order by 1`,
      [S],
    );
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(r, r.relname).toMatchObject({ relrowsecurity: true, relforcerowsecurity: false });
    expect(await su(`select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind in ('v', 'm')`, [S])).toEqual([]);
  });

  it('anon: usage on the schema, no table privilege, execute on shared_model alone; public executes nothing', async () => {
    expect(await su(`select has_schema_privilege('anon', $1, 'usage') as u`, [S])).toEqual([{ u: true }]);
    const tables = await su<{ relname: string; any: boolean }>(
      `select c.relname, (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete') or has_table_privilege('anon', c.oid, 'truncate')) as any
       from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r'`,
      [S],
    );
    for (const t of tables) expect(t.any, t.relname).toBe(false);
    const fns = await su<{ proname: string; anon: boolean; pub: boolean }>(
      `select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon,
         exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1`,
      [S],
    );
    expect(fns.filter((f) => f.anon).map((f) => f.proname)).toEqual(['shared_model']);
    expect(fns.filter((f) => f.pub).map((f) => f.proname)).toEqual([]);
    expect(await failure(as(null, `select * from ${S}.models`))).toMatch(/^42501/);
    expect(await failure(as(null, `select ${S}.touch_visit()`))).toMatch(/^42501/);
  });

  it("the signed-in role has the template's grants: usage, and every table's privileges", async () => {
    expect(await su(`select has_schema_privilege('authenticated', $1, 'usage') as u`, [S])).toEqual([{ u: true }]);
    for (const t of ['models', 'shares', 'visits', 'share_blocks']) {
      for (const p of ['select', 'insert', 'update', 'delete']) {
        expect(await su(`select has_table_privilege('authenticated', $1, $2) as g`, [`${S}.${t}`, p]), `${t} ${p}`).toEqual([{ g: true }]);
      }
    }
  });

  it('every security definer function has search_path set to the empty string', async () => {
    const rows = await su<{ proname: string; proconfig: string[] | null }>(
      `select p.proname, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.prosecdef`,
      [S],
    );
    expect(rows.length).toBeGreaterThanOrEqual(13);
    for (const r of rows) expect(r.proconfig, r.proname).toEqual(['search_path=""']);
  });

  it("user B sees none of A's rows in models, shares, visits and share_blocks, and changes none of them", async () => {
    const m = await newModel(A, 'A secret');
    await share(A, m);
    await as(A, `select ${S}.touch_visit()`);
    // A row of A's in share_blocks, as an admin's block makes it.
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [A]);
    try {
      for (const t of ['models', 'shares', 'visits', 'share_blocks']) {
        expect(await as(B, `select * from ${S}.${t} where user_id = $1`, [A]), t).toEqual([]);
        expect((await as(A, `select * from ${S}.${t} where user_id = $1`, [A])).length, t).toBe(1);
        const upd = await inTx(B, async (tx) => (await tx.query(`update ${S}.${t} set user_id = user_id where user_id = $1`, [A])).affectedRows);
        expect(upd, `${t} update`).toBe(0);
        const del = await inTx(B, async (tx) => (await tx.query(`delete from ${S}.${t} where user_id = $1`, [A])).affectedRows);
        expect(del, `${t} delete`).toBe(0);
      }
      // A blocked person's own update and delete of their share_blocks row change 0 rows (AC-22's fourth case).
      expect(await inTx(A, async (tx) => (await tx.query(`update ${S}.share_blocks set blocked_at = now() where user_id = $1`, [A])).affectedRows)).toBe(0);
      expect(await inTx(A, async (tx) => (await tx.query(`delete from ${S}.share_blocks where user_id = $1`, [A])).affectedRows)).toBe(0);
      expect(await su(`select count(*)::int as n from ${S}.share_blocks where user_id = $1`, [A])).toEqual([{ n: 1 }]);
      // Nor do A's own update and delete of A's visit (no write policy; touch_visit writes it).
      expect(await inTx(A, async (tx) => (await tx.query(`delete from ${S}.visits where user_id = $1`, [A])).affectedRows)).toBe(0);
    } finally {
      await su(`delete from ${S}.share_blocks where user_id = $1`, [A]);
      await su(`delete from ${S}.models where user_id = $1`, [A]);
    }
  });
});

describe('AC-20: the models table', () => {
  it('a name is 1 to 60 characters without control characters', async () => {
    expect(await failure(newModel(B, ''))).toMatch(/^23514/);
    expect(await failure(newModel(B, 'x'.repeat(61)))).toMatch(/^23514/);
    expect(await failure(newModel(B, 'two\nlines'))).toMatch(/^23514/);
    expect(await failure(newModel(B, 'tab\there'))).toMatch(/^23514/);
    const ok = await newModel(B, 'y'.repeat(60));
    expect(ok).toMatch(/^[0-9a-f-]{36}$/);
    await as(B, `delete from ${S}.models where id = $1`, [ok]);
  });

  it('source_kind is sample, vox, picture or drawn', async () => {
    for (const k of ['sample', 'vox', 'picture', 'drawn']) {
      const id = (await as<{ id: string }>(B, `insert into ${S}.models (name, source_kind, voxels) values ('k', $1, 'v') returning id`, [k]))[0].id;
      await as(B, `delete from ${S}.models where id = $1`, [id]);
    }
    expect(await failure(as(B, `insert into ${S}.models (name, source_kind, voxels) values ('k', 'stl', 'v')`))).toMatch(/^23514/);
  });

  it('has no width, depth or height column', async () => {
    const cols = (await su<{ c: string }>(`select column_name as c from information_schema.columns where table_schema = $1 and table_name = 'models' order by ordinal_position`, [S])).map((r) => r.c);
    expect(cols).toEqual(['id', 'user_id', 'name', 'source_kind', 'voxels', 'bricks', 'settings', 'metrics', 'created_at', 'updated_at']);
  });

  it('voxels is at most 150,000 characters and bricks at most 300,000', async () => {
    const ok = await newModel(B, 'big', { voxels: 'v'.repeat(150_000), bricks: 'b'.repeat(300_000) });
    await as(B, `delete from ${S}.models where id = $1`, [ok]);
    expect(await failure(newModel(B, 'big', { voxels: 'v'.repeat(150_001) }))).toMatch(/^23514.*models_voxels_check/);
    expect(await failure(newModel(B, 'big', { bricks: 'b'.repeat(300_001) }))).toMatch(/^23514.*models_bricks_check/);
  });

  it('settings and metrics are each a JSON object of at most 1,000 bytes: a 2,000-byte object and an array are refused', async () => {
    const small = JSON.stringify({ seed: 1, effort: 'normal', engine: 1 });
    const id = await newModel(B, 'json', { settings: small, metrics: JSON.stringify({ bricks: 3, verdict: 'Holds together' }) });
    await as(B, `delete from ${S}.models where id = $1`, [id]);
    const big = JSON.stringify({ note: 'z'.repeat(2000) });
    expect(big.length).toBeGreaterThanOrEqual(2000);
    for (const col of ['settings', 'metrics']) {
      expect(await failure(newModel(B, 'json', { [col]: big })), col).toMatch(new RegExp(`^23514.*models_${col}_check`));
      expect(await failure(newModel(B, 'json', { [col]: '[1,2]' })), col).toMatch(new RegExp(`^23514.*models_${col}_check`));
      expect(await failure(newModel(B, 'json', { [col]: '"text"' })), col).toMatch(/^23514/);
    }
  });

  it('a 31st model for one person is refused with the page\'s sentence; another person is not counted', async () => {
    for (let i = 0; i < 30; i += 1) await newModel(C, `m${i}`);
    expect(await failure(newModel(C, 'one too many'))).toBe('P0001 You have 30 saved models. Delete one to save another.');
    // B can still save.
    const b = await newModel(B, 'mine');
    await as(B, `delete from ${S}.models where id = $1`, [b]);
    // One deleted, one saved.
    await as(C, `delete from ${S}.models where id = (select id from ${S}.models where name = 'm0')`);
    await newModel(C, 'fits again');
    await su(`delete from ${S}.models where user_id = $1`, [C]);
  });

  it('an owner updates only name, voxels, bricks, settings and metrics; the database sets updated_at', async () => {
    const id = await newModel(B, 'resize me');
    const before = (await as<{ created_at: string; updated_at: string }>(B, `select created_at, updated_at from ${S}.models where id = $1`, [id]))[0];
    // A resized model saves over its row: the layer text holds the size.
    const n = await inTx(B, async (tx) =>
      (await tx.query(`update ${S}.models set name = 'resized', voxels = 'layer 0\n11\n11\n', bricks = '0,0,0,2,2,1', settings = '{"seed":2}', metrics = '{"bricks":1}', updated_at = '2000-01-01' where id = $1`, [id])).affectedRows,
    );
    expect(n).toBe(1);
    const after = (await as<{ name: string; updated_at: Date; created_at: Date }>(B, `select name, updated_at, created_at from ${S}.models where id = $1`, [id]))[0];
    expect(after.name).toBe('resized');
    expect(after.updated_at.getFullYear()).toBeGreaterThan(2000);
    expect(after.created_at).toEqual(before.created_at);
    for (const [col, val] of [
      ['id', "'00000000-0000-4000-8000-000000000999'"],
      ['user_id', `'${C}'`],
      ['source_kind', "'vox'"],
      ['created_at', "'2001-01-01'"],
    ]) {
      expect(await failure(as(B, `update ${S}.models set ${col} = ${val} where id = $1`, [id])), col).toBe('P0001 Only the name, voxels, bricks, settings and metrics of a model can change.');
    }
    // A row cannot be made for someone else either.
    expect(await failure(as(B, `insert into ${S}.models (user_id, name, source_kind, voxels) values ($1, 'x', 'sample', 'v')`, [C]))).toMatch(/^42501/);
    // created_at and updated_at sent on insert are the database's.
    const t = (await as<{ c: Date }>(B, `insert into ${S}.models (name, source_kind, voxels, created_at, updated_at) values ('t', 'drawn', 'v', '2000-01-01', '2000-01-01') returning created_at as c`))[0].c;
    expect(t.getFullYear()).toBeGreaterThan(2000);
    await su(`delete from ${S}.models where user_id = $1`, [B]);
  });
});

describe('AC-21: sharing', () => {
  it('share_model works for the owner alone and gives 16 hexadecimal characters, the same on a second call', async () => {
    const m = await newModel(A, 'Shared castle');
    const code = await share(A, m);
    expect(code).toMatch(/^[0-9a-f]{16}$/);
    expect(await share(A, m)).toBe(code);
    // A stranger can neither share nor unshare it.
    expect(await failure(share(B, m))).toMatch(/^42501/);
    expect(await failure(as(B, `select ${S}.unshare_model($1)`, [m]))).toMatch(/^42501/);
    // A model that does not exist gets the same answer.
    expect(await failure(share(A, uid(0x999)))).toMatch(/^42501/);
    expect(await failure(as(null, `select ${S}.share_model($1)`, [m]))).toMatch(/^42501/);
    // Two models get two codes.
    const m2 = await newModel(A, 'Second');
    expect(await share(A, m2)).not.toBe(code);
    await su(`delete from ${S}.models where user_id = $1`, [A]);
  });

  it('the code is made by extensions.gen_random_bytes(8), encoded as hex', () => {
    expect(codeOnly(MIGRATION)).toContain("pg_catalog.encode(extensions.gen_random_bytes(8), '')");
    expect(MIGRATION).toContain("pg_catalog.encode(extensions.gen_random_bytes(8), 'hex')");
  });

  it('shared_model answers anon and signed-in people with the name, voxels, bricks, metrics, settings and created time only', async () => {
    const m = await newModel(A, 'Tower', { bricks: '0,0,0,1,1,1', settings: '{"seed":1}', metrics: '{"bricks":1}' });
    const code = await share(A, m);
    for (const who of [null, B, A]) {
      const rows = await shared(code, who);
      expect(rows).toHaveLength(1);
      expect(Object.keys(rows[0]).sort()).toEqual(['bricks', 'created_at', 'metrics', 'name', 'settings', 'voxels']);
      expect(rows[0]).toMatchObject({ name: 'Tower', voxels: 'layer 0\n1\n', bricks: '0,0,0,1,1,1', settings: { seed: 1 }, metrics: { bricks: 1 } });
      expect(JSON.stringify(rows[0])).not.toContain(A);
      expect(JSON.stringify(rows[0])).not.toContain(m);
      expect(JSON.stringify(rows[0])).not.toContain('a@example.com');
    }
    // An unknown code, and a code in a wrong shape: no row and no error.
    expect(await shared('0123456789abcdef')).toEqual([]);
    expect(await shared("' or 1=1 --")).toEqual([]);
    expect(await shared('x'.repeat(10_000))).toEqual([]);
    // Unshared: no row; unshare_model says whether there was a share.
    expect(await as(A, `select ${S}.unshare_model($1) as r`, [m])).toEqual([{ r: true }]);
    expect(await shared(code)).toEqual([]);
    expect(await as(A, `select ${S}.unshare_model($1) as r`, [m])).toEqual([{ r: false }]);
    // Shared again: a new code; the model deleted: its code answers nothing.
    const again = await share(A, m);
    expect(again).not.toBe(code);
    await as(A, `delete from ${S}.models where id = $1`, [m]);
    expect(await shared(again)).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.shares where code = $1`, [again])).toEqual([{ n: 0 }]);
  });

  it('a person with a share_blocks row cannot share any model, and their shares answer nothing (a share made during a block too)', async () => {
    const m1 = await newModel(BLOCKED, 'One');
    const m2 = await newModel(BLOCKED, 'Two');
    const c1 = await share(BLOCKED, m1);
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [BLOCKED]);
    expect(await shared(c1)).toEqual([]);
    expect(await failure(share(BLOCKED, m1))).toBe('P0001 Sharing is switched off for your account.');
    expect(await failure(share(BLOCKED, m2))).toBe('P0001 Sharing is switched off for your account.');
    // A share made while the block was being made (inserted as the migration role) answers nothing either.
    await su(`insert into ${S}.shares (code, model_id, user_id) values ('00000000000000b2', $1, $2)`, [m2, BLOCKED]);
    expect(await shared('00000000000000b2')).toEqual([]);
    await su(`delete from ${S}.share_blocks where user_id = $1`, [BLOCKED]);
    await su(`delete from ${S}.models where user_id = $1`, [BLOCKED]);
  });

  it('direct inserts into shares and share_blocks are refused: there is no insert policy', async () => {
    const m = await newModel(A, 'Direct');
    expect(await failure(as(A, `insert into ${S}.shares (code, model_id) values ('aaaaaaaaaaaaaaaa', $1)`, [m]))).toMatch(/^42501.*row-level security/);
    expect(await failure(as(A, `insert into ${S}.share_blocks (user_id) values ($1)`, [A]))).toMatch(/^42501.*row-level security/);
    expect(await failure(as(null, `insert into ${S}.shares (code, model_id, user_id) values ('aaaaaaaaaaaaaaaa', $1, $2)`, [m, A]))).toMatch(/^42501/);
    await su(`delete from ${S}.models where user_id = $1`, [A]);
  });
});

describe('AC-22: the remaining functions', () => {
  it('every table with a person\'s rows has a foreign key to auth.users(id) with on delete cascade', async () => {
    const rows = await su<{ table_name: string; column_name: string; confdeltype: string }>(
      `select c.conrelid::regclass::text as table_name, a.attname as column_name, c.confdeltype
       from pg_constraint c
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
       where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.connamespace = $1::regnamespace
       order by 1`,
      [S],
    );
    expect(rows).toEqual([
      { table_name: `${S}.models`, column_name: 'user_id', confdeltype: 'c' },
      { table_name: `${S}.share_blocks`, column_name: 'user_id', confdeltype: 'c' },
      { table_name: `${S}.shares`, column_name: 'user_id', confdeltype: 'c' },
      { table_name: `${S}.visits`, column_name: 'user_id', confdeltype: 'c' },
    ]);
  });

  it('the account\'s deletion takes every row, the sharing block too', async () => {
    const X = uid(0x77);
    await su('insert into auth.users (id, email) values ($1, $2)', [X, 'x@example.com']);
    const m = await newModel(X, 'Gone');
    await share(X, m);
    await as(X, `select ${S}.touch_visit()`);
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [X]);
    await su('delete from auth.users where id = $1', [X]);
    for (const t of ['models', 'shares', 'visits', 'share_blocks']) expect(await su(`select count(*)::int as n from ${S}.${t} where user_id = $1`, [X]), t).toEqual([{ n: 0 }]);
  });

  it("delete_my_data() removes the caller's models, shares and visit, keeps their share_blocks row, and nothing of another's", async () => {
    const mine = [await newModel(B, 'b1'), await newModel(B, 'b2')];
    await share(B, mine[0]);
    await as(B, `select ${S}.touch_visit()`);
    const theirs = await newModel(C, 'c1');
    const theirCode = await share(C, theirs);
    await as(C, `select ${S}.touch_visit()`);
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [B]);
    expect(await as(B, `select * from ${S}.delete_my_data()`)).toEqual([{ models: 2, shares: 1 }]);
    for (const t of ['models', 'shares', 'visits']) expect(await su(`select count(*)::int as n from ${S}.${t} where user_id = $1`, [B]), t).toEqual([{ n: 0 }]);
    expect(await su(`select count(*)::int as n from ${S}.share_blocks where user_id = $1`, [B])).toEqual([{ n: 1 }]);
    expect(await su(`select count(*)::int as n from ${S}.models where user_id = $1`, [C])).toEqual([{ n: 1 }]);
    expect(await shared(theirCode)).toHaveLength(1);
    expect(await su(`select count(*)::int as n from ${S}.visits where user_id = $1`, [C])).toEqual([{ n: 1 }]);
    // Nothing to delete: zeros. A visitor: refused.
    expect(await as(B, `select * from ${S}.delete_my_data()`)).toEqual([{ models: 0, shares: 0 }]);
    expect(await failure(as(null, `select * from ${S}.delete_my_data()`))).toMatch(/^42501/);
    await su(`delete from ${S}.share_blocks where user_id = $1`, [B]);
    await su(`delete from ${S}.models where user_id = $1`, [C]);
    await su(`delete from ${S}.visits where user_id = $1`, [C]);
  });

  it('touch_visit() upserts the caller\'s row and moves last_seen at most once an hour', async () => {
    await as(A, `select ${S}.touch_visit()`);
    const first = (await su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [A]))[0];
    await as(A, `select ${S}.touch_visit()`);
    expect((await su(`select last_seen from ${S}.visits where user_id = $1`, [A]))[0]).toEqual({ last_seen: first.last_seen });
    // 59 minutes later: unchanged. 61 minutes later: moved, and first_seen kept.
    await su(`update ${S}.visits set last_seen = now() - interval '59 minutes', first_seen = now() - interval '2 days' where user_id = $1`, [A]);
    const at59 = (await su<{ last_seen: Date }>(`select last_seen from ${S}.visits where user_id = $1`, [A]))[0].last_seen;
    await as(A, `select ${S}.touch_visit()`);
    expect((await su<{ last_seen: Date }>(`select last_seen from ${S}.visits where user_id = $1`, [A]))[0].last_seen).toEqual(at59);
    await su(`update ${S}.visits set last_seen = now() - interval '61 minutes' where user_id = $1`, [A]);
    await as(A, `select ${S}.touch_visit()`);
    const moved = (await su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen, now() as now from ${S}.visits where user_id = $1`, [A]))[0];
    expect(moved.last_seen.getTime()).toBeGreaterThan(at59.getTime() + 50 * 60 * 1000);
    expect(Date.now() - moved.first_seen.getTime()).toBeGreaterThan(24 * 3600 * 1000);
    expect(await su(`select count(*)::int as n from ${S}.visits where user_id = $1`, [A])).toEqual([{ n: 1 }]);
    await su(`delete from ${S}.visits where user_id = $1`, [A]);
  });

  it('is_admin() is true only for a user in platform.admins', async () => {
    expect(await as(ADM, `select ${S}.is_admin() as a`)).toEqual([{ a: true }]);
    expect(await as(A, `select ${S}.is_admin() as a`)).toEqual([{ a: false }]);
    expect(await failure(as(null, `select ${S}.is_admin()`))).toMatch(/^42501/);
  });

  it('each of the four admin functions raises 42501 for a non-admin and for a visitor', async () => {
    for (const call of [`select * from ${S}.admin_users()`, `select * from ${S}.admin_shares()`, `select ${S}.admin_block_share('0123456789abcdef')`, `select ${S}.admin_unblock('${A}')`]) {
      expect(await failure(as(A, call)), call).toMatch(/^42501/);
      expect(await failure(as(null, call)), call).toMatch(/^42501/);
    }
  });

  it('admin_users() lists everyone with a visit, a model or a block, newest last-seen first, with the name from profiles, else the sign-in', async () => {
    // A: profile name, visited now. B: the sign-in's own name, visited a day ago. LONER: a model and no visit. BLOCKED: a block alone.
    await as(A, `select ${S}.touch_visit()`);
    await as(B, `select ${S}.touch_visit()`);
    await su(`update ${S}.visits set last_seen = now() - interval '1 day', first_seen = now() - interval '3 days' where user_id = $1`, [B]);
    const lm = await newModel(LONER, 'Lonely');
    await share(LONER, lm);
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [BLOCKED]);
    const rows = await as<Record<string, unknown>>(ADM, `select * from ${S}.admin_users()`);
    expect(rows.map((r) => r.email)).toEqual(['a@example.com', 'b@example.com', 'blocked@example.com', 'loner@example.com']);
    expect(Object.keys(rows[0]).sort()).toEqual(['email', 'first_seen', 'last_seen', 'models', 'name', 'shares', 'sharing_blocked', 'user_id']);
    expect(rows[0]).toMatchObject({ user_id: A, name: 'Ann', models: 0, shares: 0, sharing_blocked: false });
    expect(rows[1]).toMatchObject({ user_id: B, name: 'Bo' });
    expect(rows[2]).toMatchObject({ user_id: BLOCKED, first_seen: null, last_seen: null, models: 0, sharing_blocked: true });
    expect(rows[3]).toMatchObject({ user_id: LONER, first_seen: null, last_seen: null, models: 1, shares: 1, sharing_blocked: false });
    await su(`delete from ${S}.share_blocks where user_id = $1`, [BLOCKED]);
    await su(`delete from ${S}.models where user_id = $1`, [LONER]);
    await su(`delete from ${S}.visits`);
  });

  it('a blocked person who used "Delete all my data" is still listed, and can be allowed again', async () => {
    const m = await newModel(BLOCKED, 'Rude');
    const code = await share(BLOCKED, m);
    expect(await blockShare(code)).toBe(true);
    await as(BLOCKED, `select * from ${S}.delete_my_data()`);
    const rows = await as<Record<string, unknown>>(ADM, `select * from ${S}.admin_users()`);
    expect(rows).toContainEqual(expect.objectContaining({ user_id: BLOCKED, sharing_blocked: true, models: 0 }));
    expect(await unblock(BLOCKED)).toBe(true);
    expect(await as<Record<string, unknown>>(ADM, `select * from ${S}.admin_users()`)).not.toContainEqual(expect.objectContaining({ user_id: BLOCKED }));
  });

  it('admin_shares() lists code, model name, owner email and created time, and no share of a blocked person', async () => {
    const a = await newModel(A, 'Ann model');
    const ca = await share(A, a);
    const b = await newModel(B, 'Bo model');
    const cb = await share(B, b);
    await su(`insert into ${S}.share_blocks (user_id) values ($1)`, [B]);
    // B's share made during a race (as the migration role): hidden while B is blocked.
    const rows = await as<Record<string, unknown>>(ADM, `select * from ${S}.admin_shares()`);
    expect(rows.map((r) => r.code)).toEqual([ca]);
    expect(Object.keys(rows[0]).sort()).toEqual(['code', 'created_at', 'model_name', 'owner_email']);
    expect(rows[0]).toMatchObject({ code: ca, model_name: 'Ann model', owner_email: 'a@example.com' });
    expect(cb).toMatch(/^[0-9a-f]{16}$/);
    await su(`delete from ${S}.share_blocks where user_id = $1`, [B]);
    await su(`delete from ${S}.models where user_id in ($1, $2)`, [A, B]);
  });

  it('case 1: a person with two shared models, one code blocked: both codes answer nothing, admin_shares lists neither, and their sharing is off', async () => {
    const m1 = await newModel(C, 'c-one');
    const m2 = await newModel(C, 'c-two');
    const c1 = await share(C, m1);
    const c2 = await share(C, m2);
    expect(await blockShare(c1)).toBe(true);
    expect(await shared(c1)).toEqual([]);
    expect(await shared(c2)).toEqual([]);
    const listed = (await as<{ code: string }>(ADM, `select code from ${S}.admin_shares()`)).map((r) => r.code);
    expect(listed).not.toContain(c1);
    expect(listed).not.toContain(c2);
    // admin_block_share deleted every share of the owner, not only the code's (review r3, S3-1).
    expect(await su(`select count(*)::int as n from ${S}.shares where user_id = $1`, [C])).toEqual([{ n: 0 }]);
    expect(await su(`select count(*)::int as n from ${S}.share_blocks where user_id = $1`, [C])).toEqual([{ n: 1 }]);
    expect(await failure(share(C, m1))).toBe('P0001 Sharing is switched off for your account.');
  });

  it('case 2: a second admin_block_share for a person already blocked succeeds and deletes the share a race left; after admin_unblock that code answers nothing', async () => {
    // C is blocked from case 1. A share made in a race, inserted as the migration role.
    const m = (await su<{ id: string }>(`select id from ${S}.models where user_id = $1 order by name limit 1`, [C]))[0].id;
    await su(`insert into ${S}.shares (code, model_id, user_id) values ('00000000000000c2', $1, $2)`, [m, C]);
    expect(await blockShare('00000000000000c2')).toBe(true);
    expect(await su(`select count(*)::int as n from ${S}.shares where user_id = $1`, [C])).toEqual([{ n: 0 }]);
    expect(await su(`select count(*)::int as n from ${S}.share_blocks where user_id = $1`, [C])).toEqual([{ n: 1 }]);
    // The variant (S3-1): another race share during the block survives no unblock.
    await su(`insert into ${S}.shares (code, model_id, user_id) values ('00000000000000c3', $1, $2)`, [m, C]);
    expect(await shared('00000000000000c3')).toEqual([]);
    expect(await unblock(C)).toBe(true);
    expect(await shared('00000000000000c3')).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.shares where user_id = $1`, [C])).toEqual([{ n: 0 }]);
  });

  it('case 3: after admin_unblock the old codes still answer nothing, the person has no shares row, and share_model gives a new code', async () => {
    const m1 = await newModel(B, 'b-one');
    const m2 = await newModel(B, 'b-two');
    const c1 = await share(B, m1);
    const c2 = await share(B, m2);
    expect(await blockShare(c2)).toBe(true);
    expect(await unblock(B)).toBe(true);
    expect(await shared(c1)).toEqual([]);
    expect(await shared(c2)).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.shares where user_id = $1`, [B])).toEqual([{ n: 0 }]);
    expect(await su(`select count(*)::int as n from ${S}.share_blocks where user_id = $1`, [B])).toEqual([{ n: 0 }]);
    const fresh = await share(B, m1);
    expect(fresh).toMatch(/^[0-9a-f]{16}$/);
    expect([c1, c2]).not.toContain(fresh);
    expect(await shared(fresh)).toHaveLength(1);
    // An unblock of a person with no block says so, and changes nothing.
    expect(await unblock(B)).toBe(false);
    expect(await shared(fresh)).toHaveLength(1);
    await su(`delete from ${S}.models where user_id in ($1, $2)`, [B, C]);
  });

  it('admin_block_share of an unknown code changes nothing and returns false', async () => {
    const m = await newModel(A, 'kept');
    const code = await share(A, m);
    const before = await su(`select * from ${S}.share_blocks`);
    expect(await blockShare('ffffffffffffffff')).toBe(false);
    expect(await su(`select * from ${S}.share_blocks`)).toEqual(before);
    expect(await shared(code)).toHaveLength(1);
    await su(`delete from ${S}.models where user_id = $1`, [A]);
  });

  it('the fourth case, a blocked person\'s own update and delete of their share_blocks row, is AC-19\'s test above (review r3, S3-4 (b))', () => {
    expect(true).toBe(true);
  });
});

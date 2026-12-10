/**
 * Migration 0001 on a real Postgres (PGlite, in process): AC-25 (the schema,
 * RLS, the seeds, check-schema's own stranger query, no view, the grants),
 * AC-26 (every function and trigger, with its success case and each refusal
 * it names, acting as user A, user B, a visitor, an admin and the hub's anon
 * role with the key), AC-27 (the foreign keys and an account deleted), and
 * SPEC's open item S3-5 (a) to (f). Supabase's own pieces are stood in for by
 * the same names, as in tagging-doctor's and heard-as-check's schema tests:
 * the roles anon and authenticated, auth.users, auth.uid() reading the
 * request's claims, and platform.admins.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.join(HERE, '..', 'supabase', 'migrations');
// Each migration file in its order; each runs once in production (platform.migrations records it).
const migrationFiles = fs
  .readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
const migration = migrationFiles.join('\n');

const S = 'app_bot_ladder';
// moderation_locks from migration 0002 (CR-7, AC-93).
const TABLES = ['bot_versions', 'bots', 'entries', 'ladder_members', 'ladders', 'matches', 'moderation_locks', 'players', 'replays', 'rounds', 'runner_keys', 'saved_replays', 'visits'];
const HUMAN = '00000000-0000-4000-a000-000000000001';
const AGENT = '00000000-0000-4000-a000-000000000002';
const HOUSE_VERSION = { idle: '00000000-0000-4000-c000-000000000001', rusher: '00000000-0000-4000-c000-000000000002', turtler: '00000000-0000-4000-c000-000000000003', scout: '00000000-0000-4000-c000-000000000004' };

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const A = uid(0xa);
const B = uid(0xb);
const C = uid(0xc); // a stranger: signed in, owns nothing
const T = uid(0x7); // a teacher
const ST = uid(0x5); // a student
const ADM = uid(0xad);
const KEY = 'runner-key-for-tests-0123456789abcdef';
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

const SUPABASE_STAND_IN = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
`;

let db: PGlite;

type Who = string | null;
async function inTx<T>(who: Who, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
    return fn(tx);
  });
}
/** Runs SQL as a signed-in person, or as anon (a visitor, or the hub) when `who` is null. */
async function as<R = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []): Promise<R[]> {
  return inTx(who, async (tx) => (await tx.query<R>(sql, params)).rows);
}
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
const one = async <R = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []): Promise<R> => (await as<R>(who, sql, params))[0];

async function newBot(who: string, name: string, share = false): Promise<string> {
  return (await one<{ id: string }>(who, `insert into ${S}.bots (name, share_source) values ($1, $2) returning id`, [name, share])).id;
}
async function newVersion(who: string, bot: string, source = `function onTick(view, api) { /* ${Math.random()} */ }`): Promise<string> {
  return (await one<{ id: string }>(who, `insert into ${S}.bot_versions (bot_id, source) values ($1, $2) returning id`, [bot, source])).id;
}
async function enter(who: string, ladder: string, version: string, note: string | null = null): Promise<string> {
  return (await one<{ e: string }>(who, `select ${S}.enter_ladder($1, $2, $3) as e`, [ladder, version, note])).e;
}
async function newClass(who: string, name: string): Promise<{ ladder_id: string; join_code: string }> {
  return one(who, `select * from ${S}.create_class_ladder($1)`, [name]);
}
async function startRound(ladder: string, key = KEY) {
  return (await one<{ r: { round_id: string; entries: { entry_id: string; version_id: string; rating: number; house_key: string | null; source: string | null }[] } }>(null, `select ${S}.start_round_with_key($1, $2, 6) as r`, [key, ladder])).r;
}
async function record(round: string, a: string, b: string, opts: { map?: string; aFirst?: boolean; winner?: string; replay?: unknown; key?: string } = {}) {
  return (
    await one<{ r: string }>(null, `select ${S}.record_match_with_key($1, $2, $3, $4, $5, 7, $6, $7, 1200, null, $8) as r`, [
      opts.key ?? KEY,
      round,
      a,
      b,
      opts.map ?? 'open-field',
      opts.aFirst ?? true,
      opts.winner ?? 'a',
      opts.replay === undefined ? { v: 1 } : opts.replay,
    ])
  ).r;
}
async function finish(round: string, results: unknown[], key = KEY) {
  return (await one<{ r: Record<string, number> }>(null, `select ${S}.finish_round_with_key($1, $2, $3) as r`, [key, round, JSON.stringify(results)])).r;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STAND_IN);
  // Each file is applied twice in turn (0001 twice, as AC-25 asks, then 0002 twice, ...): a later file may change
  // what 0001 made (0003 adds a column to ladder_matches), so 0001 is not run again after it (D-158).
  for (const file of migrationFiles) {
    await db.exec(file);
    await db.exec(file);
  }
  for (const [id, email] of [[A, 'a@example.com'], [B, 'b@example.com'], [C, 'c@example.com'], [T, 't@example.com'], [ST, 's@example.com'], [ADM, 'admin@example.com']]) {
    await su('insert into auth.users (id, email) values ($1, $2)', [id, email]);
  }
  await su('insert into platform.admins (user_id) values ($1)', [ADM]);
  await as(ADM, `select ${S}.register_runner_key($1)`, [sha(KEY)]);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe('AC-25: the schema, row level security, the seeds and the grants', () => {
  it('creates every table of section 5 with row level security on (applied twice in beforeAll), and no view', async () => {
    const rows = await su<{ name: string; rls: boolean; forced: boolean }>(
      `select c.relname as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind in ('r', 'p') order by 1`,
      [S],
    );
    expect(rows.map((r) => r.name)).toEqual(TABLES);
    for (const r of rows) {
      expect(r.rls, r.name).toBe(true);
      expect(r.forced, `${r.name}: forced RLS would stop delete_hintwise_data`).toBe(false);
    }
    expect(await su(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind in ('v', 'm')`, [S])).toEqual([]);
  });

  it('seeds the two public ladders, one bot and one version per house bot with no source, and the anchors in both ladders', async () => {
    expect(await su(`select id, kind, track from ${S}.ladders where kind = 'public' order by track`)).toEqual([
      { id: AGENT, kind: 'public', track: 'agent' },
      { id: HUMAN, kind: 'public', track: 'human' },
    ]);
    expect(await su(`select b.house_key, b.owner_id, v.id, v.version, v.source from ${S}.bots b join ${S}.bot_versions v on v.bot_id = b.id where b.house_key is not null order by 1`)).toEqual([
      { house_key: 'idle', owner_id: null, id: HOUSE_VERSION.idle, version: 1, source: null },
      { house_key: 'rusher', owner_id: null, id: HOUSE_VERSION.rusher, version: 1, source: null },
      { house_key: 'scout', owner_id: null, id: HOUSE_VERSION.scout, version: 1, source: null },
      { house_key: 'turtler', owner_id: null, id: HOUSE_VERSION.turtler, version: 1, source: null },
    ]);
    for (const l of [HUMAN, AGENT]) {
      const anchors = await su<{ house_key: string; status: string }>(`select b.house_key, e.status from ${S}.entries e join ${S}.bots b on b.id = e.bot_id where e.ladder_id = $1 and e.owner_id is null order by 1`, [l]);
      expect(anchors).toEqual([
        { house_key: 'rusher', status: 'active' },
        { house_key: 'scout', status: 'active' },
        { house_key: 'turtler', status: 'active' },
      ]);
    }
    // Idle is for practice only and is in no ladder (AC-51's database part).
    expect(await su(`select 1 from ${S}.entries where version_id = $1`, [HOUSE_VERSION.idle])).toEqual([]);
  });

  // The platform's script is not in the pisan-labs mirror (this folder alone).
  it.skipIf(!fs.existsSync('../platform/supabase-admin.mjs'))("check-schema's own stranger query (strangerSql) sees 0 rows in every table, on the seeded schema with a fixture user's shared source", async () => {
    const bot = await newBot(A, 'Shared fixture', true);
    await newVersion(A, bot);
    await as(A, `insert into ${S}.players (handle) values ('ann_fixture') on conflict do nothing`);
    process.env.SUPABASE_ADMIN_NO_RUN = '1';
    const admin = (await import('../../platform/supabase-admin.mjs' as string)) as { strangerSql: (schema: string, uid: string) => string; queryResult: (r: unknown) => unknown };
    const results = await db.exec(`${admin.strangerSql(S, uid(0xfff))}\ncommit;`);
    const visible = admin.queryResult(results.map((r) => r.rows).flat()) as Record<string, number>;
    // Since 0004 (CR-27) authenticated has column grants on ladders, not a table grant; since the platform's #57 the
    // query lists a table with column grants too, so ladders is counted (0 rows). The direct count below says the same.
    expect(Object.keys(visible).sort()).toEqual(['bot_versions', 'bots', 'entries', 'ladder_members', 'ladders', 'players', 'saved_replays', 'visits']);
    for (const [t, n] of Object.entries(visible)) expect(n, t).toBe(0);
    expect(await as(uid(0xfff), `select count(*)::int as n from ${S}.ladders`)).toEqual([{ n: 0 }]);
    // And there are real rows to hide.
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.bots`))[0].n)).toBeGreaterThan(4);
  });

  it('grants: public executes nothing, anon has schema usage and only the visitor and runner-key functions, authenticated the visitor, user and admin functions', async () => {
    const fns = await su<{ name: string; oid: number }>(`select p.proname as name, p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by 1`, [S]);
    const can = async (role: string) =>
      (await su<{ name: string }>(`select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and has_function_privilege($2, p.oid, 'EXECUTE') order by 1`, [S, role])).map((r) => r.name);
    const publicExec = await su(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
       where n.nspname = $1 and a.grantee = 0 and a.privilege_type = 'EXECUTE'`,
      [S],
    );
    expect(publicExec).toEqual([]);
    const visitor = ['house_bots', 'ladder_matches', 'match_replay', 'public_ladders', 'public_standings'];
    const keyFns = ['due_ladders_with_key', 'finish_round_with_key', 'record_match_with_key', 'start_round_with_key'];
    // class_join_code from migration 0004 (CR-27).
    const user = ['bot_source', 'class_join_code', 'class_members', 'class_standings', 'create_class_ladder', 'delete_class_ladder', 'delete_my_data', 'enter_ladder', 'join_ladder', 'ladder_rounds', 'remove_member', 'rotate_code', 'touch_visit', 'withdraw_entry'];
    // admin_locks and admin_unlock from migration 0002 (CR-7, AC-93).
    const adminFns = ['admin_hide', 'admin_ladders', 'admin_locks', 'admin_unlock', 'admin_users', 'is_admin', 'register_runner_key'];
    expect(await can('anon')).toEqual([...visitor, ...keyFns].sort());
    expect(await can('authenticated')).toEqual([...visitor, ...user, ...adminFns].sort());
    expect(fns.length).toBeGreaterThan(visitor.length + keyFns.length + user.length + adminFns.length);
    expect((await su<{ u: boolean }>(`select has_schema_privilege('anon', $1, 'USAGE') as u`, [S]))[0].u).toBe(true);
    expect((await su<{ u: boolean }>(`select has_schema_privilege('authenticated', $1, 'USAGE') as u`, [S]))[0].u).toBe(true);
    // anon reaches no table; authenticated has the table grants of build/DECISIONS.md and none on the hub's tables.
    for (const t of TABLES) {
      const [p] = await su<{ s: boolean; i: boolean; u: boolean; d: boolean }>(
        `select has_table_privilege('anon', $1, 'SELECT') or has_any_column_privilege('anon', $1, 'SELECT') as s, has_table_privilege('anon', $1, 'INSERT') as i,
           has_any_column_privilege('anon', $1, 'UPDATE') as u, has_table_privilege('anon', $1, 'DELETE') as d`,
        [`${S}.${t}`],
      );
      expect(p, t).toEqual({ s: false, i: false, u: false, d: false });
    }
    for (const t of ['rounds', 'matches', 'replays', 'runner_keys', 'moderation_locks']) {
      expect((await su<{ s: boolean }>(`select has_any_column_privilege('authenticated', $1, 'SELECT') as s`, [`${S}.${t}`]))[0].s, t).toBe(false);
    }
  });

  it('the security definer functions all have a fixed search_path', async () => {
    expect(
      await su(
        `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%')`,
        [S],
      ),
    ).toEqual([]);
  });
});

describe('AC-26: rows of one person, and what a visitor may do', () => {
  let aBot: string;
  let aVersion: string;
  let aSaved: string;
  let aEntry: string;
  beforeAll(async () => {
    aBot = await newBot(A, 'Private A');
    aVersion = await newVersion(A, aBot);
    aSaved = (await one<{ id: string }>(A, `insert into ${S}.saved_replays (label, replay) values ('A replay', '{"v":1}') returning id`)).id;
    aEntry = await enter(A, HUMAN, aVersion);
  });

  it("B cannot read or change A's private bot, version, saved replay or pending entry", async () => {
    expect(await as(B, `select * from ${S}.bots where id = $1`, [aBot])).toEqual([]);
    expect(await as(B, `select * from ${S}.bot_versions where id = $1`, [aVersion])).toEqual([]);
    expect(await as(B, `select * from ${S}.saved_replays where id = $1`, [aSaved])).toEqual([]);
    expect(await as(B, `select * from ${S}.entries where id = $1`, [aEntry])).toEqual([]);
    await as(B, `update ${S}.bots set name = 'taken' where id = $1`, [aBot]);
    await as(B, `delete from ${S}.bots where id = $1`, [aBot]);
    await as(B, `update ${S}.saved_replays set label = 'taken' where id = $1`, [aSaved]);
    await as(B, `delete from ${S}.saved_replays where id = $1`, [aSaved]);
    expect(await failure(as(B, `insert into ${S}.bot_versions (bot_id, source) values ($1, 'x')`, [aBot]))).toMatch(/row-level security|No such bot/);
    expect(await failure(as(B, `select ${S}.withdraw_entry($1)`, [aEntry]))).toMatch(/Not found/);
    expect(await su(`select name from ${S}.bots where id = $1`, [aBot])).toEqual([{ name: 'Private A' }]);
    expect(await su(`select label from ${S}.saved_replays where id = $1`, [aSaved])).toEqual([{ label: 'A replay' }]);
    expect(await su(`select status from ${S}.entries where id = $1`, [aEntry])).toEqual([{ status: 'pending' }]);
  });

  it('the owner reads their own entries and their reject reasons', async () => {
    await su(`update ${S}.entries set status = 'rejected', reject_reason = 'forfeited every match' where id = $1`, [aEntry]);
    expect(await as(A, `select id, status, reject_reason from ${S}.entries where id = $1`, [aEntry])).toEqual([{ id: aEntry, status: 'rejected', reject_reason: 'forfeited every match' }]);
    await su(`update ${S}.entries set status = 'withdrawn' where id = $1`, [aEntry]);
  });

  it('a visitor cannot write anything, or call a signed-in or admin function', async () => {
    for (const t of TABLES) expect(await failure(as(null, `insert into ${S}.${t} default values`)), t).toMatch(/permission denied/);
    for (const call of [
      `${S}.enter_ladder('${HUMAN}', '${aVersion}', null)`,
      `${S}.create_class_ladder('Visitors')`,
      `${S}.join_ladder('ABCDEFGH')`,
      `${S}.touch_visit()`,
      `${S}.delete_my_data()`,
      `${S}.bot_source('${aVersion}')`,
      `${S}.is_admin()`,
      `${S}.admin_users()`,
      `${S}.register_runner_key('${'a'.repeat(64)}')`,
    ]) {
      expect(await failure(as(null, `select ${call}`)), call).toMatch(/permission denied/);
    }
  });

  it('a signed-out caller of a signed-in function is told to sign in', async () => {
    // authenticated with no subject (a broken token) is refused by the function itself.
    const r = await failure(
      db.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query(`select ${S}.touch_visit()`);
      }),
    );
    expect(r).toMatch(/Sign in first/);
  });
});

describe('AC-26: the visitor functions', () => {
  it('public_ladders and house_bots list the seeds; public_standings shows the anchors with handles and names, never a source or a user id', async () => {
    expect(await as(null, `select id, track from ${S}.public_ladders()`)).toEqual([
      { id: AGENT, track: 'agent' },
      { id: HUMAN, track: 'human' },
    ]);
    expect((await as<{ house_key: string }>(null, `select house_key from ${S}.house_bots()`)).map((r) => r.house_key)).toEqual(['idle', 'rusher', 'scout', 'turtler']);
    const rows = await as<Record<string, unknown>>(null, `select * from ${S}.public_standings('agent')`);
    expect(rows.map((r) => r.bot_name)).toEqual(['Rusher', 'Scout and counter', 'Turtler']);
    expect(Object.keys(rows[0]).sort()).toEqual(['agent_note', 'bot_id', 'bot_name', 'draws', 'entry_id', 'handle', 'house', 'losses', 'rank', 'rating', 'rounds', 'status', 'version', 'version_id', 'wins']);
  });
});

describe('AC-26: the column guards and limits (S3-5 (d))', () => {
  it('an owner may change a bot\'s name and Share source only; track and the note are set by enter_ladder alone', async () => {
    const bot = await newBot(A, 'Guarded');
    await as(A, `update ${S}.bots set name = 'Guarded 2', share_source = true where id = $1`, [bot]);
    expect(await su(`select name, share_source from ${S}.bots where id = $1`, [bot])).toEqual([{ name: 'Guarded 2', share_source: true }]);
    for (const set of [`track = 'agent'`, `agent_note = 'x'`, `house_key = 'rusher'`, `owner_id = '${B}'`]) {
      expect(await failure(as(A, `update ${S}.bots set ${set} where id = $1`, [bot])), set).toMatch(/permission denied|Only the name/);
    }
    // An insert from the page cannot claim a house key, a track or a note, or another owner.
    const [row] = await as<Record<string, unknown>>(A, `insert into ${S}.bots (name, track, agent_note) values ('Sneaky', 'agent', 'n') returning owner_id, track, agent_note, house_key`).catch(() => [{ refused: true }]);
    expect(row).toEqual({ refused: true });
    const id = (await one<{ id: string; owner_id: string }>(A, `insert into ${S}.bots (name) values ('Plain') returning id, owner_id`)).id;
    expect(await su(`select owner_id, track, agent_note, house_key from ${S}.bots where id = $1`, [id])).toEqual([{ owner_id: A, track: null, agent_note: null, house_key: null }]);
    // The trigger also guards a column a grant would allow, should a later migration widen the grants.
    await su(`grant update (track) on ${S}.bots to authenticated`);
    expect(await failure(as(A, `update ${S}.bots set track = 'human' where id = $1`, [id]))).toMatch(/Only the name and Share source/);
    await su(`revoke update (track) on ${S}.bots from authenticated`);
  });

  it('a trigger sets version and source_sha256; an update of a version is refused; a source over 64 KB is refused', async () => {
    const bot = await newBot(B, 'Versions');
    const v1 = await newVersion(B, bot, 'function onTick() {}');
    const v2 = (await one<{ id: string }>(B, `insert into ${S}.bot_versions (bot_id, source, version, source_sha256) values ($1, 'function onTick() { 1 }', 77, 'forged') returning id`, [bot])).id;
    expect(await su(`select id, version, source_sha256 from ${S}.bot_versions where bot_id = $1 order by version`, [bot])).toEqual([
      { id: v1, version: 1, source_sha256: sha('function onTick() {}') },
      { id: v2, version: 2, source_sha256: sha('function onTick() { 1 }') },
    ]);
    expect(await failure(as(B, `update ${S}.bot_versions set source = 'changed' where id = $1`, [v1]))).toMatch(/permission denied/);
    expect(await failure(as(B, `delete from ${S}.bot_versions where id = $1`, [v1]))).toMatch(/permission denied/);
    expect(await failure(newVersion(B, bot, 'x'.repeat(65537)))).toMatch(/check constraint/);
    await newVersion(B, bot, 'x'.repeat(65536));
    expect(await failure(as(B, `insert into ${S}.bot_versions (bot_id, source) values ($1, null)`, [bot]))).toMatch(/needs a source/);
  });

  it('the limit triggers refuse the next row: 10 bots, 100 versions a bot, 20 versions a day, 50 saved replays', async () => {
    const P = uid(0x111);
    await su('insert into auth.users (id) values ($1)', [P]);
    for (let i = 0; i < 10; i++) await newBot(P, `bot ${i}`);
    expect(await failure(newBot(P, 'eleventh'))).toMatch(/at most 10 bots/);
    const [first] = await as<{ id: string }>(P, `select id from ${S}.bots order by created_at limit 1`);
    for (let i = 0; i < 20; i++) await newVersion(P, first.id);
    expect(await failure(newVersion(P, first.id))).toMatch(/at most 20 new versions a day/);
    // 100 a bot: the rows a day's limit would stop are written by the owner role, then the page's 101st is refused.
    const Q = uid(0x112);
    await su('insert into auth.users (id) values ($1)', [Q]);
    const qBot = await newBot(Q, 'many');
    await su(`insert into ${S}.bot_versions (bot_id, source) select $1, 'v' || g from generate_series(1, 100) g`, [qBot]);
    expect(await failure(newVersion(Q, qBot))).toMatch(/at most 100 versions/);
    for (let i = 0; i < 50; i++) await as(Q, `insert into ${S}.saved_replays (label, replay) values ($1, '{}')`, [`r${i}`]);
    expect(await failure(as(Q, `insert into ${S}.saved_replays (label, replay) values ('r50', '{}')`))).toMatch(/at most 50 saved replays/);
  });

  it('names, labels, handles and sizes are limited in the database', async () => {
    expect(await failure(newBot(A, ''))).toMatch(/check constraint/);
    expect(await failure(newBot(A, 'x'.repeat(41)))).toMatch(/check constraint/);
    expect(await failure(newBot(A, 'tab\tname'))).toMatch(/check constraint/);
    expect(await failure(as(A, `insert into ${S}.saved_replays (label, replay) values ('', '{}')`))).toMatch(/check constraint/);
    expect(await failure(as(A, `insert into ${S}.saved_replays (label, replay) values ($1, '{}')`, ['l'.repeat(81)]))).toMatch(/check constraint/);
    const big = JSON.stringify({ pad: 'x'.repeat(204_800) });
    expect(await failure(as(A, `insert into ${S}.saved_replays (label, replay) values ('big', $1)`, [big]))).toMatch(/check constraint/);
    for (const h of ['ab', 'a'.repeat(21), 'has space', 'émile']) expect(await failure(as(C, `insert into ${S}.players (handle) values ($1)`, [h])), h).toMatch(/check constraint/);
    await as(C, `insert into ${S}.players (handle) values ('Carol_1')`);
    expect(await failure(as(B, `insert into ${S}.players (handle) values ('carol_1')`))).toMatch(/duplicate key/);
    await as(C, `delete from ${S}.players`);
  });
});

describe('AC-26: entering ladders (enter_ladder, withdraw_entry) and the entry limits', () => {
  it('a pending entry; a newer version withdraws the old entry and starts at 1000; the same version twice is refused', async () => {
    const bot = await newBot(B, 'Climber');
    const v1 = await newVersion(B, bot);
    const e1 = await enter(B, HUMAN, v1);
    await su(`update ${S}.entries set rating = 1100 where id = $1`, [e1]);
    expect(await failure(enter(B, HUMAN, v1))).toMatch(/already entered/);
    const v2 = await newVersion(B, bot);
    const e2 = await enter(B, HUMAN, v2);
    expect(await as(B, `select id, status, rating::float as rating from ${S}.entries where bot_id = $1 order by created_at, status`, [bot])).toEqual([
      { id: e1, status: 'withdrawn', rating: 1100 },
      { id: e2, status: 'pending', rating: 1000 },
    ]);
    expect(await su(`select track from ${S}.bots where id = $1`, [bot])).toEqual([{ track: 'human' }]);
  });

  it('a bot is in one track only, and an agent entry needs a note of at most 500 characters', async () => {
    const human = await newBot(B, 'Human only');
    const hv = await newVersion(B, human);
    await enter(B, HUMAN, hv);
    expect(await failure(enter(B, AGENT, hv, 'agent X, 1 hour'))).toMatch(/one track only/);
    const agent = await newBot(B, 'Agent bot');
    const av = await newVersion(B, agent);
    expect(await failure(enter(B, AGENT, av))).toMatch(/needs a note/);
    expect(await failure(enter(B, AGENT, av, 'n'.repeat(501)))).toMatch(/needs a note/);
    await enter(B, AGENT, av, 'agent X, one hour, the skeleton and the docs');
    expect(await su(`select track, agent_note from ${S}.bots where id = $1`, [agent])).toEqual([{ track: 'agent', agent_note: 'agent X, one hour, the skeleton and the docs' }]);
    expect((await as<{ agent_note: string }>(null, `select agent_note from ${S}.public_standings('agent') where bot_name = 'Agent bot'`))[0].agent_note).toBe('agent X, one hour, the skeleton and the docs');
    expect(await failure(enter(A, HUMAN, av))).toMatch(/Not found/);
  });

  it('3 entries a person a ladder and 16 a ladder, counting pending and active only, house anchors excluded', async () => {
    const P = uid(0x113);
    await su('insert into auth.users (id) values ($1)', [P]);
    const versions: string[] = [];
    for (let i = 0; i < 4; i++) versions.push(await newVersion(P, await newBot(P, `three ${i}`)));
    const entries = [];
    for (let i = 0; i < 3; i++) entries.push(await enter(P, AGENT, versions[i], 'note'));
    expect(await failure(enter(P, AGENT, versions[3], 'note'))).toMatch(/at most 3 entries/);
    await su(`update ${S}.entries set status = 'rejected' where id = $1`, [entries[0]]);
    await enter(P, AGENT, versions[3], 'note');
    // Fill the agent ladder to 16 people's entries (the anchors do not count).
    const count = async () => Number((await su<{ n: string }>(`select count(*) as n from ${S}.entries where ladder_id = $1 and owner_id is not null and status in ('pending', 'active')`, [AGENT]))[0].n);
    let k = 0x200;
    while ((await count()) < 16) {
      const W = uid(k++);
      await su('insert into auth.users (id) values ($1)', [W]);
      await enter(W, AGENT, await newVersion(W, await newBot(W, 'filler')), 'note');
    }
    const W = uid(k++);
    await su('insert into auth.users (id) values ($1)', [W]);
    expect(await failure(enter(W, AGENT, await newVersion(W, await newBot(W, 'seventeenth')), 'note'))).toMatch(/This ladder is full/);
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.entries where ladder_id = $1 and owner_id is null`, [AGENT]))[0].n)).toBe(3);
  });
});

describe('AC-26: class ladders', () => {
  let ladder: string;
  let code: string;
  let sEntry: string;
  let sVersion: string;
  beforeAll(async () => {
    ({ ladder_id: ladder, join_code: code } = await newClass(T, 'CS 101 bots'));
    await as(ST, `insert into ${S}.players (handle) values ('student_s')`);
    await as(T, `insert into ${S}.players (handle) values ('teacher_t')`);
  });

  it('create_class_ladder: an 8-character join code with no look-alike characters, the creator as teacher, the anchors added', async () => {
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    const codes = await Promise.all(Array.from({ length: 30 }, () => su<{ c: string }>(`select ${S}.new_join_code() as c`)));
    for (const [{ c }] of codes) expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(await su(`select user_id, role from ${S}.ladder_members where ladder_id = $1`, [ladder])).toEqual([{ user_id: T, role: 'teacher' }]);
    expect((await su<{ k: string }>(`select b.house_key as k from ${S}.entries e join ${S}.bots b on b.id = e.bot_id where e.ladder_id = $1 order by 1`, [ladder])).map((r) => r.k)).toEqual(['rusher', 'scout', 'turtler']);
    expect(await failure(newClass(T, 'ab'))).toMatch(/3 to 60/);
  });

  it('join_ladder: a wrong code is refused, a second join changes nothing; a non-member sees "Not found"', async () => {
    expect(await failure(as(ST, `select ${S}.join_ladder('WRONGCDE')`))).toMatch(/No ladder has that code/);
    expect(await failure(as(C, `select * from ${S}.class_standings($1)`, [ladder]))).toMatch(/Not found/);
    expect(await failure(as(null, `select * from ${S}.ladder_matches($1)`, [ladder]))).toMatch(/Not found/);
    await as(ST, `select ${S}.join_ladder($1)`, [code.toLowerCase()]);
    const before = await su(`select * from ${S}.ladder_members where ladder_id = $1 order by role`, [ladder]);
    await as(ST, `select ${S}.join_ladder($1)`, [` ${code} `]);
    expect(await su(`select * from ${S}.ladder_members where ladder_id = $1 order by role`, [ladder])).toEqual(before);
    expect((await as(ST, `select * from ${S}.class_standings($1)`, [ladder])).length).toBe(3);
    sVersion = await newVersion(ST, await newBot(ST, 'Student bot'));
    sEntry = await enter(ST, ladder, sVersion);
  });

  it('class_members returns handles to the teacher only', async () => {
    const rows = await as<{ handle: string; role: string; entries: number }>(T, `select handle, role, entries from ${S}.class_members($1)`, [ladder]);
    expect(rows).toEqual([
      { handle: 'teacher_t', role: 'teacher', entries: 0 },
      { handle: 'student_s', role: 'student', entries: 1 },
    ]);
    expect(await failure(as(ST, `select * from ${S}.class_members($1)`, [ladder]))).toMatch(/Not found/);
    expect(await failure(as(C, `select * from ${S}.class_members($1)`, [ladder]))).toMatch(/Not found/);
  });

  it('bot_source (S3-5 (f)): the owner reads; the teacher reads while the entry is not withdrawn and not after; a stranger and a visitor are refused; anyone signed in reads a shared source', async () => {
    const src = (await su<{ s: string }>(`select source as s from ${S}.bot_versions where id = $1`, [sVersion]))[0].s;
    expect((await one<{ s: string }>(ST, `select ${S}.bot_source($1) as s`, [sVersion])).s).toBe(src);
    expect((await one<{ s: string }>(T, `select ${S}.bot_source($1) as s`, [sVersion])).s).toBe(src);
    expect(await failure(as(C, `select ${S}.bot_source($1)`, [sVersion]))).toMatch(/Not found/);
    expect(await failure(as(null, `select ${S}.bot_source($1)`, [sVersion]))).toMatch(/permission denied/);
    // withdraw_entry accepts the teacher of the entry's ladder.
    await as(T, `select ${S}.withdraw_entry($1)`, [sEntry]);
    expect(await failure(as(T, `select ${S}.bot_source($1)`, [sVersion]))).toMatch(/Not found/);
    expect(await failure(as(T, `select ${S}.bot_source($1)`, [HOUSE_VERSION.rusher]))).toMatch(/Not found/);
    await as(ST, `update ${S}.bots set share_source = true where id = (select bot_id from ${S}.bot_versions where id = $1)`, [sVersion]);
    expect((await one<{ s: string }>(C, `select ${S}.bot_source($1) as s`, [sVersion])).s).toBe(src);
    await as(ST, `update ${S}.bots set share_source = false where id = (select bot_id from ${S}.bot_versions where id = $1)`, [sVersion]);
    expect(await failure(as(C, `select ${S}.bot_source($1)`, [sVersion]))).toMatch(/Not found/);
    sEntry = await enter(ST, ladder, sVersion);
  });

  it('withdraw_entry accepts the owner; remove_member withdraws the member\'s entries and removes the membership', async () => {
    const other = await newVersion(ST, await newBot(ST, 'Second student bot'));
    const e2 = await enter(ST, ladder, other);
    await as(ST, `select ${S}.withdraw_entry($1)`, [e2]);
    expect(await su(`select status from ${S}.entries where id = $1`, [e2])).toEqual([{ status: 'withdrawn' }]);
    expect(await failure(as(ST, `select ${S}.remove_member($1, $2)`, [ladder, T]))).toMatch(/Not found/);
    expect(await failure(as(T, `select ${S}.remove_member($1, $2)`, [ladder, T]))).toMatch(/teacher cannot be removed/);
    await as(T, `select ${S}.remove_member($1, $2)`, [ladder, ST]);
    expect(await su(`select status from ${S}.entries where id = $1`, [sEntry])).toEqual([{ status: 'withdrawn' }]);
    expect(await su(`select 1 from ${S}.ladder_members where ladder_id = $1 and user_id = $2`, [ladder, ST])).toEqual([]);
  });

  it('a rotated code stops the old one; only the teacher rotates it', async () => {
    expect(await failure(as(ST, `select ${S}.rotate_code($1)`, [ladder]))).toMatch(/Not found/);
    const fresh = (await one<{ c: string }>(T, `select ${S}.rotate_code($1) as c`, [ladder])).c;
    expect(fresh).not.toBe(code);
    expect(await failure(as(ST, `select ${S}.join_ladder($1)`, [code]))).toMatch(/No ladder has that code/);
    expect(await as(ST, `select ${S}.join_ladder($1) as l`, [fresh])).toEqual([{ l: ladder }]);
  });

  it('a teacher may teach at most 5 class ladders; the 16-entry limit skips the anchors', async () => {
    const P = uid(0x114);
    await su('insert into auth.users (id) values ($1)', [P]);
    for (let i = 0; i < 5; i++) await newClass(P, `Class ${i}`);
    expect(await failure(newClass(P, 'Class 6'))).toMatch(/at most 5 class ladders/);
  });

  it('deleting a class ladder removes its entries, rounds, matches and replays; the bots stay with their owners', async () => {
    const { ladder_id: l, join_code: c } = await newClass(T, 'To delete');
    await as(ST, `select ${S}.join_ladder($1)`, [c]);
    const v = await newVersion(ST, await newBot(ST, 'Kept bot'));
    await enter(ST, l, v);
    const round = await startRound(l);
    await record(round.round_id, v, HOUSE_VERSION.rusher);
    expect(await failure(as(ST, `select ${S}.delete_class_ladder($1)`, [l]))).toMatch(/Not found/);
    await as(T, `select ${S}.delete_class_ladder($1)`, [l]);
    for (const t of ['entries', 'rounds', 'matches', 'ladder_members']) expect(await su(`select 1 from ${S}.${t} where ladder_id = $1`, [l]), t).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.replays r where not exists (select 1 from ${S}.matches m where m.id = r.match_id)`)).toEqual([{ n: 0 }]);
    expect(await su(`select 1 from ${S}.bot_versions where id = $1`, [v])).toEqual([{ '?column?': 1 }]);
  });
});

describe('AC-26: the four runner-key functions, rounds and matches', () => {
  let ladder: string;
  let versions: string[];
  let entryIds: string[];
  beforeAll(async () => {
    ({ ladder_id: ladder } = await newClass(T, 'Round ladder'));
    // One bot of the teacher's, to make four people's bots with the anchors... here: a class ladder of four bots (one person's and three anchors).
    versions = [await newVersion(T, await newBot(T, 'Teacher bot'))];
    await enter(T, ladder, versions[0]);
    entryIds = (await su<{ id: string }>(`select id from ${S}.entries where ladder_id = $1 order by id`, [ladder])).map((r) => r.id);
  });

  it('a wrong or revoked key is refused by all four; the key is stored only as its hash', async () => {
    for (const k of ['wrong-key-wrong-key-wrong', '', null]) {
      expect(await failure(as(null, `select ${S}.start_round_with_key($1, $2)`, [k, ladder])), String(k)).toMatch(/invalid runner key/);
      expect(await failure(as(null, `select ${S}.record_match_with_key($1, $2, $3, $3, 'open-field', 1, true, 'a', 1, null, null)`, [k, uid(1), versions[0]]))).toMatch(/invalid runner key/);
      expect(await failure(as(null, `select ${S}.finish_round_with_key($1, $2, '[]')`, [k, uid(1)]))).toMatch(/invalid runner key/);
      expect(await failure(as(null, `select * from ${S}.due_ladders_with_key($1)`, [k]))).toMatch(/invalid runner key/);
    }
    expect(await su(`select key_sha256 from ${S}.runner_keys where revoked_at is null`)).toEqual([{ key_sha256: sha(KEY) }]);
    expect(JSON.stringify(await su(`select * from ${S}.runner_keys`))).not.toContain(KEY);
    // A signed-in person (not anon) cannot call them at all.
    expect(await failure(as(A, `select * from ${S}.due_ladders_with_key($1)`, [KEY]))).toMatch(/permission denied/);
  });

  it('register_runner_key is admin-only, needs 64 hex digits and revokes any older key', async () => {
    expect(await failure(as(A, `select ${S}.register_runner_key($1)`, [sha('other')]))).toMatch(/permission denied/);
    expect(await failure(as(ADM, `select ${S}.register_runner_key('not-hex')`))).toMatch(/64 lower-case hex/);
    const NEW = 'second-runner-key-0123456789abcdef';
    await as(ADM, `select ${S}.register_runner_key($1)`, [sha(NEW)]);
    expect(await failure(as(null, `select * from ${S}.due_ladders_with_key($1)`, [KEY]))).toMatch(/invalid runner key/);
    expect((await as(null, `select * from ${S}.due_ladders_with_key($1)`, [NEW])).length).toBeGreaterThan(0);
    await as(ADM, `select ${S}.register_runner_key($1)`, [sha(KEY)]);
    expect(await failure(as(null, `select * from ${S}.due_ladders_with_key($1)`, [NEW]))).toMatch(/invalid runner key/);
  });

  it("start_round_with_key returns the ladder's pending and active entries: id, version id, rating, and the house key or the source", async () => {
    const r = await startRound(ladder);
    expect(r.entries.map((e) => e.entry_id)).toEqual(entryIds);
    const mine = r.entries.find((e) => e.version_id === versions[0])!;
    expect(mine.house_key).toBeNull();
    expect(mine.source).toMatch(/function onTick/);
    expect(Number(mine.rating)).toBe(1000);
    for (const e of r.entries.filter((x) => x.house_key)) expect(e.source).toBeNull();
    expect(Object.keys(mine).sort()).toEqual(['draws', 'entry_id', 'house_key', 'losses', 'rating', 'rounds', 'source', 'version_id', 'wins']);
    // A live round is not started twice.
    expect(await failure(startRound(ladder))).toMatch(/A round is running/);
    await finish(r.round_id, []);
  });

  it('record_match_with_key is idempotent, stores a replay over 100 KB as a match with no replay, and answers "version gone" for a deleted version', async () => {
    const r = await startRound(ladder);
    expect(await record(r.round_id, versions[0], HOUSE_VERSION.rusher)).toBe('stored');
    expect(await record(r.round_id, versions[0], HOUSE_VERSION.rusher)).toBe('duplicate');
    expect(await record(r.round_id, versions[0], HOUSE_VERSION.rusher, { aFirst: false })).toBe('stored');
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.matches where round_id = $1`, [r.round_id]))[0].n)).toBe(2);
    expect(await su(`select done from ${S}.rounds where id = $1`, [r.round_id])).toEqual([{ done: 2 }]);
    const big = { v: 1, pad: 'x'.repeat(102_400) };
    expect(await record(r.round_id, versions[0], HOUSE_VERSION.turtler, { replay: big })).toBe('stored without replay');
    const [m] = await su<{ id: string }>(`select id from ${S}.matches where round_id = $1 and b_version_id = $2`, [r.round_id, HOUSE_VERSION.turtler]);
    expect(await su(`select 1 from ${S}.replays where match_id = $1`, [m.id])).toEqual([]);
    expect(await as(T, `select ${S}.match_replay($1) as r`, [m.id])).toEqual([{ r: null }]);
    // A class ladder's replay is "Not found" to a visitor.
    expect(await failure(as(null, `select ${S}.match_replay($1)`, [m.id]))).toMatch(/Not found/);
    expect(await record(r.round_id, uid(0xdead), HOUSE_VERSION.turtler)).toBe('version gone');
    await finish(r.round_id, []);
  });

  it('a round with no heartbeat for 10 minutes reads as failed, refuses record_match (S3-5 (c)) and finish, keeps its matches, changes no rating and blocks nothing', async () => {
    const r = await startRound(ladder);
    await record(r.round_id, versions[0], HOUSE_VERSION.scout);
    await su(`update ${S}.rounds set heartbeat_at = now() - interval '11 minutes' where id = $1`, [r.round_id]);
    expect((await as<{ status: string }>(T, `select status from ${S}.ladder_rounds($1) where id = $2`, [ladder, r.round_id]))[0].status).toBe('failed');
    expect((await as<{ last_status: string }>(ADM, `select last_status from ${S}.admin_ladders() where ladder_id = $1`, [ladder]))[0].last_status).toBe('failed');
    expect(await failure(record(r.round_id, versions[0], HOUSE_VERSION.turtler, { map: 'corridor' }))).toMatch(/not running/);
    expect(await failure(finish(r.round_id, [{ entry_id: entryIds[0], rating: 2000, wins: 9, draws: 0, losses: 0, rounds: 9 }]))).toMatch(/not running/);
    expect(Number((await su<{ n: string }>(`select count(*) as n from ${S}.matches where round_id = $1`, [r.round_id]))[0].n)).toBe(1);
    expect(await su(`select rating::float as rating from ${S}.entries where id = $1`, [entryIds[0]])).toEqual([{ rating: 1000 }]);
    const next = await startRound(ladder);
    expect(await su(`select status from ${S}.rounds where id = $1`, [r.round_id])).toEqual([{ status: 'failed' }]);
    await finish(next.round_id, []);
  });

  it('finish_round_with_key stores exact ratings and counts for a ladder of four bots, activates pending entries and refuses a finished round', async () => {
    const r = await startRound(ladder);
    expect(r.entries.length).toBe(4);
    const results = r.entries.map((e, i) => ({ entry_id: e.entry_id, rating: [1012.125, 988, 1003.5, 996.375][i], wins: i, draws: 1, losses: 3 - i, rounds: 1 }));
    expect(await finish(r.round_id, results)).toEqual({ updated: 4, skipped: 0, rejected: 0 });
    for (const x of results) {
      expect(await su(`select rating::float as rating, wins, draws, losses, rounds, status from ${S}.entries where id = $1`, [x.entry_id])).toEqual([
        { rating: x.rating, wins: x.wins, draws: 1, losses: x.losses, rounds: 1, status: 'active' },
      ]);
    }
    expect(await failure(finish(r.round_id, results))).toMatch(/not running/);
  });

  it('finish_round_with_key refuses an entry not in the round or in another ladder, skips one that is gone, and stores a rejection with its reason (S3-5 (a), (b))', async () => {
    const lateVersion = await newVersion(T, await newBot(T, 'Late bot'));
    const r = await startRound(ladder);
    const late = await enter(T, ladder, lateVersion);
    const elsewhere = (await su<{ id: string }>(`select id from ${S}.entries where ladder_id = $1 limit 1`, [HUMAN]))[0].id;
    expect(await failure(finish(r.round_id, [{ entry_id: late, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 1 }]))).toMatch(/not in this round/);
    expect(await failure(finish(r.round_id, [{ entry_id: elsewhere, rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 1 }]))).toMatch(/not in this round/);
    const mine = r.entries.find((e) => !e.house_key)!;
    const res = await finish(r.round_id, [
      { entry_id: uid(0xbeef), rating: 1000, wins: 0, draws: 0, losses: 0, rounds: 1 },
      { entry_id: mine.entry_id, reject_reason: 'stopped by the server’s time limit', rounds: 2 },
    ]);
    expect(res).toEqual({ updated: 0, skipped: 1, rejected: 1 });
    expect(await as(T, `select status, reject_reason from ${S}.entries where id = $1`, [mine.entry_id])).toEqual([{ status: 'rejected', reject_reason: 'stopped by the server’s time limit' }]);
    // The rejected entry is no longer scheduled: the next round does not list it.
    const next = await startRound(ladder);
    expect(next.entries.map((e) => e.entry_id)).not.toContain(mine.entry_id);
    expect(next.entries.map((e) => e.entry_id)).toContain(late);
    await finish(next.round_id, []);
  });

  it("retention: replays of rounds older than the ladder's latest 3 are removed, the matches and results stay; at most 3,000 ladder replays in all", async () => {
    const rounds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await startRound(ladder);
      await su(`update ${S}.rounds set started_at = now() + make_interval(secs => $2) where id = $1`, [r.round_id, i + 100]);
      await record(r.round_id, versions[0], HOUSE_VERSION.rusher, { map: `m${i}` });
      rounds.push(r.round_id);
      await finish(r.round_id, []);
    }
    const kept = await su<{ round_id: string; has: boolean }>(
      `select m.round_id, exists (select 1 from ${S}.replays x where x.match_id = m.id) as has from ${S}.matches m where m.round_id = any($1) order by m.map_id`,
      [rounds],
    );
    expect(kept.map((k) => k.has)).toEqual([false, true, true, true]);
    const [oldest] = await su<{ id: string }>(`select id from ${S}.matches where round_id = $1`, [rounds[0]]);
    expect((await as<{ has_replay: boolean; winner: string }>(T, `select has_replay, winner from ${S}.ladder_matches($1) where match_id = $2`, [ladder, oldest.id]))[0]).toEqual({ has_replay: false, winner: 'a' });
    // 3,001 replays in another ladder's latest round: finishing keeps the newest 3,000.
    const r = await startRound(HUMAN);
    await su(
      `with m as (insert into ${S}.matches (round_id, ladder_id, a_version_id, b_version_id, map_id, seed, a_side_first, winner, ticks, created_at)
         select $1, $2, $3, $4, 'g' || g, g, true, 'a', 10, now() + make_interval(secs => g) from generate_series(1, 3001) g returning id)
       insert into ${S}.replays (match_id, replay) select id, '{"v":1}' from m`,
      [r.round_id, HUMAN, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler],
    );
    await finish(r.round_id, []);
    expect(await su(`select count(*)::int as n from ${S}.replays`)).toEqual([{ n: 3000 }]);
    expect(await su(`select count(*)::int as n from ${S}.replays x join ${S}.matches m on m.id = x.match_id where m.map_id = 'g1'`)).toEqual([{ n: 0 }]);
    await su(`delete from ${S}.matches where round_id = $1`, [r.round_id]);
  });

  it('due_ladders_with_key returns per ladder the non-house entry count, the last change, the last round and the day\'s match count, and nothing else', async () => {
    const rows = await as<Record<string, unknown>>(null, `select * from ${S}.due_ladders_with_key($1)`, [KEY]);
    expect(Object.keys(rows[0]).sort()).toEqual(['day_matches', 'kind', 'ladder_id', 'last_change', 'last_round', 'last_round_status', 'non_house_entries']);
    const mine = rows.find((r) => r.ladder_id === ladder)!;
    expect(mine.non_house_entries).toBe(1);
    expect(mine.day_matches).toBeGreaterThan(4);
    expect(mine.last_round).not.toBeNull();
    const never = await newClass(T, 'Never played');
    expect(rows.length + 1).toBe((await as(null, `select * from ${S}.due_ladders_with_key($1)`, [KEY])).length);
    expect((await as<Record<string, unknown>>(null, `select * from ${S}.due_ladders_with_key($1) where ladder_id = $2`, [KEY, never.ladder_id]))[0]).toMatchObject({ non_house_entries: 0, last_change: null, last_round: null, day_matches: 0, last_round_status: null });
    expect(mine.last_round_status).toBe('done');
  });

  it('ladder_matches and match_replay: anyone for a public ladder; "Not found" for a match that does not exist', async () => {
    const r = await startRound(AGENT);
    await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, { replay: { v: 1, mapId: 'open-field' } });
    await finish(r.round_id, []);
    const [m] = await as<{ match_id: string; a_bot: string; b_bot: string; a_handle: string | null }>(null, `select match_id, a_bot, b_bot, a_handle from ${S}.ladder_matches($1)`, [AGENT]);
    expect(m).toMatchObject({ a_bot: 'Rusher', b_bot: 'Turtler', a_handle: null });
    expect(await as(null, `select ${S}.match_replay($1) as r`, [m.match_id])).toEqual([{ r: { v: 1, mapId: 'open-field' } }]);
    expect(await failure(as(null, `select ${S}.match_replay($1)`, [uid(0x404)]))).toMatch(/Not found/);
    expect(await as(null, `select count(*)::int as n from ${S}.ladder_matches($1, $2)`, [AGENT, '00000000-0000-4000-b000-000000000004'])).toEqual([{ n: 0 }]);
  });

  it('(AC-88, CR-20) the hub\'s mark for a replay too large to keep is stored where the replay would be and a visitor reads it through match_replay, with the match\'s result; AC-56\'s retention removes it as it removes a replay', async () => {
    const r = await startRound(AGENT);
    const mark = { tooLarge: true, bytes: 276_562 };
    expect(await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.scout, { replay: mark })).toBe('stored');
    await finish(r.round_id, []);
    const [m] = await as<{ match_id: string; winner: string; has_replay: boolean; b_bot: string }>(null, `select match_id, winner, has_replay, b_bot from ${S}.ladder_matches($1) where round_id = $2`, [AGENT, r.round_id]);
    // The list shows the match with its result; has_replay is true for a mark as for a replay (D-126; M5's page reads the mark).
    expect(m).toMatchObject({ winner: 'a', has_replay: true, b_bot: 'Scout and counter' });
    expect(await as(null, `select ${S}.match_replay($1) as r`, [m.match_id])).toEqual([{ r: mark }]);
    // Retention: once three newer rounds of the ladder have finished, the mark is gone like any replay.
    for (let i = 0; i < 3; i++) {
      const n = await startRound(AGENT);
      await record(n.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.scout, { replay: { v: 1, mapId: 'open-field' } });
      await finish(n.round_id, []);
    }
    expect(await as(null, `select ${S}.match_replay($1) as r`, [m.match_id])).toEqual([{ r: null }]);
  });
});

describe('AC-26: visits, admin and delete_my_data', () => {
  it('touch_visit leaves first_seen alone and moves last_seen at most hourly', async () => {
    await as(B, `select ${S}.touch_visit()`);
    const [v1] = await su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [B]);
    await su(`update ${S}.visits set first_seen = first_seen - interval '3 days', last_seen = last_seen - interval '30 minutes' where user_id = $1`, [B]);
    await as(B, `select ${S}.touch_visit()`);
    const [v2] = await su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [B]);
    expect(v2.last_seen.getTime()).toBe(v1.last_seen.getTime() - 30 * 60_000);
    await su(`update ${S}.visits set last_seen = last_seen - interval '31 minutes' where user_id = $1`, [B]);
    await as(B, `select ${S}.touch_visit()`);
    const [v3] = await su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [B]);
    expect(v3.first_seen.getTime()).toBe(v1.first_seen.getTime() - 3 * 86_400_000);
    expect(v3.last_seen.getTime()).toBeGreaterThan(v2.last_seen.getTime());
    expect(await as(B, `select user_id from ${S}.visits`)).toEqual([{ user_id: B }]);
  });

  it('is_admin is true only for platform.admins; admin_users and admin_ladders refuse a non-admin and answer an admin', async () => {
    expect(await as(ADM, `select ${S}.is_admin() as a`)).toEqual([{ a: true }]);
    expect(await as(A, `select ${S}.is_admin() as a`)).toEqual([{ a: false }]);
    for (const f of ['admin_users()', 'admin_ladders()', `admin_hide('entry', '${uid(1)}')`]) expect(await failure(as(A, `select * from ${S}.${f}`)), f).toMatch(/permission denied/);
    const users = await as<{ email: string; bots: number }>(ADM, `select email, bots from ${S}.admin_users()`);
    expect(users.find((u) => u.email === 'b@example.com')).toBeTruthy();
    const ladders = await as<{ kind: string }>(ADM, `select kind from ${S}.admin_ladders()`);
    expect(ladders.filter((l) => l.kind === 'public').length).toBe(2);
    expect(ladders.filter((l) => l.kind === 'class').length).toBeGreaterThan(2);
  });

  it('admin_hide clears a handle, withdraws an entry, blanks a note and renames a bot', async () => {
    const H = uid(0x115);
    await su('insert into auth.users (id) values ($1)', [H]);
    await as(H, `insert into ${S}.players (handle) values ('rude_name')`);
    const bot = await newBot(H, 'Rude bot');
    const e = await enter(H, AGENT, await newVersion(H, bot), 'a rude note').catch(async () => {
      // The agent ladder may be full from an earlier test: use a fresh class ladder of the admin's.
      const { join_code } = await newClass(ADM, 'Moderation');
      const l = (await one<{ l: string }>(H, `select ${S}.join_ladder($1) as l`, [join_code])).l;
      await su(`update ${S}.bots set agent_note = 'a rude note' where id = $1`, [bot]);
      return enter(H, l, (await su<{ id: string }>(`select id from ${S}.bot_versions where bot_id = $1`, [bot]))[0].id);
    });
    await as(ADM, `select ${S}.admin_hide('handle', $1)`, [H]);
    await as(ADM, `select ${S}.admin_hide('entry', $1)`, [e]);
    await as(ADM, `select ${S}.admin_hide('note', $1)`, [bot]);
    await as(ADM, `select ${S}.admin_hide('bot_name', $1)`, [bot]);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [H])).toEqual([{ handle: null }]);
    expect(await su(`select status from ${S}.entries where id = $1`, [e])).toEqual([{ status: 'withdrawn' }]);
    expect(await su(`select name, agent_note from ${S}.bots where id = $1`, [bot])).toEqual([{ name: 'Renamed bot', agent_note: '' }]);
    expect(await failure(as(ADM, `select ${S}.admin_hide('other', $1)`, [bot]))).toMatch(/Unknown kind/);
  });

  it("delete_my_data removes the person's bots, versions, entries, saved replays, memberships, taught ladders, visits row and handle, and leaves the account", async () => {
    const D = uid(0x116);
    await su('insert into auth.users (id) values ($1)', [D]);
    await as(D, `insert into ${S}.players (handle) values ('leaving')`);
    const v = await newVersion(D, await newBot(D, 'Leaving bot'));
    await enter(D, HUMAN, v);
    await as(D, `insert into ${S}.saved_replays (label, replay) values ('mine', '{}')`);
    const taught = await newClass(D, 'My class');
    await as(B, `select ${S}.join_ladder($1)`, [taught.join_code]);
    await as(D, `select ${S}.join_ladder($1)`, [(await newClass(T, 'Other class')).join_code]);
    await as(D, `select ${S}.touch_visit()`);
    await as(D, `select ${S}.delete_my_data()`);
    for (const [t, col] of [['players', 'user_id'], ['bots', 'owner_id'], ['bot_versions', 'owner_id'], ['entries', 'owner_id'], ['saved_replays', 'user_id'], ['ladder_members', 'user_id'], ['ladders', 'owner_id'], ['visits', 'user_id']]) {
      expect(await su(`select 1 from ${S}.${t} where ${col} = $1`, [D]), t).toEqual([]);
    }
    expect(await su(`select 1 from ${S}.ladder_members where ladder_id = $1`, [taught.ladder_id])).toEqual([]);
    expect(await su(`select id from auth.users where id = $1`, [D])).toEqual([{ id: D }]);
  });
});

describe('AC-27: every person\'s row goes with the account', () => {
  it('each table holding a person\'s rows has a foreign key to auth.users(id) on delete cascade, and every key to another app table cascades', async () => {
    const fks = await su<{ tbl: string; ref: string; action: string; cols: string }>(
      `select c.conrelid::regclass::text as tbl, c.confrelid::regclass::text as ref, c.confdeltype as action,
         (select string_agg(a.attname, ',') from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) as cols
       from pg_constraint c join pg_namespace n on n.oid = (select relnamespace from pg_class where oid = c.conrelid)
       where n.nspname = $1 and c.contype = 'f' order by 1, 4`,
      [S],
    );
    for (const f of fks) expect(f.action, `${f.tbl}.${f.cols} -> ${f.ref}`).toBe('c');
    const toUsers = new Set(fks.filter((f) => f.ref === 'auth.users').map((f) => f.tbl.replace(`${S}.`, '')));
    // moderation_locks (0002): a handle's lock is keyed by the person's id (AC-93 (a)).
    expect([...toUsers].sort()).toEqual(['bot_versions', 'bots', 'entries', 'ladder_members', 'ladders', 'moderation_locks', 'players', 'saved_replays', 'visits']);
  });

  it("deleting an account leaves no row of the person's, other players' rows unchanged, and the matches that involved their bots gone", async () => {
    const X = uid(0x117);
    await su('insert into auth.users (id) values ($1)', [X]);
    await as(X, `insert into ${S}.players (handle) values ('gone_soon')`);
    const xv = await newVersion(X, await newBot(X, 'Doomed'));
    await enter(X, HUMAN, xv);
    await as(X, `insert into ${S}.saved_replays (label, replay) values ('x', '{}')`);
    const cls = await newClass(X, 'Doomed class');
    await as(B, `select ${S}.join_ladder($1)`, [cls.join_code]);
    const bv = await newVersion(B, await newBot(B, 'Survivor'));
    const bEntry = await enter(B, cls.ladder_id, bv);
    const r = await startRound(HUMAN);
    await record(r.round_id, xv, HOUSE_VERSION.rusher);
    await record(r.round_id, HOUSE_VERSION.turtler, HOUSE_VERSION.rusher);
    await finish(r.round_id, []);
    const snapshot = async () =>
      JSON.stringify(await su(`select b.id, b.name, (select count(*) from ${S}.bot_versions v where v.bot_id = b.id) as versions from ${S}.bots b where b.owner_id = $1 order by b.id`, [B]));
    const before = await snapshot();
    await su('delete from auth.users where id = $1', [X]);
    for (const [t, col] of [['players', 'user_id'], ['bots', 'owner_id'], ['bot_versions', 'owner_id'], ['entries', 'owner_id'], ['saved_replays', 'user_id'], ['ladder_members', 'user_id'], ['ladders', 'owner_id'], ['visits', 'user_id']]) {
      expect(await su(`select 1 from ${S}.${t} where ${col} = $1`, [X]), t).toEqual([]);
    }
    expect(await su(`select 1 from ${S}.matches where a_version_id = $1 or b_version_id = $1`, [xv])).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.matches where round_id = $1`, [r.round_id])).toEqual([{ n: 1 }]);
    // B's bot is unchanged; B's entry in X's class ladder went with the ladder.
    expect(await snapshot()).toBe(before);
    expect(await su(`select 1 from ${S}.entries where id = $1`, [bEntry])).toEqual([]);
  });
});

describe('the database rejects a stranger at every turn (a change of person)', () => {
  beforeEach(async () => {
    await as(A, `select ${S}.touch_visit()`);
  });
  it('A signs out and C signs in: nothing of A\'s reaches C', async () => {
    for (const t of ['players', 'bots', 'bot_versions', 'entries', 'saved_replays', 'visits', 'ladder_members']) {
      expect(await as(C, `select * from ${S}.${t}`), t).toEqual([]);
    }
    // ladders: every column a signed-in person may read (0004, CR-27: not join_code).
    expect(await as(C, `select id, kind, track, name, owner_id, created_at from ${S}.ladders`)).toEqual([]);
  });
});

describe('code review, milestone 1, round 1', () => {
  const T2 = uid(0x72); // a teacher of their own class ladder
  const S2 = uid(0x52); // their student
  const N = uid(0x99); // signed in, a member of nothing
  let cls: string;
  let sBot: string;
  let sVersion: string;
  let sEntry: string;
  beforeAll(async () => {
    for (const id of [T2, S2, N]) await su('insert into auth.users (id) values ($1)', [id]);
    await as(S2, `insert into ${S}.players (handle) values ('student_two')`);
    const c = await newClass(T2, 'Review ladder');
    cls = c.ladder_id;
    await as(S2, `select ${S}.join_ladder($1)`, [c.join_code]);
    sBot = await newBot(S2, 'Student bot');
    sVersion = await newVersion(S2, sBot);
    sEntry = await enter(S2, cls, sVersion);
  });

  describe('R1.1-1: nobody withdraws a house anchor', () => {
    it('a stranger cannot withdraw a public anchor, whose id any visitor can read', async () => {
      const anchors = await as<{ entry_id: string }>(null, `select entry_id from ${S}.public_standings('human') where house`);
      expect(anchors.length).toBe(3);
      for (const a of anchors) expect(await failure(as(C, `select ${S}.withdraw_entry($1)`, [a.entry_id]))).toMatch(/P0002 Not found/);
      expect((await as(null, `select 1 from ${S}.public_standings('human') where house`)).length).toBe(3);
    });

    it("nor can the teacher of a class ladder withdraw its anchors; a null id is refused too", async () => {
      const anchors = await as<{ entry_id: string }>(T2, `select entry_id from ${S}.class_standings($1) where house`, [cls]);
      expect(anchors.length).toBe(3);
      expect(await failure(as(T2, `select ${S}.withdraw_entry($1)`, [anchors[0].entry_id]))).toMatch(/Not found/);
      expect(await failure(as(N, `select ${S}.withdraw_entry($1)`, [anchors[0].entry_id]))).toMatch(/Not found/);
      expect(await failure(as(T2, `select ${S}.withdraw_entry(null)`))).toMatch(/Not found/);
      expect((await as(T2, `select 1 from ${S}.class_standings($1) where house`, [cls])).length).toBe(3);
    });

    it('the owner still withdraws their own entry, and the teacher a student\'s', async () => {
      const v = await newVersion(S2, await newBot(S2, 'Second bot'));
      const own = await enter(S2, cls, v);
      await as(S2, `select ${S}.withdraw_entry($1)`, [own]);
      const v2 = await newVersion(S2, await newBot(S2, 'Third bot'));
      const theirs = await enter(S2, cls, v2);
      await as(T2, `select ${S}.withdraw_entry($1)`, [theirs]);
      expect(await su(`select status from ${S}.entries where id = any($1) order by created_at`, [[own, theirs]])).toEqual([{ status: 'withdrawn' }, { status: 'withdrawn' }]);
    });
  });

  describe('R1.1-2: a standings row and a match carry the ids that open the bot', () => {
    it('a visitor goes from a public standings row to that bot\'s matches', async () => {
      const [row] = await as<{ bot_id: string; version_id: string; bot_name: string }>(null, `select bot_id, version_id, bot_name from ${S}.public_standings('agent') where bot_name = 'Rusher'`);
      expect(row.bot_id).toBe('00000000-0000-4000-b000-000000000002');
      expect(row.version_id).toBe(HOUSE_VERSION.rusher);
      const ms = await as<{ a_bot_id: string; b_bot_id: string; a_bot: string }>(null, `select a_bot_id, b_bot_id, a_bot from ${S}.ladder_matches($1, $2)`, [AGENT, row.bot_id]);
      expect(ms.length).toBeGreaterThan(0);
      for (const m of ms) expect([m.a_bot_id, m.b_bot_id]).toContain(row.bot_id);
    });

    it('the teacher goes from a class standings row to the source; a student who is not the owner does not', async () => {
      const row = (await as<{ version_id: string; bot_id: string; entry_id: string }>(T2, `select version_id, bot_id, entry_id from ${S}.class_standings($1) where not house`, [cls])).find((r) => r.entry_id === sEntry)!;
      expect(row).toMatchObject({ version_id: sVersion, bot_id: sBot });
      expect(await as(T2, `select ${S}.bot_source($1) is not null as ok`, [row.version_id])).toEqual([{ ok: true }]);
      const other = uid(0x53);
      await su('insert into auth.users (id) values ($1)', [other]);
      const code = (await su<{ join_code: string }>(`select join_code from ${S}.ladders where id = $1`, [cls]))[0].join_code;
      await as(other, `select ${S}.join_ladder($1)`, [code]);
      expect(await failure(as(other, `select ${S}.bot_source($1)`, [row.version_id]))).toMatch(/Not found/);
    });

    it('an admin who is not a member reads a class ladder\'s standings and matches and reaches a note and a bot name', async () => {
      const rows = await as<{ bot_id: string; entry_id: string }>(ADM, `select bot_id, entry_id from ${S}.class_standings($1)`, [cls]);
      const mine = rows.find((r) => r.entry_id === sEntry)!;
      expect(mine.bot_id).toBe(sBot);
      expect(await as(ADM, `select count(*)::int as n from ${S}.ladder_matches($1)`, [cls])).toEqual([{ n: 0 }]);
      expect((await as(ADM, `select * from ${S}.ladder_rounds($1)`, [cls])).length).toBe(0);
      await as(ADM, `select ${S}.admin_hide('bot_name', $1)`, [mine.bot_id]);
      expect(await su(`select name from ${S}.bots where id = $1`, [sBot])).toEqual([{ name: 'Renamed bot' }]);
      await su(`update ${S}.bots set name = 'Student bot' where id = $1`, [sBot]);
    });

    it('a signed-in non-member still gets "Not found", and an admin still cannot enter a class ladder', async () => {
      expect(await failure(as(N, `select * from ${S}.class_standings($1)`, [cls]))).toMatch(/Not found/);
      expect(await failure(as(N, `select * from ${S}.ladder_matches($1)`, [cls]))).toMatch(/Not found/);
      expect(await failure(as(null, `select * from ${S}.ladder_matches($1)`, [cls]))).toMatch(/Not found/);
      const av = await newVersion(ADM, await newBot(ADM, 'Admin bot'));
      expect(await failure(enter(ADM, cls, av))).toMatch(/Not found/);
    });
  });

  describe('R1.1-3: the hub keeps a class ladder\'s counts over two rounds', () => {
    it('start_round_with_key hands back the stored counts, and the totals the hub adds are what is shown', async () => {
      const r1 = await startRound(cls);
      const one = r1.entries as unknown as { entry_id: string; wins: number; draws: number; losses: number; rounds: number; rating: number }[];
      expect(one.every((e) => e.wins === 0 && e.draws === 0 && e.losses === 0 && e.rounds === 0)).toBe(true);
      await finish(r1.round_id, one.map((e, i) => ({ entry_id: e.entry_id, rating: 1000 + i, wins: i, draws: 1, losses: 3 - i, rounds: 1 })));
      const r2 = await startRound(cls);
      const two = r2.entries as unknown as typeof one;
      const before = new Map(one.map((e, i) => [e.entry_id, { wins: i, draws: 1, losses: 3 - i, rounds: 1 }]));
      for (const e of two) expect({ wins: e.wins, draws: e.draws, losses: e.losses, rounds: e.rounds }).toEqual(before.get(e.entry_id));
      // The hub adds this round's numbers to what it was handed (a public ladder works the same way).
      await finish(r2.round_id, two.map((e) => ({ entry_id: e.entry_id, rating: Number(e.rating), wins: e.wins + 2, draws: e.draws, losses: e.losses + 1, rounds: e.rounds + 1 })));
      const shown = await as<{ entry_id: string; wins: number; rounds: number }>(T2, `select entry_id, wins, rounds from ${S}.class_standings($1)`, [cls]);
      for (const row of shown) expect(row).toMatchObject({ wins: before.get(row.entry_id)!.wins + 2, rounds: 2 });
    });
  });

  describe('R1.1-6: a failed round is told from a finished one', () => {
    it('due_ladders_with_key gives the newest round\'s status: failed, then done after a round that finishes', async () => {
      const r = await startRound(cls);
      await su(`update ${S}.rounds set heartbeat_at = now() - interval '11 minutes' where id = $1`, [r.round_id]);
      const row = async () => (await as<{ last_round_status: string; last_round: Date }>(null, `select last_round_status, last_round from ${S}.due_ladders_with_key($1) where ladder_id = $2`, [KEY, cls]))[0];
      expect((await row()).last_round_status).toBe('failed');
      const next = await startRound(cls);
      expect((await row()).last_round_status).toBe('running');
      await finish(next.round_id, []);
      expect((await row()).last_round_status).toBe('done');
    });
  });

  describe('R1.1-7: the replay caps measure the text as sent', () => {
    /** Compact JSON of exactly `n` bytes, with many commas and colons (jsonb's text form adds a space after each). */
    const sized = (n: number) => {
      const head = '{"v":1,"t":[';
      let body = '';
      while (head.length + body.length + 40 < n) body += (body ? ',' : '') + '[1,2]';
      const pad = n - `${head}${body}],"p":""}`.length;
      return `${head}${body}],"p":"${'x'.repeat(Math.max(0, pad))}"}`;
    };

    it('a ladder replay of 100 KB as sent is kept, one byte more is not; another form, the same text with spaces, counts its spaces', async () => {
      const exact = sized(102_400);
      expect(Buffer.byteLength(exact)).toBe(102_400);
      expect((await su<{ n: number }>(`select octet_length($1::jsonb::text) as n`, [exact]))[0].n).toBeGreaterThan(110_000);
      const r = await startRound(AGENT);
      expect(await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, { map: 'cap-1', replay: exact })).toBe('stored');
      expect(await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, { map: 'cap-2', replay: sized(102_401) })).toBe('stored without replay');
      const spaced = sized(90_000).replace(/,/g, ', ');
      expect(Buffer.byteLength(spaced)).toBeGreaterThan(102_400);
      expect(await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, { map: 'cap-3', replay: spaced })).toBe('stored without replay');
      await finish(r.round_id, []);
      const [m] = await su<{ id: string }>(`select id from ${S}.matches where map_id = 'cap-1'`);
      expect(await as<{ n: number }>(null, `select octet_length(${S}.match_replay($1)::text) as n`, [m.id])).toEqual([{ n: 102_400 }]);
    });

    it('a saved replay of 200 KB as sent is kept, one byte more is refused', async () => {
      await as(S2, `insert into ${S}.saved_replays (label, replay) values ('big', $1)`, [sized(204_800)]);
      expect(await failure(as(S2, `insert into ${S}.saved_replays (label, replay) values ('too big', $1)`, [sized(204_801)]))).toMatch(/check/);
      await as(S2, `delete from ${S}.saved_replays where label = 'big'`);
    });
  });

  describe('R1.1-9: execute on a function is revoked by the migration itself', () => {
    it('has no default-privileges line that does nothing, and public executes no function of the schema', async () => {
      expect(migration).not.toMatch(/alter default privileges/i);
      expect(await su(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and has_function_privilege('public', p.oid, 'execute')`, [S])).toEqual([]);
    });
  });

  describe('R1.1-10: a rejected version is not entered again', () => {
    it('refuses the rejected version, and accepts a new version of the same bot', async () => {
      const bot = await newBot(S2, 'Rejected bot');
      const v1 = await newVersion(S2, bot);
      const e1 = await enter(S2, cls, v1);
      await su(`update ${S}.entries set status = 'rejected', reject_reason = 'forfeits' where id = $1`, [e1]);
      expect(await failure(enter(S2, cls, v1))).toMatch(/rejected in this ladder: enter a new version/);
      const v2 = await newVersion(S2, bot);
      expect(await enter(S2, cls, v2)).toMatch(/^[0-9a-f-]{36}$/);
      // The same rejected version may still go into another ladder.
      expect(await enter(S2, HUMAN, v1)).toMatch(/^[0-9a-f-]{36}$/);
    });
  });

  describe('R1.1-11: join codes come from a secure source', () => {
    it('uses gen_random_uuid, not random(), and every character of the alphabet comes up', async () => {
      const fn = (await su<{ src: string }>(`select prosrc as src from pg_proc where proname = 'new_join_code'`))[0].src;
      expect(fn).toMatch(/gen_random_uuid\(\)/);
      expect(fn).not.toMatch(/\brandom\(\)/);
      const codes = (await su<{ c: string }>(`select ${S}.new_join_code() as c from generate_series(1, 300)`)).map((r) => r.c);
      for (const c of codes) expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
      expect(new Set(codes.join('')).size).toBe(31);
      expect(new Set(codes).size).toBe(300);
    });
  });

  describe('R1.1-14 (2): a version deleted between the check and the insert', () => {
    it('answers "version gone", and an ordinary match is still stored', async () => {
      const bot = await newBot(S2, 'Vanishing bot');
      const v = await newVersion(S2, bot);
      await su(`create function ${S}.test_vanish() returns trigger language plpgsql as $$ begin delete from ${S}.bot_versions where id = new.a_version_id and bot_id = '${bot}'; return new; end $$`);
      await su(`create trigger test_vanish before insert on ${S}.matches for each row execute function ${S}.test_vanish()`);
      try {
        const r = await startRound(AGENT);
        expect(await record(r.round_id, v, HOUSE_VERSION.turtler, { map: 'gone' })).toBe('version gone');
        expect(await record(r.round_id, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, { map: 'still' })).toBe('stored');
        await finish(r.round_id, []);
      } finally {
        await su(`drop trigger test_vanish on ${S}.matches`);
        await su(`drop function ${S}.test_vanish()`);
      }
      expect(await su(`select map_id from ${S}.matches where map_id in ('gone', 'still')`)).toEqual([{ map_id: 'still' }]);
    });
  });
});

describe('code review, milestone 1, round 2', () => {
  const T3 = uid(0x73); // a teacher of their own class ladder
  const S3 = uid(0x54); // their student
  let cls: string;
  beforeAll(async () => {
    for (const id of [T3, S3]) await su('insert into auth.users (id) values ($1)', [id]);
    const c = await newClass(T3, 'Round two ladder');
    cls = c.ladder_id;
    await as(S3, `select ${S}.join_ladder($1)`, [c.join_code]);
  });

  describe('R1.2-2: a match both bots forfeit is stored', () => {
    const recordForfeit = (round: string, map: string, winner: string, forfeit: string | null) =>
      one<{ r: string }>(null, `select ${S}.record_match_with_key($1, $2, $3, $4, $5, 3, true, $6, 99, $7, $8) as r`, [KEY, round, HOUSE_VERSION.rusher, HOUSE_VERSION.turtler, map, winner, forfeit, { v: 1 }]);

    it("stores forfeit 'both' with a draw and reads it back through ladder_matches; 'a' and null are stored; 'c' is refused", async () => {
      const r = await startRound(AGENT);
      expect((await recordForfeit(r.round_id, 'both-1', 'draw', 'both')).r).toBe('stored');
      expect((await recordForfeit(r.round_id, 'a-1', 'b', 'a')).r).toBe('stored');
      expect((await recordForfeit(r.round_id, 'none-1', 'draw', null)).r).toBe('stored');
      expect(await failure(recordForfeit(r.round_id, 'c-1', 'draw', 'c'))).toMatch(/23514 .*matches_forfeit_check/);
      await finish(r.round_id, []);
      const rows = await as<{ map_id: string; winner: string; forfeit: string | null }>(null, `select map_id, winner, forfeit from ${S}.ladder_matches($1) where map_id in ('both-1', 'a-1', 'none-1', 'c-1') order by map_id`, [AGENT]);
      expect(rows).toEqual([
        { map_id: 'a-1', winner: 'b', forfeit: 'a' },
        { map_id: 'both-1', winner: 'draw', forfeit: 'both' },
        { map_id: 'none-1', winner: 'draw', forfeit: null },
      ]);
    });
  });

  describe('R1.1-10, first half: a rejected version stays refused after its entry is withdrawn', () => {
    /** A new version of a new bot of S3's, entered in the class ladder and rejected by a round, as the hub would. */
    const rejected = async (name: string) => {
      const v = await newVersion(S3, await newBot(S3, name));
      const e = await enter(S3, cls, v);
      const r = await startRound(cls);
      expect(await finish(r.round_id, [{ entry_id: e, reject_reason: 'forfeited every match', rounds: 1 }])).toMatchObject({ rejected: 1 });
      return { v, e };
    };

    it('withdrawn by the owner, the teacher or an admin, the same version is refused; a new version is accepted', async () => {
      const ways: [string, (e: string) => Promise<unknown>][] = [
        ['the owner', (e) => as(S3, `select ${S}.withdraw_entry($1)`, [e])],
        ['the teacher', (e) => as(T3, `select ${S}.withdraw_entry($1)`, [e])],
        ['an admin', (e) => as(ADM, `select ${S}.admin_hide('entry', $1)`, [e])],
      ];
      for (const [who, withdraw] of ways) {
        const { v, e } = await rejected(`Out by ${who.split(" ").pop()}`);
        expect(await failure(enter(S3, cls, v)), who).toMatch(/rejected in this ladder: enter a new version/);
        await withdraw(e);
        expect(await su(`select status, reject_reason from ${S}.entries where id = $1`, [e]), who).toEqual([{ status: 'withdrawn', reject_reason: 'forfeited every match' }]);
        expect(await failure(enter(S3, cls, v)), who).toMatch(/rejected in this ladder: enter a new version/);
        const bot = (await su<{ bot_id: string }>(`select bot_id from ${S}.bot_versions where id = $1`, [v]))[0].bot_id;
        const fresh = await enter(S3, cls, await newVersion(S3, bot));
        await as(S3, `select ${S}.withdraw_entry($1)`, [fresh]);
      }
    });

    it('the nearest case the old code got right: a version withdrawn and never rejected is accepted again', async () => {
      const v = await newVersion(S3, await newBot(S3, 'Withdrawn, never rejected'));
      const e = await enter(S3, cls, v);
      await as(S3, `select ${S}.withdraw_entry($1)`, [e]);
      const again = await enter(S3, cls, v);
      expect(again).not.toBe(e);
      expect(await su(`select status from ${S}.entries where id = $1`, [again])).toEqual([{ status: 'pending' }]);
      await as(S3, `select ${S}.withdraw_entry($1)`, [again]);
    });
  });

  describe('R1.2-4: the public standings order ties by the entry\'s age, as standings_of and class_standings do', () => {
    it('two entries at one rating, whose names are in the opposite order to their ages', async () => {
      const Z = uid(0x2e7a);
      const AL = uid(0xa1fa);
      for (const id of [Z, AL]) await su('insert into auth.users (id) values ($1)', [id]);
      const zeta = await enter(Z, HUMAN, await newVersion(Z, await newBot(Z, 'zeta')));
      const alpha = await enter(AL, HUMAN, await newVersion(AL, await newBot(AL, 'alpha')));
      await su(`update ${S}.entries set created_at = now() - interval '1 hour' where id = $1`, [zeta]);
      const shown = await as<{ entry_id: string; bot_name: string; rating: string }>(null, `select * from ${S}.public_standings('human')`);
      const ids = shown.map((r) => r.entry_id);
      expect(ids.indexOf(zeta)).toBeLessThan(ids.indexOf(alpha));
      expect(Number(shown.find((r) => r.entry_id === zeta)!.rating)).toBe(Number(shown.find((r) => r.entry_id === alpha)!.rating));
      // The whole list in standings_of's own order, with the same columns as before.
      expect(ids).toEqual((await su<{ entry_id: string }>(`select entry_id from ${S}.standings_of($1)`, [HUMAN])).map((r) => r.entry_id));
      expect(Object.keys(shown[0])).toEqual(['rank', 'entry_id', 'status', 'handle', 'bot_name', 'version', 'rating', 'wins', 'draws', 'losses', 'rounds', 'agent_note', 'house', 'bot_id', 'version_id']);
      for (const e of [zeta, alpha]) await su(`update ${S}.entries set status = 'withdrawn' where id = $1`, [e]);
    });
  });

  describe('R1.2-7 (3): an admin does not withdraw a house anchor either', () => {
    it('admin_hide(entry) refuses an anchor of a public and of a class ladder, and the anchors stay', async () => {
      const pub = await as<{ entry_id: string }>(null, `select entry_id from ${S}.public_standings('agent') where house`);
      const own = await as<{ entry_id: string }>(T3, `select entry_id from ${S}.class_standings($1) where house`, [cls]);
      expect(pub.length).toBe(3);
      expect(own.length).toBe(3);
      for (const a of [pub[0], own[0]]) expect(await failure(as(ADM, `select ${S}.admin_hide('entry', $1)`, [a.entry_id]))).toMatch(/P0001 A house anchor is not withdrawn/);
      expect((await as(null, `select 1 from ${S}.public_standings('agent') where house`)).length).toBe(3);
      expect((await as(T3, `select 1 from ${S}.class_standings($1) where house`, [cls])).length).toBe(3);
    });
  });
});

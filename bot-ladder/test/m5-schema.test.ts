/**
 * Milestone 5's migrations on a real Postgres (PGlite), on top of 0001:
 * - 0002_moderation_locks.sql (CR-7, AC-93 (a) to (f)): what `admin_hide` removes stays removed until
 *   `admin_unlock`; the lock is keyed where the owner's delete cannot reach it, blocks only its own field, and an id
 *   that does not exist changes nothing. This is acceptance/m1.md's probe of "Re-check at 2b4b4cc", now refused.
 * - 0003_match_list_mark.sql (AC-61 with CR-20; D-126's spec issue; D-158): `ladder_matches.replay_too_large`.
 * - 0004_people_and_join_code.sql (CR-26, CR-27; D-172): `admin_users()` from `players` too, and the join code
 *   readable only through `class_join_code()`.
 * AC-93 (e), every M1 test of AC-26 unchanged on 0001 plus 0002, is test/schema.test.ts, which applies every file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOCKED_TEXT } from '../src/lib/moderation.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.join(HERE, '..', 'supabase', 'migrations');
const FILES = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
const S = 'app_bot_ladder';
const HUMAN = '00000000-0000-4000-a000-000000000001';
const AGENT = '00000000-0000-4000-a000-000000000002';
const RUSHER_V = '00000000-0000-4000-c000-000000000002';
const SCOUT_V = '00000000-0000-4000-c000-000000000004';
const RUSHER_BOT = '00000000-0000-4000-b000-000000000002';
const KEY = 'runner-key-for-tests-0123456789abcdef';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uid(0x1);
const OTHER = uid(0x2);
const ADM = uid(0xad);
const NEVER = uid(0x404);

const STAND_IN = `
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

async function inTx<T>(who: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
    return fn(tx);
  });
}
const as = async <R = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []): Promise<R[]> => inTx(who, async (tx) => (await tx.query<R>(sql, params)).rows);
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
async function newBot(who: string, name: string): Promise<string> {
  return (await as<{ id: string }>(who, `insert into ${S}.bots (name) values ($1) returning id`, [name]))[0].id;
}
async function newVersion(who: string, bot: string, n = Math.random()): Promise<string> {
  return (await as<{ id: string }>(who, `insert into ${S}.bot_versions (bot_id, source) values ($1, $2) returning id`, [bot, `function onTick(view, api) { /* ${n} */ }`]))[0].id;
}
const enter = async (who: string, ladder: string, version: string, note: string | null = null) =>
  (await as<{ e: string }>(who, `select ${S}.enter_ladder($1, $2, $3) as e`, [ladder, version, note]))[0].e;
const hide = (kind: string, id: string, who: string | null = ADM) => as(who, `select ${S}.admin_hide($1, $2)`, [kind, id]);
const unlock = (kind: string, id: string, who: string | null = ADM) => as(who, `select ${S}.admin_unlock($1, $2)`, [kind, id]);
const locks = () => su<{ kind: string; user_id: string | null; bot_id: string | null }>(`select kind, user_id, bot_id from ${S}.moderation_locks order by kind, user_id, bot_id`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STAND_IN);
  for (const f of FILES) await db.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  for (const [id, email] of [[OWNER, 'owner@example.com'], [OTHER, 'other@example.com'], [ADM, 'admin@example.com']]) await su('insert into auth.users (id, email) values ($1, $2)', [id, email]);
  await su('insert into platform.admins (user_id) values ($1)', [ADM]);
  await su(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY, 'utf8').digest('hex')]);
});

describe('AC-94: one string in one file', () => {
  it("the migration's refusal is the page's text, word for word", () => {
    const sql = fs.readFileSync(path.join(MIGRATIONS, '0002_moderation_locks.sql'), 'utf8');
    const raised = [...sql.matchAll(/raise exception '([^']*admin[^']*)'/g)].map((m) => m[1]).filter((t) => t.includes('allows a new one'));
    expect(raised).toEqual([LOCKED_TEXT, LOCKED_TEXT]);
  });
  it('0001 is not edited: it still holds admin_hide without a lock, and 0002 to 0004 are new files', () => {
    expect(FILES).toEqual(['0001_init.sql', '0002_moderation_locks.sql', '0003_match_list_mark.sql', '0004_people_and_join_code.sql']);
    expect(fs.readFileSync(path.join(MIGRATIONS, '0001_init.sql'), 'utf8')).not.toMatch(/moderation_locks/);
  });
});

describe('AC-93: the locks of migration 0002', () => {
  let rude: string; // a bot whose name is removed
  let agentBot: string; // a bot with an agent note that is removed
  let agentVersion: string;
  let spare: string; // another bot of the same owner

  beforeAll(async () => {
    await as(OWNER, `insert into ${S}.players (handle) values ('RudeWord')`);
    rude = await newBot(OWNER, 'Rude bot');
    await newVersion(OWNER, rude);
    agentBot = await newBot(OWNER, 'Agent one');
    agentVersion = await newVersion(OWNER, agentBot);
    await enter(OWNER, AGENT, agentVersion, 'A rude note');
    spare = await newBot(OWNER, 'Spare');
  });

  it('(a) admin_hide on a handle, a bot name and a note clears each and locks it in the same call, keyed by the person and by the bot', async () => {
    await hide('handle', OWNER);
    await hide('bot_name', rude);
    await hide('note', agentBot);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [OWNER])).toEqual([{ handle: null }]);
    expect(await su(`select name, agent_note from ${S}.bots where id = any($1) order by name`, [[rude, agentBot]])).toEqual([
      { name: 'Agent one', agent_note: '' },
      { name: 'Renamed bot', agent_note: null },
    ]);
    expect(await locks()).toEqual([
      { kind: 'bot_name', user_id: null, bot_id: rude },
      { kind: 'handle', user_id: OWNER, bot_id: null },
      { kind: 'note', user_id: null, bot_id: agentBot },
    ]);
  });

  it('(a) a non-admin\'s admin_hide changes nothing and writes no lock (the lock and the clearing are one transaction)', async () => {
    const before = await locks();
    expect(await failure(hide('bot_name', spare, OTHER))).toMatch(/permission denied/);
    expect(await su(`select name from ${S}.bots where id = $1`, [spare])).toEqual([{ name: 'Spare' }]);
    expect(await locks()).toEqual(before);
  });

  it('(a) the owner can neither read nor write the locks, and their own delete does not reach the handle\'s lock', async () => {
    expect(await failure(as(OWNER, `select * from ${S}.moderation_locks`))).toMatch(/permission denied/);
    expect(await failure(as(OWNER, `delete from ${S}.moderation_locks`))).toMatch(/permission denied/);
    expect(await failure(as(null, `select * from ${S}.moderation_locks`))).toMatch(/permission denied/);
    // The functions that call no admin check are not reachable either.
    expect(await failure(as(OWNER, `select ${S}.admin_locks()`))).toMatch(/permission denied/);
  });

  it('(b) the probe of acceptance/m1.md "Re-check at 2b4b4cc" is refused: the handle and the bot name cannot be put back, with the page\'s words, and nothing changes', async () => {
    expect(await failure(as(OWNER, `update ${S}.players set handle = 'RudeWord' where user_id = $1`, [OWNER]))).toBe(`P0001 ${LOCKED_TEXT}`);
    expect(await failure(as(OWNER, `update ${S}.bots set name = 'Rude bot' where id = $1`, [rude]))).toBe(`P0001 ${LOCKED_TEXT}`);
    // Another text is refused the same way: the lock is on the field, not on the old words ("RudeWord1").
    expect(await failure(as(OWNER, `update ${S}.players set handle = 'RudeWord1' where user_id = $1`, [OWNER]))).toBe(`P0001 ${LOCKED_TEXT}`);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [OWNER])).toEqual([{ handle: null }]);
    expect(await su(`select name from ${S}.bots where id = $1`, [rude])).toEqual([{ name: 'Renamed bot' }]);
  });

  it('(b) deleting one\'s own players row and inserting it again does not lift the handle\'s lock', async () => {
    const msg = await failure(
      inTx(OWNER, async (tx) => {
        await tx.query(`delete from ${S}.players where user_id = $1`, [OWNER]);
        await tx.query(`insert into ${S}.players (handle) values ('RudeWord')`);
      }),
    );
    expect(msg).toBe(`P0001 ${LOCKED_TEXT}`);
    // The transaction rolled back: the row is there, still without a handle.
    expect(await su(`select handle from ${S}.players where user_id = $1`, [OWNER])).toEqual([{ handle: null }]);
    // Deleted in one request and inserted in the next: the same.
    await as(OWNER, `delete from ${S}.players where user_id = $1`, [OWNER]);
    expect(await failure(as(OWNER, `insert into ${S}.players (handle) values ('RudeWord')`))).toBe(`P0001 ${LOCKED_TEXT}`);
    expect(await locks()).toContainEqual({ kind: 'handle', user_id: OWNER, bot_id: null });
    // A row with no handle is not a handle put back.
    await as(OWNER, `insert into ${S}.players (handle) values (null)`);
  });

  it('(b) enter_ladder with a new note on a bot whose note was removed is refused with the same words (it runs as the schema\'s owner)', async () => {
    const v2 = await newVersion(OWNER, agentBot);
    expect(await failure(enter(OWNER, AGENT, v2, 'Another note'))).toBe(`P0001 ${LOCKED_TEXT}`);
    expect(await su(`select agent_note from ${S}.bots where id = $1`, [agentBot])).toEqual([{ agent_note: '' }]);
    expect(await su(`select count(*)::int as n from ${S}.entries where version_id = $1`, [v2])).toEqual([{ n: 0 }]);
  });

  it('(b) "Delete all my data" does not lift the handle\'s lock either', async () => {
    const X = uid(0x77);
    await su('insert into auth.users (id) values ($1)', [X]);
    await as(X, `insert into ${S}.players (handle) values ('Abuser')`);
    await hide('handle', X);
    await as(X, `select ${S}.delete_my_data()`);
    expect(await su(`select count(*)::int as n from ${S}.players where user_id = $1`, [X])).toEqual([{ n: 0 }]);
    expect(await failure(as(X, `insert into ${S}.players (handle) values ('Abuser')`))).toBe(`P0001 ${LOCKED_TEXT}`);
    // The account's deletion takes the lock with it (AC-27).
    await su('delete from auth.users where id = $1', [X]);
    expect(await su(`select count(*)::int as n from ${S}.moderation_locks where user_id = $1`, [X])).toEqual([{ n: 0 }]);
  });

  it('(c) a lock blocks only its own field: another bot is renamed, versions are saved, and the human track takes an entry with no note', async () => {
    await as(OWNER, `update ${S}.bots set name = 'Spare two' where id = $1`, [spare]);
    expect(await su(`select name from ${S}.bots where id = $1`, [spare])).toEqual([{ name: 'Spare two' }]);
    const v = await newVersion(OWNER, rude);
    expect(await su(`select version from ${S}.bot_versions where id = $1`, [v])).toEqual([{ version: 2 }]);
    // The bot whose name is locked still enters the human ladder, and "Share source" still changes.
    const e = await enter(OWNER, HUMAN, v);
    expect(await su(`select status from ${S}.entries where id = $1`, [e])).toEqual([{ status: 'pending' }]);
    await as(OWNER, `update ${S}.bots set share_source = true where id = $1`, [rude]);
    const sv = await newVersion(OWNER, spare);
    expect(await enter(OWNER, HUMAN, sv)).toMatch(/^[0-9a-f-]{36}$/);
    // The note-locked bot gets a new version entered in its own (agent) ladder only with its note unchanged; with
    // no note the entry is refused by 0001's own rule, not by the lock.
    expect(await failure(enter(OWNER, AGENT, await newVersion(OWNER, agentBot), null))).toMatch(/needs a note/);
  });

  it('(d) admin_unlock is admin-only, then the owner\'s next change succeeds and is checked by the usual limits', async () => {
    expect(await failure(unlock('handle', OWNER, OWNER))).toMatch(/permission denied/);
    expect(await failure(unlock('handle', OWNER, null))).toMatch(/permission denied/);
    expect(await failure(unlock('sideways', OWNER))).toMatch(/Unknown kind/);
    await unlock('handle', OWNER);
    expect(await failure(as(OWNER, `update ${S}.players set handle = 'x' where user_id = $1`, [OWNER]))).toMatch(/23514/);
    await as(OWNER, `update ${S}.players set handle = 'Polite' where user_id = $1`, [OWNER]);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [OWNER])).toEqual([{ handle: 'Polite' }]);

    await unlock('bot_name', rude);
    expect(await failure(as(OWNER, `update ${S}.bots set name = $2 where id = $1`, [rude, 'x'.repeat(41)]))).toMatch(/23514/);
    await as(OWNER, `update ${S}.bots set name = 'Kind bot' where id = $1`, [rude]);

    await unlock('note', agentBot);
    expect(await failure(enter(OWNER, AGENT, await newVersion(OWNER, agentBot), 'n'.repeat(501)))).toMatch(/at most 500 characters/);
    await enter(OWNER, AGENT, await newVersion(OWNER, agentBot), 'Written by an agent in an hour');
    expect(await su(`select agent_note from ${S}.bots where id = $1`, [agentBot])).toEqual([{ agent_note: 'Written by an agent in an hour' }]);
    expect(await locks()).toEqual([]);
  });

  it('(d) admin_locks lists each lock for the panel, with the email and the bot\'s name now; a non-admin is refused', async () => {
    await hide('bot_name', rude);
    await hide('handle', OWNER);
    const rows = await as<{ kind: string; target_id: string; email: string; bot_name: string | null }>(ADM, `select kind, target_id, email, bot_name from ${S}.admin_locks() order by kind`);
    expect(rows).toEqual([
      { kind: 'bot_name', target_id: rude, email: 'owner@example.com', bot_name: 'Renamed bot' },
      { kind: 'handle', target_id: OWNER, email: 'owner@example.com', bot_name: null },
    ]);
    expect(await failure(as(OTHER, `select * from ${S}.admin_locks()`))).toMatch(/permission denied/);
    await unlock('bot_name', rude);
    await unlock('handle', OWNER);
  });

  it('(d) hiding again after an unlock locks again; hiding twice keeps one lock', async () => {
    await hide('bot_name', spare);
    await hide('bot_name', spare);
    expect((await locks()).filter((l) => l.bot_id === spare)).toEqual([{ kind: 'bot_name', user_id: null, bot_id: spare }]);
    expect(await failure(as(OWNER, `update ${S}.bots set name = 'Spare' where id = $1`, [spare]))).toBe(`P0001 ${LOCKED_TEXT}`);
    await unlock('bot_name', spare);
    await as(OWNER, `update ${S}.bots set name = 'Spare' where id = $1`, [spare]);
  });

  it('(e) a person with no lock is not affected: the other person renames and names freely', async () => {
    await as(OTHER, `insert into ${S}.players (handle) values ('Bystander')`);
    const b = await newBot(OTHER, 'Mine');
    await as(OTHER, `update ${S}.bots set name = 'Still mine' where id = $1`, [b]);
    await as(OTHER, `update ${S}.players set handle = 'Bystander2' where user_id = $1`, [OTHER]);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [OTHER])).toEqual([{ handle: 'Bystander2' }]);
  });

  it('(f) admin_hide and admin_unlock on an id that does not exist change nothing and raise nothing; a house bot is refused and keeps its name', async () => {
    const before = await locks();
    for (const kind of ['handle', 'bot_name', 'note', 'entry']) {
      expect(await failure(hide(kind, NEVER))).toBe('no error');
      expect(await failure(unlock(kind === 'entry' ? 'note' : kind, NEVER))).toBe('no error');
    }
    // An id of the other kind (a bot's id as a person, a person's id as a bot) is no different from one that does not exist.
    expect(await failure(hide('handle', rude))).toBe('no error');
    expect(await failure(hide('note', OWNER))).toBe('no error');
    expect(await locks()).toEqual(before);
    // A house bot: refused, as an anchor's entry is (D-22), so nothing is left that admin_unlock cannot undo (minor (f)).
    for (const kind of ['bot_name', 'note']) expect(await failure(hide(kind, RUSHER_BOT))).toBe('P0001 A house bot is not moderated');
    expect(await locks()).toEqual(before);
    expect(await su(`select name from ${S}.bots where id = $1`, [RUSHER_BOT])).toEqual([{ name: 'Rusher' }]);
  });

  it('an operator\'s own SQL (no request role) is not held back by the lock', async () => {
    await hide('bot_name', spare);
    await su(`update ${S}.bots set name = 'Spare' where id = $1`, [spare]);
    expect(await su(`select name from ${S}.bots where id = $1`, [spare])).toEqual([{ name: 'Spare' }]);
    await unlock('bot_name', spare);
  });
});

describe('0003: the match list says which match holds the mark for a replay too large to keep (AC-61, D-158)', () => {
  it('replay_too_large is true for the mark only; has_replay and the other columns are as 0001 gives them', async () => {
    const r = (await as<{ r: { round_id: string } }>(null, `select ${S}.start_round_with_key($1, $2, 3) as r`, [KEY, HUMAN]))[0].r;
    const rec = (b: string, map: string, replay: unknown) =>
      as(null, `select ${S}.record_match_with_key($1, $2, $3, $4, $5, 7, true, 'a', 1200, null, $6)`, [KEY, r.round_id, RUSHER_V, b, map, replay === null ? null : JSON.stringify(replay)]);
    await rec(SCOUT_V, 'open-field', { tooLarge: true, bytes: 276_562 });
    await rec(SCOUT_V, 'corridor', { v: 1, mapId: 'corridor', ticks: [], note: 'x'.repeat(300) });
    await rec(SCOUT_V, 'ore-rush', null);
    // A replay that happens to hold a key named tooLarge, and is long, is a replay.
    await su(`update ${S}.replays set replay = $2 where match_id = (select id from ${S}.matches where round_id = $1 and map_id = 'corridor')`, [r.round_id, JSON.stringify({ v: 1, tooLarge: true, pad: 'y'.repeat(300) })]);
    await as(null, `select ${S}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
    const rows = await as<{ map_id: string; has_replay: boolean; replay_too_large: boolean; winner: string; a_bot: string; b_bot: string }>(
      null,
      `select map_id, has_replay, replay_too_large, winner, a_bot, b_bot from ${S}.ladder_matches($1) where round_id = $2 order by map_id`,
      [HUMAN, r.round_id],
    );
    expect(rows).toEqual([
      { map_id: 'corridor', has_replay: true, replay_too_large: false, winner: 'a', a_bot: 'Rusher', b_bot: 'Scout and counter' },
      { map_id: 'open-field', has_replay: true, replay_too_large: true, winner: 'a', a_bot: 'Rusher', b_bot: 'Scout and counter' },
      { map_id: 'ore-rush', has_replay: false, replay_too_large: false, winner: 'a', a_bot: 'Rusher', b_bot: 'Scout and counter' },
    ]);
  });

  it('a long replay that compresses small and holds a key named tooLarge is a replay; the stored size is tested before any value is read (R5.1-4)', async () => {
    const r = (await as<{ r: { round_id: string } }>(null, `select ${S}.start_round_with_key($1, $2, 1) as r`, [KEY, HUMAN]))[0].r;
    await as(null, `select ${S}.record_match_with_key($1, $2, $3, $4, 'open-field', 7, true, 'a', 1200, null, $5)`, [KEY, r.round_id, RUSHER_V, SCOUT_V, JSON.stringify({ tooLarge: true, bytes: 9, pad: 'z'.repeat(3000) })]);
    await as(null, `select ${S}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
    const sizes = await su<{ stored: number; text: number }>(
      `select pg_column_size(replay) as stored, octet_length(replay::text) as text from ${S}.replays where match_id = (select id from ${S}.matches where round_id = $1)`,
      [r.round_id],
    );
    // The case the size test alone would get wrong: stored in under 200 bytes, read as over 3,000.
    expect(sizes[0].stored).toBeLessThanOrEqual(200);
    expect(sizes[0].text).toBeGreaterThan(3000);
    const rows = await as<{ has_replay: boolean; replay_too_large: boolean }>(null, `select has_replay, replay_too_large from ${S}.ladder_matches($1) where round_id = $2`, [HUMAN, r.round_id]);
    expect(rows).toEqual([{ has_replay: true, replay_too_large: false }]);
    // The order of the tests: pg_column_size, which reads no value, first; then the exact length of the few short ones.
    const src = (await su<{ src: string }>(`select prosrc as src from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = 'ladder_matches'`, [S]))[0].src;
    const size = src.indexOf('pg_column_size(r.replay) > 200 then false');
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThan(src.indexOf('octet_length(r.replay::text) <= 200'));
  });

  it('a_house and b_house say which side is a house bot; a person with no display name is not one (R5.1-1)', async () => {
    const bot = await newBot(OWNER, 'Nameless bot');
    const v = await newVersion(OWNER, bot);
    const r = (await as<{ r: { round_id: string } }>(null, `select ${S}.start_round_with_key($1, $2, 1) as r`, [KEY, HUMAN]))[0].r;
    await as(null, `select ${S}.record_match_with_key($1, $2, $3, $4, 'corridor', 7, false, 'b', 1200, null, null)`, [KEY, r.round_id, v, RUSHER_V]);
    await as(null, `select ${S}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
    const rows = await as<{ a_handle: string | null; b_handle: string | null; a_house: boolean; b_house: boolean; a_side_first: boolean }>(
      null,
      `select a_handle, b_handle, a_house, b_house, a_side_first from ${S}.ladder_matches($1) where round_id = $2`,
      [HUMAN, r.round_id],
    );
    expect(rows).toEqual([{ a_handle: null, b_handle: null, a_house: false, b_house: true, a_side_first: false }]);
  });

  it('keeps 0001\'s columns in their order, adds three at the end, and keeps the grant: anyone, signed in or not', async () => {
    const cols = await su<{ args: string }>(`select pg_get_function_result(p.oid) as args from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = 'ladder_matches'`, [S]);
    expect(cols).toHaveLength(1);
    expect(cols[0].args).toBe(
      'TABLE(match_id uuid, round_id uuid, map_id text, seed bigint, a_side_first boolean, winner text, ticks integer, forfeit text, a_bot text, a_handle text, b_bot text, b_handle text, created_at timestamp with time zone, has_replay boolean, a_bot_id uuid, b_bot_id uuid, replay_too_large boolean, a_house boolean, b_house boolean)',
    );
    const can = await su<{ anon: boolean; auth: boolean; pub: boolean }>(
      `select has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
         exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as pub
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = 'ladder_matches'`,
      [S],
    );
    expect(can).toEqual([{ anon: true, auth: true, pub: false }]);
  });
});

describe('0004 (CR-26): admin_users() lists every person with a display name, also one who never touched', () => {
  const EVE = uid(0xe5);
  const VIS = uid(0xe6);
  beforeAll(async () => {
    await su('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [EVE, 'eve@example.com', VIS, 'visitor@example.com']);
  });

  it('a handle set through the Data API alone is listed, with first and last seen null; a visit without a handle still is; Remove name works on it', async () => {
    await as(EVE, `insert into ${S}.players (handle) values ('Eve_rude')`);
    await as(EVE, `insert into ${S}.bots (name) values ('Evebot')`);
    await as(VIS, `select ${S}.touch_visit()`);
    const rows = await as<{ user_id: string; email: string; handle: string | null; first_seen: Date | null; last_seen: Date | null; bots: number; entries: number }>(ADM, `select * from ${S}.admin_users()`);
    expect(rows.find((r) => r.user_id === EVE)).toEqual({ user_id: EVE, email: 'eve@example.com', handle: 'Eve_rude', first_seen: null, last_seen: null, bots: 1, entries: 0 });
    const v = rows.find((r) => r.user_id === VIS)!;
    expect(v.handle).toBeNull();
    expect(v.first_seen).toBeInstanceOf(Date);
    // One row a person, also for one with both rows.
    expect(new Set(rows.map((r) => r.user_id)).size).toBe(rows.length);
    await hide('handle', EVE);
    expect(await su(`select handle from ${S}.players where user_id = $1`, [EVE])).toEqual([{ handle: null }]);
    expect(await failure(as(EVE, `update ${S}.players set handle = 'Eve_again'`))).toContain(LOCKED_TEXT);
    await unlock('handle', EVE);
  });

  it('keeps its result columns, its refusal and its grant', async () => {
    expect(await failure(as(OWNER, `select * from ${S}.admin_users()`))).toMatch(/permission denied/);
    expect(await failure(as(null, `select * from ${S}.admin_users()`))).toMatch(/permission denied/);
    const [r] = await su<{ res: string }>(`select pg_get_function_result(p.oid) as res from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = 'admin_users'`, [S]);
    expect(r.res).toBe('TABLE(user_id uuid, email text, handle text, first_seen timestamp with time zone, last_seen timestamp with time zone, bots integer, entries integer)');
  });
});

describe('0004 (CR-27): a member reads the ladder but not its join code; the teacher reads it through class_join_code()', () => {
  const TEACH = uid(0x7e);
  const STU = uid(0x5e);
  let ladder: string;
  let code: string;
  beforeAll(async () => {
    await su('insert into auth.users (id, email) values ($1, $2), ($3, $4)', [TEACH, 'teach@example.com', STU, 'stu@example.com']);
    const [c] = await as<{ ladder_id: string; join_code: string }>(TEACH, `select * from ${S}.create_class_ladder('Code class')`);
    ladder = c.ladder_id;
    code = c.join_code;
    await as(STU, `select ${S}.join_ladder($1)`, [code]);
  });

  it('a student reads the row\'s other columns, and select join_code is refused, before and after Rotate; the teacher is refused it too, and reads it by the function', async () => {
    expect(await as(STU, `select id, kind, track, name, owner_id from ${S}.ladders where id = $1`, [ladder])).toEqual([{ id: ladder, kind: 'class', track: null, name: 'Code class', owner_id: TEACH }]);
    // AC-66: the student, a signed-in stranger and the teacher alike (R5.F2-2).
    for (const who of [STU, OTHER, TEACH]) {
      expect(await failure(as(who, `select join_code from ${S}.ladders where id = $1`, [ladder]))).toMatch(/permission denied/);
      expect(await failure(as(who, `select * from ${S}.ladders`))).toMatch(/permission denied/);
    }
    expect(await as(TEACH, `select ${S}.class_join_code($1) as c`, [ladder])).toEqual([{ c: code }]);
    const [{ c: next }] = await as<{ c: string }>(TEACH, `select ${S}.rotate_code($1) as c`, [ladder]);
    expect(next).not.toBe(code);
    expect(await failure(as(STU, `select join_code from ${S}.ladders where id = $1`, [ladder]))).toMatch(/permission denied/);
    expect(await as(TEACH, `select ${S}.class_join_code($1) as c`, [ladder])).toEqual([{ c: next }]);
  });

  it('class_join_code says "Not found" to a member, a stranger, an admin and for a public ladder, and is not a visitor\'s', async () => {
    for (const who of [STU, OTHER, ADM]) expect(await failure(as(who, `select ${S}.class_join_code($1)`, [ladder])), who).toMatch(/Not found/);
    expect(await failure(as(TEACH, `select ${S}.class_join_code($1)`, [HUMAN]))).toMatch(/Not found/);
    expect(await failure(as(null, `select ${S}.class_join_code($1)`, [ladder]))).toMatch(/permission denied/);
    const [can] = await su<{ anon: boolean; auth: boolean; pub: boolean; definer: boolean; path: boolean }>(
      `select has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
         exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as pub, p.prosecdef as definer,
         exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""') as path
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = 'class_join_code'`,
      [S],
    );
    expect(can).toEqual({ anon: false, auth: true, pub: false, definer: true, path: true });
  });

  it('the teacher still renames the ladder (0001\'s column grant), and joining, rotating and deleting work through their functions', async () => {
    expect(await as(TEACH, `update ${S}.ladders set name = 'Code class two' where id = $1 returning id`, [ladder])).toEqual([{ id: ladder }]);
    expect(await as(STU, `update ${S}.ladders set name = 'Mine now' where id = $1 returning id`, [ladder])).toEqual([]);
    const [{ c: now }] = await as<{ c: string }>(TEACH, `select ${S}.class_join_code($1) as c`, [ladder]);
    expect(await as(OTHER, `select ${S}.join_ladder($1) as l`, [now])).toEqual([{ l: ladder }]);
    await as(TEACH, `select ${S}.delete_class_ladder($1)`, [ladder]);
    expect(await su(`select 1 from ${S}.ladders where id = $1`, [ladder])).toEqual([]);
  });
});

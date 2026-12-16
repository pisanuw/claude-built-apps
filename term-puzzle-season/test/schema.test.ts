/**
 * AC-2, AC-3, AC-4 and AC-5 (and S2-1): migration 0001 on a real Postgres (PGlite, Postgres 17) with the stand-ins of
 * test/pglite-rest.ts, applied twice. Every rule of section 5 is tried with one accepted and one refused case, each
 * as the role and person the Data API would use.
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { failure, insertPool, poolFixtures, S, startDb, uid, type Db } from './db';

const DIR = path.join('supabase', 'migrations');
// Every migration in order (0001, then 0002 of milestone 3), so the second application is of the whole schema.
const MIGRATION = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => fs.readFileSync(path.join(DIR, f), 'utf8'))
  .join('\n');
const A = uid(0xa); // organiser
const B = uid(0xb); // player
const C = uid(0xc); // player
const D = uid(0xd); // a signed-in stranger, who runs a group of their own
const hex = (c: string, n: number) => c.repeat(n);

let d: Db;
let group: { group_id: string; season_id: string; season_puzzle_id: string; join_code: string };
let groupD: { group_id: string; season_id: string; season_puzzle_id: string; join_code: string };

beforeAll(async () => {
  d = await startDb();
  // AC-2: the second application raises nothing (0001 and 0002, each written to run twice).
  await d.db.exec(MIGRATION);
  for (const who of [A, B, C, D]) await d.addUser(who);
  group = await d.rpc(A, 'create_group', ['Club', 'America/Los_Angeles', true]);
  groupD = await d.rpc(D, 'create_group', ['Mine', 'Europe/Madrid', true]);
  expect(await d.rpc(B, 'join_group', [group.join_code, 'Bea', true])).toMatchObject({ ok: true });
  expect(await d.rpc(C, 'join_group', [group.join_code, 'Cy', true])).toMatchObject({ ok: true });
  await insertPool(d, group.season_puzzle_id, A, await poolFixtures('p01', [11, 12, 13]));
  expect(await d.rpc(B, 'assign_input', [group.season_puzzle_id])).toMatchObject({ ok: true });
}, 60_000);

const TABLES = ['assignments', 'attempts', 'groups', 'join_failures', 'members', 'pool', 'season_puzzles', 'seasons', 'solves', 'visits'];

// Section 5's functions and who may execute each; the helpers and trigger functions are executable by nobody.
const EXECUTE: Record<string, string[]> = {
  is_member: ['authenticated'],
  touch_visit: ['authenticated'],
  create_group: ['authenticated'],
  join_group: ['authenticated'],
  join_code_of: ['authenticated'],
  assign_input: ['authenticated'],
  record_answer: ['authenticated'],
  normalise_answer: [],
  group_progress: ['authenticated'],
  puzzle_statement: ['authenticated'],
  pool_status: ['authenticated'],
  reset_pool: ['authenticated'],
  new_code: [],
  tg_pool_limit: [],
  tg_season_puzzles_identity: [],
  tg_season_puzzles_limit: [],
  tg_seasons_limit: [],
  // 0002 (milestone 3): section 5's list, puzzle_phase (D-56), and the helpers, which nobody may execute.
  season_board: ['authenticated'],
  season_stats: ['authenticated'],
  set_share: ['authenticated'],
  share_code_of: ['authenticated'],
  shared_board: ['anon', 'authenticated'],
  export_my_data: ['authenticated'],
  delete_my_data: ['authenticated'],
  remove_member: ['authenticated'],
  new_join_code: ['authenticated'],
  leave_group: ['authenticated'],
  purge_expired: ['anon', 'authenticated'],
  is_admin: ['authenticated'],
  require_admin: [],
  admin_users: ['authenticated'],
  admin_groups: ['authenticated'],
  puzzle_phase: ['authenticated'],
  board_rows: [],
  days_label: [],
  policy_sentence: [],
  new_share_code: [],
  season_owner: [],
  not_owner_of_group: [],
  uploads_full: [],
  leave_wait: [],
};

describe('AC-2: the schema, its row level security, grants and functions', () => {
  it('creates every table of section 5 in the schema, each with row level security on and not forced', async () => {
    const rows = await d.su<{ relname: string; rls: boolean; forced: boolean }>(
      `select c.relname, c.relrowsecurity as rls, c.relforcerowsecurity as forced from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r' order by 1`,
      [S],
    );
    expect(rows.map((r) => r.relname)).toEqual(TABLES);
    expect(rows.every((r) => r.rls && !r.forced)).toBe(true);
  });

  it('anon has no privilege on any table or column, and execute only on shared_board and purge_expired (0002)', async () => {
    // 0002 gives anon the schema's usage for its two functions (SPEC section 5); 0001 gave it nothing.
    expect((await d.su<{ u: boolean }>(`select has_schema_privilege('anon', $1, 'USAGE') as u`, [S]))[0].u).toBe(true);
    for (const t of TABLES) {
      const [r] = await d.su<{ t: boolean; c: boolean }>(
        `select has_table_privilege('anon', $1, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as t, has_any_column_privilege('anon', $1, 'SELECT,INSERT,UPDATE,REFERENCES') as c`,
        [`${S}.${t}`],
      );
      expect(r, t).toEqual({ t: false, c: false });
    }
    const fns = await d.su<{ proname: string; x: boolean }>(`select p.proname, has_function_privilege('anon', p.oid, 'EXECUTE') as x from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1`, [S]);
    expect(fns.length).toBe(Object.keys(EXECUTE).length);
    expect(fns.filter((f) => f.x).map((f) => f.proname).sort()).toEqual(['purge_expired', 'shared_board']);
    // And anon's calls are refused by the grants, as the Data API would answer them.
    expect(await failure(d.as(null, `select id from ${S}.groups`))).toMatch(/^42501/);
    expect(await failure(d.rpc(null, 'group_progress', [group.group_id]))).toMatch(/^42501/);
  });

  it('every function is security definer with an empty search_path', async () => {
    const rows = await d.su<{ proname: string; secdef: boolean; config: string[] | null }>(
      `select p.proname, p.prosecdef as secdef, p.proconfig as config from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by 1`,
      [S],
    );
    for (const r of rows) {
      expect(r.secdef, r.proname).toBe(true);
      expect(r.config, r.proname).toEqual(['search_path=""']);
    }
  });

  it('lists each function with the roles that may execute it, equal to section 5 (PUBLIC revoked)', async () => {
    const rows = await d.su<{ proname: string; pub: boolean; auth: boolean; anon: boolean }>(
      `select p.proname,
         exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1`,
      [S],
    );
    const got = Object.fromEntries(rows.map((r) => [r.proname, [...(r.pub ? ['PUBLIC'] : []), ...(r.anon ? ['anon'] : []), ...(r.auth ? ['authenticated'] : [])]]));
    expect(got).toEqual(EXECUTE);
  });
});

describe('AC-3 and S2-1: the constraints and triggers of 0001, each with one accepted and one refused case', () => {
  const spRow = (season: string, extra: Record<string, unknown> = {}) => ({
    season_id: season,
    position: 2,
    kind: 'library',
    puzzle_key: 'p01',
    title: 'Lantern Row',
    stages: 2,
    open_at: '2027-01-01T00:00:00Z',
    close_at: '2027-01-02T00:00:00Z',
    ...extra,
  });
  const insert = async (table: string, row: Record<string, unknown>, who: string | null = null) => {
    const cols = Object.keys(row);
    const sql = `insert into ${S}.${table} (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`;
    return who ? (await d.as<{ id: string }>(who, sql, Object.values(row)))[0].id : (await d.su<{ id: string }>(sql, Object.values(row)))[0].id;
  };
  /** A fresh season of D's group for each case, with D as its owner. */
  const freshSeason = async () => insert('seasons', { group_id: groupD.group_id, user_id: D, name: 'Case' });
  const dropSeason = (id: string) => d.su(`delete from ${S}.seasons where id = $1`, [id]);

  it('close_at must be after open_at', async () => {
    const s = await freshSeason();
    expect(await failure(insert('season_puzzles', { ...spRow(s, { close_at: '2027-01-01T00:00:00Z' }), user_id: D }))).toMatch(/^23514 .*season_puzzles_times_check/);
    expect(await insert('season_puzzles', { ...spRow(s), user_id: D })).toBeTruthy();
    await dropSeason(s);
  });

  it('at most 30 puzzles in a season (trigger)', async () => {
    const s = await freshSeason();
    for (let i = 1; i <= 30; i++) await insert('season_puzzles', { ...spRow(s, { position: i, puzzle_key: `k${i}` }), user_id: D });
    expect(await failure(insert('season_puzzles', { ...spRow(s, { position: 30, puzzle_key: 'k31' }), user_id: D }))).toMatch(/^23514 too_many_puzzles/);
    await dropSeason(s);
  });

  it('at most 5 seasons in a group (trigger)', async () => {
    const g = (await d.rpc<{ group_id: string }>(D, 'create_group', ['Five', 'UTC', true])).group_id;
    for (let i = 2; i <= 5; i++) expect(await insert('seasons', { group_id: g, user_id: D, name: `S${i}` })).toBeTruthy();
    expect(await failure(insert('seasons', { group_id: g, user_id: D, name: 'S6' }))).toMatch(/^23514 too_many_seasons/);
    // As the organiser through the Data API, the same refusal.
    expect(await failure(insert('seasons', { group_id: g, name: 'S6' }, D))).toMatch(/^23514 too_many_seasons/);
  });

  it('puzzle_key is lowercase letters, digits and hyphens', async () => {
    const s = await freshSeason();
    expect(await insert('season_puzzles', { ...spRow(s, { puzzle_key: 'p-01' }), user_id: D })).toBeTruthy();
    for (const key of ['P01', 'p_01', 'p 01', ''])
      expect(await failure(insert('season_puzzles', { ...spRow(s, { position: 3, puzzle_key: key }), user_id: D })), key).toMatch(/^23514 .*puzzle_key_check/);
    await dropSeason(s);
  });

  it('unique (season_id, puzzle_key) and unique (season_id, position); a swap of two positions in one statement is accepted', async () => {
    const s = await freshSeason();
    const one = await insert('season_puzzles', { ...spRow(s, { position: 1, puzzle_key: 'a' }), user_id: D });
    const two = await insert('season_puzzles', { ...spRow(s, { position: 2, puzzle_key: 'b' }), user_id: D });
    expect(await failure(insert('season_puzzles', { ...spRow(s, { position: 3, puzzle_key: 'a' }), user_id: D }))).toMatch(/^23505 .*season_puzzles_puzzle_key_key/);
    expect(await failure(insert('season_puzzles', { ...spRow(s, { position: 2, puzzle_key: 'c' }), user_id: D }))).toMatch(/^23505 .*season_puzzles_position_key/);
    expect(await failure(d.as(D, `update ${S}.season_puzzles set position = 1 where id = $1`, [two]))).toMatch(/^23505/);
    await d.as(D, `update ${S}.season_puzzles set position = case when id = $1 then 2 else 1 end where id in ($1, $2)`, [one, two]);
    expect((await d.su<{ position: number }>(`select position from ${S}.season_puzzles where id = $1`, [one]))[0].position).toBe(2);
    await dropSeason(s);
  });

  it('ai_policy is one of three values or null; ai_note is at most 300 characters', async () => {
    for (const p of ['allowed', 'with_credit', 'not_allowed', null]) {
      const id = await insert('seasons', { group_id: groupD.group_id, user_id: D, name: 'P', ai_policy: p, ai_note: 'n'.repeat(300) });
      await dropSeason(id);
    }
    expect(await failure(insert('seasons', { group_id: groupD.group_id, user_id: D, name: 'P', ai_policy: 'sometimes' }))).toMatch(/^23514 .*ai_policy_check/);
    expect(await failure(insert('seasons', { group_id: groupD.group_id, user_id: D, name: 'P', ai_note: 'n'.repeat(301) }))).toMatch(/^23514 .*ai_note_check/);
  });

  it('retention_days is 7 to 365 and max_players 1 to 200', async () => {
    const set = (col: string, v: number) => d.as(D, `update ${S}.groups set ${col} = $1 where id = $2 returning id`, [v, groupD.group_id]);
    for (const v of [7, 365]) expect(await set('retention_days', v)).toHaveLength(1);
    for (const v of [6, 366]) expect(await failure(set('retention_days', v)), String(v)).toMatch(/^23514 .*retention_days_check/);
    for (const v of [1, 200]) expect(await set('max_players', v)).toHaveLength(1);
    for (const v of [0, 201]) expect(await failure(set('max_players', v)), String(v)).toMatch(/^23514 .*max_players_check/);
    await set('max_players', 100);
    await set('retention_days', 30);
  });

  describe('pool', () => {
    const base = { idx: 0, seed: 5, salt: hex('a', 32), hash1: hex('b', 64), hash2: hex('c', 64) };
    let sp: string;
    beforeAll(async () => {
      // A puzzle of the organiser's own (an upload): 0002 refuses input text under a library puzzle (TR-tps-1).
      sp = await insert('season_puzzles', { ...spRow(groupD.season_id, { position: 9, kind: 'upload', puzzle_key: null, title: 'Pool case' }), user_id: D });
    });
    const row = (extra: Record<string, unknown>) => ({ season_puzzle_id: sp, user_id: D, ...base, ...extra });
    const sha = async (text: string) => (await d.su<{ h: string }>(`select encode(sha256(convert_to($1, 'UTF8')), 'hex') as h`, [text]))[0].h;

    it('holds exactly one of seed and input_text, and an input_hash that is the sha256 of the text', async () => {
      expect(await failure(insert('pool', row({ idx: 1, input_text: 'x', input_hash: await sha('x') })))).toMatch(/^23514 .*pool_seed_or_text_check/);
      expect(await failure(insert('pool', row({ idx: 1, seed: null })))).toMatch(/^23514 .*pool_seed_or_text_check/);
      expect(await failure(insert('pool', row({ idx: 1, seed: null, input_text: 'x', input_hash: hex('d', 64) })))).toMatch(/^23514 .*pool_input_hash_matches_check/);
      expect(await insert('pool', row({ idx: 1, seed: null, input_text: 'x', input_hash: await sha('x') }))).toBeTruthy();
      expect(await insert('pool', row({ idx: 0 }))).toBeTruthy();
    });

    it('unique (season_puzzle_id, idx), (season_puzzle_id, seed) and (season_puzzle_id, input_hash)', async () => {
      expect(await failure(insert('pool', row({ idx: 0, seed: 6 })))).toMatch(/^23505 .*pool_idx_key/);
      expect(await failure(insert('pool', row({ idx: 2, seed: 5 })))).toMatch(/^23505 .*pool_seed_key/);
      expect(await failure(insert('pool', row({ idx: 2, seed: null, input_text: 'x', input_hash: await sha('x') })))).toMatch(/^23505 .*pool_input_hash_key/);
      expect(await insert('pool', row({ idx: 2, seed: 6 }))).toBeTruthy();
    });

    it('S2-1: salt is 32 lower-case hex, the hashes 64; input_text at most 20,480 bytes; the seed 1 to 2,147,483,647', async () => {
      expect(await failure(insert('pool', row({ idx: 3, seed: 7, salt: hex('A', 32) })))).toMatch(/pool_salt_check/);
      expect(await failure(insert('pool', row({ idx: 3, seed: 7, salt: hex('a', 31) })))).toMatch(/pool_salt_check/);
      expect(await failure(insert('pool', row({ idx: 3, seed: 7, hash1: hex('b', 63) })))).toMatch(/pool_hash1_check/);
      expect(await failure(insert('pool', row({ idx: 3, seed: 7, hash2: hex('g', 64) })))).toMatch(/pool_hash2_check/);
      expect(await failure(insert('pool', row({ idx: 3, seed: 0 })))).toMatch(/pool_seed_check/);
      expect(await failure(insert('pool', row({ idx: 3, seed: 2147483648 })))).toMatch(/pool_seed_check/);
      const big = 'é'.repeat(10240); // 20,480 bytes
      expect(await insert('pool', row({ idx: 3, seed: null, input_text: big, input_hash: await sha(big) }))).toBeTruthy();
      expect(await failure(insert('pool', row({ idx: 4, seed: null, input_text: `${big}x`, input_hash: await sha(`${big}x`) })))).toMatch(/pool_input_text_check/);
      expect(await insert('pool', row({ idx: 4, seed: 2147483647, hash2: null }))).toBeTruthy();
    });

    it('at most 500 rows a season puzzle (trigger)', async () => {
      const s = await insert('season_puzzles', { ...spRow(groupD.season_id, { position: 10, puzzle_key: 'pool-500' }), user_id: D });
      await d.su(
        `insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1) select $1, $2, i, i + 1, $3, $4 from generate_series(0, 499) i`,
        [s, D, base.salt, base.hash1],
      );
      expect(await failure(insert('pool', { season_puzzle_id: s, user_id: D, ...base, idx: 500, seed: 1000 }))).toMatch(/^23514 too_many_inputs/);
    });
  });

  it('members: unique (group_id, user_id) and (group_id, lower(nickname)); the nickname is 2 to 20 trimmed characters', async () => {
    const add = (who: string, nick: string) => insert('members', { group_id: group.group_id, user_id: who, nickname: nick, age_confirmed_at: new Date().toISOString() });
    const E = uid(0xe);
    await d.addUser(E);
    expect(await failure(add(B, 'Other'))).toMatch(/^23505 .*members_group_user_key/);
    expect(await failure(add(E, 'BEA'))).toMatch(/^23505 .*members_group_nickname_key/);
    expect(await failure(add(E, 'E'))).toMatch(/members_nickname_check/);
    expect(await failure(add(E, ' Eve'))).toMatch(/members_nickname_check/);
    const id = await add(E, 'Eve');
    await d.su(`delete from ${S}.members where id = $1`, [id]);
  });

  it('assignments.pool_id is unique and on delete cascade', async () => {
    const [b] = await d.su<{ pool_id: string; member_id: string }>(`select pool_id, member_id from ${S}.assignments where user_id = $1`, [B]);
    const [c] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1 and group_id = $2`, [C, group.group_id]);
    expect(await failure(insert('assignments', { season_puzzle_id: group.season_puzzle_id, member_id: c.id, user_id: C, pool_id: b.pool_id }))).toMatch(/^23505 .*assignments_pool_key/);
    const spare = (await poolFixtures('p01', [99]))[0];
    await insertPool(d, group.season_puzzle_id, A, [{ ...spare, idx: 50 }]);
    const [p] = await d.su<{ id: string }>(`select id from ${S}.pool where season_puzzle_id = $1 and idx = 50`, [group.season_puzzle_id]);
    const a = await insert('assignments', { season_puzzle_id: group.season_puzzle_id, member_id: c.id, user_id: C, pool_id: p.id });
    await d.su(`delete from ${S}.pool where id = $1`, [p.id]);
    expect(await d.su(`select id from ${S}.assignments where id = $1`, [a])).toHaveLength(0);
  });

  it("a change of kind, puzzle_key or stages is refused once the puzzle has a pool row; title, position and times are accepted; without a pool row, all are", async () => {
    const sp = group.season_puzzle_id;
    for (const [col, v] of [['kind', 'upload'], ['puzzle_key', 'p02'], ['stages', 1]] as const)
      expect(await failure(d.as(A, `update ${S}.season_puzzles set ${col} = $1 where id = $2`, [v, sp])), col).toMatch(/^23514 puzzle_in_use/);
    const ok = await d.as(A, `update ${S}.season_puzzles set title = 'Lanterns', position = 3, open_at = open_at - interval '1 minute', close_at = close_at + interval '1 day' where id = $1 returning id`, [sp]);
    expect(ok).toHaveLength(1);
    await d.as(A, `update ${S}.season_puzzles set title = 'Lantern Row', position = 1 where id = $1`, [sp]);
    const free = await insert('season_puzzles', { ...spRow(groupD.season_id, { position: 20, puzzle_key: 'free' }), user_id: D });
    expect(await d.as(D, `update ${S}.season_puzzles set stages = 1, puzzle_key = 'free-2' where id = $1 returning id`, [free])).toHaveLength(1);
  });

  it('S2-1: names, zones, titles, statements and the closed sets have their checks', async () => {
    const g = groupD.group_id;
    const upd = (sql: string, v: unknown) => d.as(D, sql, [v, g]);
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, 'n'.repeat(61)))).toMatch(/groups_name_check/);
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, '   '))).toMatch(/groups_name_check/);
    // R1.1-1: the stored length counts, so padding does not pass, and tabs or line breaks alone are blank.
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, `${' '.repeat(100_000)}x`))).toMatch(/groups_name_check/);
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, `x${' '.repeat(60)}`))).toMatch(/groups_name_check/);
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, '\t\t'))).toMatch(/groups_name_check/);
    expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, '\nName'))).toMatch(/groups_name_check/);
    expect(await upd(`update ${S}.groups set name = $1 where id = $2 returning id`, 'Two  words')).toHaveLength(1);
    // Manager's AC-6: White_Space of any kind at an edge, and names that draw nothing, are refused by the checks too.
    const cp = (...p: number[]) => String.fromCodePoint(...p);
    for (const bad of [cp(0x3000), cp(0x3000) + 'x', 'x' + cp(0xa0), cp(0x200b), cp(0x200b, 0x3164), 'x' + cp(0x2028)]) {
      expect(await failure(upd(`update ${S}.groups set name = $1 where id = $2`, bad)), JSON.stringify(bad)).toMatch(/groups_name_check/);
      expect(await failure(d.as(D, `update ${S}.seasons set name = $1 where id = $2`, [bad, groupD.season_id])), JSON.stringify(bad)).toMatch(/seasons_name_check/);
      expect(await failure(d.as(D, `update ${S}.season_puzzles set title = $1 where id = $2`, [bad, groupD.season_puzzle_id])), JSON.stringify(bad)).toMatch(/season_puzzles_title_check/);
    }
    expect(await upd(`update ${S}.groups set name = $1 where id = $2 returning id`, cp(0x200b) + 'x' + cp(0x3000) + 'y')).toHaveLength(1);
    expect(await upd(`update ${S}.groups set name = $1 where id = $2 returning id`, 'n'.repeat(60))).toHaveLength(1);
    expect(await failure(upd(`update ${S}.groups set tz = $1 where id = $2`, 'Bad Zone!'))).toMatch(/groups_tz_check/);
    expect(await failure(upd(`update ${S}.groups set tz = $1 where id = $2`, 'A'.repeat(65)))).toMatch(/groups_tz_check/);
    expect(await upd(`update ${S}.groups set tz = $1 where id = $2 returning id`, 'America/Argentina/Buenos_Aires')).toHaveLength(1);
    expect(await upd(`update ${S}.groups set tz = $1 where id = $2 returning id`, 'Etc/GMT+5')).toHaveLength(1);
    const s = groupD.season_id;
    const updS = (sql: string, v: unknown) => d.as(D, sql, [v, s]);
    expect(await failure(updS(`update ${S}.seasons set name = $1 where id = $2`, 'n'.repeat(61)))).toMatch(/seasons_name_check/);
    expect(await failure(updS(`update ${S}.seasons set name = $1 where id = $2`, ''))).toMatch(/seasons_name_check/);
    expect(await failure(updS(`update ${S}.seasons set name = $1 where id = $2`, `${' '.repeat(100_000)}Big`))).toMatch(/seasons_name_check/);
    expect(await failure(updS(`update ${S}.seasons set name = $1 where id = $2`, '\t'))).toMatch(/seasons_name_check/);
    expect(await failure(d.as(D, `insert into ${S}.seasons (group_id, name) values ($1, $2)`, [groupD.group_id, `${' '.repeat(100_000)}Big`]))).toMatch(/seasons_name_check/);
    expect(await failure(updS(`update ${S}.seasons set cadence = $1 where id = $2`, 'monthly'))).toMatch(/seasons_cadence_check/);
    expect(await updS(`update ${S}.seasons set cadence = $1 where id = $2 returning id`, 'weekly')).toHaveLength(1);
    const ns = await freshSeason();
    const sp = (extra: Record<string, unknown>) => insert('season_puzzles', { ...spRow(ns, { position: 4, puzzle_key: 'z' }), user_id: D, ...extra });
    expect(await failure(sp({ kind: 'quiz' }))).toMatch(/season_puzzles_kind_check/);
    expect(await failure(sp({ position: 0 }))).toMatch(/season_puzzles_position_check/);
    expect(await failure(sp({ position: 31 }))).toMatch(/season_puzzles_position_check/);
    expect(await failure(sp({ stages: 3 }))).toMatch(/season_puzzles_stages_check/);
    expect(await failure(sp({ title: 't'.repeat(81) }))).toMatch(/season_puzzles_title_check/);
    expect(await failure(sp({ title: ' ' }))).toMatch(/season_puzzles_title_check/);
    expect(await failure(sp({ title: `T${' '.repeat(100_000)}` }))).toMatch(/season_puzzles_title_check/);
    expect(await failure(sp({ title: '\r\n' }))).toMatch(/season_puzzles_title_check/);
    expect(await failure(d.as(D, `update ${S}.season_puzzles set title = $1 where id = $2`, [`T${' '.repeat(100_000)}`, groupD.season_puzzle_id]))).toMatch(/season_puzzles_title_check/);
    expect(await failure(sp({ kind: 'upload', puzzle_key: null, statement: 's'.repeat(4001) }))).toMatch(/season_puzzles_statement_check/);
    expect(await failure(sp({ statement: 'a library puzzle has no stored statement' }))).toMatch(/season_puzzles_kind_fields_check/);
    expect(await sp({ kind: 'upload', puzzle_key: null, statement: 's'.repeat(4000), title: 't'.repeat(80), stages: 1, position: 30 })).toBeTruthy();
    const [m] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [B]);
    const solve = (stage: number) => insert('solves', { season_puzzle_id: group.season_puzzle_id, member_id: m.id, user_id: B, stage });
    expect(await failure(solve(3))).toMatch(/solves_stage_check/);
    const ok = await solve(2);
    await d.su(`delete from ${S}.solves where id = $1`, [ok]);
    await dropSeason(ns);
  });
});

describe('AC-4: who reads and who writes each table, as the Data API would', () => {
  const GROUP_COLS = 'id, user_id, name, tz, max_players, retention_days, purged_at, created_at';
  const SEASON_COLS = 'id, group_id, user_id, name, cadence, ai_policy, ai_note, show_times, created_at';
  const SP_COLS = 'id, season_id, user_id, position, kind, puzzle_key, title, stages, open_at, close_at';
  const count = async (who: string | null, sql: string) => (await d.as(who, sql)).length;

  it("A reads A's groups, seasons and season puzzles, and the roster through group_progress", async () => {
    expect(await count(A, `select ${GROUP_COLS} from ${S}.groups`)).toBe(1);
    expect(await count(A, `select ${SEASON_COLS} from ${S}.seasons`)).toBe(1);
    expect(await count(A, `select ${SP_COLS} from ${S}.season_puzzles`)).toBe(1);
    expect(await count(A, `select id from ${S}.members`)).toBe(0);
    expect(await d.rpc(A, 'group_progress', [group.group_id])).toMatchObject({ ok: true, players: [{ nickname: 'Bea' }, { nickname: 'Cy' }] });
  });

  it("B and C read their own members, assignments and solves rows, and their group's seasons and season puzzles", async () => {
    expect(await d.as(B, `select nickname from ${S}.members`)).toEqual([{ nickname: 'Bea' }]);
    expect(await d.as(C, `select nickname from ${S}.members`)).toEqual([{ nickname: 'Cy' }]);
    expect(await count(B, `select id from ${S}.assignments`)).toBe(1);
    expect(await count(C, `select id from ${S}.assignments`)).toBe(0);
    expect(await count(B, `select ${GROUP_COLS} from ${S}.groups`)).toBe(1);
    expect(await count(B, `select ${SEASON_COLS} from ${S}.seasons`)).toBe(1);
    expect(await count(C, `select ${SP_COLS} from ${S}.season_puzzles`)).toBe(1);
    expect(await count(B, `select id from ${S}.solves`)).toBe(0);
  });

  it('D reads nothing of A\'s group and anon reads nothing at all', async () => {
    for (const [t, cols] of [['groups', GROUP_COLS], ['seasons', SEASON_COLS], ['season_puzzles', SP_COLS], ['members', 'id'], ['assignments', 'id'], ['attempts', 'id'], ['solves', 'id'], ['visits', 'user_id']]) {
      const rows = await d.as<{ id?: string; user_id?: string }>(D, `select ${cols} from ${S}.${t}`);
      expect(rows.every((r) => r.user_id === undefined || r.user_id === D), t).toBe(true);
      expect(rows.some((r) => [group.group_id, group.season_id, group.season_puzzle_id].includes(r.id ?? '')), t).toBe(false);
      expect(await failure(d.as(null, `select ${cols} from ${S}.${t}`)), `anon ${t}`).toMatch(/^42501/);
    }
    expect(await d.rpc(D, 'group_progress', [group.group_id])).toEqual({ ok: false, code: 'not_member' });
  });

  it('nobody selects pool, not even A; nobody selects join_code, share_code or statement', async () => {
    for (const who of [A, B, D]) {
      expect(await failure(d.as(who, `select id from ${S}.pool`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `select join_code from ${S}.groups`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `select * from ${S}.groups`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `select share_code from ${S}.seasons`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `select statement from ${S}.season_puzzles`)), who).toMatch(/^42501/);
    }
  });

  it('nobody inserts, updates or deletes assignments, attempts or solves directly, nor members, visits or join_failures', async () => {
    const [m] = await d.su<{ id: string }>(`select id from ${S}.members where user_id = $1`, [B]);
    for (const who of [A, B, D]) {
      expect(await failure(d.as(who, `insert into ${S}.solves (season_puzzle_id, member_id, stage) values ($1, $2, 1)`, [group.season_puzzle_id, m.id])), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `insert into ${S}.attempts (season_puzzle_id, member_id, stage) values ($1, $2, 1)`, [group.season_puzzle_id, m.id])), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `delete from ${S}.assignments`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `update ${S}.solves set stage = 1`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `insert into ${S}.members (group_id, nickname, age_confirmed_at) values ($1, 'Sneak', now())`, [group.group_id])), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `insert into ${S}.visits default values`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `insert into ${S}.join_failures default values`)), who).toMatch(/^42501/);
      expect(await failure(d.as(who, `insert into ${S}.groups (name, join_code, tz) values ('X', 'ABCDEFGH', 'UTC')`)), who).toMatch(/^42501/);
    }
  });

  it("B, C and D are refused a season under A's group, a season puzzle under A's season and a pool row under A's season puzzle; A's own are accepted", async () => {
    const season = (who: string) => d.as(who, `insert into ${S}.seasons (group_id, name) values ($1, 'Sneaky') returning id`, [group.group_id]);
    const puzzle = (who: string) =>
      d.as(who, `insert into ${S}.season_puzzles (season_id, position, kind, puzzle_key, title, open_at, close_at) values ($1, 7, 'library', 'p01x', 'T', now(), now() + interval '1 day') returning id`, [group.season_id]);
    const pool = (who: string) => d.as(who, `insert into ${S}.pool (season_puzzle_id, idx, seed, salt, hash1) values ($1, 400, 77, $2, $3)`, [group.season_puzzle_id, hex('a', 32), hex('b', 64)]);
    for (const who of [B, C, D]) {
      expect(await failure(season(who)), who).toMatch(/^42501 .*row-level security/);
      expect(await failure(puzzle(who)), who).toMatch(/^42501 .*row-level security/);
      expect(await failure(pool(who)), who).toMatch(/^42501 .*row-level security/);
    }
    const [s] = await season(A);
    const [p] = await puzzle(A);
    await pool(A);
    // The owner column cannot be given away either: user_id is not granted for insert, and the policy checks it.
    expect(await failure(d.as(A, `insert into ${S}.seasons (group_id, name, user_id) values ($1, 'Given', $2)`, [group.group_id, D]))).toMatch(/^42501/);
    await d.su(`delete from ${S}.pool where season_puzzle_id = $1 and idx = 400`, [group.season_puzzle_id]);
    await d.su(`delete from ${S}.season_puzzles where id = $1`, [(p as { id: string }).id]);
    await d.su(`delete from ${S}.seasons where id = $1`, [(s as { id: string }).id]);
  });

  it("S2-1: D cannot move D's own season under A's group, nor D's own season puzzle under A's season, nor change an owner or a share code", async () => {
    expect(await failure(d.as(D, `update ${S}.seasons set group_id = $1 where id = $2`, [group.group_id, groupD.season_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.season_puzzles set season_id = $1 where id = $2`, [group.season_id, groupD.season_puzzle_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.seasons set user_id = $1 where id = $2`, [A, groupD.season_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.seasons set share_code = $1 where id = $2`, ['0123456789abcdef0123', groupD.season_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.groups set join_code = 'ABCDEFGH' where id = $1`, [groupD.group_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.groups set user_id = $1 where id = $2`, [A, groupD.group_id]))).toMatch(/^42501/);
    expect(await failure(d.as(D, `update ${S}.groups set purged_at = now() where id = $1`, [groupD.group_id]))).toMatch(/^42501/);
  });

  it("B, C and D change and delete nothing of A's: their updates and deletes reach no row", async () => {
    for (const who of [B, C, D]) {
      expect(await d.as(who, `update ${S}.groups set name = 'Taken' where id = $1 returning id`, [group.group_id])).toHaveLength(0);
      expect(await d.as(who, `update ${S}.seasons set name = 'Taken' where id = $1 returning id`, [group.season_id])).toHaveLength(0);
      expect(await d.as(who, `update ${S}.season_puzzles set title = 'Taken' where id = $1 returning id`, [group.season_puzzle_id])).toHaveLength(0);
      expect(await d.as(who, `delete from ${S}.season_puzzles where id = $1 returning id`, [group.season_puzzle_id])).toHaveLength(0);
      expect(await d.as(who, `delete from ${S}.seasons where id = $1 returning id`, [group.season_id])).toHaveLength(0);
      expect(await failure(d.as(who, `delete from ${S}.groups where id = $1`, [group.group_id]))).toMatch(/^42501/);
    }
    expect((await d.su<{ name: string }>(`select name from ${S}.groups where id = $1`, [group.group_id]))[0].name).toBe('Club');
    // A's own update is accepted.
    expect(await d.as(A, `update ${S}.groups set name = 'Club' where id = $1 returning id`, [group.group_id])).toHaveLength(1);
  });
});

describe('AC-5: touch_visit', () => {
  const visit = async (who: string) => (await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.visits where user_id = $1`, [who]))[0];

  it('inserts first_seen = last_seen, changes nothing within the hour, then moves only last_seen', async () => {
    const V = uid(0x51);
    await d.addUser(V);
    expect(await d.rpc(V, 'touch_visit')).toEqual({ ok: true });
    const first = await visit(V);
    expect(first.first_seen.getTime()).toBe(first.last_seen.getTime());
    await d.su(`update ${S}.visits set first_seen = first_seen - interval '59 minutes', last_seen = last_seen - interval '59 minutes' where user_id = $1`, [V]);
    const moved = await visit(V);
    await d.rpc(V, 'touch_visit');
    expect(await visit(V)).toEqual(moved);
    await d.su(`update ${S}.visits set first_seen = first_seen - interval '2 hours', last_seen = last_seen - interval '2 hours' where user_id = $1`, [V]);
    const old = await visit(V);
    await d.rpc(V, 'touch_visit');
    const after = await visit(V);
    expect(after.first_seen.getTime()).toBe(old.first_seen.getTime());
    expect(after.last_seen.getTime()).toBeGreaterThan(old.last_seen.getTime());
    expect(await d.as(V, `select user_id from ${S}.visits`)).toHaveLength(1);
    expect(await d.as(B, `select user_id from ${S}.visits where user_id = $1`, [V])).toHaveLength(0);
  });
});

/**
 * AC-6, AC-8, AC-11 (on PGlite: 100 members one after another), AC-13, AC-14 and AC-15: the functions of migration
 * 0001 on a real Postgres (PGlite), each called as the Data API would, with the stored times moved where a test needs
 * the clock to have passed. The race of AC-11 on two connections is test/schema-race.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import limits from '../src/core/limits.json' with { type: 'json' };
import { LIBRARY } from '../src/engine';
import { failure, insertPool, poolFixtures, S, startDb, uid, type Db } from './db';

type Made = { ok: true; group_id: string; season_id: string; season_puzzle_id: string; join_code: string };

let d: Db;
const A = uid(0xa1);
const A2 = uid(0xa2); // a second organiser: A reaches the limit of 10 groups
const STRANGER = uid(0xd1);
let n = 0x1000;
/** A new signed-in person. */
async function person(): Promise<string> {
  const id = uid(n++);
  await d.addUser(id);
  return id;
}
async function makeGroup(who: string, name = 'Club'): Promise<Made> {
  const r = await d.rpc<Made>(who, 'create_group', [name, 'America/Los_Angeles', true]);
  expect(r.ok).toBe(true);
  return r;
}
async function joined(code: string, nick: string, who?: string): Promise<string> {
  const p = who ?? (await person());
  expect(await d.rpc(p, 'join_group', [code, nick, true])).toMatchObject({ ok: true, nickname: nick });
  return p;
}
const setTimes = (sp: string, open: string, close: string) => d.su(`update ${S}.season_puzzles set open_at = now() + $2::interval, close_at = now() + $3::interval where id = $1`, [sp, open, close]);

beforeAll(async () => {
  d = await startDb();
  await d.addUser(A);
  await d.addUser(A2);
  await d.addUser(STRANGER);
}, 60_000);

describe('AC-6: create_group', () => {
  it('returns the group, its Warm-up season with p01 open from now for 14 days, and a code of 8 characters', async () => {
    const before = Date.now();
    const g = await makeGroup(A, '  CS101 puzzles ');
    expect(Object.keys(g).sort()).toEqual(['group_id', 'join_code', 'ok', 'season_id', 'season_puzzle_id']);
    expect(g.join_code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    const [row] = await d.su<Record<string, unknown>>(`select name, tz, max_players, retention_days, join_code, user_id from ${S}.groups where id = $1`, [g.group_id]);
    expect(row).toEqual({ name: 'CS101 puzzles', tz: 'America/Los_Angeles', max_players: limits.maxPlayersDefault, retention_days: limits.retentionDaysDefault, join_code: g.join_code, user_id: A });
    const [season] = await d.su<Record<string, unknown>>(`select id, name, cadence, ai_policy, ai_note, show_times, share_code from ${S}.seasons where group_id = $1`, [g.group_id]);
    expect(season).toEqual({ id: g.season_id, name: 'Warm-up', cadence: 'daily', ai_policy: null, ai_note: null, show_times: false, share_code: null });
    const [sp] = await d.su<{ id: string; position: number; kind: string; puzzle_key: string; title: string; stages: number; open_at: Date; close_at: Date }>(
      `select id, position, kind, puzzle_key, title, stages, open_at, close_at from ${S}.season_puzzles where season_id = $1`,
      [g.season_id],
    );
    const p01 = LIBRARY[0];
    expect(sp).toMatchObject({ id: g.season_puzzle_id, position: 1, kind: 'library', puzzle_key: p01.id, title: p01.title, stages: p01.stages.length });
    expect(Math.abs(sp.open_at.getTime() - before)).toBeLessThan(60_000);
    expect(sp.close_at.getTime() - sp.open_at.getTime()).toBe(limits.warmUpDays * 86_400_000);
  });

  it('draws the code with gen_random_uuid() and never random(), from the 31 characters, and codes differ', async () => {
    const def = (await d.su<{ src: string }>(`select pg_get_functiondef('${S}.new_code()'::regprocedure) as src`))[0].src;
    expect(def).toMatch(/gen_random_uuid\(\)/);
    expect(def).not.toMatch(/\brandom\(\)/);
    const codes = (await d.su<{ c: string }>(`select ${S}.new_code() as c from generate_series(1, 500)`)).map((r) => r.c);
    expect(codes.every((c) => /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(500);
    // Every one of the 31 characters appears in 4,000 draws (a missing one would mean a broken mapping).
    expect(new Set(codes.join('')).size).toBe(31);
  });

  it('a collision draws again (new_code replaced in a rolled-back transaction to return a taken code first)', async () => {
    const taken = (await makeGroup(A, 'Taken')).join_code;
    const result = await d.db
      .transaction(async (tx) => {
        await tx.exec(`create sequence ${S}.tmp_seq`);
        await tx.exec(`create or replace function ${S}.new_code() returns text language sql security definer set search_path = '' as $$
          select case when nextval('${S}.tmp_seq') = 1 then '${taken}' else 'ZZZZ2222' end $$`);
        await tx.exec('set local role authenticated');
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: A })]);
        const r = (await tx.query<{ r: Made }>(`select ${S}.create_group('Again', 'UTC', true) as r`)).rows[0].r;
        await tx.rollback();
        return r;
      })
      .catch((e: Error) => e);
    expect(result).toMatchObject({ ok: true, join_code: 'ZZZZ2222' });
    // The rollback left the real function in place.
    expect((await d.su<{ c: string }>(`select ${S}.new_code() as c`))[0].c).not.toBe('ZZZZ2222');
  });

  it('the organiser reads the code through join_code_of; a member and a stranger get not_allowed', async () => {
    const g = await makeGroup(A, 'Codes');
    expect(await d.rpc(A, 'join_code_of', [g.group_id])).toEqual({ ok: true, join_code: g.join_code });
    const member = await joined(g.join_code, 'Mo');
    expect(await d.rpc(member, 'join_code_of', [g.group_id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(STRANGER, 'join_code_of', [g.group_id])).toEqual({ ok: false, code: 'not_allowed' });
  });

  it("Manager's AC-6: a name of White_Space or Default_Ignorable characters only is blank; names are trimmed of White_Space", async () => {
    const O = await person();
    const cp = (...p: number[]) => String.fromCodePoint(...p);
    for (const blank of [cp(0x3000), cp(0x3000, 0x3000), cp(0xa0), cp(0x200b), cp(0x3164), cp(0x2028, 0x200d)])
      expect(await d.rpc(O, 'create_group', [blank, 'UTC', true]), JSON.stringify(blank)).toEqual({ ok: false, code: 'bad_name' });
    const g = await d.rpc<Made>(O, 'create_group', [cp(0x3000) + 'CS101' + cp(0x3000, 0xa0), 'UTC', true]);
    expect(g.ok).toBe(true);
    expect((await d.su<{ name: string }>(`select name from ${S}.groups where id = $1`, [g.group_id]))[0].name).toBe('CS101');
    const inner = await d.rpc<Made>(O, 'create_group', [cp(0x200b) + 'Zero' + cp(0x3000) + 'width', 'UTC', true]);
    expect((await d.su<{ name: string }>(`select name from ${S}.groups where id = $1`, [inner.group_id]))[0].name).toBe(cp(0x200b) + 'Zero' + cp(0x3000) + 'width');
    expect(await d.rpc(O, 'create_group', [cp(0x3000) + 'n'.repeat(60) + cp(0x3000), 'UTC', true])).toMatchObject({ ok: true });
    expect(await d.rpc(O, 'create_group', ['n'.repeat(61), 'UTC', true])).toEqual({ ok: false, code: 'bad_name' });
  });

  it('refuses a blank or long name, a long zone, a missing confirmation and an 11th group', async () => {
    const O = await person();
    expect(await d.rpc(O, 'create_group', ['   ', 'UTC', true])).toEqual({ ok: false, code: 'bad_name' });
    expect(await d.rpc(O, 'create_group', ['n'.repeat(61), 'UTC', true])).toEqual({ ok: false, code: 'bad_name' });
    expect(await d.rpc(O, 'create_group', [null, 'UTC', true])).toEqual({ ok: false, code: 'bad_name' });
    expect(await d.rpc(O, 'create_group', ['OK', 'A'.repeat(65), true])).toEqual({ ok: false, code: 'bad_zone' });
    expect(await d.rpc(O, 'create_group', ['OK', 'UTC', false])).toEqual({ ok: false, code: 'age_not_confirmed' });
    expect(await d.rpc(O, 'create_group', ['OK', 'UTC', null])).toEqual({ ok: false, code: 'age_not_confirmed' });
    expect(await d.rpc(O, 'create_group', [` ${'n'.repeat(60)} `, 'A'.repeat(64).replace(/^A{3}/, 'Eu/'), true])).toMatchObject({ ok: true });
    for (let i = 2; i <= limits.groupsPerUserMax; i++) expect(await d.rpc(O, 'create_group', [`G${i}`, 'UTC', true])).toMatchObject({ ok: true });
    expect(await d.rpc(O, 'create_group', ['Eleventh', 'UTC', true])).toEqual({ ok: false, code: 'too_many_groups' });
  });
});

describe('AC-8: join_group', () => {
  let g: Made;
  beforeAll(async () => {
    g = await makeGroup(A, 'Joiners');
  });
  const code = () => g.join_code;
  const pretty = () => `${code().slice(0, 4).toLowerCase()}-${code().slice(4)}`;

  it('matches the code ignoring case, spaces and hyphens, and returns the group name, its seasons and the nickname', async () => {
    const p = await person();
    const r = await d.rpc<Record<string, unknown>>(p, 'join_group', [` ${pretty()} `, '  Añña 李 ', true]);
    expect(r).toMatchObject({ ok: true, group_id: g.group_id, group_name: 'Joiners', nickname: 'Añña 李', already: false });
    expect(r.seasons).toEqual([{ season_id: g.season_id, name: 'Warm-up', ai_policy: null, ai_note: null }]);
    expect(Object.keys(r)).not.toContain('join_code');
  });

  it('a member gets their membership back: no second row and no nickname change', async () => {
    const p = await joined(code(), 'Repeat');
    const again = await d.rpc(p, 'join_group', [code(), 'Other name', false]);
    expect(again).toMatchObject({ ok: true, nickname: 'Repeat', already: true });
    expect(await d.su(`select id from ${S}.members where user_id = $1`, [p])).toHaveLength(1);
  });

  it('the organiser may join their own group', async () => {
    expect(await d.rpc(A, 'join_group', [code(), 'Teacher', true])).toMatchObject({ ok: true, nickname: 'Teacher' });
  });

  it('nicknames: trimmed, 2 to 20 characters, letters of any script, digits, space, _ - . and unique ignoring case', async () => {
    const accepted = ['Jo', 'n'.repeat(20), 'Ana_B-2.0', 'Ζωή', 'Пётр', 'محمد', 'שרה', 'राहुल', 'さくら', '김민준', 'Zoë Ö', 'İlkay'];
    for (const nick of accepted) expect(await d.rpc(await person(), 'join_group', [code(), nick, true]), nick).toMatchObject({ ok: true, nickname: nick });
    const refused = ['J', ' J ', 'n'.repeat(21), 'Bad!', 'a@b', 'x😀y', 'tab\there', 'nbsp x', 'a€b', 'a™b', '<b>', 'a/b', '', 'Ann​ie'];
    for (const nick of refused) expect(await d.rpc(await person(), 'join_group', [code(), nick, true]), JSON.stringify(nick)).toEqual({ ok: false, code: 'bad_nickname' });
    expect(await d.rpc(await person(), 'join_group', [code(), 'jo', true])).toEqual({ ok: false, code: 'nickname_taken' });
    expect(await d.rpc(await person(), 'join_group', [code(), ' JO ', true])).toEqual({ ok: false, code: 'nickname_taken' });
  });

  it('age_ok must be true', async () => {
    expect(await d.rpc(await person(), 'join_group', [code(), 'Young', false])).toEqual({ ok: false, code: 'age_not_confirmed' });
    expect(await d.rpc(await person(), 'join_group', [code(), 'Young', null])).toEqual({ ok: false, code: 'age_not_confirmed' });
  });

  it('an unknown code is no_such_group and is written down; after 10 in 10 minutes every call waits until the oldest is 10 minutes old', async () => {
    const p = await person();
    for (let i = 0; i < limits.joinFailuresMax; i++) expect(await d.rpc(p, 'join_group', [`WRONG${i}XX`, 'Guess', true])).toEqual({ ok: false, code: 'no_such_group' });
    expect(await d.su(`select id from ${S}.join_failures where user_id = $1`, [p])).toHaveLength(limits.joinFailuresMax);
    const [oldest] = await d.su<{ at: Date }>(`select min(at) as at from ${S}.join_failures where user_id = $1`, [p]);
    const waited = await d.rpc<{ ok: boolean; code: string; retry_at: string }>(p, 'join_group', [code(), 'Guess', true]);
    expect(waited).toMatchObject({ ok: false, code: 'wait' });
    expect(new Date(waited.retry_at).getTime()).toBe(oldest.at.getTime() + limits.joinFailureWindowMinutes * 60_000);
    expect(await d.su(`select id from ${S}.join_failures where user_id = $1`, [p])).toHaveLength(limits.joinFailuresMax);
    // Another person is not slowed.
    expect(await d.rpc(await person(), 'join_group', ['WRONG000', 'Other', true])).toEqual({ ok: false, code: 'no_such_group' });
    await d.su(`update ${S}.join_failures set at = at - interval '10 minutes' where user_id = $1`, [p]);
    expect(await d.rpc(p, 'join_group', [code(), 'Guess', true])).toMatchObject({ ok: true });
  });

  it('R1.1-7: a call deletes the caller\'s failures older than 10 minutes, and keeps newer ones and other people\'s', async () => {
    const p = await person();
    const other = await person();
    for (const who of [p, other]) for (let i = 0; i < 3; i++) await d.rpc(who, 'join_group', [`OLDCODE${i}`, 'Old', true]);
    await d.su(`update ${S}.join_failures set at = at - interval '10 minutes' where user_id in ($1, $2)`, [p, other]);
    await d.rpc(p, 'join_group', ['NEWCODE1', 'New', true]);
    const left = async (who: string) => (await d.su<{ n: number }>(`select count(*)::int as n from ${S}.join_failures where user_id = $1`, [who]))[0].n;
    expect(await left(p)).toBe(1);
    expect(await left(other)).toBe(3);
    await d.rpc(p, 'join_group', [code(), 'Joiner R7', true]);
    expect(await left(p)).toBe(1);
  });

  it('a user is in at most 20 groups, and a group holds at most max_players players', async () => {
    const owners = [await person(), await person(), await person()];
    const codes: string[] = [];
    for (let i = 0; i < 21; i++) codes.push((await makeGroup(owners[i % 3], `Many ${i}`)).join_code);
    const p = await person();
    for (let i = 0; i < limits.groupsJoinedMax; i++) await joined(codes[i], 'Many', p);
    expect(await d.rpc(p, 'join_group', [codes[20], 'Many', true])).toEqual({ ok: false, code: 'too_many_groups' });
    const small = await makeGroup(owners[0], 'Small');
    await d.as(owners[0], `update ${S}.groups set max_players = 2 where id = $1`, [small.group_id]);
    await joined(small.join_code, 'One');
    await joined(small.join_code, 'Two');
    expect(await d.rpc(await person(), 'join_group', [small.join_code, 'Three', true])).toEqual({ ok: false, code: 'group_full' });
  });
});

describe('AC-11: assign_input', () => {
  it('claims the lowest free idx, returns the same row again, and never a salt, a hash or an answer', async () => {
    const g = await makeGroup(A, 'Assign');
    const rows = await poolFixtures('p01', [501, 502, 503]);
    await insertPool(d, g.season_puzzle_id, A, [rows[2], rows[0], rows[1]]);
    const p = await joined(g.join_code, 'First');
    const r = await d.rpc(p, 'assign_input', [g.season_puzzle_id]);
    expect(r).toEqual({ ok: true, kind: 'seed', puzzle_key: 'p01', seed: 501 });
    expect(await d.rpc(p, 'assign_input', [g.season_puzzle_id])).toEqual(r);
    expect(await d.su(`select id from ${S}.assignments where user_id = $1`, [p])).toHaveLength(1);
    expect(await d.rpc(await joined(g.join_code, 'Second'), 'assign_input', [g.season_puzzle_id])).toMatchObject({ seed: 502 });
  });

  it('an upload hands out its text', async () => {
    const g = await makeGroup(A, 'Upload');
    const sp = (await d.as<{ id: string }>(A, `insert into ${S}.season_puzzles (season_id, position, kind, title, statement, stages, open_at, close_at) values ($1, 2, 'upload', 'Mine', 'Count the lines.', 1, now(), now() + interval '1 day') returning id`, [g.season_id]))[0].id;
    await d.as(A, `insert into ${S}.pool (season_puzzle_id, idx, input_text, input_hash, salt, hash1) values ($1, 0, 'a\nb\n', encode(sha256(convert_to('a\nb\n', 'UTF8')), 'hex'), $2, $3)`, [sp, 'a'.repeat(32), 'b'.repeat(64)]);
    const p = await joined(g.join_code, 'Up');
    expect(await d.rpc(p, 'assign_input', [sp])).toEqual({ ok: true, kind: 'text', input: 'a\nb\n' });
  });

  it('100 members one after another get 100 distinct pool rows and seeds; with 99 rows the 100th gets no_input_left and nothing changes', async () => {
    for (const size of [100, 99]) {
      const g = await makeGroup(A, `Hundred ${size}`);
      const seeds = Array.from({ length: size }, (_, i) => 10_000 + i * 7);
      await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', seeds));
      const got: number[] = [];
      let last: unknown = null;
      for (let i = 0; i < 100; i++) {
        const p = await joined(g.join_code, `Player ${i}`);
        last = await d.rpc<{ seed?: number }>(p, 'assign_input', [g.season_puzzle_id]);
        if ((last as { ok: boolean }).ok) got.push((last as { seed: number }).seed);
      }
      expect(new Set(got).size).toBe(size);
      if (size === 99) {
        expect(last).toEqual({ ok: false, code: 'no_input_left' });
        expect(await d.su(`select id from ${S}.assignments where season_puzzle_id = $1`, [g.season_puzzle_id])).toHaveLength(99);
      }
      const distinctPool = await d.su<{ n: number }>(`select count(distinct pool_id)::int as n from ${S}.assignments where season_puzzle_id = $1`, [g.season_puzzle_id]);
      expect(distinctPool[0].n).toBe(size);
    }
  }, 60_000);

  it('a non-member gets not_member; before open_at not_open; after close_at closed, unless the member already has an input', async () => {
    const g = await makeGroup(A, 'Times');
    await insertPool(d, g.season_puzzle_id, A, await poolFixtures('p01', [601, 602]));
    expect(await d.rpc(STRANGER, 'assign_input', [g.season_puzzle_id])).toEqual({ ok: false, code: 'not_member' });
    expect(await d.rpc(STRANGER, 'assign_input', ['00000000-0000-4000-8000-000000000000'])).toEqual({ ok: false, code: 'not_member' });
    const early = await joined(g.join_code, 'Early');
    const late = await joined(g.join_code, 'Late');
    await setTimes(g.season_puzzle_id, '1 hour', '2 hours');
    expect(await d.rpc(early, 'assign_input', [g.season_puzzle_id])).toMatchObject({ ok: false, code: 'not_open' });
    await setTimes(g.season_puzzle_id, '-1 hour', '1 hour');
    const mine = await d.rpc(early, 'assign_input', [g.season_puzzle_id]);
    expect(mine).toMatchObject({ ok: true, seed: 601 });
    await setTimes(g.season_puzzle_id, '-2 hours', '-1 hour');
    expect(await d.rpc(early, 'assign_input', [g.season_puzzle_id])).toEqual(mine);
    expect(await d.rpc(late, 'assign_input', [g.season_puzzle_id])).toEqual({ ok: false, code: 'closed' });
    expect(await d.su(`select id from ${S}.assignments where user_id = $1`, [late])).toHaveLength(0);
  });
});

describe('AC-13 and AC-14: record_answer', () => {
  let g: Made;
  let fixtures: Awaited<ReturnType<typeof poolFixtures>>;
  const players: string[] = [];
  beforeAll(async () => {
    g = await makeGroup(A, 'Answers');
    fixtures = await poolFixtures('p01', Array.from({ length: 24 }, (_, i) => 70_000 + i * 13));
    await insertPool(d, g.season_puzzle_id, A, fixtures);
    for (let i = 0; i < 21; i++) {
      const p = await joined(g.join_code, `Solver ${i}`);
      players.push(p);
      expect(await d.rpc(p, 'assign_input', [g.season_puzzle_id])).toMatchObject({ seed: fixtures[i].seed });
    }
  }, 60_000);
  const answer = (who: string, stage: number, text: string, sp = g.season_puzzle_id) => d.rpc<Record<string, unknown>>(who, 'record_answer', [sp, stage, text]);
  const rows = async (table: string, who: string) => (await d.su(`select id from ${S}.${table} where user_id = $1`, [who])).length;

  it('a correct stage-1 answer for their own input is accepted once; a wrong one writes one attempt', async () => {
    const p = players[0];
    expect(await answer(p, 1, '12345')).toEqual({ ok: true, correct: false });
    expect([await rows('attempts', p), await rows('solves', p)]).toEqual([1, 0]);
    expect(await answer(p, 1, ` 00${fixtures[0].answers[0]}\n`)).toEqual({ ok: true, correct: true, stage: 1 });
    expect([await rows('attempts', p), await rows('solves', p)]).toEqual([1, 1]);
    expect(await answer(p, 1, fixtures[0].answers[0])).toEqual({ ok: false, code: 'already_solved' });
    expect([await rows('attempts', p), await rows('solves', p)]).toEqual([1, 1]);
  });

  it('stage 2 is stage1_first until stage 1 is solved, then accepted; a stage above the puzzle is bad_stage', async () => {
    const p = players[1];
    expect(await answer(p, 2, fixtures[1].answers[1])).toEqual({ ok: false, code: 'stage1_first' });
    expect(await answer(p, 3, '1')).toEqual({ ok: false, code: 'bad_stage' });
    expect(await answer(p, 0, '1')).toEqual({ ok: false, code: 'bad_stage' });
    expect(await answer(p, 1, fixtures[1].answers[0])).toMatchObject({ correct: true });
    expect(await answer(p, 2, fixtures[1].answers[0])).toEqual({ ok: true, correct: false });
    expect(await answer(p, 2, fixtures[1].answers[1])).toEqual({ ok: true, correct: true, stage: 2 });
    expect(await rows('attempts', p)).toBe(1);
  });

  it("each of 20 members given the next member's answer is refused (pairs whose answers differ)", async () => {
    let tried = 0;
    for (let i = 2; i < 21; i++) {
      const next = fixtures[i + 1 < 21 ? i + 1 : 2];
      if (next.answers[0] === fixtures[i].answers[0]) continue;
      tried++;
      expect(await answer(players[i], 1, next.answers[0]), `member ${i}`).toEqual({ ok: true, correct: false });
    }
    // Members 0 and 1 have solved; the 20 handed another's answer are 2 to 20 (19 pairs) and member 0 below.
    expect(await answer(players[0], 2, fixtures[1].answers[1])).toEqual({ ok: true, correct: false });
    expect(tried + 1).toBeGreaterThanOrEqual(20);
  });

  it('before open_at not_open and after close_at closed, for any stage, and neither writes an attempt', async () => {
    const p = players[5];
    const before = await rows('attempts', p);
    await setTimes(g.season_puzzle_id, '1 hour', '2 hours');
    for (const stage of [1, 2]) expect(await answer(p, stage, fixtures[5].answers[0])).toMatchObject({ ok: false, code: 'not_open' });
    await setTimes(g.season_puzzle_id, '-2 hours', '-1 hour');
    for (const stage of [1, 2]) expect(await answer(p, stage, fixtures[5].answers[0])).toEqual({ ok: false, code: 'closed' });
    await setTimes(g.season_puzzle_id, '-1 hour', '14 days');
    expect(await rows('attempts', p)).toBe(before);
    expect(await rows('solves', p)).toBe(0);
  });

  it('no assignment is no_input, a non-member not_member; the caller never reads pool', async () => {
    const fresh = await joined(g.join_code, 'No input');
    expect(await answer(fresh, 1, '1')).toEqual({ ok: false, code: 'no_input' });
    expect(await answer(STRANGER, 1, '1')).toEqual({ ok: false, code: 'not_member' });
    expect(await failure(d.as(players[0], `select hash1 from ${S}.pool`))).toMatch(/^42501/);
  });

  it('an answer longer than answerMaxChars is wrong without being read', async () => {
    const p = players[6];
    expect(await answer(p, 1, `${fixtures[6].answers[0]}${' '.repeat(limits.answerMaxChars)}`)).toEqual({ ok: true, correct: false });
    expect(await answer(p, 1, `${fixtures[6].answers[0]}${' '.repeat(limits.answerMaxChars - fixtures[6].answers[0].length)}`)).toMatchObject({ correct: true });
  });

  it('AC-14: after 5 wrong answers in 10 minutes the 6th call, right or wrong, waits until the oldest is 10 minutes old, and writes nothing; other puzzles are not slowed', async () => {
    const p = await joined(g.join_code, 'Guesser');
    expect(await d.rpc(p, 'assign_input', [g.season_puzzle_id])).toMatchObject({ seed: fixtures[21].seed });
    for (let i = 0; i < limits.wrongAnswersMax; i++) expect(await answer(p, 1, `${i}`)).toEqual({ ok: true, correct: false });
    const [oldest] = await d.su<{ at: Date }>(`select min(at) as at from ${S}.attempts where user_id = $1`, [p]);
    for (const text of ['999999', fixtures[21].answers[0]]) {
      const r = await answer(p, 1, text);
      expect(r).toMatchObject({ ok: false, code: 'wait' });
      expect(new Date(r.retry_at as string).getTime()).toBe(oldest.at.getTime() + limits.wrongAnswerWindowMinutes * 60_000);
    }
    expect(await rows('attempts', p)).toBe(limits.wrongAnswersMax);
    expect(await rows('solves', p)).toBe(0);
    // Another puzzle of the same group is judged normally.
    const other = (await d.as<{ id: string }>(A, `insert into ${S}.season_puzzles (season_id, position, kind, puzzle_key, title, open_at, close_at) values ($1, 2, 'library', 'p01-b', 'Lantern Row again', now(), now() + interval '1 day') returning id`, [g.season_id]))[0].id;
    await insertPool(d, other, A, await poolFixtures('p01', [90_001]));
    expect(await d.rpc(p, 'assign_input', [other])).toMatchObject({ ok: true });
    expect(await answer(p, 1, 'nope', other)).toEqual({ ok: true, correct: false });
    // Once the oldest is 10 minutes old, the next call is judged.
    await d.su(`update ${S}.attempts set at = at - interval '10 minutes' where user_id = $1 and season_puzzle_id = $2 and at = $3`, [p, g.season_puzzle_id, oldest.at]);
    expect(await answer(p, 1, fixtures[21].answers[0])).toEqual({ ok: true, correct: true, stage: 1 });
  });
});

describe('AC-15: group_progress, puzzle_statement, pool_status and reset_pool', () => {
  it('group_progress: one row per player with member_id, nickname and stages_solved, by nickname ignoring case; never an email, a user id or a seed', async () => {
    const g = await makeGroup(A2, 'Progress');
    await insertPool(d, g.season_puzzle_id, A2, await poolFixtures('p01', [801, 802, 803]));
    expect(await d.rpc(A2, 'group_progress', [g.group_id])).toEqual({ ok: true, players: [] });
    const zed = await joined(g.join_code, 'zed');
    const amy = await joined(g.join_code, 'Amy');
    await joined(g.join_code, 'bob');
    const fx = await poolFixtures('p01', [801]);
    await d.rpc(zed, 'assign_input', [g.season_puzzle_id]);
    await d.rpc(zed, 'record_answer', [g.season_puzzle_id, 1, fx[0].answers[0]]);
    await d.rpc(zed, 'record_answer', [g.season_puzzle_id, 2, fx[0].answers[1]]);
    const r = await d.rpc<{ ok: boolean; players: Record<string, unknown>[] }>(amy, 'group_progress', [g.group_id]);
    expect(r.players.map((p) => [p.nickname, p.stages_solved])).toEqual([['Amy', 0], ['bob', 0], ['zed', 2]]);
    for (const p of r.players) expect(Object.keys(p).sort()).toEqual(['member_id', 'nickname', 'stages_solved']);
    const memberIds = await d.su<{ id: string }>(`select id from ${S}.members where group_id = $1`, [g.group_id]);
    expect(new Set(r.players.map((p) => p.member_id))).toEqual(new Set(memberIds.map((m) => m.id)));
    // No email, user id or seed in the answer (review R1.F1-2: the seed is looked for as a value and as a key, not as
    // digits inside a random member id).
    const values: unknown[] = [];
    const keys: string[] = [];
    const walk = (x: unknown): void => {
      if (!x || typeof x !== 'object') {
        values.push(x);
        return;
      }
      for (const [k, v] of Object.entries(x)) {
        keys.push(k);
        walk(v);
      }
    };
    walk(r);
    expect(keys).not.toContain('seed');
    expect(values).not.toContain(801);
    expect(values).not.toContain('801');
    expect(JSON.stringify(r)).not.toMatch(/example\.com|00000000-0000-4000-8000/);
    expect(await d.rpc(A2, 'group_progress', [g.group_id])).toEqual(r);
    expect(await d.rpc(STRANGER, 'group_progress', [g.group_id])).toEqual({ ok: false, code: 'not_member' });
  });

  it("puzzle_statement: an upload's statement to the organiser at any time and to a member once open_at has passed", async () => {
    const g = await makeGroup(A2, 'Statements');
    const sp = (await d.as<{ id: string }>(A2, `insert into ${S}.season_puzzles (season_id, position, kind, title, statement, stages, open_at, close_at) values ($1, 2, 'upload', 'Mine', 'Count <b>the</b> lines.', 1, now() + interval '1 hour', now() + interval '2 hours') returning id`, [g.season_id]))[0].id;
    const m = await joined(g.join_code, 'Reader');
    expect(await d.rpc(A2, 'puzzle_statement', [sp])).toEqual({ ok: true, statement: 'Count <b>the</b> lines.' });
    expect(await d.rpc(m, 'puzzle_statement', [sp])).toMatchObject({ ok: false, code: 'not_open' });
    expect(await d.rpc(STRANGER, 'puzzle_statement', [sp])).toEqual({ ok: false, code: 'not_member' });
    await setTimes(sp, '-1 minute', '1 hour');
    expect(await d.rpc(m, 'puzzle_statement', [sp])).toEqual({ ok: true, statement: 'Count <b>the</b> lines.' });
    expect(await d.rpc(m, 'puzzle_statement', [g.season_puzzle_id])).toEqual({ ok: true, statement: null });
  });

  it('pool_status gives { total, claimed } to the organiser only; reset_pool deletes unclaimed rows, or nothing once a row is claimed', async () => {
    const g = await makeGroup(A2, 'Pool');
    await insertPool(d, g.season_puzzle_id, A2, await poolFixtures('p01', [901, 902, 903]));
    expect(await d.rpc(A2, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: true, total: 3, claimed: 0, next_idx: 3 });
    const m = await joined(g.join_code, 'Claimer');
    expect(await d.rpc(m, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(STRANGER, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(m, 'reset_pool', [g.season_puzzle_id])).toEqual({ ok: false, code: 'not_allowed' });
    expect(await d.rpc(A2, 'reset_pool', [g.season_puzzle_id])).toEqual({ ok: true, deleted: 3 });
    expect(await d.rpc(A2, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: true, total: 0, claimed: 0, next_idx: 0 });
    await insertPool(d, g.season_puzzle_id, A2, await poolFixtures('p01', [904, 905]));
    await d.rpc(m, 'assign_input', [g.season_puzzle_id]);
    expect(await d.rpc(A2, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: true, total: 2, claimed: 1, next_idx: 2 });
    expect(await d.rpc(A2, 'reset_pool', [g.season_puzzle_id])).toEqual({ ok: false, code: 'already_claimed' });
    expect(await d.rpc(A2, 'pool_status', [g.season_puzzle_id])).toEqual({ ok: true, total: 2, claimed: 1, next_idx: 2 });
  });
});

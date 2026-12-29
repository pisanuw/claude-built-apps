/**
 * Migration 0001 in PGlite: AC-26 (the class functions, their ceilings and the delete triggers) and AC-27 (touch_person,
 * export_my_data, delete_my_data and a deleted account).
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COUNTER_SEED, failure, hash, MIGRATION, S, startDb, uid, type Db } from './db';

const KEY = 'w1-01.a0c831bc';
const KEY2 = 'w1-02.9b0a8ab9';
const SET = 'w4-set.0a1b2c3d';
const A = uid(1);
const B = uid(2);
const ALPHABET = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;

let d: Db;
const rows = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);
const setCounter = (scope: string, n: number) =>
  d.su(`insert into ${S}.counters (scope, period, n) values ($1, case when $1 = 'minute' then ${S}.minute_now() when $1 in ('day', 'day_bytes') then ${S}.day_now() else '' end, $2)
        on conflict (scope) do update set n = excluded.n, period = excluded.period`, [scope, n]);
const makeClass = async (who: string, name = 'Period 2') => d.rpc<{ ok: boolean; id: string; code: string }>(who, 'create_class', [name]);
const join = (code: string, h: string, adj: number, noun: number) => d.rpc(null, 'join_class', [code, h, adj, noun]);
const answer = (code: string, h: string, key: string, ans: unknown, moves: number | null = 5, steps: number | null = null) =>
  d.rpc(null, 'record_class_answer', [code, h, key, JSON.stringify(ans), moves, steps]);
const tenAnswers = (shift = 0) => Array.from({ length: 10 }, (_, i) => [i + 1 + shift, i + 20 + shift]);
const classTotalTrue = async () => {
  const counted = await rows(`select coalesce((select n from ${S}.counters where scope = 'class_answers'), 0) as n`);
  const real = await rows(`select count(*) as n from ${S}.class_answers`);
  return [counted, real];
};
const classBytesTrue = async () => {
  const counted = await rows(`select coalesce((select n from ${S}.counters where scope = 'class_answers_bytes'), 0) as n`);
  const real = await rows(`select coalesce(sum(answer_bytes), 0) as n from ${S}.class_answers`);
  return [counted, real];
};

beforeAll(async () => {
  d = await startDb();
});
beforeEach(async () => {
  await d.db.exec(`delete from ${S}.answers; delete from ${S}.classes; delete from ${S}.counters; ${COUNTER_SEED} delete from ${S}.progress; delete from ${S}.rules; delete from ${S}.people; delete from auth.users`);
  await d.addUser(A, 'a@example.com');
  await d.addUser(B, 'b@example.com');
});

describe('AC-26: create_class, class_info, join_class and leave_class', () => {
  it('makes a class with an 8-letter code, and anyone with the code learns its name', async () => {
    const c = await makeClass(A, '  Period 2  ');
    expect(Object.keys(c).sort()).toEqual(['code', 'id', 'ok']);
    expect(c.ok).toBe(true);
    expect(c.code).toMatch(ALPHABET);
    expect(c.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await d.rpc(null, 'class_info', [c.code])).toEqual({ ok: true, name: 'Period 2' });
    expect(await d.rpc(B, 'class_info', [c.code])).toEqual({ ok: true, name: 'Period 2' });
    expect(await d.rpc(null, 'class_info', ['zzzzzzzz'])).toEqual({ ok: false, error: 'not_found' });
    expect(await d.rpc(null, 'class_info', ["' or 1=1 --"])).toEqual({ ok: false, error: 'not_found' });
  });

  it('refuses a name that is not 1 to 60 characters, a 21st class, and anon', async () => {
    expect(await makeClass(A, '')).toEqual({ ok: false, error: 'bad_name' });
    expect(await makeClass(A, '   ')).toEqual({ ok: false, error: 'bad_name' });
    expect(await makeClass(A, 'x'.repeat(61))).toEqual({ ok: false, error: 'bad_name' });
    expect((await makeClass(A, 'x'.repeat(60))).ok).toBe(true);
    for (let i = 2; i <= 20; i++) expect((await makeClass(A, `Class ${i}`)).ok).toBe(true);
    expect(await makeClass(A, 'Class 21')).toEqual({ ok: false, error: 'limit' });
    expect((await makeClass(B, 'Theirs')).ok).toBe(true);
    expect(await failure(d.rpc(null, 'create_class', ['x']))).toMatch(/^42501 permission denied/);
  });

  it('draws a code again when it is taken', async () => {
    const first = await makeClass(A);
    // make the random bytes repeat: the first draw gives the taken code, the next a new one
    await d.db.exec(`create table ${S}.zz_draws (n serial, b bytea); alter function ${S}.code_bytes() rename to code_bytes_real;`);
    await d.su(`insert into ${S}.zz_draws (b) select ${S}.code_bytes_real() from generate_series(1, 4)`);
    const bytesFor = (code: string) => Array.from(code, (ch) => '23456789abcdefghjkmnpqrstuvwxyz'.indexOf(ch));
    await d.su(`insert into ${S}.zz_draws (n, b) values (0, $1)`, [new Uint8Array(bytesFor(first.code))]);
    await d.db.exec(`create function ${S}.code_bytes() returns bytea language sql volatile security definer set search_path = '' as $$
      delete from app_line_break.zz_draws where n = (select min(n) from app_line_break.zz_draws) returning b $$;`);
    const second = await makeClass(A, 'Second');
    await d.db.exec(`drop function ${S}.code_bytes(); alter function ${S}.code_bytes_real() rename to code_bytes; drop table ${S}.zz_draws;`);
    expect(second.ok).toBe(true);
    expect(second.code).not.toBe(first.code);
    expect(second.code).toMatch(ALPHABET);
  });

  it('stores a member as a hash and two word numbers, and a repeat returns the pair stored first', async () => {
    const c = await makeClass(A);
    expect(await join(c.code, hash(1), 3, 40)).toEqual({ ok: true, adjective: 3, noun: 40 });
    expect(await join(c.code, hash(1), 5, 5)).toEqual({ ok: true, adjective: 3, noun: 40 });
    expect(await d.su(`select member_hash, adjective, noun from ${S}.class_members`)).toEqual([{ member_hash: hash(1), adjective: 3, noun: 40 }]);
    const cols = await d.su<{ column_name: string; data_type: string }>(
      `select column_name, data_type from information_schema.columns where table_schema = $1 and table_name = 'class_members' order by ordinal_position`, [S]);
    expect(cols.map((x) => [x.column_name, x.data_type])).toEqual([
      ['id', 'uuid'], ['class_id', 'uuid'], ['member_hash', 'text'], ['adjective', 'integer'], ['noun', 'integer'], ['joined_at', 'timestamp with time zone'],
    ]);
  });

  it('answers name_taken, not_found, bad_input and, at 200 members, full', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 3, 40);
    expect(await join(c.code, hash(2), 3, 40)).toEqual({ ok: false, error: 'name_taken' });
    expect(await join('zzzzzzzz', hash(2), 1, 1)).toEqual({ ok: false, error: 'not_found' });
    for (const [h, a, n] of [['x', 1, 1], [hash(2), -1, 1], [hash(2), 64, 1], [hash(2), 1, 64], [hash(2), null, 1]] as const)
      expect(await d.rpc(null, 'join_class', [c.code, h, a, n])).toEqual({ ok: false, error: 'bad_input' });
    await d.su(`insert into ${S}.class_members (class_id, member_hash, adjective, noun) select $1, lpad(to_hex(1000 + g), 64, '0'), g % 64, 10 + g / 64 from generate_series(0, 197) g`, [c.id]);
    expect(await rows(`select count(*) as n from ${S}.class_members`)).toBe(199);
    expect(await join(c.code, hash(3), 0, 0)).toEqual({ ok: true, adjective: 0, noun: 0 });
    expect(await join(c.code, hash(4), 0, 1)).toEqual({ ok: false, error: 'full' });
    expect(await join(c.code, hash(1), 9, 9)).toEqual({ ok: true, adjective: 3, noun: 40 }); // a member still gets their pair
  });

  it('leave_class removes the member and their answers; a second leave is not_found', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await answer(c.code, hash(1), KEY, [3, 7]);
    expect(await d.rpc(null, 'leave_class', [c.code, hash(1)])).toEqual({ ok: true });
    expect(await rows(`select count(*) as n from ${S}.class_members`)).toBe(0);
    expect(await rows(`select count(*) as n from ${S}.class_answers`)).toBe(0);
    expect(await d.rpc(null, 'leave_class', [c.code, hash(1)])).toEqual({ ok: false, error: 'not_found' });
    expect(await d.rpc(null, 'leave_class', ['zzzzzzzz', hash(1)])).toEqual({ ok: false, error: 'not_found' });
  });
});

describe('AC-26: record_class_answer and class_level_answers', () => {
  it('records for a member, with the answer rules of record_answer, and counts toward the minute and the day', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    expect(await answer(c.code, hash(1), KEY, [3, 7])).toEqual({ ok: true, added: true });
    expect(await answer(c.code, hash(1), KEY, [3, 7], 9)).toEqual({ ok: true, added: false });
    expect(await answer(c.code, hash(1), SET, tenAnswers(), null, 1234)).toEqual({ ok: true, added: true });
    for (const [key, ans, moves, steps] of [
      ['w1-01', [3], 5, null], [KEY, [7, 3], 5, null], [KEY, [3], null, null], [KEY, [3], 10001, null], [KEY, [3], 5, 9],
      [SET, tenAnswers(), 5, 9], [SET, tenAnswers(), null, null], [SET, tenAnswers().slice(1), null, 9], [KEY, [0], 5, null],
    ] as const)
      expect([key, ans, moves, steps, await answer(c.code, hash(1), key, ans, moves, steps)]).toEqual([key, ans, moves, steps, { ok: false, error: 'bad_input' }]);
    expect(await answer(c.code, 'nothex', KEY, [3])).toEqual({ ok: false, error: 'bad_input' });
    expect(await rows(`select n from ${S}.counters where scope = 'minute'`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'day'`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'class_answers'`)).toBe(2);
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(0);
  });

  it('answers not_member for an unknown code, a stranger, and after leave_class, remove_member and the class deleted', async () => {
    const c = await makeClass(A);
    expect(await answer('zzzzzzzz', hash(1), KEY, [3])).toEqual({ ok: false, error: 'not_member' });
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: false, error: 'not_member' });
    await join(c.code, hash(1), 1, 1);
    await d.rpc(null, 'leave_class', [c.code, hash(1)]);
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: false, error: 'not_member' });
    await join(c.code, hash(2), 2, 2);
    const id = (await d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(2)]))[0].id;
    expect(await d.rpc(A, 'remove_member', [id])).toEqual({ ok: true });
    expect(await answer(c.code, hash(2), KEY, [3])).toEqual({ ok: false, error: 'not_member' });
    await join(c.code, hash(3), 3, 3);
    await d.as(A, `delete from ${S}.classes where id = $1`, [c.id]);
    expect(await answer(c.code, hash(3), KEY, [3])).toEqual({ ok: false, error: 'not_member' });
  });

  it('locks the member row and takes the advisory lock before it judges', async () => {
    // This path inserts a row, whose foreign-key check also takes a row lock on class_members: the member row's own
    // lock is shown apart from it by the R1a.2-4 e test below.
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    const locks = await d.db.transaction(async (tx) => {
      await tx.query(`select ${S}.record_class_answer($1, $2, $3, '[3]', 1, null)`, [c.code, hash(1), KEY]);
      // The records' lock, as record_answer's (R2.1-3): exclusive, pg_advisory_xact_lock(hashtext('app_line_break'), 1).
      const adv = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and mode = 'ExclusiveLock' and objsubid = 2
        and classid::bigint = (hashtext('app_line_break')::bigint & 4294967295) and objid::bigint = 1`)).rows[0].n;
      const row = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks l join pg_class c on c.oid = l.relation
        where c.relname = 'class_members' and l.mode = 'RowShareLock' and l.pid = pg_backend_pid()`)).rows[0].n;
      return [adv, row];
    });
    expect(locks).toEqual([1, 1]);
  });

  it('keeps every ceiling: 20 a key, 200 rows a member, 30,000 rows and 5,000,000 bytes a person, 200,000 in all, and busy', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    for (let k = 1; k <= 20; k++) expect(await answer(c.code, hash(1), KEY, [k])).toEqual({ ok: true, added: true });
    expect(await answer(c.code, hash(1), KEY, [21])).toEqual({ ok: false, error: 'limit' });
    // 200 rows a member, counted from the rows (179 more under other keys makes 199)
    const mem = (await d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(1)]))[0].id;
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves)
      select $1, 'w2-' || lpad((1 + g % 99)::text, 2, '0') || '.' || lpad(to_hex(g), 8, '0'), '[1]', md5('[1]'), 1 from generate_series(1, 179) g`, [mem]);
    expect(await answer(c.code, hash(1), KEY2, [1])).toEqual({ ok: true, added: true });
    expect(await answer(c.code, hash(1), KEY2, [2])).toEqual({ ok: false, error: 'full' });
    // 30,000 rows across one person's classes: another class of A's, many members' rows
    const c2 = await makeClass(A, 'Other');
    await join(c2.code, hash(2), 1, 1);
    await d.su(`insert into ${S}.class_members (class_id, member_hash, adjective, noun) select $1, lpad(to_hex(5000 + g), 64, '0'), g % 64, 2 + g / 64 from generate_series(0, 197) g`, [c2.id]);
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves)
      select x.id, 'w3-' || lpad((1 + g % 99)::text, 2, '0') || '.' || lpad(to_hex(g), 8, '0'), '[1]', md5('[1]'), 1
      from ${S}.class_members x, generate_series(1, 150) g where x.class_id = $1 and x.member_hash <> $2`, [c2.id, hash(2)]);
    const have = await rows(`select count(*) as n from ${S}.class_answers`);
    expect(have).toBe(200 + 198 * 150);
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves)
      select x.id, 'w1-' || lpad((1 + g % 99)::text, 2, '0') || '.' || lpad(to_hex(g), 8, '0'), '[1]', md5('[1]'), 1
      from ${S}.class_members x, generate_series(1, $3::int) g where x.class_id = $1 and x.member_hash = $2`, [c2.id, hash(2), 29_999 - have]);
    expect(await rows(`select count(*) as n from ${S}.class_answers`)).toBe(29_999);
    expect(await answer(c2.code, hash(2), KEY, [5])).toEqual({ ok: true, added: true });
    expect(await answer(c2.code, hash(2), KEY, [6])).toEqual({ ok: false, error: 'full' });
    // B's classes are not held back by A's rows
    const cb = await makeClass(B, 'B');
    await join(cb.code, hash(9), 1, 1);
    expect(await answer(cb.code, hash(9), KEY, [5])).toEqual({ ok: true, added: true });
    // 200,000 in all, from the counter
    await setCounter('class_answers', 200_000);
    expect(await answer(cb.code, hash(9), KEY, [6])).toEqual({ ok: false, error: 'full' });
    await setCounter('class_answers', 10);
    await setCounter('minute', 600);
    expect(await answer(cb.code, hash(9), KEY, [6])).toEqual({ ok: false, error: 'busy' });
    await setCounter('minute', 0);
    await setCounter('day', 100_000);
    expect(await answer(cb.code, hash(9), KEY, [6])).toEqual({ ok: false, error: 'busy' });
    await setCounter('day', 0);
    expect(await answer(cb.code, hash(9), KEY, [6])).toEqual({ ok: true, added: true });
  });

  it('keeps one person to 5,000,000 bytes of answers, counted from the rows', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    const big = JSON.stringify(Array.from({ length: 10 }, () => Array.from({ length: 120 }, (_, i) => 3881 + i)));
    const bytes = (await d.su<{ n: number }>(`select octet_length($1::jsonb::text) as n`, [big]))[0].n;
    // members with 5 such rows each until the next one would pass 5,000,000 bytes
    const fit = Math.floor(5_000_000 / bytes);
    await d.su(`insert into ${S}.class_members (class_id, member_hash, adjective, noun) select $1, lpad(to_hex(7000 + g), 64, '0'), g % 64, 2 + g / 64 from generate_series(0, 189) g`, [c.id]);
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, steps)
      select m.id, 'w4-set.' || lpad(to_hex(g), 8, '0'), $2::jsonb, md5(g::text), 1
      from (select id, row_number() over (order by member_hash) as r from ${S}.class_members where class_id = $1 and member_hash <> $3) m, generate_series(1, 5) g
      where (m.r - 1) * 5 + g <= $4`, [c.id, big, hash(1), fit]);
    const left = 5_000_000 - fit * bytes;
    expect(left).toBeLessThan(bytes);
    expect(await answer(c.code, hash(1), SET, JSON.parse(big), null, 1)).toEqual({ ok: false, error: 'full' });
    // a small answer that still fits is taken
    expect(left).toBeGreaterThan(10);
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: true, added: true });
  });

  it('takes an answer that brings one person to exactly 5,000,000 bytes, and refuses one byte over (R1a.1-5)', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await join(c.code, hash(2), 2, 2);
    const other = (await d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(2)]))[0].id;
    // 4,999,997 bytes in four rows of 1,000,000 and one of 999,997 (a JSON string's text is its length plus 2)
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves)
      select $1, 'w2-0' || g || '.00000000', to_jsonb(repeat('x', case when g = 5 then 999995 else 999998 end)), md5(g::text), 1 from generate_series(1, 5) g`, [other]);
    expect(await rows(`select sum(answer_bytes) as n from ${S}.class_answers`)).toBe(4_999_997);
    expect(await answer(c.code, hash(1), KEY, [13])).toEqual({ ok: false, error: 'full' }); // 4 bytes: 5,000,001
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: true, added: true }); // 3 bytes: exactly 5,000,000
    expect(await rows(`select sum(answer_bytes) as n from ${S}.class_answers`)).toBe(5_000_000);
    expect(await answer(c.code, hash(1), KEY, [4])).toEqual({ ok: false, error: 'full' });
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: true, added: false }); // a repeat still answers
  });

  it('keeps 100,000,000 bytes of class answers in all, and counts them toward the day\'s 20,000,000 (R1a.1-3)', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    expect(await answer(c.code, hash(1), KEY, [3, 7])).toEqual({ ok: true, added: true });
    expect(await rows(`select n from ${S}.counters where scope = 'class_answers_bytes'`)).toBe(6);
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(6);
    expect(await rows(`select coalesce((select n from ${S}.counters where scope = 'answers_bytes'), 0) as n`)).toBe(0);
    await setCounter('class_answers_bytes', 100_000_000 - 3);
    expect(await answer(c.code, hash(1), KEY, [13])).toEqual({ ok: false, error: 'full' });
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: true, added: true });
    expect(await answer(c.code, hash(1), KEY, [4])).toEqual({ ok: false, error: 'full' });
    // a set answer, another form of the input
    const run = tenAnswers();
    const size = await rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(run)]);
    await setCounter('class_answers_bytes', 100_000_000 - size + 1);
    expect(await answer(c.code, hash(1), SET, run, null, 1)).toEqual({ ok: false, error: 'full' });
    await setCounter('class_answers_bytes', 0);
    // the day's bytes are shared with record_answer
    await setCounter('day_bytes', 20_000_000 - size + 1);
    expect(await answer(c.code, hash(1), SET, run, null, 1)).toEqual({ ok: false, error: 'busy' });
    await setCounter('day_bytes', 20_000_000 - size);
    expect(await answer(c.code, hash(1), SET, run, null, 1)).toEqual({ ok: true, added: true });
    expect(await d.rpc(null, 'record_answer', [KEY, hash(1), '[3]', 1, null])).toEqual({ ok: false, error: 'busy' });
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(20_000_000);
  });

  it('gives grouped answers for a level key and a set key, with no hash and no nickname', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 11, 22);
    await join(c.code, hash(2), 12, 23);
    await answer(c.code, hash(1), KEY, [3, 7], 9);
    await answer(c.code, hash(1), KEY, [4, 8], 12);
    await answer(c.code, hash(2), KEY, [3, 7], 14);
    await answer(c.code, hash(1), SET, tenAnswers(), null, 500);
    await answer(c.code, hash(2), SET, tenAnswers(1), null, 400);
    const lvl = await d.rpc(null, 'class_level_answers', [c.code, KEY, null]);
    expect(lvl).toEqual({ ok: true, total: 2, omitted: 0, answers: [{ answer: [3, 7], count: 2 }], moves: [{ moves: 9, count: 1 }, { moves: 14, count: 1 }] });
    const set = await d.rpc<{ ok: boolean; omitted: number; rows: { player: number; steps: number }[] }>(null, 'class_level_answers', [c.code, SET, null]);
    expect(set.ok).toBe(true);
    expect(set.omitted).toBe(0);
    expect(set.rows.map((r) => r.steps).sort()).toEqual([400, 500]);
    expect(new Set(set.rows.map((r) => r.player))).toEqual(new Set([1, 2]));
    const text = JSON.stringify([lvl, set]);
    for (const secret of [hash(1).slice(-12), hash(2).slice(-12), '"adjective"', '"noun"', '"member_id"']) expect(text).not.toContain(secret);
    expect(await d.rpc(null, 'class_level_answers', ['zzzzzzzz', KEY, null])).toEqual({ ok: false, error: 'not_found' });
    expect(await d.rpc(null, 'class_level_answers', [c.code, 'nope', null])).toEqual({ ok: false, error: 'bad_input' });
  });
});

describe('AC-26: class_results, remove_member and the delete triggers', () => {
  it('gives the owner each member with their levels and runs, field by field', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 11, 22);
    await d.su(`update ${S}.class_members set joined_at = '2026-01-01T00:00:00Z'`);
    await answer(c.code, hash(1), KEY, [3, 7], 9);
    await answer(c.code, hash(1), KEY, [4, 8], 12);
    await answer(c.code, hash(1), SET, tenAnswers(), null, 500);
    await answer(c.code, hash(1), SET, tenAnswers(1), null, 400);
    await d.su(`update ${S}.class_answers set created_at = '2026-01-02T00:00:00Z'::timestamptz + (steps is not null)::int * interval '1 hour' + (coalesce(moves, steps) % 100) * interval '1 second'`);
    const id = (await d.su<{ id: string }>(`select id from ${S}.class_members`))[0].id;
    const r = await d.rpc(A, 'class_results', [c.id]);
    expect(r).toEqual({
      ok: true,
      name: 'Period 2',
      members: [
        {
          member_id: id,
          adjective: 11,
          noun: 22,
          joined_at: '2026-01-01T00:00:00+00:00',
          levels: [{ level_key: KEY, answer: [3, 7], moves: 9, created_at: '2026-01-02T00:00:09+00:00' }],
          runs: [{ level_key: SET, answer: tenAnswers(), steps: 500, created_at: '2026-01-02T01:00:00+00:00' }],
        },
      ],
    });
    expect(await d.rpc(B, 'class_results', [c.id])).toEqual({ ok: false, error: 'not_owner' });
    expect(await d.rpc(A, 'class_results', [uid(77)])).toEqual({ ok: false, error: 'not_found' });
    expect(await failure(d.rpc(null, 'class_results', [c.id]))).toMatch(/^42501/);
  });

  it('returns the earliest row of the newest 60 level keys and the newest row of the newest 5 set keys (S3-1)', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    const mem = (await d.su<{ id: string }>(`select id from ${S}.class_members`))[0].id;
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves, created_at)
      select $1, 'w1-' || lpad(g::text, 2, '0') || '.00000000', jsonb_build_array(g), md5(g::text), g, '2026-01-01T00:00:00Z'::timestamptz + g * interval '1 minute'
      from generate_series(1, 70) g`, [mem]);
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, steps, created_at)
      select $1, 'w4-set.0000000' || g, '[[1],[1],[1],[1],[1],[1],[1],[1],[1],[1]]', md5(g::text), g, '2026-01-01T00:00:00Z'::timestamptz + g * interval '1 hour'
      from generate_series(1, 7) g`, [mem]);
    const r = await d.rpc<{ members: { levels: { level_key: string }[]; runs: { level_key: string }[] }[] }>(A, 'class_results', [c.id]);
    expect(r.members[0].levels).toHaveLength(60);
    expect(r.members[0].levels[0].level_key).toBe('w1-11.00000000'); // 1 to 10 are the oldest, left out
    expect(r.members[0].runs.map((x) => x.level_key)).toEqual(['w4-set.00000007', 'w4-set.00000006', 'w4-set.00000005', 'w4-set.00000004', 'w4-set.00000003']);
  });

  it('returns the newest row of a set key, whatever its total, in class_results and the export (R1a.1-5)', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    const mem = (await d.su<{ id: string }>(`select id from ${S}.class_members`))[0].id;
    // on one key the newer row has the lower total, on the other the higher, so neither order of steps passes
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, steps, created_at) values
      ($1, 'w4-set.00000001', $2, 'ffffffffffffffffffffffffffffffff', 900, '2026-01-01T00:00:00Z'),
      ($1, 'w4-set.00000001', $3, '00000000000000000000000000000000', 400, '2026-01-02T00:00:00Z'),
      ($1, 'w4-set.00000002', $2, '00000000000000000000000000000000', 300, '2026-01-01T00:00:00Z'),
      ($1, 'w4-set.00000002', $3, 'ffffffffffffffffffffffffffffffff', 700, '2026-01-03T00:00:00Z')`,
    [mem, JSON.stringify(tenAnswers()), JSON.stringify(tenAnswers(1))]);
    const want = [['w4-set.00000002', 700], ['w4-set.00000001', 400]];
    const r = await d.rpc<{ members: { runs: { level_key: string; steps: number }[] }[] }>(A, 'class_results', [c.id]);
    expect(r.members[0].runs.map((x) => [x.level_key, x.steps])).toEqual(want);
    const e = await d.rpc<{ classes: { members: { runs: { level_key: string; steps: number }[] }[] }[] }>(A, 'export_my_data');
    expect(e.classes[0].members[0].runs.map((x) => [x.level_key, x.steps])).toEqual(want);
  });

  it('holds its row locks in the definitions: the member row, the class row and the person (R1a.1-5)', async () => {
    // comments of both forms are stripped first, so a clause kept only in a comment does not pass (R1a.2-4 e)
    const def = async (fn: string) =>
      (await d.su<{ t: string }>(`select pg_get_functiondef(p.oid) as t from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = $2`, [S, fn]))[0].t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
    expect(await def('record_class_answer')).toMatch(/for update of x\b/);
    expect(await def('join_class')).toMatch(/\bfor update\b/);
    expect(await def('create_class')).toContain("pg_advisory_xact_lock(hashtext('app_line_break.person'), hashtext(me::text))");
  });

  /**
   * R1a.2-4 e: the locks checked by their effect, not by the text of the definitions (a clause kept in a nested
   * comment or a string literal passed the text pins). Each function runs in a transaction on a path that takes its
   * lock and then returns without writing, so no foreign-key check can take a row lock of its own; this backend's
   * locks are read from pg_locks, and the transaction is rolled back.
   */
  it('takes its row locks and the person lock, as pg_locks shows: the member row, the class row and the person (R1a.2-4 e)', async () => {
    const ROLLBACK = new Error('rollback');
    const locksAfter = async (who: string | null, call: string, params: unknown[]) => {
      let seen: { rel: string[]; person: number; advisory: number; records: number } | null = null;
      await d.db
        .transaction(async (tx) => {
          if (who) {
            await tx.exec('set local role authenticated');
            await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
          }
          await tx.query(call, params);
          await tx.exec('reset role');
          const rel = (await tx.query<{ r: string }>(`select c.relname as r from pg_locks l join pg_class c on c.oid = l.relation
            where l.pid = pg_backend_pid() and l.mode = 'RowShareLock' and c.relkind = 'r' order by 1`)).rows.map((x) => x.r);
          const person = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'
            and mode = 'ExclusiveLock' and objsubid = 2 and classid::bigint = (hashtext('app_line_break.person')::bigint & 4294967295) and objid::bigint = (hashtext($1)::bigint & 4294967295)`, [who ?? ''])).rows[0].n;
          const advisory = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'`)).rows[0].n;
          const records = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and mode = 'ExclusiveLock' and objsubid = 2
        and classid::bigint = (hashtext('app_line_break')::bigint & 4294967295) and objid::bigint = 1`)).rows[0].n;
          seen = { rel, person, advisory, records };
          throw ROLLBACK;
        })
        .catch((e) => {
          if (e !== ROLLBACK) throw e;
        });
      return seen;
    };
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    expect(await answer(c.code, hash(1), KEY, [3])).toEqual({ ok: true, added: true });
    // record_class_answer: an answer already stored returns after the lock, before any write. It locks the member row
    // (`for update of x`) and not the class row, and takes the records' advisory lock.
    expect(await locksAfter(null, `select ${S}.record_class_answer($1, $2, $3, '[3]', 1, null)`, [c.code, hash(1), KEY])).toEqual({ rel: ['class_members'], person: 0, advisory: 1, records: 1 });
    // join_class: a repeat by the same hash returns the stored pair after locking the class row, before any write.
    expect(await locksAfter(null, `select ${S}.join_class($1, $2, 1, 1)`, [c.code, hash(1)])).toEqual({ rel: ['classes'], person: 0, advisory: 0, records: 0 });
    // create_class: at the 20-class limit it returns after taking the person's lock, before any write.
    for (let i = 1; i < 20; i++) await makeClass(A, `Class ${i}`);
    expect(await locksAfter(A, `select ${S}.create_class('One more')`, [])).toEqual({ rel: [], person: 1, advisory: 1, records: 0 });
    expect(await rows(`select count(*) as n from ${S}.classes where user_id = $1`, [A])).toBe(20);
  });

  it('remove_member is for the owner only', async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    const id = (await d.su<{ id: string }>(`select id from ${S}.class_members`))[0].id;
    expect(await d.rpc(B, 'remove_member', [id])).toEqual({ ok: false, error: 'not_owner' });
    expect(await d.rpc(A, 'remove_member', [uid(55)])).toEqual({ ok: false, error: 'not_found' });
    expect(await failure(d.rpc(null, 'remove_member', [id]))).toMatch(/^42501/);
    expect(await d.rpc(A, 'remove_member', [id])).toEqual({ ok: true });
    expect(await d.rpc(A, 'remove_member', [id])).toEqual({ ok: false, error: 'not_found' });
  });

  /** A class of A's with two members and three answers; returns its code and id. */
  const seeded = async () => {
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await join(c.code, hash(2), 2, 2);
    await answer(c.code, hash(1), KEY, [3]);
    await answer(c.code, hash(1), KEY2, [3]);
    await answer(c.code, hash(2), KEY, [4]);
    return c;
  };

  it.each([
    ['the owner deleting the class', async (c: { id: string; code: string }) => d.as(A, `delete from ${S}.classes where id = $1`, [c.id])],
    ['leave_class', async (c: { id: string; code: string }) => d.rpc(null, 'leave_class', [c.code, hash(1)])],
    ['remove_member', async () => d.rpc(A, 'remove_member', [(await d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(2)]))[0].id])],
    ['delete_my_data', async () => d.rpc(A, 'delete_my_data')],
    ["deleting the instructor's account", async () => d.su(`delete from auth.users where id = $1`, [A])],
  ])('keeps the class total true after %s, and a freed row lets a member record again at the ceiling', async (_way, remove) => {
    const c = await seeded();
    const other = await makeClass(B, 'Other');
    await join(other.code, hash(9), 1, 1);
    await answer(other.code, hash(9), KEY, [1]);
    expect(await classTotalTrue()).toEqual([4, 4]);
    expect(await classBytesTrue()).toEqual([12, 12]);
    await remove(c);
    const [counted, real] = await classTotalTrue();
    expect(counted).toBe(real);
    const [bytesCounted, bytesReal] = await classBytesTrue();
    expect(bytesCounted).toBe(bytesReal);
    expect(bytesReal).toBe(real * 3); // every answer here is 3 bytes
    expect(real).toBeLessThan(4);
    // at the ceiling: count as if the table were full, then free the rows again
    await answer(other.code, hash(9), KEY, [2]);
    const before = await rows(`select n from ${S}.counters where scope = 'class_answers'`);
    await setCounter('class_answers', 200_000);
    expect(await answer(other.code, hash(9), KEY, [5])).toEqual({ ok: false, error: 'full' });
    await d.su(`delete from ${S}.class_answers a using ${S}.class_members x where x.id = a.member_id and x.member_hash = $1 and a.answer = '[2]'`, [hash(9)]);
    expect(await rows(`select n from ${S}.counters where scope = 'class_answers'`)).toBe(199_999);
    expect(await answer(other.code, hash(9), KEY, [5])).toEqual({ ok: true, added: true });
    expect(before).toBe(real + 1);
  });

  it("lowers an answers key's count and the total when its rows are deleted", async () => {
    for (let i = 1; i <= 3; i++) await d.rpc(null, 'record_answer', [KEY, hash(i), '[3]', 1, null]);
    await d.rpc(null, 'record_answer', [KEY2, hash(1), '[3]', 1, null]);
    await d.su(`delete from ${S}.answers where level_key = $1 and player_hash <> $2`, [KEY, hash(1)]);
    expect(await rows(`select n from ${S}.counters where scope = $1`, [KEY])).toBe(1);
    expect(await rows(`select n from ${S}.counters where scope = $1`, [KEY2])).toBe(1);
    expect(await rows(`select n from ${S}.counters where scope = 'answers'`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'answers_bytes'`)).toBe(6); // two rows of '[3]'
    expect(await rows(`select n from ${S}.counters where scope = 'minute'`)).toBe(4); // never lowered
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(12); // never lowered
    // at the byte ceiling, a delete frees room again
    await setCounter('answers_bytes', 100_000_000);
    expect(await d.rpc(null, 'record_answer', [KEY2, hash(7), '[3]', 1, null])).toEqual({ ok: false, error: 'full' });
    await d.su(`delete from ${S}.answers where level_key = $1`, [KEY2]);
    expect(await rows(`select n from ${S}.counters where scope = 'answers_bytes'`)).toBe(100_000_000 - 3);
    expect(await d.rpc(null, 'record_answer', [KEY2, hash(7), '[3]', 1, null])).toEqual({ ok: true, added: true });
    // a key at its cap records again once a row is deleted
    await setCounter(KEY, 20_000);
    expect(await d.rpc(null, 'record_answer', [KEY, hash(5), '[3]', 1, null])).toEqual({ ok: false, error: 'full' });
    await d.su(`delete from ${S}.answers where level_key = $1`, [KEY]);
    expect(await rows(`select n from ${S}.counters where scope = $1`, [KEY])).toBe(19_999);
    expect(await d.rpc(null, 'record_answer', [KEY, hash(5), '[3]', 1, null])).toEqual({ ok: true, added: true });
  });
});

describe('R1a.T-1: the delete triggers take the counter rows in the record functions\' order', () => {
  // Each counter row an update or upsert touches is logged, in the order the rows are locked (a row trigger fires as
  // its row is written); the log table and trigger are the test's own and are dropped at the end.
  const watch = async () => {
    await d.db.exec(`create table if not exists public.counter_log (i serial primary key, scope text);
      create or replace function public.log_counter() returns trigger language plpgsql as $f$ begin insert into public.counter_log (scope) values (new.scope); return new; end $f$;
      drop trigger if exists log_counter on ${S}.counters;
      create trigger log_counter before insert or update on ${S}.counters for each row execute function public.log_counter();
      truncate public.counter_log;`);
  };
  // An upsert fires the insert trigger and then the update trigger for one row: each row counts once, where it first came.
  const log = async () => [...new Set((await d.su<{ scope: string }>('select scope from public.counter_log order by i')).map((r) => r.scope))];
  const unwatch = () => d.db.exec(`drop trigger if exists log_counter on ${S}.counters; drop table if exists public.counter_log; drop function if exists public.log_counter();`);
  /** The order of the scopes both lists share, as they appear in `list`. */
  const shared = (list: string[], other: string[]) => list.filter((x) => other.includes(x));

  it('answers_deleted locks answers, then each key in the order of its name, then answers_bytes: record_answer\'s order', async () => {
    // Eight keys recorded with the later names first, so a loop without its `order by` meets them in another order
    // (R1a.F1-2 a: PGlite's grouping gives two or three keys in name order by chance, these eight as 02 01 03 05 ...).
    const MORE = ['w1-08', 'w1-07', 'w1-06', 'w1-05', 'w1-04', 'w1-03'].map((id) => `${id}.a0c831bc`);
    try {
      for (const [i, k] of MORE.entries()) await d.rpc(null, 'record_answer', [k, hash(10 + i), '[3]', 1, null]);
      for (let i = 1; i <= 2; i++) await d.rpc(null, 'record_answer', [KEY2, hash(i), '[3]', 1, null]);
      await d.rpc(null, 'record_answer', [KEY, hash(3), '[3]', 1, null]);
      await watch();
      await d.rpc(null, 'record_answer', [KEY2, hash(4), '[4]', 1, null]);
      const recorded = await log();
      await d.db.exec('truncate public.counter_log');
      await d.su(`delete from ${S}.answers`);
      const deleted = await log();
      expect(deleted).toEqual(['answers', KEY, KEY2, ...[...MORE].reverse(), 'answers_bytes']);
      // the rows both take, in the same order
      expect(shared(recorded, deleted)).toEqual(['answers', KEY2, 'answers_bytes']);
      expect(shared(deleted, recorded)).toEqual(shared(recorded, deleted));
      expect(await rows(`select coalesce(sum(n), 0) as n from ${S}.counters where scope in ('answers', 'answers_bytes', $1, $2) or scope = any($3)`, [KEY, KEY2, MORE])).toBe(0);
    } finally {
      await unwatch();
    }
  });

  it('never lowers a count below 0: a delete of more rows than counted leaves 0, not the counters_n_check error (R1a.F1-2 b)', async () => {
    await d.rpc(null, 'record_answer', [KEY, hash(1), '[3]', 1, null]);
    await d.rpc(null, 'record_answer', [KEY, hash(2), '[3]', 1, null]);
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await answer(c.code, hash(1), KEY, [3]);
    await answer(c.code, hash(1), KEY, [4]);
    // Counts set by hand below what the deletes remove (2 rows and 6 bytes in each table).
    for (const scope of ['answers', KEY, 'answers_bytes', 'class_answers', 'class_answers_bytes']) await setCounter(scope, 1);
    expect(await failure(d.su(`delete from ${S}.answers`))).toBe('no error');
    expect(await failure(d.su(`delete from ${S}.class_answers`))).toBe('no error');
    for (const scope of ['answers', KEY, 'answers_bytes', 'class_answers', 'class_answers_bytes'])
      expect(await rows(`select n from ${S}.counters where scope = $1`, [scope])).toBe(0);
  });

  it('class_answers_deleted locks class_answers, then class_answers_bytes: record_class_answer\'s order', async () => {
    try {
      const c = await makeClass(A);
      await join(c.code, hash(1), 1, 1);
      await answer(c.code, hash(1), KEY, [3]);
      await watch();
      await answer(c.code, hash(1), KEY, [4]);
      const recorded = await log();
      await d.db.exec('truncate public.counter_log');
      await d.su(`delete from ${S}.class_answers`);
      const deleted = await log();
      expect(deleted).toEqual(['class_answers', 'class_answers_bytes']);
      expect(shared(recorded, deleted)).toEqual(deleted);
    } finally {
      await unwatch();
    }
  });
});

describe('R1a.F1-1: the four fixed counter rows exist from the migration on, so the lock order holds from the start', () => {
  const FIXED = ['answers', 'answers_bytes', 'class_answers', 'class_answers_bytes'];
  // Every counter row an update or upsert writes, in the order the rows are locked, one entry per write (no merging),
  // so that each firing of a trigger shows on its own.
  const watchAll = (db: Db) => db.db.exec(`create table if not exists public.counter_log (i serial primary key, scope text);
    create or replace function public.log_counter() returns trigger language plpgsql as $f$ begin insert into public.counter_log (scope) values (new.scope); return new; end $f$;
    drop trigger if exists log_counter on ${S}.counters;
    create trigger log_counter before update on ${S}.counters for each row execute function public.log_counter();`);
  const writes = async (db: Db) => (await db.su<{ scope: string }>('select scope from public.counter_log order by i')).map((r) => r.scope);
  const fixedRows = (db: Db) => db.su<{ scope: string; period: string; n: number }>(
    `select scope, period, n::int as n from ${S}.counters where scope = any($1) order by scope`, [FIXED]);
  // Each of the three cold-start tests builds its own database from the whole migration, which took up to 8.5 s on a
  // busy host: they get a limit of their own and close the database they open (R1a.F2-1).
  const FRESH_MS = 60_000;
  const withFresh = async (fn: (db: Db) => Promise<void>) => {
    const fresh = await startDb();
    try {
      await fn(fresh);
    } finally {
      await fresh.db.close();
    }
  };

  it('a database fresh from the migration holds the four rows at 0, and the tests\' reset puts back the same', () => withFresh(async (fresh) => {
    expect(await fixedRows(fresh)).toEqual(FIXED.map((scope) => ({ scope, period: '', n: 0 })));
    expect(await rows(`select count(*) as n from ${S}.counters`)).toBe(4); // d, after the reset in beforeEach
    expect(COUNTER_SEED).toMatch(/^insert into app_line_break\.counters \(scope\) values .*on conflict \(scope\) do nothing;$/s);
  }), FRESH_MS);

  it('cold start: before any answer, one transaction that fires each delete trigger twice locks answers before answers_bytes, and class_answers before class_answers_bytes, every time', async () => {
    // Without the seed the updates find no row and take no lock: the log is empty, and a first answer that commits
    // between the two firings leaves the second waiting for `answers` while it holds `answers_bytes` (the deadlock).
    await withFresh(async (fresh) => {
      await watchAll(fresh);
      await fresh.db.transaction(async (tx) => {
        await tx.exec(`delete from ${S}.answers; delete from ${S}.answers;`);
        await tx.exec(`delete from ${S}.class_answers; delete from ${S}.class_answers;`);
      });
      expect(await writes(fresh)).toEqual([
        'answers', 'answers_bytes', 'answers', 'answers_bytes',
        'class_answers', 'class_answers_bytes', 'class_answers', 'class_answers_bytes',
      ]);
      expect(await fixedRows(fresh)).toEqual(FIXED.map((scope) => ({ scope, period: '', n: 0 })));
    });
  }, FRESH_MS);

  // A statement trigger fires once per statement, also for all the rows one statement's cascade removes, so deleting a
  // class of two members is one firing that sees both rows (R1a.F2-2; PostgreSQL 16 and PGlite agree).
  it('cold start: deleting a class of two members before any answer fires class_answers_deleted once, locking class_answers before class_answers_bytes', () => withFresh(async (fresh) => {
    await fresh.addUser(A, 'a@example.com');
    const c = await fresh.rpc<{ code: string; id: string }>(A, 'create_class', ['Period 2']);
    await fresh.rpc(null, 'join_class', [c.code, hash(1), 1, 1]);
    await fresh.rpc(null, 'join_class', [c.code, hash(2), 2, 2]);
    await watchAll(fresh);
    await fresh.su(`delete from ${S}.classes where id = $1`, [c.id]);
    expect(await writes(fresh)).toEqual(['class_answers', 'class_answers_bytes']);
  }), FRESH_MS);

  it('nearest case: after the first answers the order and the counts are as before, and applying the migration again keeps every count', async () => {
    for (let i = 1; i <= 3; i++) await d.rpc(null, 'record_answer', [KEY, hash(i), '[3]', 1, null]);
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await answer(c.code, hash(1), KEY, [3, 7]);
    const before = await d.su(`select scope, period, n::text as n from ${S}.counters order by scope`);
    expect(await fixedRows(d)).toEqual([
      { scope: 'answers', period: '', n: 3 }, { scope: 'answers_bytes', period: '', n: 9 },
      { scope: 'class_answers', period: '', n: 1 }, { scope: 'class_answers_bytes', period: '', n: 6 },
    ]);
    await d.db.exec(MIGRATION);
    expect(await d.su(`select scope, period, n::text as n from ${S}.counters order by scope`)).toEqual(before);
    await d.su(`delete from ${S}.answers where player_hash = $1`, [hash(1)]);
    expect((await fixedRows(d)).slice(0, 2)).toEqual([{ scope: 'answers', period: '', n: 2 }, { scope: 'answers_bytes', period: '', n: 6 }]);
  });
});

describe('AC-27: touch_person, export_my_data, delete_my_data and a deleted account', () => {
  it('touch_person inserts a people row, then moves last_seen at most once an hour', async () => {
    expect(await d.rpc(A, 'touch_person')).toEqual({ ok: true });
    const first = (await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.people where user_id = $1`, [A]))[0];
    await d.su(`update ${S}.people set first_seen = now() - interval '2 days', last_seen = now() - interval '30 minutes'`);
    await d.rpc(A, 'touch_person');
    const after30 = (await d.su<{ moved: boolean }>(`select last_seen > now() - interval '1 minute' as moved from ${S}.people`))[0];
    expect(after30.moved).toBe(false);
    await d.su(`update ${S}.people set last_seen = now() - interval '61 minutes'`);
    await d.rpc(A, 'touch_person');
    const after61 = (await d.su<{ moved: boolean; kept: boolean }>(`select last_seen > now() - interval '1 minute' as moved, first_seen < now() - interval '1 day' as kept from ${S}.people`))[0];
    expect(after61).toEqual({ moved: true, kept: true });
    expect(first.first_seen).toBeInstanceOf(Date);
    expect(await failure(d.rpc(null, 'touch_person'))).toMatch(/^42501/);
  });

  it("export_my_data holds the caller's person, progress, rule and classes, and nothing of anyone else's", async () => {
    await d.su(`insert into ${S}.people (user_id, first_seen, last_seen) values ($1, '2026-01-01T00:00:00Z', '2026-01-03T00:00:00Z'), ($2, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`, [A, B]);
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves, updated_at) values ('w1-01', $1, '[3, 7]', 9, '2026-01-02T00:00:00Z')`, [KEY]);
    await d.as(B, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, '[4]', 2)`, [KEY]);
    await d.as(A, `insert into ${S}.rules (source, updated_at) values ('function breakLines(p) { return []; }', '2026-01-02T00:00:00Z')`);
    const c = await makeClass(A);
    await d.su(`update ${S}.classes set created_at = '2026-01-01T12:00:00Z'`);
    await join(c.code, hash(1), 11, 22);
    await d.su(`update ${S}.class_members set joined_at = '2026-01-01T13:00:00Z'`);
    await answer(c.code, hash(1), KEY, [3, 7], 9);
    await d.su(`update ${S}.class_answers set created_at = '2026-01-01T14:00:00Z'`);
    const theirs = await makeClass(B, 'Not mine');
    await join(theirs.code, hash(2), 1, 1);
    expect(await d.rpc(A, 'export_my_data')).toEqual({
      ok: true,
      format: 'line-break-export-1',
      person: { first_seen: '2026-01-01T00:00:00+00:00', last_seen: '2026-01-03T00:00:00+00:00' },
      progress: [{ level_id: 'w1-01', level_key: KEY, answer: [3, 7], moves: 9, updated_at: '2026-01-02T00:00:00+00:00' }],
      rule: { source: 'function breakLines(p) { return []; }', updated_at: '2026-01-02T00:00:00+00:00' },
      classes: [
        {
          id: c.id,
          name: 'Period 2',
          code: c.code,
          created_at: '2026-01-01T12:00:00+00:00',
          members: [
            { adjective: 11, noun: 22, joined_at: '2026-01-01T13:00:00+00:00', levels: [{ level_key: KEY, answer: [3, 7], moves: 9, created_at: '2026-01-01T14:00:00+00:00' }], runs: [] },
          ],
        },
      ],
    });
    // a person who has never been seen and has nothing
    await d.addUser(uid(3));
    expect(await d.rpc(uid(3), 'export_my_data')).toEqual({ ok: true, format: 'line-break-export-1', person: null, progress: [], rule: null, classes: [] });
    expect(await failure(d.rpc(null, 'export_my_data'))).toMatch(/^42501/);
  });

  it("delete_my_data deletes the caller's progress, rule and classes, says how many, and keeps people and others' data", async () => {
    await d.rpc(A, 'touch_person');
    await d.rpc(B, 'touch_person');
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, '[3]', 1), ('w1-02', $2, '[3]', 1)`, [KEY, KEY2]);
    await d.as(B, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, '[3]', 1)`, [KEY]);
    await d.as(A, `insert into ${S}.rules (source) values ('x')`);
    const c = await makeClass(A);
    await makeClass(A, 'Second');
    await makeClass(B, 'Theirs');
    await join(c.code, hash(1), 1, 1);
    await answer(c.code, hash(1), KEY, [3]);
    await d.rpc(null, 'record_answer', [KEY, hash(1), '[3]', 1, null]);
    expect(await d.rpc(A, 'delete_my_data')).toEqual({ ok: true, progress: 2, rules: 1, classes: 2 });
    expect(await rows(`select count(*) as n from ${S}.progress where user_id = $1`, [A])).toBe(0);
    expect(await rows(`select count(*) as n from ${S}.class_members`)).toBe(0);
    expect(await rows(`select count(*) as n from ${S}.class_answers`)).toBe(0);
    expect(await rows(`select count(*) as n from ${S}.people`)).toBe(2);
    expect(await rows(`select count(*) as n from ${S}.progress where user_id = $1`, [B])).toBe(1);
    expect(await rows(`select count(*) as n from ${S}.classes where user_id = $1`, [B])).toBe(1);
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(1); // anonymous answers cannot be traced, and stay
    expect(await d.rpc(A, 'delete_my_data')).toEqual({ ok: true, progress: 0, rules: 0, classes: 0 });
  });

  it("deleting the auth.users row removes all of the person's rows, people included", async () => {
    await d.rpc(A, 'touch_person');
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, '[3]', 1)`, [KEY]);
    await d.as(A, `insert into ${S}.rules (source) values ('x')`);
    const c = await makeClass(A);
    await join(c.code, hash(1), 1, 1);
    await answer(c.code, hash(1), KEY, [3]);
    await d.su(`delete from auth.users where id = $1`, [A]);
    for (const t of ['people', 'progress', 'rules', 'classes', 'class_members', 'class_answers'])
      expect([t, await rows(`select count(*) as n from ${S}.${t}`)]).toEqual([t, 0]);
  });
});

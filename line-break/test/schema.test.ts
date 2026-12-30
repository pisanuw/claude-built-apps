/**
 * Migration 0001 in PGlite: AC-22 (the file and its grants), AC-23 (record_answer), AC-24 (level_answers and
 * set_answers), AC-25 (direct access as the Data API would) and AC-28 (the admin functions). The class functions and
 * the person's data are in test/schema-classes.test.ts, the sizes at the ceilings in test/schema-sizes.test.ts.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COUNTER_SEED, failure, hash, MIGRATION, S, startDb, uid, type Db } from './db';

const KEY = 'w1-01.a0c831bc';
const SET = 'w4-set.0a1b2c3d';
const A = uid(1);
const B = uid(2);
const ADMIN = uid(9);

let d: Db;
const record = (who: string | null, key: string, h: string, answer: unknown, moves: number | null = 5, steps: number | null = null) =>
  d.rpc(who, 'record_answer', [key, h, JSON.stringify(answer), moves, steps]);
const setAnswer = (n = 10) => Array.from({ length: n }, (_, i) => [i + 1, i + 5]);

async function clean() {
  await d.db.exec(`delete from ${S}.answers; delete from ${S}.classes; delete from ${S}.counters; ${COUNTER_SEED} delete from ${S}.progress; delete from ${S}.rules; delete from ${S}.people; delete from platform.admins; delete from platform.profiles; delete from auth.users`);
  await d.addUser(A, 'a@example.com');
  await d.addUser(B, 'b@example.com');
}
const setCounter = (scope: string, n: number, period = '') =>
  d.su(`insert into ${S}.counters (scope, period, n) values ($1, case when $1 = 'minute' then ${S}.minute_now() when $1 in ('day', 'day_bytes') then ${S}.day_now() else $3 end, $2)
        on conflict (scope) do update set n = excluded.n, period = excluded.period`, [scope, n, period]);
const rows = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('AC-22: the file, its tables, grants and functions', () => {
  const TABLES = ['answers', 'counters', 'progress', 'rules', 'classes', 'class_members', 'class_answers', 'people'];

  it('applies a second time without an error', async () => {
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
  });

  it('has every table of section 5 with row level security on', async () => {
    const got = await d.su<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r' order by 1`, [S]);
    expect(got.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(got.every((r) => r.relrowsecurity)).toBe(true);
  });

  it('gives anon no privilege on any table or column', async () => {
    for (const t of TABLES)
      for (const p of ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'])
        expect(await rows(`select count(*) filter (where has_table_privilege('anon', $1, $2)) as n`, [`${S}.${t}`, p])).toBe(0);
    expect(await rows(`select count(*) as n from information_schema.column_privileges where grantee = 'anon' and table_schema = $1`, [S])).toBe(0);
  });

  it('gives each function exactly the executing roles of section 5', async () => {
    const fns = await d.su<{ name: string; anon: boolean; authn: boolean; pub: boolean; definer: boolean; config: string[] | null; trigger: boolean }>(
      `select p.proname as name, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authn,
         coalesce(p.proacl::text like '%=X%' and p.proacl::text ~ '(^|[{,])=X', p.proacl is null) as pub, p.prosecdef as definer, p.proconfig as config,
         p.prorettype = 'trigger'::regtype as trigger
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by 1`, [S]);
    const both = ['class_info', 'class_level_answers', 'join_class', 'leave_class', 'level_answers', 'record_answer', 'record_class_answer', 'set_answers'];
    const signedIn = ['admin_stats', 'admin_users', 'class_results', 'create_class', 'delete_my_data', 'export_my_data', 'remove_member', 'touch_person'];
    const none = ['add_count', 'answers_deleted', 'bump', 'class_answers_deleted', 'code_bytes', 'counter', 'day_now', 'is_admin', 'key_kind', 'lock_records', 'members_json',
      'minute_now', 'new_class_code', 'progress_cap', 'refuse_truncate', 'valid_answer', 'valid_breaks', 'valid_hash'];
    expect(fns.map((f) => f.name).sort()).toEqual([...both, ...signedIn, ...none].sort());
    for (const f of fns) {
      const want = both.includes(f.name) ? [true, true] : signedIn.includes(f.name) ? [false, true] : [false, false];
      expect([f.name, f.anon, f.authn]).toEqual([f.name, ...want]);
      expect([f.name, f.pub]).toEqual([f.name, false]);
    }
    // every security definer function has an empty search_path; the one plain function is the progress trigger
    for (const f of fns.filter((x) => x.definer)) expect([f.name, f.config]).toEqual([f.name, ['search_path=""']]);
    expect(fns.filter((f) => !f.definer).map((f) => f.name)).toEqual(['progress_cap']);
    expect(fns.filter((f) => f.trigger).map((f) => f.name).sort()).toEqual(['answers_deleted', 'class_answers_deleted', 'progress_cap', 'refuse_truncate']);
  });

  it('creates, alters, grants and inserts only in app_line_break, with no extension and no write elsewhere', () => {
    const code = MIGRATION.replace(/--[^\n]*/g, '').replace(/\$\$[\s\S]*?\$\$/g, (body) => body.replace(/'[^']*'/g, "''"));
    expect(code).not.toMatch(/create\s+extension/i);
    const statements = code.split(';').map((s) => s.trim()).filter(Boolean);
    for (const st of statements) {
      const head = st.split('\n')[0];
      if (/^(create|alter|drop|grant|revoke|comment)\b/i.test(head)) expect(st).toMatch(/app_line_break/);
    }
    // writes inside function bodies touch only the app's schema
    for (const m of code.matchAll(/\b(insert\s+into|update|delete\s+from|truncate)\s+([a-z_."]+)/gi)) {
      const target = m[2];
      if (/^(set|of|the|on|to)$/i.test(target)) continue;
      expect([m[0], target.startsWith('app_line_break.')]).toEqual([m[0], true]);
    }
    expect(code).not.toMatch(/\b(platform|public)\.[a-z_]+\s*\(/i); // no call into another schema's functions
  });

  it('refuses truncate on the two counted tables, so that a clean-up uses delete', async () => {
    expect(await failure(d.su(`truncate ${S}.answers`))).toMatch(/^0A000 .*with delete, not truncate/);
    expect(await failure(d.su(`truncate ${S}.class_answers`))).toMatch(/^0A000 /);
  });
});

describe('AC-23: record_answer', () => {
  it('adds a new answer, as anon and signed in, and answers added: false for the same one again', async () => {
    expect(await record(null, KEY, hash(1), [3, 7])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(1), [3, 7])).toEqual({ ok: true, added: false });
    expect(await record(A, KEY, hash(2), [3, 7])).toEqual({ ok: true, added: true });
    expect(await record(A, KEY, hash(2), [3, 7], 9)).toEqual({ ok: true, added: false });
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = $1`, [KEY])).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'answers'`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'minute'`)).toBe(2);
    expect(await rows(`select n from ${S}.counters where scope = 'day'`)).toBe(2);
  });

  it('adds and counts nothing for a repeat, also at a ceiling', async () => {
    await record(null, KEY, hash(1), [3, 7]);
    await setCounter('minute', 600);
    expect(await record(null, KEY, hash(1), [3, 7])).toEqual({ ok: true, added: false });
    expect(await record(null, KEY, hash(1), [3, 8])).toEqual({ ok: false, error: 'busy' });
    expect(await rows(`select n from ${S}.counters where scope = 'minute'`)).toBe(600);
  });

  const bad = (answer: unknown, opts: { key?: string; h?: string; moves?: number | null; steps?: number | null } = {}) =>
    d.rpc(null, 'record_answer', [opts.key ?? KEY, opts.h ?? hash(1), typeof answer === 'string' ? answer : JSON.stringify(answer), opts.moves === undefined ? 5 : opts.moves, opts.steps ?? null]);

  it.each([
    ['a key with no hash part', { key: 'w1-01' }],
    ['a key with 7 hex characters', { key: 'w1-01.a0c831b' }],
    ['a key in capitals', { key: 'w1-01.A0C831BC' }],
    ['world 5', { key: 'w5-01.a0c831bc' }],
    ['level 00', { key: 'w1-00.a0c831bc' }],
    ['a set key on world 3', { key: 'w3-set.a0c831bc' }],
    ['a hash of 63 characters', { h: 'a'.repeat(63) }],
    ['a hash in capitals', { h: 'A'.repeat(64) }],
    ['a hash with a space', { h: ' '.repeat(64) }],
  ])('refuses %s with bad_input', async (_n, opts) => {
    expect(await bad([3, 7], opts)).toEqual({ ok: false, error: 'bad_input' });
  });

  it.each([
    ['an object', { a: 1 }],
    ['a number', 3],
    ['a string', '"3, 7"'],
    ['121 positions', Array.from({ length: 121 }, (_, i) => i + 1)],
    ['positions out of order', [7, 3]],
    ['a repeated position', [3, 3]],
    ['position 0', [0, 3]],
    ['position 4,001', [3, 4001]],
    ['a negative position', [-1]],
    ['a fraction', '[1.5]'],
    ['an integer written as 3.0', '[3.0]'],
    ['a string position', ['3']],
    ['a nested array on a level key', [[3]]],
    ['null inside', [null]],
  ])('refuses an answer that is %s', async (_n, answer) => {
    expect(await bad(answer)).toEqual({ ok: false, error: 'bad_input' });
  });

  it('reads an exponent as the integer jsonb stores, so one answer still has one text', async () => {
    expect(await bad('[1e2]')).toEqual({ ok: true, added: true });
    expect(await bad('[100]')).toEqual({ ok: true, added: false });
  });

  it('takes the largest answer the shape allows and the edges of moves and steps (S3-5 b)', async () => {
    expect(await bad(Array.from({ length: 120 }, (_, i) => 3881 + i))).toEqual({ ok: true, added: true });
    expect(await bad([], { h: hash(2) })).toEqual({ ok: true, added: true });
    expect(await bad([1], { h: hash(3), moves: 0 })).toEqual({ ok: true, added: true });
    expect(await bad([1], { h: hash(4), moves: 10000 })).toEqual({ ok: true, added: true });
    expect(await bad([1], { h: hash(5), moves: 10001 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad([1], { h: hash(5), moves: -1 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad([1], { h: hash(5), moves: null })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad([1], { h: hash(5), steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
  });

  it('takes a set key only with exactly 10 answers, steps and no moves (S3-5 b)', async () => {
    expect(await bad(setAnswer(), { key: SET, moves: null, steps: 0 })).toEqual({ ok: true, added: true });
    expect(await bad(setAnswer(), { key: SET, h: hash(2), moves: null, steps: 1_000_000_000 })).toEqual({ ok: true, added: true });
    expect(await bad(setAnswer(), { key: SET, h: hash(3), moves: null, steps: 1_000_000_001 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad(setAnswer(), { key: SET, h: hash(3), moves: null, steps: -1 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad(setAnswer(), { key: SET, h: hash(3), moves: null, steps: null })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad(setAnswer(), { key: SET, h: hash(3), moves: 5, steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad(setAnswer(9), { key: SET, h: hash(3), moves: null, steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad(setAnswer(11), { key: SET, h: hash(3), moves: null, steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad([...setAnswer(9), [5, 2]], { key: SET, h: hash(3), moves: null, steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await bad([3, 7], { key: SET, h: hash(3), moves: null, steps: 10 })).toEqual({ ok: false, error: 'bad_input' });
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(2);
  });

  it('answers limit for a 21st different answer of one hash on one key, and counts nothing', async () => {
    for (let k = 1; k <= 20; k++) expect(await record(null, KEY, hash(1), [k])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(1), [21])).toEqual({ ok: false, error: 'limit' });
    expect(await record(null, KEY, hash(1), [5])).toEqual({ ok: true, added: false });
    expect(await record(null, 'w1-02.9b0a8ab9', hash(1), [21])).toEqual({ ok: true, added: true }); // another key
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(21);
  });

  it('answers full at a key cap (20,000, and 5,000 for a set key) and at 1,000,000 rows', async () => {
    await setCounter(KEY, 19_999);
    expect(await record(null, KEY, hash(1), [3])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: false, error: 'full' });
    await setCounter(SET, 4_999);
    expect(await bad(setAnswer(), { key: SET, h: hash(1), moves: null, steps: 1 })).toEqual({ ok: true, added: true });
    expect(await bad(setAnswer(), { key: SET, h: hash(2), moves: null, steps: 1 })).toEqual({ ok: false, error: 'full' });
    await setCounter('answers', 999_999);
    expect(await record(null, 'w1-02.9b0a8ab9', hash(1), [3])).toEqual({ ok: true, added: true });
    expect(await record(null, 'w1-02.9b0a8ab9', hash(2), [3])).toEqual({ ok: false, error: 'full' });
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(3);
  });

  it('answers busy for the 601st row of a minute and the 100,001st of a UTC day', async () => {
    await setCounter('minute', 599);
    expect(await record(null, KEY, hash(1), [3])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: false, error: 'busy' });
    await d.su(`update ${S}.counters set period = '2000-01-01T00:00' where scope = 'minute'`); // a new minute
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: true, added: true });
    expect(await rows(`select n from ${S}.counters where scope = 'minute'`)).toBe(1);
    await setCounter('day', 99_999);
    expect(await record(null, KEY, hash(3), [3])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(4), [3])).toEqual({ ok: false, error: 'busy' });
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(3);
  });

  const textBytes = async (answer: unknown) => rows(`select octet_length($1::jsonb::text) as n`, [JSON.stringify(answer)]);

  it('stores each answer\'s size and answers full when the answers would pass 100,000,000 bytes in all (R1a.1-3)', async () => {
    expect(await record(null, KEY, hash(1), [3, 7])).toEqual({ ok: true, added: true }); // '[3, 7]': 6 bytes
    expect(await rows(`select answer_bytes as n from ${S}.answers`)).toBe(6);
    expect(await rows(`select n from ${S}.counters where scope = 'answers_bytes'`)).toBe(6);
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(6);
    // 3 bytes left: a 6-byte answer is refused, a 3-byte one ends exactly at the ceiling and is taken
    await setCounter('answers_bytes', 100_000_000 - 3);
    expect(await record(null, KEY, hash(2), [3, 7])).toEqual({ ok: false, error: 'full' });
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: true, added: true });
    expect(await rows(`select n from ${S}.counters where scope = 'answers_bytes'`)).toBe(100_000_000);
    expect(await record(null, KEY, hash(3), [3])).toEqual({ ok: false, error: 'full' });
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: true, added: false }); // a repeat still answers
    // the same ceiling for a set answer, another form of the input
    const run = setAnswer();
    const size = await textBytes(run);
    await setCounter('answers_bytes', 100_000_000 - size + 1);
    expect(await bad(run, { key: SET, h: hash(4), moves: null, steps: 1 })).toEqual({ ok: false, error: 'full' });
    await setCounter('answers_bytes', 100_000_000 - size);
    expect(await bad(run, { key: SET, h: hash(4), moves: null, steps: 1 })).toEqual({ ok: true, added: true });
    expect(await rows(`select count(*) as n from ${S}.answers`)).toBe(3);
    expect(await rows(`select sum(answer_bytes) as n from ${S}.answers`)).toBe(6 + 3 + size);
  });

  it('answers busy when a UTC day\'s answers would pass 20,000,000 bytes, and starts again on a new day (R1a.1-3)', async () => {
    await setCounter('day_bytes', 20_000_000 - 3);
    expect(await record(null, KEY, hash(1), [3, 7])).toEqual({ ok: false, error: 'busy' });
    expect(await record(null, KEY, hash(1), [3])).toEqual({ ok: true, added: true });
    expect(await record(null, KEY, hash(2), [3])).toEqual({ ok: false, error: 'busy' });
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(20_000_000);
    await d.su(`update ${S}.counters set period = '2000-01-01' where scope = 'day_bytes'`); // a new day
    expect(await record(null, KEY, hash(2), [3, 7])).toEqual({ ok: true, added: true });
    expect(await rows(`select n from ${S}.counters where scope = 'day_bytes'`)).toBe(6);
    expect(await rows(`select n from ${S}.counters where scope = 'answers_bytes'`)).toBe(9); // never reset by the day
  });

  it('takes one transaction advisory lock before it reads a count: exclusive, on the records\' key (R2.1-3)', async () => {
    const locks = await d.db.transaction(async (tx) => {
      await tx.query(`select ${S}.record_answer($1, $2, '[3]', 1, null)`, [KEY, hash(1)]);
      const all = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`)).rows[0].n;
      // pg_advisory_xact_lock(hashtext('app_line_break'), 1): the two-key form is classid, objid and objsubid 2.
      const records = (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and mode = 'ExclusiveLock' and objsubid = 2
        and classid::bigint = (hashtext('app_line_break')::bigint & 4294967295) and objid::bigint = 1`)).rows[0].n;
      return [all, records];
    });
    expect(locks).toEqual([1, 1]);
    // and only after a valid input: bad input takes none
    const none = await d.db.transaction(async (tx) => {
      await tx.query(`select ${S}.record_answer($1, $2, '[0]', 1, null)`, [KEY, hash(1)]);
      return (await tx.query<{ n: number }>(`select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()`)).rows[0].n;
    });
    expect(none).toBe(0);
  });
});

describe('AC-24: level_answers and set_answers', () => {
  it('counts the earliest answer of each hash, most frequent first, with every move count and no hash or time', async () => {
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves, created_at) values
      ($1, $2, '[3, 7]', md5('[3, 7]'), 10, '2026-01-01T00:00:00Z'),
      ($1, $2, '[4, 8]', md5('[4, 8]'), 11, '2026-01-01T00:01:00Z'),
      ($1, $3, '[3, 7]', md5('[3, 7]'), 10, '2026-01-01T00:02:00Z'),
      ($1, $4, '[4, 8]', md5('[4, 8]'), 25, '2026-01-01T00:03:00Z'),
      ($1, $5, '[3, 7]', md5('[3, 7]'), 12, '2026-01-01T00:04:00Z'),
      ('w1-02.9b0a8ab9', $5, '[9]', md5('[9]'), 3, '2026-01-01T00:04:00Z')`, [KEY, hash(1), hash(2), hash(3), hash(4)]);
    const r = await d.rpc(null, 'level_answers', [KEY, null]);
    expect(r).toEqual({
      ok: true,
      total: 4,
      omitted: 0,
      answers: [
        { answer: [3, 7], count: 3 },
        { answer: [4, 8], count: 1 },
      ],
      moves: [
        { moves: 10, count: 2 },
        { moves: 12, count: 1 },
        { moves: 25, count: 1 },
      ],
    });
    expect(JSON.stringify(r)).not.toContain(hash(1).slice(-8));
    expect(await d.rpc(A, 'level_answers', [KEY, 1])).toMatchObject({ total: 4, omitted: 1, answers: [{ answer: [3, 7], count: 3 }] });
    expect(await d.rpc(null, 'level_answers', [KEY, 0])).toMatchObject({ total: 4, omitted: 4, answers: [] });
    expect(await d.rpc(null, 'level_answers', [KEY, 999_999])).toMatchObject({ omitted: 0 });
    expect(await d.rpc(null, 'level_answers', ['w1-03.20bb14bd', null])).toEqual({ ok: true, total: 0, omitted: 0, answers: [], moves: [] });
  });

  it('never lists more than the key cap, which null and a larger number also mean', async () => {
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves)
      select $1, lpad(to_hex(g), 64, '0'), jsonb_build_array(g), md5(jsonb_build_array(g)::text), 1 from generate_series(1, 20001) g where g <= 4000`, [KEY]);
    const r = await d.rpc<{ answers: unknown[]; total: number; omitted: number }>(null, 'level_answers', [KEY, null]);
    expect([r.answers.length, r.total, r.omitted]).toEqual([4000, 4000, 0]);
  });

  it('refuses a key of the wrong form', async () => {
    for (const k of ['w1-01', SET, 'nonsense', ''])
      expect(await d.rpc(null, 'level_answers', [k, null])).toEqual({ ok: false, error: 'bad_input' });
    for (const k of [KEY, 'w4-set', 'nonsense'])
      expect(await d.rpc(null, 'set_answers', [k, null])).toEqual({ ok: false, error: 'bad_input' });
  });

  it("lists each hash's 3 newest rows on a set key, newest first, with stable player numbers and omitted", async () => {
    const ins = (h: number, steps: number, minute: number) =>
      d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, steps, created_at) values ($1, $2, $3, md5($3::jsonb::text), $4, $5)`,
        [SET, hash(h), JSON.stringify(setAnswer().map((a) => a.map((x) => x + steps))), steps, `2026-01-01T00:${String(minute).padStart(2, '0')}:00Z`]);
    await ins(1, 100, 1);
    await ins(1, 90, 2);
    await ins(1, 80, 3);
    await ins(1, 70, 4);
    await ins(2, 50, 5);
    const r = await d.rpc<{ ok: boolean; omitted: number; rows: { player: number; steps: number; answer: number[][] }[] }>(null, 'set_answers', [SET, null]);
    expect(r.ok).toBe(true);
    expect(r.omitted).toBe(0);
    expect(r.rows.map((x) => [x.player, x.steps])).toEqual([[1, 50], [2, 70], [2, 80], [2, 90]]);
    expect(Object.keys(r.rows[0]).sort()).toEqual(['answer', 'player', 'steps']);
    const two = await d.rpc<{ omitted: number; rows: unknown[] }>(null, 'set_answers', [SET, 2]);
    expect([two.rows.length, two.omitted]).toEqual([2, 2]);
    expect(await d.rpc(null, 'set_answers', ['w4-set.ffffffff', 10])).toEqual({ ok: true, omitted: 0, rows: [] });
  });

  it('never lists more than 5,000 set rows, which null and a larger number also mean', async () => {
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, steps)
      select $1, lpad(to_hex(g), 64, '0'), '[[1],[1],[1],[1],[1],[1],[1],[1],[1],[1]]', md5('x'), g from generate_series(1, 5001) g`, [SET]);
    for (const max of [null, 6000]) {
      const r = await d.rpc<{ omitted: number; rows: unknown[] }>(null, 'set_answers', [SET, max]);
      expect([r.rows.length, r.omitted]).toEqual([5000, 1]);
    }
  });
});

describe('R1a.1-4: the public reads stop before 5,000,000 bytes of answers', () => {
  // A JSON string's text is its length plus 2; the reads never check the answer's shape, so long strings make the sizes exact.
  const str = (bytes: number, ch = 'x') => JSON.stringify(ch.repeat(bytes - 2));

  it('level_answers lists the most frequent answers up to exactly 5,000,000 bytes and counts the rest in omitted', async () => {
    const ins = (h: number, answer: string, minute: number) =>
      d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves, created_at) values ($1, $2, $3, md5($3::jsonb::text), 1, $4)`,
        [KEY, hash(h), answer, `2026-01-01T00:${String(minute).padStart(2, '0')}:00Z`]);
    const a1 = str(2_000_000, 'a');
    const a2 = str(2_000_000, 'b');
    const a3 = str(1_000_000, 'c');
    for (const h of [1, 2, 3]) await ins(h, a1, h);
    for (const h of [4, 5]) await ins(h, a2, h);
    await ins(6, a3, 6);
    const r = await d.rpc<{ total: number; omitted: number; answers: { count: number }[] }>(null, 'level_answers', [KEY, null]);
    expect([r.total, r.omitted, r.answers.map((x) => x.count)]).toEqual([6, 0, [3, 2, 1]]); // exactly 5,000,000: all listed
    await ins(7, '[3]', 7); // 3 bytes more: past the bound, so left out, and so is every answer after it
    await ins(8, '[4]', 8);
    const s2 = await d.rpc<{ total: number; omitted: number; answers: { count: number }[]; moves: unknown[] }>(null, 'level_answers', [KEY, null]);
    expect([s2.total, s2.omitted, s2.answers.map((x) => x.count)]).toEqual([8, 2, [3, 2, 1]]);
    expect(s2.moves).toEqual([{ moves: 1, count: 8 }]); // the move counts still count everyone
    // the nearest case the old code got right: small answers are all listed
    expect(await d.rpc(null, 'level_answers', ['w1-02.9b0a8ab9', null])).toMatchObject({ total: 0, omitted: 0 });
  });

  it('set_answers lists the newest rows up to exactly 5,000,000 bytes and counts the rest in omitted', async () => {
    const ins = (h: number, answer: string, minute: number) =>
      d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, steps, created_at) values ($1, $2, $3, md5($3::jsonb::text), $4, $5)`,
        [SET, hash(h), answer, minute, `2026-01-01T00:${String(minute).padStart(2, '0')}:00Z`]);
    await ins(1, str(3), 1); // the oldest
    await ins(2, str(2_500_000, 'a'), 2);
    await ins(3, str(2_499_997, 'b'), 3);
    await ins(3, str(3, 'c'), 4); // the newest, of the same hash
    const r = await d.rpc<{ omitted: number; rows: { steps: number }[] }>(null, 'set_answers', [SET, null]);
    expect([r.omitted, r.rows.map((x) => x.steps)]).toEqual([1, [4, 3, 2]]); // 3 + 2,499,997 + 2,500,000 = 5,000,000
    expect((await d.rpc<{ omitted: number }>(null, 'set_answers', [SET, 2])).omitted).toBe(2);
  });

  it('class_level_answers keeps the same bound in its level branch and its set branch', async () => {
    const c = await d.rpc<{ id: string; code: string }>(A, 'create_class', ['P']);
    for (let m = 1; m <= 3; m++) await d.rpc(null, 'join_class', [c.code, hash(m), m, m]);
    const ids = (await d.su<{ id: string }>(`select id from ${S}.class_members order by member_hash`)).map((x) => x.id);
    const ins = (m: number, key: string, answer: string, minute: number, set: boolean) =>
      d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves, steps, created_at) values ($1, $2, $3, md5($3::jsonb::text), $4, $5, $6)`,
        [ids[m], key, answer, set ? null : 1, set ? minute : null, `2026-01-01T00:${String(minute).padStart(2, '0')}:00Z`]);
    await ins(0, KEY, str(2_500_000, 'a'), 1, false);
    await ins(1, KEY, str(2_499_997, 'b'), 2, false);
    await ins(2, KEY, str(3), 3, false);
    const lvl = await d.rpc<{ total: number; omitted: number; answers: unknown[] }>(null, 'class_level_answers', [c.code, KEY, null]);
    expect([lvl.total, lvl.omitted, lvl.answers.length]).toEqual([3, 0, 3]); // exactly 5,000,000: all listed
    await d.rpc(null, 'join_class', [c.code, hash(4), 4, 4]);
    const fourth = (await d.su<{ id: string }>(`select id from ${S}.class_members where member_hash = $1`, [hash(4)]))[0].id;
    await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves) values ($1, $2, '[4]', md5('[4]'), 1)`, [fourth, KEY]);
    const past = await d.rpc<{ total: number; omitted: number; answers: unknown[] }>(null, 'class_level_answers', [c.code, KEY, null]);
    expect([past.total, past.omitted, past.answers.length]).toEqual([4, 1, 3]); // any three of the four fit, never all four
    await ins(0, SET, str(3), 1, true); // the oldest
    await ins(1, SET, str(2_500_000, 'a'), 2, true);
    await ins(2, SET, str(2_499_997, 'b'), 3, true);
    await ins(2, SET, str(3, 'c'), 4, true); // the newest
    const set = await d.rpc<{ omitted: number; rows: { steps: number }[] }>(null, 'class_level_answers', [c.code, SET, null]);
    expect([set.omitted, set.rows.map((x) => x.steps)]).toEqual([1, [4, 3, 2]]); // exactly 5,000,000 listed
    // the bound cuts in the list's own order, most frequent first (R1a.2-4 d): the answer two members chose is listed
    // and the rarer one is left out, though the rarer one alone would fit
    const KEY_B = 'w1-02.9b0a8ab9';
    const common = str(3_000_000, 'p');
    await ins(0, KEY_B, common, 5, false);
    await ins(1, KEY_B, common, 6, false);
    await ins(2, KEY_B, str(2_500_000, 'q'), 7, false);
    const cut = await d.rpc<{ total: number; omitted: number; answers: { count: number }[] }>(null, 'class_level_answers', [c.code, KEY_B, null]);
    expect([cut.total, cut.omitted, cut.answers.map((x) => x.count)]).toEqual([3, 1, [2]]);
  });
});

describe('AC-25: direct access, as the Data API would', () => {
  const tryAll = async (who: string | null, table: string) => ({
    select: await failure(d.as(who, `select * from ${S}.${table}`)),
    insert: await failure(d.as(who, `insert into ${S}.${table} default values`)),
    update: await failure(d.as(who, `update ${S}.${table} set ${({ counters: 'n = 0', class_members: 'noun = noun' } as Record<string, string>)[table] ?? 'level_key = level_key'}`)),
    delete: await failure(d.as(who, `delete from ${S}.${table}`)),
  });

  it('lets no role read or write answers, counters, class_members or class_answers', async () => {
    for (const t of ['answers', 'counters', 'class_members', 'class_answers'])
      for (const who of [null, A]) {
        const r = await tryAll(who, t);
        for (const v of Object.values(r)) expect([t, v]).toEqual([t, expect.stringMatching(/^42501 permission denied/)]);
      }
  });

  it("keeps progress, rules, classes and people to their person; B and anon reach none of A's", async () => {
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, '[3, 7]', 9)`, [KEY]);
    await d.as(A, `insert into ${S}.rules (source) values ('function breakLines(p) {}')`);
    await d.rpc(A, 'create_class', ['Period 2']);
    await d.rpc(A, 'touch_person');
    for (const t of ['progress', 'rules', 'classes', 'people']) {
      expect([t, (await d.as(A, `select * from ${S}.${t}`)).length]).toEqual([t, 1]);
      expect([t, (await d.as(B, `select * from ${S}.${t}`)).length]).toEqual([t, 0]);
      expect([t, await failure(d.as(null, `select * from ${S}.${t}`))]).toEqual([t, expect.stringMatching(/^42501/)]);
    }
    // B cannot change or delete A's rows: the policies filter them out
    await d.as(B, `update ${S}.progress set moves = 1`);
    await d.as(B, `delete from ${S}.progress`);
    await d.as(B, `delete from ${S}.classes`);
    await d.as(B, `update ${S}.rules set source = 'x'`);
    expect(await rows(`select count(*) as n from ${S}.progress where moves = 9`)).toBe(1);
    expect(await rows(`select count(*) as n from ${S}.classes`)).toBe(1);
    expect(await rows(`select count(*) as n from ${S}.rules where source <> 'x'`)).toBe(1);
    // nor write a row as A
    expect(await failure(d.as(B, `insert into ${S}.progress (user_id, level_id, level_key, answer, moves) values ($1, 'w1-02', 'w1-02.9b0a8ab9', '[1]', 1)`, [A]))).toMatch(/^42501 .*row-level security/);
    expect(await failure(d.as(B, `insert into ${S}.rules (user_id, source) values ($1, 'x')`, [A]))).toMatch(/^42501/);
    // classes and people take no direct insert or update, even of one's own
    expect(await failure(d.as(A, `insert into ${S}.classes (code, name) values ('23456789', 'x')`))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(A, `update ${S}.classes set name = 'x'`))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(A, `insert into ${S}.people default values`))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(A, `update ${S}.people set last_seen = now()`))).toMatch(/^42501 permission denied/);
    // A deletes their own class
    await d.as(A, `delete from ${S}.classes`);
    expect(await rows(`select count(*) as n from ${S}.classes`)).toBe(0);
  });

  it('refuses a 201st progress row, but lets a person at the cap save a level they have', async () => {
    await d.su(`insert into ${S}.progress (user_id, level_id, level_key, answer, moves)
      select $1, 'w' || (1 + g / 99) || '-' || lpad((1 + g % 99)::text, 2, '0'), 'w' || (1 + g / 99) || '-' || lpad((1 + g % 99)::text, 2, '0') || '.00000000', '[1]', 1
      from generate_series(0, 199) g`, [A]);
    expect(await failure(d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w3-50', 'w3-50.00000000', '[1]', 1)`))).toMatch(/^54000 at most 200/);
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', 'w1-01.11111111', '[2]', 2)
      on conflict (user_id, level_id) do update set level_key = excluded.level_key, answer = excluded.answer`);
    expect((await d.as<{ level_key: string }>(A, `select level_key from ${S}.progress where level_id = 'w1-01'`))[0].level_key).toBe('w1-01.11111111');
    // another person is not held back by A's rows
    await d.as(B, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w3-50', 'w3-50.00000000', '[1]', 1)`);
  });

  it('refuses a progress answer over 4 KB and a rule over 20,000 characters, and takes each at the limit', async () => {
    const at = '[' + '1'.repeat(4094) + ']';
    expect(at.length).toBe(4096);
    await d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-01', $1, $2::jsonb, 1)`, [KEY, at]);
    const over = '[' + '1'.repeat(4095) + ']';
    expect(await failure(d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-02', 'w1-02.9b0a8ab9', $1::jsonb, 1)`, [over]))).toMatch(/^23514 .*progress_answer_check/);
    await d.as(A, `insert into ${S}.rules (source) values ($1)`, ['x'.repeat(20000)]);
    expect(await failure(d.as(A, `update ${S}.rules set source = $1`, ['x'.repeat(20001)]))).toMatch(/^23514 .*rules_source_check/);
    expect(await failure(d.as(A, `insert into ${S}.progress (level_id, level_key, answer, moves) values ('w1-03', $1, '[1]', 1)`, [KEY]))).toMatch(/^23514 .*progress_key_matches_check/);
  });
});

describe('AC-28: admin_users and admin_stats', () => {
  it('refuse a signed-in non-admin, and anon has no execute', async () => {
    expect(await d.rpc(A, 'admin_users')).toEqual({ ok: false, error: 'not_admin' });
    expect(await d.rpc(A, 'admin_stats')).toEqual({ ok: false, error: 'not_admin' });
    expect(await failure(d.rpc(null, 'admin_users'))).toMatch(/^42501 permission denied/);
    expect(await failure(d.rpc(null, 'admin_stats'))).toMatch(/^42501 permission denied/);
  });

  it('list people newest first by first seen, with email and name, at most 2,000', async () => {
    await d.makeAdmin(ADMIN);
    await d.addUser(uid(3), 'c@example.com', 'Cee');
    await d.su(`insert into ${S}.people (user_id, first_seen, last_seen) values ($1, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'), ($2, '2026-02-01T00:00:00Z', '2026-02-01T00:00:00Z')`, [A, uid(3)]);
    expect(await d.rpc(ADMIN, 'admin_users')).toEqual({
      ok: true,
      users: [
        { user_id: uid(3), email: 'c@example.com', display_name: 'Cee', first_seen: '2026-02-01T00:00:00+00:00', last_seen: '2026-02-01T00:00:00+00:00' },
        { user_id: A, email: 'a@example.com', display_name: null, first_seen: '2026-01-01T00:00:00+00:00', last_seen: '2026-01-02T00:00:00+00:00' },
      ],
    });
    await d.su(`insert into auth.users (id, email) select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid, g || '@x.org' from generate_series(1, 2001) g`);
    await d.su(`insert into ${S}.people (user_id) select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid from generate_series(1, 2001) g`);
    const all = await d.rpc<{ users: unknown[] }>(ADMIN, 'admin_users');
    expect(all.users).toHaveLength(2000);
  });

  it('give the 200 keys with the most rows, the rest summed, the totals, today and the classes (201 keys)', async () => {
    await d.makeAdmin(ADMIN);
    // key k has k rows from k hashes, for k = 1 to 201 (w1-01 to w2-03 with one fixed hash part)
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves)
      select 'w' || (1 + (k - 1) / 99) || '-' || lpad((1 + (k - 1) % 99)::text, 2, '0') || '.00000000', lpad(to_hex(h), 64, '0'), '[1]', md5('[1]'), 1
      from generate_series(1, 201) k, generate_series(1, k) h`);
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves) values ('w3-50.00000000', lpad('1', 64, '0'), '[2]', md5('[2]'), 1)`);
    await setCounter('day', 77);
    await d.rpc(A, 'create_class', ['One']);
    await d.rpc(B, 'create_class', ['Two']);
    await d.rpc(null, 'join_class', [(await d.su<{ code: string }>(`select code from ${S}.classes limit 1`))[0].code, hash(1), 1, 2]);
    const r = await d.rpc<{ keys: { level_key: string; rows: number; players: number }[] } & Record<string, unknown>>(ADMIN, 'admin_stats');
    expect(r.keys).toHaveLength(200);
    expect(r.keys[0]).toEqual({ level_key: 'w3-03.00000000', rows: 201, players: 201 });
    expect(r.keys[199].rows).toBe(2);
    expect({ ...r, keys: undefined }).toEqual({
      ok: true,
      keys: undefined,
      other_keys: 2,
      other_rows: 2,
      total_rows: (201 * 202) / 2 + 1,
      class_rows: 0,
      today_rows: 77,
      classes: 2,
      members: 1,
    });
  });

  it('answer an empty schema without failing', async () => {
    await d.makeAdmin(ADMIN);
    expect(await d.rpc(ADMIN, 'admin_users')).toEqual({ ok: true, users: [] });
    expect(await d.rpc(ADMIN, 'admin_stats')).toEqual({ ok: true, keys: [], other_keys: 0, other_rows: 0, total_rows: 0, class_rows: 0, today_rows: 0, classes: 0, members: 0 });
  });
});

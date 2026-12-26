/**
 * S3-1, in AC-26 and AC-27: the size of class_results and export_my_data at the ceilings with the largest rows, as a
 * byte count (octet_length of the result's text), not a time. The worst case: one person's classes at 30,000 rows and
 * 5,000,000 bytes of answers, every member holding the 5 largest set rows the byte budget allows and 60 level rows of
 * the smallest answer (the most rows, so the most of the result's own text). Every time is fixed, so the sizes are the
 * same on every run. The times on a real PostgreSQL 16 are in build/DECISIONS.md.
 *
 * R1a.1-4: the two public reads at their caps with the largest answers record_answer takes, bounded by 5,000,000 bytes of
 * answers whatever the rows.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { S, startDb, uid, type Db } from './db';

const A = uid(1);
let d: Db;
let first = '';

const largestSet = JSON.stringify(Array.from({ length: 10 }, () => Array.from({ length: 120 }, (_, i) => 3881 + i)));

beforeAll(async () => {
  d = await startDb();
  await d.addUser(A);
  const setBytes = (await d.su<{ n: number }>(`select octet_length($1::jsonb::text) as n`, [largestSet]))[0].n;
  let rowsLeft = 30_000;
  let bytesLeft = 5_000_000;
  for (let c = 0; c < 3; c++) {
    const id = uid(100 + c);
    if (!first) first = id;
    await d.su(`insert into ${S}.classes (id, user_id, code, name, created_at) values ($1, $2, $3, $4, '2026-01-01T00:00:00Z')`,
      [id, A, `2345678${'abc'[c]}`, `Class ${c + 1}`]);
    for (let m = 0; m < 200 && rowsLeft > 0; m++) {
      const mem = uid(1000 + c * 200 + m);
      await d.su(`insert into ${S}.class_members (id, class_id, member_hash, adjective, noun, joined_at) values ($1, $2, $3, $4, $5, '2026-01-01T00:00:00Z')`,
        [mem, id, (c * 200 + m).toString(16).padStart(64, '0'), m % 64, Math.floor(m / 64)]);
      const keys: string[] = [];
      const answers: string[] = [];
      const steps: (number | null)[] = [];
      const moves: (number | null)[] = [];
      for (let i = 0; i < 5; i++) {
        if (rowsLeft === 0 || setBytes > bytesLeft - 2 * (rowsLeft - 1)) break;
        keys.push(`w4-set.0000000${i}`);
        answers.push(largestSet);
        steps.push(1_000_000_000);
        moves.push(null);
        rowsLeft--;
        bytesLeft -= setBytes;
      }
      for (let i = 0; i < 60 && rowsLeft > 0; i++) {
        keys.push(`w${1 + (i % 3)}-${String(1 + i).padStart(2, '0')}.ffffffff`);
        answers.push('[]');
        steps.push(null);
        moves.push(10_000);
        rowsLeft--;
        bytesLeft -= 2;
      }
      await d.su(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves, steps, created_at)
        select $1, k, a, md5(a::text || ord::text), mv, st, '2026-01-02T00:00:00Z'::timestamptz + ord * interval '1 second'
        from unnest($2::text[], $3::jsonb[], $4::int[], $5::bigint[]) with ordinality as x(k, a, mv, st, ord)`, [mem, keys, answers, moves, steps]);
    }
  }
}, 120_000);

describe('S3-1: sizes at the ceilings with the largest rows', () => {
  it('fills one person to the ceilings: 30,000 rows and just under 5,000,000 bytes', async () => {
    const r = (await d.su<{ n: number; b: number }>(`select count(*)::int as n, sum(answer_bytes)::int as b from ${S}.class_answers`))[0];
    expect(r.n).toBe(30_000);
    expect(r.b).toBeLessThanOrEqual(5_000_000);
    expect(r.b).toBeGreaterThan(5_000_000 - 7_500);
  });

  it('keeps class_results under 10 MB: 6,315,252 bytes', async () => {
    const n = (await d.as<{ n: number }>(A, `select octet_length(${S}.class_results($1)::text) as n`, [first]))[0].n;
    expect(n).toBeLessThan(10_000_000);
    expect(n).toBe(6_315_252);
  });

  it('keeps export_my_data under 10 MB: 8,168,323 bytes', async () => {
    const n = (await d.as<{ n: number }>(A, `select octet_length(${S}.export_my_data()::text) as n`))[0].n;
    expect(n).toBeLessThan(10_000_000);
    expect(n).toBe(8_168_323);
  }, 60_000);
});

describe('R1a.1-4: the public reads at their caps with the largest answers', () => {
  const LEVEL = 'w1-01.a0c831bc';
  const SET = 'w4-set.0a1b2c3d';

  beforeAll(async () => {
    // 20,000 hashes on one level key, each a different answer of 120 four-digit positions (720 bytes): position i is
    // 1000 + 20 i plus the i-th base-19 digit of the hash's number, so the answers differ and stay in order
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, moves, created_at)
      select $1, lpad(to_hex(g), 64, '0'), a, md5(a::text), 10000, '2026-01-01T00:00:00Z'::timestamptz + g * interval '1 second'
      from (select g, (select jsonb_agg(1000 + 20 * i + case when i < 4 then (g / (19 ^ i)::int) % 19 else 0 end order by i) from generate_series(0, 119) i) as a
            from generate_series(1, 20000) g) q`, [LEVEL]);
    // 5,000 hashes on one set key, one largest run each (all kept, 3 a hash)
    await d.su(`insert into ${S}.answers (level_key, player_hash, answer, answer_md5, steps, created_at)
      select $1, lpad(to_hex(g), 64, '0'), $2::jsonb, md5(g::text), 1000000000, '2026-01-01T00:00:00Z'::timestamptz + g * interval '1 second'
      from generate_series(1, 5000) g`, [SET, largestSet]);
  }, 120_000);

  it('valid answers of the largest shape', async () => {
    const level = (await d.su<{ a: number[] }>(`select answer as a from ${S}.answers where level_key = $1 limit 1`, [LEVEL]))[0].a;
    expect(level).toHaveLength(120);
    for (const key of [LEVEL, SET])
      expect(await d.su(`select bool_and(${S}.valid_answer(level_key, answer, moves, steps)) as ok from ${S}.answers where level_key = $1`, [key])).toEqual([{ ok: true }]);
    expect(await d.su(`select count(distinct answer_md5)::int as n, min(answer_bytes) as lo, max(answer_bytes) as hi from ${S}.answers where level_key = $1`, [LEVEL]))
      .toEqual([{ n: 20_000, lo: 720, hi: 720 }]);
  });

  it('level_answers answers 5,180,328 bytes, listing 6,944 of 20,000 answers', async () => {
    const r = (await d.as<{ n: number; listed: number; omitted: number }>(null, `select octet_length(x::text) as n, jsonb_array_length(x->'answers') as listed, (x->>'omitted')::int as omitted from ${S}.level_answers($1, null) x`, [LEVEL]))[0];
    expect(r).toEqual({ n: 5_180_328, listed: 6_944, omitted: 13_056 });
  }, 60_000);

  it('set_answers answers 5,030,771 bytes, listing 692 of 5,000 rows (36 MB without the bound)', async () => {
    const r = (await d.as<{ n: number; listed: number; omitted: number }>(null, `select octet_length(x::text) as n, jsonb_array_length(x->'rows') as listed, (x->>'omitted')::int as omitted from ${S}.set_answers($1, null) x`, [SET]))[0];
    expect(r).toEqual({ n: 5_030_771, listed: 692, omitted: 4_308 });
  }, 60_000);
});

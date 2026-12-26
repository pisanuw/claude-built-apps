/**
 * S3-1, in AC-26 and AC-27: the size of class_results and export_my_data at the ceilings with the largest rows, as a
 * byte count (octet_length of the result's text), not a time. The worst case: one person's classes at 30,000 rows and
 * 5,000,000 bytes of answers, every member holding the 5 largest set rows the byte budget allows and 60 level rows of
 * the smallest answer (the most rows, so the most of the result's own text). Every time is fixed, so the sizes are the
 * same on every run. The times on a real PostgreSQL 16 are in build/DECISIONS.md.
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

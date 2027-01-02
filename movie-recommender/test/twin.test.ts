/**
 * AC-14: twin databases, identical except for B's rows on titles A has not rated (rated or not, any value, seen,
 * skipped, present or absent, and the other columns of a mark, and a together row), give A identical answers from
 * every function of 0001 that a member can call, codes and times aside. Several twins are compared with the first,
 * so each kind of difference is covered. The titles cache is the same in every twin (it holds no person's rows).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);

/** A's marks: rated (1, 2, 3), and not rated: seen (4), "Can't remember" (5), not seen (6); none on 7 to 10. */
const A_MARKS = [
  ['movie', 1, true, 4, false], ['movie', 2, true, 3, false], ['tv', 3, true, 1, false],
  ['movie', 4, true, null, false], ['tv', 5, true, null, true], ['movie', 6, false, null, false],
] as const;
/** B's rows on titles A rated: the same in every twin. */
const B_SHARED = [['movie', 1, true, 4], ['movie', 2, true, 2], ['tv', 3, true, 4]] as const;
/** The titles A has not rated. */
const UNRATED: [string, number][] = [['movie', 4], ['tv', 5], ['movie', 6], ['movie', 7], ['tv', 8], ['movie', 9], ['tv', 10]];

interface BRow { seen: boolean; rating: number | null; skipped: boolean; intent?: string | null; private?: boolean; source?: string; episodes?: number | null; answered?: boolean }
/** One variant of B's rows on UNRATED, by index; undefined = no row. */
type Variant = (BRow | undefined)[];
const VARIANTS: Variant[] = [
  [],
  UNRATED.map(() => ({ seen: true, rating: 4, skipped: false })),
  UNRATED.map((_, i) => ({ seen: true, rating: (i % 4) + 1, skipped: false })),
  [{ seen: true, rating: null, skipped: true }, { seen: false, rating: null, skipped: false }, { seen: true, rating: null, skipped: false }, { seen: true, rating: 3, skipped: false }, undefined, { seen: true, rating: 1, skipped: false }, { seen: false, rating: null, skipped: false }],
  UNRATED.map((_, i) => ({ seen: true, rating: i % 2 ? 4 : null, skipped: false, intent: i % 3 ? 'want' : 'not_for_me', private: true, source: 'netflix', episodes: 12, answered: true })),
];

const KEYS = [...A_MARKS.map(([m, id]) => ({ media: m, id })), ...UNRATED.slice(3).map(([media, id]) => ({ media, id }))];

async function build(v: Variant): Promise<Db> {
  const d = await startDb();
  await pairUp(d, A, B);
  await d.addUser(A, { name: 'Person A' });
  await d.addUser(B, { name: 'Person B' });
  await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, language, vote_count, fetched_at)
              select m, g, 'Invented ' || m || ' ' || g, 'Invented', 1990 + g, case when g % 2 = 0 then 'en' else 'fr' end, 100 * g, '2027-01-01T00:00:00Z'
              from generate_series(1, 10) g, (values ('movie'), ('tv')) k(m)`);
  for (const [m, id, seen, rating, skipped] of A_MARKS)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, created_at) values ($1, $2, $3::integer, $4, $5, $6, '2027-01-01T00:00:00Z'::timestamptz + $3::integer * interval '1 minute')`, [A, m, id, seen, rating, skipped]);
  for (const [m, id, seen, rating] of B_SHARED)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, $2, $3, $4, $5)`, [B, m, id, seen, rating]);
  for (let i = 0; i < UNRATED.length; i++) {
    const r = v[i];
    if (!r) continue;
    const [m, id] = UNRATED[i];
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, intent, private, source, episodes, together_answered, created_at)
                values ($1, $2, $3::integer, $4, $5, $6, $7, $8, $9, $10, $11, now() - $3::integer * interval '1 day')`,
      [B, m, id, r.seen, r.rating, r.skipped, r.intent ?? null, r.private ?? false, r.source ?? 'tap', r.episodes ?? null, r.answered ?? false]);
    if (r.answered && r.seen) await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, $3, $4) on conflict do nothing`, [B, A, m, id]);
  }
  await d.rpc(A, 'touch_person');
  await d.rpc(B, 'touch_person');
  // fixed times, the same in every twin: two touches can fall on one tick of the test database's clock, and
  // admin_users orders by last_seen, so the order of A and B must not depend on it
  await d.su(`update ${S}.people set first_seen = '2027-01-01T00:00:00Z', last_seen = case when user_id = $1 then '2027-01-01T01:00:00Z'::timestamptz else '2027-01-01T02:00:00Z'::timestamptz end`, [A]);
  return d;
}

/** The answer with codes and times taken out ("codes and times aside"). */
function aside(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(aside);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = ['code', 'expires_at', 'first_seen', 'last_seen', 'key'].includes(k) ? '(aside)' : aside(x);
    return out;
  }
  return v;
}

/** Every call A can make, in order, with the answers (reads first, then the writes that keep the twin condition). */
async function script(d: Db): Promise<[string, unknown][]> {
  const out: [string, unknown][] = [];
  const call = async (label: string, fn: string, args: unknown[] = []) => out.push([label, aside(await d.rpc(A, fn, args))]);
  await call('touch_person', 'touch_person');
  await call('my_status', 'my_status');
  await call('start_group', 'start_group', [A]);
  await call('preview_invite', 'preview_invite', ['0'.repeat(24)]);
  await call('accept_invite', 'accept_invite', [A, '0'.repeat(24)]);
  await call('create_invite', 'create_invite', [A]);
  await call('my_marks', 'my_marks', [KEYS]);
  for (const m of ['movie', 'tv']) for (const n of [1, 3, 20]) await call(`next_to_rate ${m} ${n}`, 'next_to_rate', [m, n]);
  for (const m of [null, 'movie', 'tv']) for (const [o, l] of [[0, 60], [0, 1], [1, 1], [2, 60]]) for (const lang of [null, 'en', 'fr'])
    await call(`both_liked ${m} ${o} ${l} ${lang}`, 'both_liked', [m, o, l, lang]);
  await call('admin_users', 'admin_users');
  // writes: a rating on a title B rated the same in every twin, taps of titles A has no mark on (seen or not), and a
  // not-seen mark on a title only B varies; none of them gives A a rating on a title B's rows differ on
  await call('set_marks rated', 'set_marks', [A, [{ media: 'movie', id: 1, seen: true, rating: 3, skipped: false, title: null }]]);
  await call('set_marks not seen', 'set_marks', [A, [{ media: 'movie', id: 4, seen: false, rating: null, skipped: false, title: null }]]);
  await call('tap_marks', 'tap_marks', [A, [{ media: 'movie', id: 7, seen: true, title: titleItem(7) }, { media: 'tv', id: 8, seen: false, title: null }, { media: 'movie', id: 9, seen: true, title: null }]]);
  await call('tap_marks of 101 items (bad_input)', 'tap_marks', [A, Array.from({ length: 101 }, (_, i) => ({ media: 'movie', id: 100 + i, seen: true, title: null }))]);
  await call('my_status again', 'my_status');
  await call('my_marks again', 'my_marks', [KEYS]);
  for (const m of ['movie', 'tv']) await call(`next_to_rate ${m} again`, 'next_to_rate', [m, 20]);
  for (const m of [null, 'movie', 'tv']) await call(`both_liked ${m} again`, 'both_liked', [m, 0, 60, null]);
  await call('remove_partner', 'remove_partner', [A]);
  await call('both_liked alone', 'both_liked', [null, 0, 60, null]);
  await call('my_status alone', 'my_status');
  await call('leave_group', 'leave_group', [A]);
  await call('both_liked gone', 'both_liked', [null, 0, 60, null]);
  await call('my_status gone', 'my_status');
  return out;
}

describe('AC-14: twin databases that differ only in B\'s rows on titles A has not rated', () => {
  let answers: [string, unknown][][];

  beforeAll(async () => {
    answers = [];
    for (const v of VARIANTS) answers.push(await script(await build(v)));
  }, 120_000);

  it('give A identical answers from every function of 0001 a member can call, codes and times aside', () => {
    for (let i = 1; i < answers.length; i++) expect([`twin ${i}`, answers[i]]).toEqual([`twin ${i}`, answers[0]]);
  });

  it('are real twins: B\'s rows do differ, and A\'s answers are not empty', async () => {
    const calls = new Map(answers[0]);
    expect(calls.get('both_liked null 0 60 null')).toMatchObject({ ok: true, items: [{ id: 1, theirs: 4 }] });
    expect(calls.get('next_to_rate movie 20')).toMatchObject({ ok: true, items: [{ id: 4 }], waiting: 1 });
    expect(calls.get('my_status')).toMatchObject({ member: true, partner: { name: 'Person B' } });
    expect(calls.get('create_invite')).toEqual({ ok: false, error: 'group_full' });
    const [d0, d4] = [await build(VARIANTS[0]), await build(VARIANTS[4])];
    const bRows = async (d: Db) => d.su(`select media, tmdb_id, seen, rating from ${S}.marks where user_id = $1 order by 1, 2`, [B]);
    expect(await bRows(d0)).not.toEqual(await bRows(d4));
  }, 60_000);
});

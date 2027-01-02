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
              select m, g, 'Invented ' || m || ' ' || g, 'Invented', 1990 + g, case when g % 2 = 0 then 'en' else 'fr' end, 100 * g, now() - interval '1 day'
              from generate_series(1, 10) g, (values ('movie'), ('tv')) k(m)`);
  for (const [m, id, seen, rating, skipped] of A_MARKS)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, created_at, updated_at) values ($1, $2, $3::integer, $4, $5, $6, '2027-01-01T00:00:00Z'::timestamptz + $3::integer * interval '1 minute', '2027-01-01T00:00:00Z'::timestamptz + $3::integer * interval '1 minute')`, [A, m, id, seen, rating, skipped]);
  for (const [m, id, seen, rating] of B_SHARED)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, $2, $3, $4, $5)`, [B, m, id, seen, rating]);
  for (let i = 0; i < UNRATED.length; i++) {
    const r = v[i];
    if (!r) continue;
    const [m, id] = UNRATED[i];
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, intent, private, source, episodes, together_answered, created_at)
                values ($1, $2, $3::integer, $4, $5, $6, $7, $8, $9, $10, $11, now() - $3::integer * interval '1 day')`,
      [B, m, id, r.seen, r.rating, r.skipped, r.intent ?? null, r.private ?? false, r.source ?? 'tap', r.episodes ?? null, r.answered ?? false]);
    // no together row of B's here: from M3 a press of B's is what section 5 lets A learn (a "Seen it?" question in A's
    // queue), so it has twin tests of its own (test/twin-m3.test.ts, AC-49 and AC-50)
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
    for (const [k, x] of Object.entries(v)) out[k] = ['code', 'expires_at', 'first_seen', 'last_seen', 'key', 'created_at', 'updated_at', 'joined_at'].includes(k) ? '(aside)' : aside(x);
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
  // milestone 2, sharing off for B (A's own switch alone turns nothing on)
  for (const m of [null, 'movie', 'tv']) for (const r of [null, 0, 1, 3, 4]) for (const lang of [null, 'fr'])
    await call(`my_ratings ${m} ${r} ${lang}`, 'my_ratings', [m, r, lang, 0, 60]);
  await call('my_ratings page', 'my_ratings', [null, null, null, 1, 1]);
  await call('set_sharing on', 'set_sharing', [A, true, true]);
  for (const m of ['movie', 'tv']) for (const [from, to] of [[1990, 1999], [2000, 2009], [1870, 2100]]) for (const lang of [null, 'en', 'fr'])
    await call(`other_rated ${m} ${from} ${lang}`, 'other_rated', [m, from, to, lang]);
  for (const m of ['movie', 'tv']) await call(`next_to_rate ${m} sharing mine`, 'next_to_rate', [m, 20]);
  await call('set_sharing off', 'set_sharing', [A, false, false]);
  await call('set_private', 'set_private', [A, 'movie', 1, true]);
  await call('set_private not mine', 'set_private', [A, 'movie', 6, true]);
  await call('save_titles', 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2) }]]);
  await call('export_my_data', 'export_my_data');
  await call('purge_stale_titles', 'purge_stale_titles');
  await call('unset_marks', 'unset_marks', [A, [{ media: 'movie', id: 7 }, { media: 'movie', id: 6 }]]);
  await call('my_ratings after', 'my_ratings', [null, null, null, 0, 60]);
  // milestone 3, sharing off: an import of titles only B's rows differ on, a press on one of them and its take-back, an
  // answer with no question open, and the reads after them
  await call('import_marks', 'import_marks', [A, [{ media: 'movie', id: 9, source: 'netflix', episodes: null, title: titleItem(9) }, { media: 'tv', id: 10, source: 'prime', episodes: 4, title: null }]]);
  await call('import_marks again', 'import_marks', [A, [{ media: 'tv', id: 10, source: 'prime', episodes: 2, title: null }]]);
  await call('set_together on', 'set_together', [A, 'movie', 9, true]);
  for (const m of ['movie', 'tv']) await call(`next_to_rate ${m} after the import`, 'next_to_rate', [m, 20]);
  await call('my_ratings after the import', 'my_ratings', [null, null, null, 0, 60]);
  await call('export after the press', 'export_my_data');
  await call('set_together off', 'set_together', [A, 'movie', 9, false]);
  await call('set_together on a title not seen', 'set_together', [A, 'movie', 6, true]);
  await call('answer_together with no question', 'answer_together', [A, 'tv', 10, true]);
  await call('import_marks of 101 items (bad_input)', 'import_marks', [A, Array.from({ length: 101 }, (_, i) => ({ media: 'movie', id: 100 + i, source: 'netflix', episodes: null, title: null }))]);
  // milestone 4, sharing off (neither person has rated enough, so new_for_both is not ready and says only whether B is
  // ready: no, in every twin): the details of A's rated titles, a well-known title saved, and the reads around them
  await call('missing_details', 'missing_details');
  for (const m of ['movie', 'tv']) {
    await call(`my_seeds ${m}`, 'my_seeds', [m]);
    await call(`new_for_both ${m}`, 'new_for_both', [m]);
    await call(`test_suggestions ${m}`, 'test_suggestions', [m]);
  }
  await call('save_titles with details', 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2), details: { runtime: 90, makers: [7], cast: [8], recs: [50] } },
    { media: 'movie', id: 50, title: titleItem(50), well_known: true }]]);
  await call('missing_details after', 'missing_details');
  await call('my_seeds after', 'my_seeds', ['movie']);
  await call('new_for_both after', 'new_for_both', ['movie']);
  await call('new_for_both bad kind', 'new_for_both', ['book']);
  // milestone 5, "Share my Loved list" on for A only (B's is off in every twin): both Show lists empty; We disagree
  // shows only titles both rated; "Want to see" and "Not for me" on titles only B's rows differ on, and taken back
  await call('set_sharing loved on', 'set_sharing', [A, null, true]);
  for (const m of [null, 'movie', 'tv']) for (const [o, l] of [[0, 60], [0, 1], [1, 1]]) {
    await call(`show_lists ${m} ${o} ${l}`, 'show_lists', [m, o, l]);
    await call(`disagreements ${m} ${o} ${l}`, 'disagreements', [m, o, l]);
  }
  await call('set_intent want', 'set_intent', [A, 'movie', 7, 'want', null]);
  await call('set_intent not for me', 'set_intent', [A, 'tv', 8, 'not_for_me', null]);
  await call('set_intent on a title B varies, taken back', 'set_intent', [A, 'movie', 4, null, null]);
  await call('set_intent back', 'set_intent', [A, 'tv', 8, null, null]);
  await call('set_intent bad', 'set_intent', [A, 'movie', 7, 'maybe', null]);
  await call('my_marks after the intents', 'my_marks', [KEYS]);
  await call('show_lists after the intents', 'show_lists', [null, 0, 60]);
  await call('new_for_both after the intents', 'new_for_both', ['movie']);
  await call('set_sharing loved off', 'set_sharing', [A, null, false]);
  await call('remove_partner', 'remove_partner', [A]);
  await call('show_lists alone', 'show_lists', [null, 0, 60]);
  await call('disagreements alone', 'disagreements', [null, 0, 60]);
  await call('set_together alone', 'set_together', [A, 'movie', 9, true]);
  await call('both_liked alone', 'both_liked', [null, 0, 60, null]);
  await call('new_for_both alone', 'new_for_both', ['movie']);
  await call('my_status alone', 'my_status');
  await call('leave_group', 'leave_group', [A]);
  await call('both_liked gone', 'both_liked', [null, 0, 60, null]);
  await call('my_status gone', 'my_status');
  await call('export_my_data gone', 'export_my_data');
  await call('delete_my_data', 'delete_my_data', [A, 'DELETE']);
  await call('export_my_data deleted', 'export_my_data');
  return out;
}

describe('AC-14: twin databases that differ only in B\'s rows on titles A has not rated', () => {
  let answers: [string, unknown][][];

  beforeAll(async () => {
    answers = [];
    for (const v of VARIANTS) {
      const d = await build(v);
      answers.push(await script(d));
      await d.db.close();
    }
  }, 120_000);

  it('give A identical answers from every function of 0001 to 0005 a member can call, codes and times aside', () => {
    for (let i = 1; i < answers.length; i++) expect([`twin ${i}`, answers[i]]).toEqual([`twin ${i}`, answers[0]]);
  });

  it('are real twins: B\'s rows do differ, and A\'s answers are not empty', async () => {
    const calls = new Map(answers[0]);
    expect(calls.get('both_liked null 0 60 null')).toMatchObject({ ok: true, items: [{ id: 1, theirs: 4 }] });
    expect(calls.get('next_to_rate movie 20')).toMatchObject({ ok: true, items: [{ id: 4 }], waiting: 1 });
    expect(calls.get('my_status')).toMatchObject({ member: true, partner: { name: 'Person B' } });
    expect(calls.get('create_invite')).toEqual({ ok: false, error: 'group_full' });
    // milestone 5: We disagree holds the title both rated three steps apart; the Show lists are off; the intents saved
    expect(calls.get('disagreements null 0 60')).toMatchObject({ ok: true, items: [{ media: 'tv', id: 3, mine: 1, theirs: 4 }], partner: { name: 'Person B' } });
    expect(calls.get('show_lists null 0 60')).toMatchObject({ ok: true, on: false, for_me: [], for_them: [] });
    expect(calls.get('set_intent want')).toEqual({ ok: true });
    expect(calls.get('set_intent bad')).toEqual({ ok: false, error: 'bad_input' });
    expect(calls.get('show_lists alone')).toEqual({ ok: false, error: 'no_partner' });
    const [d0, d4] = [await build(VARIANTS[0]), await build(VARIANTS[4])];
    const bRows = async (d: Db) => d.su(`select media, tmdb_id, seen, rating from ${S}.marks where user_id = $1 order by 1, 2`, [B]);
    expect(await bRows(d0)).not.toEqual(await bRows(d4));
    await d0.db.close();
    await d4.db.close();
  }, 60_000);
});

/**
 * AC-34: with title sharing on for both, twin databases that differ only in the values of B's ratings (1 to 4) and in
 * which titles B has marked but not rated (seen, not seen, "Can't remember", absent) give A identical other_rated and
 * next_to_rate answers. B's rated set, and what B keeps to themselves, are the same in every twin.
 */
describe('AC-34: with sharing on, B\'s rating values and B\'s unrated marks change nothing A gets', () => {
  /** Titles movie and tv 1 to 24, years 1990 to 2013, French when even. B rates more than 6 titles A has no mark on,
   * so which 6 other_rated picks could depend on the values, and must not. */
  const RATED: [string, number][] = [['movie', 1], ['movie', 4], ['movie', 7], ['movie', 9], ['tv', 2], ['tv', 8], ['movie', 12],
    ['movie', 15], ['movie', 16], ['movie', 17], ['movie', 18], ['movie', 19], ['movie', 20], ['movie', 21], ['movie', 22], ['movie', 23], ['movie', 24]];
  const spread = (f: (j: number) => number) => RATED.map((_, j) => f(j));
  const UNRATED_B: [string, number][] = [['movie', 3], ['movie', 5], ['tv', 6], ['movie', 10], ['tv', 11], ['movie', 13]];
  type Unrated = 'seen' | 'not_seen' | 'skipped' | undefined;
  const TWINS: { values: number[]; unrated: Unrated[] }[] = [
    { values: spread(() => 1), unrated: [undefined, undefined, undefined, undefined, undefined, undefined] },
    { values: spread(() => 4), unrated: ['seen', 'seen', 'seen', 'seen', 'seen', 'seen'] },
    { values: spread((j) => (j % 4) + 1), unrated: ['not_seen', 'skipped', undefined, 'seen', 'not_seen', 'skipped'] },
    { values: spread((j) => 4 - (j % 4)), unrated: ['skipped', 'not_seen', 'seen', undefined, 'skipped', 'seen'] },
    { values: spread((j) => ((j * 3) % 4) + 1), unrated: ['seen', undefined, 'not_seen', 'skipped', 'seen', undefined] },
  ];

  async function build2(t: (typeof TWINS)[number]): Promise<Db> {
    const d = await startDb();
    await pairUp(d, A, B);
    await d.addUser(A, { name: 'Person A' });
    await d.addUser(B, { name: 'Person B' });
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, language, vote_count, fetched_at)
                select m, g, 'Invented ' || m || ' ' || g, 'Invented', 1989 + g, case when g % 2 = 0 then 'fr' else 'en' end, 100 * g, now() - interval '1 day'
                from generate_series(1, 24) g, (values ('movie'), ('tv')) k(m)`);
    // A: waiting titles, some B rated (1, 4, tv 2), some B marked only (3, 5, tv 6), some B never touched (14, tv 14)
    for (const [m, id] of [['movie', 1], ['movie', 4], ['tv', 2], ['movie', 3], ['movie', 5], ['tv', 6], ['movie', 14], ['tv', 14]] as const)
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, created_at) values ($1, $2, $3, true, '2027-01-01T00:00:00Z'::timestamptz + $3::integer * interval '1 minute')`, [A, m, id]);
    for (let i = 0; i < RATED.length; i++)
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, private) values ($1, $2, $3, true, $4, $5)`, [B, RATED[i][0], RATED[i][1], t.values[i], RATED[i][1] === 12]);
    for (let i = 0; i < UNRATED_B.length; i++) {
      const u = t.unrated[i];
      if (!u) continue;
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, skipped) values ($1, $2, $3, $4, $5)`, [B, UNRATED_B[i][0], UNRATED_B[i][1], u !== 'not_seen', u === 'skipped']);
    }
    await d.rpc(A, 'set_sharing', [A, true, null]);
    await d.rpc(B, 'set_sharing', [B, true, null]);
    return d;
  }

  async function script2(d: Db): Promise<[string, unknown][]> {
    const out: [string, unknown][] = [];
    const call = async (label: string, fn: string, args: unknown[] = []) => out.push([label, aside(await d.rpc(A, fn, args))]);
    for (const m of ['movie', 'tv']) for (const n of [1, 3, 20]) await call(`next_to_rate ${m} ${n}`, 'next_to_rate', [m, n]);
    for (const m of ['movie', 'tv']) for (const [from, to] of [[1990, 1999], [1990, 2009], [2000, 2009], [2010, 2019], [1870, 2100]]) for (const lang of [null, 'en', 'fr'])
      await call(`other_rated ${m} ${from}-${to} ${lang}`, 'other_rated', [m, from, to, lang]);
    return out;
  }

  let answers: [string, unknown][][];
  beforeAll(async () => {
    answers = [];
    for (const t of TWINS) {
      const d = await build2(t);
      answers.push(await script2(d));
      await d.db.close();
    }
  }, 120_000);

  it('gives A identical next_to_rate and other_rated answers', () => {
    for (let i = 1; i < answers.length; i++) expect([`twin ${i}`, answers[i]]).toEqual([`twin ${i}`, answers[0]]);
  });

  it('are real twins with sharing on: B\'s rated titles move up A\'s queue and fill other_rated, the private one never', () => {
    const calls = new Map(answers[0]);
    // B's rated titles first, then by votes (100 a title number, M3's AC-47)
    expect((calls.get('next_to_rate movie 20') as { items: { id: number }[] }).items.map((i) => i.id)).toEqual([4, 1, 14, 5, 3]);
    expect((calls.get('next_to_rate tv 20') as { items: { id: number }[] }).items.map((i) => i.id)).toEqual([2, 14, 6]);
    const other = (calls.get('other_rated movie 1870-2100 null') as { items: { id: number }[] }).items.map((i) => i.id);
    expect(other).toHaveLength(6);
    for (const id of other) expect([7, 9, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]).toContain(id);
    expect((calls.get('other_rated tv 1870-2100 null') as { items: { id: number }[] }).items.map((i) => i.id)).toEqual([8]);
  });
});

/**
 * F3-1 (review-m3-fix1.md): the twins above give A no series with 1 or 2 imported episodes, so `few` is false on every
 * item there. These give A such series on titles B's rows vary on (the reviewer's probe, taken in): tv 1 (2 episodes),
 * 2 (1), 3 (5), 4 (2) and 5 (1), all imported and waiting.
 * - AC-14 form: with sharing off on either side, B's rows on them (none; each rated; rated and kept, skipped, not
 *   seen) change nothing in A's next_to_rate, `few` included.
 * - AC-34 form: with sharing on for both, B's rated set is fixed (tv 1 shared, tv 4 kept to themselves); the values
 *   and B's unrated marks vary, and A's answers are identical; `few` is true over the kept one.
 */
describe('F3-1: twins that give A few-episode series on which B\'s rows differ', () => {
  type FewRow = { seen: boolean; rating: number | null; skipped: boolean; private: boolean } | undefined;
  const rated = (rating: number, priv = false): FewRow => ({ seen: true, rating, skipped: false, private: priv });

  async function fewWorld(bRows: Record<number, FewRow>, share: [boolean, boolean]): Promise<Db> {
    const d = await startDb();
    await pairUp(d, A, B);
    await d.addUser(A, { name: 'Person A' });
    await d.addUser(B, { name: 'Person B' });
    await d.rpc(A, 'import_marks', [A, [[1, 2], [2, 1], [3, 5], [4, 2], [5, 1]].map(([id, e]) => ({ media: 'tv', id, source: 'netflix', episodes: e, title: titleItem(id) }))]);
    for (const [id, r] of Object.entries(bRows)) {
      if (!r) continue;
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, private) values ($1, 'tv', $2, $3, $4, $5, $6)`, [B, Number(id), r.seen, r.rating, r.skipped, r.private]);
    }
    await d.rpc(A, 'set_sharing', [A, share[0], null]);
    await d.rpc(B, 'set_sharing', [B, share[1], null]);
    return d;
  }
  const fewAnswers = async (d: Db) => {
    const out: unknown[] = [];
    for (const n of [1, 3, 20]) out.push(await d.rpc(A, 'next_to_rate', ['tv', n]));
    await d.db.close();
    return out;
  };

  const VARIANTS: Record<number, FewRow>[] = [
    {},
    { 1: rated(4), 2: rated(1), 4: rated(3), 5: rated(2) },
    { 1: rated(2, true), 2: { seen: true, rating: null, skipped: true, private: false }, 4: { seen: false, rating: null, skipped: false, private: false }, 5: rated(4) },
  ];
  for (const share of [[false, false], [true, false], [false, true]] as [boolean, boolean][]) {
    it(`AC-14 form, sharing ${share[0] ? 'on' : 'off'} for A and ${share[1] ? 'on' : 'off'} for B: identical, and few over the 1-or-2-episode series`, async () => {
      const all: unknown[][] = [];
      for (const v of VARIANTS) all.push(await fewAnswers(await fewWorld(v, share)));
      for (let i = 1; i < all.length; i++) expect([i, all[i]]).toEqual([i, all[0]]);
      const full = (all[0][2] as { items: { id: number; few: boolean }[] }).items.map((x) => [x.id, x.few]);
      expect(full).toEqual([[3, false], [1, true], [4, true], [2, true], [5, true]]);
    }, 60_000);
  }

  it('AC-34 form: sharing on for both, B\'s rated set fixed, values and unrated marks vary: identical, few true over the kept one', async () => {
    const TWINS: Record<number, FewRow>[] = [
      { 1: rated(1), 4: rated(1, true) },
      { 1: rated(4), 4: rated(4, true), 2: { seen: true, rating: null, skipped: false, private: false } },
      { 1: rated(2), 4: rated(3, true), 2: { seen: true, rating: null, skipped: true, private: false }, 5: { seen: false, rating: null, skipped: false, private: false } },
    ];
    const all: unknown[][] = [];
    for (const t of TWINS) all.push(await fewAnswers(await fewWorld(t, [true, true])));
    for (let i = 1; i < all.length; i++) expect([i, all[i]]).toEqual([i, all[0]]);
    const full = (all[0][2] as { items: { id: number; few: boolean }[] }).items.map((x) => [x.id, x.few]);
    // 1 put first (B rated it, shared): not few; 4 is kept by B: it stays in the last group under the heading
    expect(full).toEqual([[1, false], [3, false], [4, true], [2, true], [5, true]]);
  }, 60_000);
});

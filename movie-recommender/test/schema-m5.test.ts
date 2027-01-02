/**
 * Milestone 5's functions (migration 0005) in PGlite, row by row against section 5's contract: set_intent (AC-66),
 * show_lists (AC-62 to AC-64, AC-66, AC-67), disagreements (AC-65, AC-67) and set_sharing's partner key (D-56, D-116).
 * The hiding of show_lists is in twin-m5.test.ts (AC-63, AC-64, S3-5), and every milestone 5 function joins AC-14's
 * twin in twin.test.ts. Every title and person is invented.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);
const C = uid(3);
let d: Db;

async function clean() {
  await d.db.exec(`delete from ${S}.together; delete from ${S}.marks; delete from ${S}.invitations; delete from ${S}.members;
    delete from ${S}.groups; delete from ${S}.people; delete from ${S}.titles; delete from platform.admins; delete from platform.profiles; delete from auth.users`);
  await pairUp(d, A, B);
  await d.addUser(A, { name: 'Person A' });
  await d.addUser(B, { name: 'Person B' });
}
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);
const intent = (who: string, media: string, id: number, value: string | null, title: unknown = null) => d.rpc(who, 'set_intent', [who, media, id, value, title]);
const markOf = async (who: string, media: string, id: number) =>
  (await d.su(`select seen, rating, skipped, intent, private, together_answered, source, episodes from ${S}.marks where user_id = $1 and media = $2 and tmdb_id = $3`, [who, media, id]))[0];
const ids = (xs: { id: number }[]) => xs.map((x) => x.id);
/** Titles 1 to n of a kind, stored with a name, genre 18 and a year with no decade part (so a title's score is its genres'). */
async function titles(media: string, from: number, to: number) {
  await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, details_at)
              select $1, g, 'Invented ' || $1 || ' ' || g, 'Invented', null, array[18], 1000 - g, now(), '{}', '{}', '{}', now() from generate_series($2::integer, $3::integer) g
              on conflict (media, tmdb_id) do nothing`, [media, from, to]);
}
async function rate(who: string, media: string, id: number, rating: number, at = '2027-01-01T00:00:00Z', priv = false) {
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, private, created_at, updated_at) values ($1, $2, $3, true, $4, $5, $6, $6)
              on conflict (user_id, media, tmdb_id) do update set seen = true, rating = excluded.rating, private = excluded.private, updated_at = excluded.updated_at`, [who, media, id, rating, priv, at]);
}
const loved = (on: boolean) => Promise.all([A, B].map((p) => d.rpc(p, 'set_sharing', [p, null, on])));
type Lists = { ok: true; on: boolean; for_me: { id: number; media: string; want: boolean; name: string | null }[]; for_them: { id: number; media: string }[]; more_for_me: boolean; more_for_them: boolean; partner: { name: string; key: string } };
const show = (who: string, media: string | null = null, offset = 0, limit: number | null = 60) => d.rpc<Lists>(who, 'show_lists', [media, offset, limit]);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('who may call what (section 5, Rules)', () => {
  it('answers not_member to a stranger, session_changed for another p_me, and no_partner to show_lists alone', async () => {
    await d.addUser(C);
    for (const [fn, args] of [['set_intent', [C, 'movie', 1, 'want', null]], ['show_lists', [null, 0, 60]], ['disagreements', [null, 0, 60]]] as const)
      expect([fn, await d.rpc(C, fn, [...args])]).toEqual([fn, { ok: false, error: 'not_member' }]);
    expect(await d.rpc(A, 'set_intent', [B, 'movie', 1, 'want', null])).toEqual({ ok: false, error: 'session_changed' });
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(0);
    await d.rpc(A, 'remove_partner', [A]);
    expect(await show(A)).toEqual({ ok: false, error: 'no_partner' });
    // disagreements alone: empty, no partner (as Both liked)
    expect(await d.rpc(A, 'disagreements', [null, 0, 60])).toEqual({ ok: true, me: A, items: [], more: false, partner: null });
  });
});

describe('set_intent (AC-66)', () => {
  it('makes a new mark not seen with the intent, changes it, and takes it back; the row stays, not seen', async () => {
    expect(await intent(A, 'movie', 7, 'want')).toEqual({ ok: true });
    expect(await markOf(A, 'movie', 7)).toEqual({ seen: false, rating: null, skipped: false, intent: 'want', private: false, together_answered: false, source: 'tap', episodes: null });
    expect(await d.rpc(A, 'my_marks', [[{ media: 'movie', id: 7 }]])).toMatchObject({ marks: [{ id: 7, seen: false, intent: 'want' }] });
    expect(await intent(A, 'movie', 7, 'not_for_me')).toEqual({ ok: true });
    expect((await markOf(A, 'movie', 7)).intent).toBe('not_for_me');
    expect(await intent(A, 'movie', 7, null)).toEqual({ ok: true });
    expect(await markOf(A, 'movie', 7)).toMatchObject({ seen: false, intent: null });
    // nothing of B's is written
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [B])).toBe(0);
  });

  it('on an existing mark changes only the intent: seen, rating, "Can\'t remember", "Keep to myself", the answer, source and episodes stay', async () => {
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, private, together_answered, source, episodes) values ($1, 'tv', 3, true, 2, true, true, 'netflix', 4), ($1, 'tv', 4, true, null, false, false, 'tap', null)`, [A]);
    await d.su(`update ${S}.marks set skipped = true where user_id = $1 and tmdb_id = 4`, [A]);
    for (const v of ['want', 'not_for_me', null]) {
      expect(await intent(A, 'tv', 3, v)).toEqual({ ok: true });
      expect(await markOf(A, 'tv', 3)).toEqual({ seen: true, rating: 2, skipped: false, intent: v, private: true, together_answered: true, source: 'netflix', episodes: 4 });
    }
    expect(await intent(A, 'tv', 4, 'want')).toEqual({ ok: true });
    expect(await markOf(A, 'tv', 4)).toMatchObject({ seen: true, skipped: true, intent: 'want' });
  });

  it('taking back on a title with no mark writes nothing', async () => {
    expect(await intent(A, 'movie', 9, null)).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(0);
  });

  it('refuses anything outside the bounds as bad_input and writes nothing; any title is refused, a valid one too (R5.1-4)', async () => {
    for (const [media, id, v, title] of [[null, 1, 'want', null], ['book', 1, 'want', null], ['movie', null, 'want', null], ['movie', 0, 'want', null], ['movie', -3, 'want', null],
      ['movie', 1, 'maybe', null], ['movie', 1, '', null], ['movie', 1, 'WANT', null], ['movie', 1, 'want', titleItem(1, { name: 'x'.repeat(301) })], ['movie', 1, 'want', titleItem(1, { voteCount: undefined })],
      ['movie', 1, 'want', '"a title"'], ['movie', 1, 'want', '[]'], ['movie', 1, null, titleItem(1, { year: 1700 })]] as const)
      expect([media, id, v, await d.rpc(A, 'set_intent', [A, media, id, v, title])]).toEqual([media, id, v, { ok: false, error: 'bad_input' }]);
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    // R5.1-4: set_intent writes no listing, so it adds no writer of the shared facts and never answers catalog_full
    for (const v of ['want', 'not_for_me', null]) expect(await intent(A, 'movie', 1, v, titleItem(1))).toEqual({ ok: false, error: 'bad_input' });
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    // a JSON null is no title
    expect(await intent(A, 'movie', 1, 'want', 'null')).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
  });

  it('R5.1-4, the nearest right case: with the catalog full, a press still passes, and no listing is written', async () => {
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, vote_count, fetched_at) select 'tv', g, 'Full ' || g, 'Full ' || g, '{}', 1, now() from generate_series(1, 50000) g`);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 50000) g`, [B]);
    expect(await intent(A, 'movie', 1, 'want')).toEqual({ ok: true });
    expect(await markOf(A, 'movie', 1)).toMatchObject({ seen: false, intent: 'want' });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
  });

  it('answers too_many when a new mark would be the 10,001st and writes nothing; an existing mark and a take-back still pass at the cap', async () => {
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 10000) g`, [A]);
    expect(await intent(A, 'movie', 1, 'want')).toEqual({ ok: false, error: 'too_many' });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [A])).toBe(10000);
    expect(await intent(A, 'tv', 5, 'not_for_me')).toEqual({ ok: true });
    expect(await intent(A, 'tv', 5, null)).toEqual({ ok: true });
    expect(await intent(A, 'movie', 2, null)).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [A])).toBe(10000);
  });

  it('"Not for me" takes a title out of New for both for both people; "Want to see" shows to that person only', async () => {
    // both rated 20 dramas Loved (AC-55), and six well-known dramas are candidates both score above 0
    await titles('movie', 1, 20);
    await titles('movie', 100, 105);
    await d.su(`update ${S}.titles set well_known = true where tmdb_id between 100 and 105`);
    for (let i = 1; i <= 20; i++) for (const p of [A, B]) await rate(p, 'movie', i, 4);
    const listed = async (who: string) => (await d.rpc<{ items: { id: number; want: boolean }[] }>(who, 'new_for_both', ['movie'])).items;
    expect(ids(await listed(A))).toEqual([100, 101, 102, 103, 104, 105]);
    expect(await intent(A, 'movie', 100, 'not_for_me')).toEqual({ ok: true });
    expect(await intent(A, 'movie', 101, 'want')).toEqual({ ok: true });
    expect(ids(await listed(A))).toEqual([101, 102, 103, 104, 105]);
    expect(ids(await listed(B))).toEqual([101, 102, 103, 104, 105]);
    expect((await listed(A)).filter((x) => x.want).map((x) => x.id)).toEqual([101]);
    expect((await listed(B)).filter((x) => x.want)).toEqual([]);
    // taken back: the title is listed again
    expect(await intent(A, 'movie', 100, null)).toEqual({ ok: true });
    expect(ids(await listed(B))).toEqual([100, 101, 102, 103, 104, 105]);
  });
});

describe('show_lists (AC-62 to AC-64, AC-66, AC-67)', () => {
  it('is empty with on false until both have switched "Share my Loved list" on; the titles switch does not count', async () => {
    await titles('movie', 1, 3);
    await rate(B, 'movie', 1, 4);
    await rate(A, 'movie', 2, 4);
    const empty = { ok: true, me: A, on: false, for_me: [], for_them: [], more_for_me: false, more_for_them: false };
    expect(await show(A)).toMatchObject(empty);
    for (const p of [A, B]) await d.rpc(p, 'set_sharing', [p, true, null]);
    expect(await show(A)).toMatchObject(empty);
    await d.rpc(A, 'set_sharing', [A, null, true]);
    expect(await show(A)).toMatchObject(empty);
    await d.rpc(B, 'set_sharing', [B, null, true]);
    const r = await show(A);
    expect([r.on, ids(r.for_me), ids(r.for_them)]).toEqual([true, [1], [2]]);
    expect(r.partner).toEqual({ name: 'Person B', key: expect.stringMatching(/^[0-9a-f]{64}$/) });
    // B's view is the mirror
    const rb = await show(B);
    expect([ids(rb.for_me), ids(rb.for_them)]).toEqual([[2], [1]]);
    // either switch off again: empty at the next call
    await d.rpc(B, 'set_sharing', [B, null, false]);
    expect(await show(A)).toMatchObject(empty);
  });

  it('Show me: the other\'s Loved titles the caller has not rated, seen or marked "Not for me", with a name, scoring 0 or more, by the caller\'s score then votes', async () => {
    await titles('movie', 1, 40);
    // A liked dramas (genre 18) and disliked genre 99; titles 30 to 32 are genre 99 (A's score below 0), 33 genre 77
    // (no affinity: score exactly 0), 34 has no name
    await d.su(`update ${S}.titles set genre_ids = array[99] where tmdb_id between 30 and 32 or tmdb_id between 15 and 18`);
    await d.su(`update ${S}.titles set genre_ids = array[77] where tmdb_id = 33`);
    await d.su(`update ${S}.titles set name = null, original_name = null where tmdb_id = 34`);
    for (let i = 1; i <= 14; i++) await rate(A, 'movie', i, i <= 6 ? 4 : 3);
    for (let i = 15; i <= 18; i++) await rate(A, 'movie', i, 1);
    for (let i = 20; i <= 34; i++) await rate(B, 'movie', i, 4);
    await rate(B, 'movie', 35, 3);
    await rate(B, 'movie', 36, 4, undefined, true);
    // A's marks: 20 rated, 21 seen, 22 "Can't remember", 23 Not for me, 24 Want to see, 25 not seen
    await rate(A, 'movie', 20, 2);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, skipped, intent) values ($1, 'movie', 21, true, false, null), ($1, 'movie', 22, true, true, null),
                ($1, 'movie', 23, false, false, 'not_for_me'), ($1, 'movie', 24, false, false, 'want'), ($1, 'movie', 25, false, false, null)`, [A]);
    await loved(true);
    const r = await show(A);
    // 24 to 29 score the same (dramas): votes decide (1000 - id); then 33 (score 0)
    expect(ids(r.for_me)).toEqual([24, 25, 26, 27, 28, 29, 33]);
    expect(r.for_me.map((x) => x.want)).toEqual([true, false, false, false, false, false, false]);
    expect(r.for_me[0]).toEqual({ media: 'movie', id: 24, name: 'Invented movie 24', year: null, poster: null, language: null, stale: false, want: true });
    // "Want to see" taken back: still listed, no badge; "Not for me": gone (AC-66)
    await intent(A, 'movie', 24, null);
    await intent(A, 'movie', 25, 'not_for_me');
    expect((await show(A)).for_me.map((x) => [x.id, x.want])).toEqual([[24, false], [26, false], [27, false], [28, false], [29, false], [33, false]]);
    // B's own "Want to see" on a title B Loved is never A's badge (AC-66: to that person only)
    await d.su(`update ${S}.marks set intent = 'want' where user_id = $1 and tmdb_id in (26, 27)`, [B]);
    expect((await show(A)).for_me.filter((x) => x.want)).toEqual([]);
    // B keeps one to themselves: it leaves A's Show me (AC-37)
    await d.rpc(B, 'set_private', [B, 'movie', 26, true]);
    expect(ids((await show(A)).for_me)).toEqual([24, 27, 28, 29, 33]);
  });

  it('Show <name>: the caller\'s own Loved titles the other has not marked, not kept, not pressed, not answered about, newest rating first', async () => {
    await titles('movie', 1, 12);
    await titles('tv', 1, 3);
    for (let i = 1; i <= 10; i++) await rate(A, 'movie', i, 4, `2027-01-01T00:${String(i).padStart(2, '0')}:00Z`);
    await rate(A, 'movie', 11, 3);
    await rate(A, 'movie', 12, 4, undefined, true);
    await rate(A, 'tv', 1, 4, '2027-01-01T01:00:00Z');
    // B: 1 seen, 2 rated, 3 Not for me (AC-66), 4 seen but kept (counts as not marked), 5 Want to see (not marked)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, intent, private) values ($1, 'movie', 1, true, null, null, false), ($1, 'movie', 2, true, 1, null, false),
                ($1, 'movie', 3, false, null, 'not_for_me', false), ($1, 'movie', 4, true, 2, null, true), ($1, 'movie', 5, false, null, 'want', false)`, [B]);
    await loved(true);
    expect(ids((await show(A)).for_them)).toEqual([1, 10, 9, 8, 7, 6, 5, 4]);
    expect((await show(A)).for_them.map((x) => x.media)).toEqual(['tv', 'movie', 'movie', 'movie', 'movie', 'movie', 'movie', 'movie']);
    // A presses "We watched this together" on 10: it leaves; taken back, it comes back (nobody answered)
    await d.rpc(A, 'set_together', [A, 'movie', 10, true]);
    expect(ids((await show(A)).for_them)).not.toContain(10);
    await d.rpc(A, 'set_together', [A, 'movie', 10, false]);
    expect(ids((await show(A)).for_them)).toContain(10);
    // B answers a "Seen it?" about 9 with No: 9 leaves, whatever the answer (S3-5)
    await d.rpc(A, 'set_together', [A, 'movie', 9, true]);
    expect(await d.rpc(B, 'answer_together', [B, 'movie', 9, false])).toEqual({ ok: true });
    await d.rpc(A, 'set_together', [A, 'movie', 9, false]);
    expect(ids((await show(A)).for_them)).not.toContain(9);
    // A keeps 8 to themselves: it leaves (AC-37); A rates 7 again: it is the newest
    await d.rpc(A, 'set_private', [A, 'movie', 8, true]);
    await d.rpc(A, 'set_marks', [A, [{ media: 'movie', id: 7, seen: true, rating: 4, skipped: false, title: null }]]);
    expect(ids((await show(A)).for_them)).toEqual([7, 1, 10, 6, 5, 4]);
  });

  it('filters by kind (null both), returns at most 60 a call with one offset for both lists, and says whether more exist', async () => {
    await titles('movie', 1, 70);
    await titles('tv', 1, 5);
    for (let i = 1; i <= 61; i++) await rate(B, 'movie', i, 4);
    for (let i = 1; i <= 3; i++) await rate(B, 'tv', i, 4);
    for (let i = 62; i <= 70; i++) await rate(A, 'movie', i, 4, `2027-01-01T00:${String(i - 60).padStart(2, '0')}:00Z`);
    await loved(true);
    const first = await show(A, 'movie');
    expect([first.for_me.length, first.more_for_me, first.for_them.length, first.more_for_them]).toEqual([60, true, 9, false]);
    const next = await show(A, 'movie', 60);
    expect([ids(next.for_me), next.more_for_me, next.for_them, next.more_for_them]).toEqual([[61], false, [], false]);
    expect(ids((await show(A, 'tv')).for_me)).toEqual([1, 2, 3]);
    expect((await show(A, null)).for_me.length).toBe(60);
    expect((await show(A, null, 60)).for_me.map((x) => x.media)).toEqual(['movie', 'tv', 'tv', 'tv']);
    // p_limit clamped to 1..60
    expect((await show(A, 'movie', 0, 0)).for_me.length).toBe(1);
    expect((await show(A, 'movie', 0, 500)).for_me.length).toBe(60);
    expect((await show(A, 'movie', 0, null)).for_me.length).toBe(60);
    const small = await show(A, 'movie', 8, 1);
    expect([small.for_them.length, small.more_for_them]).toEqual([1, false]);
  });

  it('refuses a kind other than movie, tv or null, and a negative offset, as bad_input', async () => {
    for (const [m, o] of [['book', 0], ['Movie', 0], ['movie', -1]] as const) expect(await d.rpc(A, 'show_lists', [m, o, 60])).toEqual({ ok: false, error: 'bad_input' });
  });
});

describe('disagreements (AC-65, AC-67)', () => {
  it('lists titles both rated two or more steps apart, with both ratings; largest gap first, then name; kept ratings too', async () => {
    await titles('movie', 1, 10);
    await titles('tv', 1, 2);
    await d.su(`update ${S}.titles set name = 'A invented ' || tmdb_id where media = 'movie' and tmdb_id in (3, 6)`);
    const pairs: [string, number, number | null, number | null][] = [
      ['movie', 1, 4, 2], ['movie', 2, 4, 1], ['movie', 3, 3, 1], ['movie', 4, 3, 2], ['movie', 5, 2, 4], ['movie', 6, 1, 3], ['movie', 7, 4, null], ['movie', 8, 1, 4], ['tv', 1, 4, 1], ['tv', 2, 2, 3],
    ];
    for (const [m, id, a, b] of pairs) {
      if (a !== null) await rate(A, m, id, a, undefined, id === 8);
      if (b !== null) await rate(B, m, id, b);
      else await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, skipped) values ($1, $2, $3, true, true)`, [B, m, id]);
    }
    const r = await d.rpc<{ items: { media: string; id: number; mine: number; theirs: number }[]; more: boolean; partner: { name: string } }>(A, 'disagreements', [null, 0, 60]);
    expect(r.items.map((x) => [x.media, x.id, x.mine, x.theirs])).toEqual([
      ['movie', 2, 4, 1], ['movie', 8, 1, 4], ['tv', 1, 4, 1], ['movie', 3, 3, 1], ['movie', 6, 1, 3], ['movie', 1, 4, 2], ['movie', 5, 2, 4],
    ]);
    expect([r.more, r.partner.name]).toEqual([false, 'Person B']);
    expect((await d.rpc<{ items: { id: number }[] }>(A, 'disagreements', ['tv', 0, 60])).items.map((x) => x.id)).toEqual([1]);
    // the sharing switches change nothing
    await loved(true);
    expect((await d.rpc<{ items: unknown[] }>(A, 'disagreements', [null, 0, 60])).items.length).toBe(7);
    // B sees the same titles, with the ratings the other way round
    expect((await d.rpc<{ items: { id: number; mine: number; theirs: number }[] }>(B, 'disagreements', ['movie', 0, 1])).items).toMatchObject([{ id: 2, mine: 1, theirs: 4 }]);
  });

  it('returns at most 60 a call, with more; refuses a bad kind or offset', async () => {
    await titles('movie', 1, 61);
    for (let i = 1; i <= 61; i++) {
      await rate(A, 'movie', i, 4);
      await rate(B, 'movie', i, 1);
    }
    const r1 = await d.rpc<{ items: unknown[]; more: boolean }>(A, 'disagreements', [null, 0, 60]);
    const r2 = await d.rpc<{ items: unknown[]; more: boolean }>(A, 'disagreements', [null, 60, 60]);
    expect([r1.items.length, r1.more, r2.items.length, r2.more]).toEqual([60, true, 1, false]);
    expect((await d.rpc<{ items: unknown[] }>(A, 'disagreements', [null, 0, 0])).items.length).toBe(1);
    for (const [m, o] of [['book', 0], ['movie', -1]] as const) expect(await d.rpc(A, 'disagreements', [m, o, 60])).toEqual({ ok: false, error: 'bad_input' });
  });
});

describe('set_sharing with the partner\'s key (D-56, D-116)', () => {
  const key = async (who: string) => (await d.rpc<{ partner: { key: string } | null }>(who, 'my_status')).partner?.key ?? null;
  const switches = async (who: string) => (await d.su(`select share_titles, share_loved from ${S}.members where user_id = $1`, [who]))[0];

  it('switches on with the key shown; a stale key is refused with partner_changed and writes nothing; an off always goes through', async () => {
    const k = await key(A);
    expect(await d.rpc(A, 'set_sharing', [A, null, true, k])).toEqual({ ok: true, share: { titles_mine: false, titles_on: false, loved_mine: true, loved_on: false } });
    expect(await d.rpc(A, 'set_sharing', [A, true, null, 'f'.repeat(64)])).toEqual({ ok: false, error: 'partner_changed' });
    expect(await switches(A)).toEqual({ share_titles: false, share_loved: true });
    // off, with a stale key: done
    expect(await d.rpc(A, 'set_sharing', [A, null, false, 'f'.repeat(64)])).toMatchObject({ ok: true, share: { loved_mine: false } });
    // no key: as before
    expect(await d.rpc(A, 'set_sharing', [A, true, true])).toMatchObject({ ok: true, share: { titles_mine: true, loved_mine: true } });
  });

  it('the page left open from before a partner change: B leaves, C joins, and A\'s old key cannot switch sharing on for C', async () => {
    const old = await key(A);
    await d.rpc(B, 'leave_group', [B]);
    // no partner now: an on with the old key is refused
    expect(await d.rpc(A, 'set_sharing', [A, null, true, old])).toEqual({ ok: false, error: 'partner_changed' });
    await d.addUser(C, { name: 'Person C' });
    const inv = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    expect(await d.rpc(C, 'accept_invite', [C, inv.code])).toEqual({ ok: true });
    expect(await d.rpc(A, 'set_sharing', [A, true, true, old])).toEqual({ ok: false, error: 'partner_changed' });
    expect(await switches(A)).toEqual({ share_titles: false, share_loved: false });
    // with C's key, it works
    expect(await d.rpc(A, 'set_sharing', [A, null, true, await key(A)])).toMatchObject({ ok: true, share: { loved_mine: true } });
    // a stranger still gets not_member, another p_me session_changed
    expect(await d.rpc(B, 'set_sharing', [B, null, true, old])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'set_sharing', [C, null, true, null])).toEqual({ ok: false, error: 'session_changed' });
  });
});

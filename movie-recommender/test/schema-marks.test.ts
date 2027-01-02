/**
 * Milestone 1's mark functions in PGlite, row by row against section 5's contract: tap_marks (AC-9, AC-21's "Next"),
 * set_marks (AC-10, AC-11, the last press wins), my_marks and next_to_rate (AC-10, AC-12), both_liked (AC-13, AC-15's
 * database side), the `title` item's rules (S3-1: the database refuses and never cuts) and the together rows a mark
 * set to not seen removes (AC-25).
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);
let d: Db;

async function clean() {
  await d.db.exec(`delete from ${S}.together; delete from ${S}.marks; delete from ${S}.invitations; delete from ${S}.members;
    delete from ${S}.groups; delete from ${S}.people; delete from ${S}.titles; delete from platform.admins; delete from platform.profiles; delete from auth.users`);
  await pairUp(d, A, B);
}
const mark = async (who: string, media: string, id: number) =>
  (await d.su<Record<string, unknown>>(`select seen, rating, skipped, source, intent, private, together_answered, episodes from ${S}.marks where user_id = $1 and media = $2 and tmdb_id = $3`, [who, media, id]))[0];
const rate = (who: string, media: string, id: number, rating: number | null, skipped = false, seen = true) =>
  d.rpc(who, 'set_marks', [who, [{ media, id, seen, rating, skipped, title: null }]]);
const tap = (who: string, items: [string, number, boolean][], withTitle = true) =>
  d.rpc(who, 'tap_marks', [who, items.map(([media, id, seen]) => ({ media, id, seen, title: withTitle ? titleItem(id) : null }))]);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('tap_marks (AC-9, AC-21)', () => {
  it('makes a tapped title seen, saves an untapped one as not seen only when there is no mark, and changes nothing else', async () => {
    await rate(A, 'movie', 3, 4);
    await d.su(`update ${S}.marks set intent = 'want', private = true, episodes = 7, source = 'netflix' where tmdb_id = 3`);
    await rate(A, 'movie', 4, null, true);
    await tap(A, [['movie', 5, false]]);
    expect(await tap(A, [['movie', 1, true], ['movie', 2, false], ['movie', 3, false], ['movie', 4, true], ['movie', 5, true], ['tv', 1, true]])).toEqual({ ok: true, saved: 6 });
    expect(await mark(A, 'movie', 1)).toEqual({ seen: true, rating: null, skipped: false, source: 'tap', intent: null, private: false, together_answered: false, episodes: null });
    expect(await mark(A, 'movie', 2)).toMatchObject({ seen: false, rating: null, skipped: false, source: 'tap' });
    // a rated title left untapped keeps its rating and everything else (another tab rated it: AC-21)
    expect(await mark(A, 'movie', 3)).toEqual({ seen: true, rating: 4, skipped: false, source: 'netflix', intent: 'want', private: true, together_answered: false, episodes: 7 });
    expect(await mark(A, 'movie', 4)).toMatchObject({ seen: true, rating: null, skipped: true });
    expect(await mark(A, 'movie', 5)).toMatchObject({ seen: true, source: 'tap' });
    expect(await mark(A, 'tv', 1)).toMatchObject({ seen: true });
    // the titles' listing fields are stored with their time
    const t = await d.su<Record<string, unknown>>(`select name, original_name, year, poster_path, language, genre_ids, vote_count, fetched_at is not null as fetched, details_at, providers_at, well_known from ${S}.titles where media = 'movie' and tmdb_id = 1`);
    expect(t).toEqual([{ name: 'Invented Title 1', original_name: 'Invented Title 1', year: 1991, poster_path: '/p1.jpg', language: 'en', genre_ids: [18], vote_count: 999, fetched: true, details_at: null, providers_at: null, well_known: false }]);
  });

  it('refuses a bad batch as bad_input and writes nothing: shape, media, id, seen, a key twice', async () => {
    const bad: unknown[] = [
      null, {}, '"x"', [1], [{ media: 'film', id: 1, seen: true, title: null }], [{ media: 'movie', id: 0, seen: true, title: null }],
      [{ media: 'movie', id: 1.5, seen: true, title: null }], [{ media: 'movie', id: '1', seen: true, title: null }], [{ media: 'movie', id: 2147483648, seen: true, title: null }],
      [{ media: 'movie', id: 1, seen: 'yes', title: null }], [{ media: 'movie', id: 1, title: null }],
      [{ media: 'movie', id: 1, seen: true, title: null }, { media: 'movie', id: 1, seen: false, title: null }],
      [{ media: 'movie', id: 1, seen: true, title: titleItem(1, { name: '' }) }],
    ];
    for (const b of bad) expect([b, await d.rpc(A, 'tap_marks', [A, b])]).toEqual([b, { ok: false, error: 'bad_input' }]);
    expect(await d.su(`select * from ${S}.marks`)).toEqual([]);
    expect(await d.su(`select * from ${S}.titles`)).toEqual([]);
    // the same id as a movie and as a series is two keys; 1.0 is a whole number
    expect(await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title: null }, { media: 'tv', id: 1.0, seen: true, title: null }]])).toEqual({ ok: true, saved: 2 });
    expect(await d.rpc(A, 'tap_marks', [A, []])).toEqual({ ok: true, saved: 0 });
    expect(await d.rpc(A, 'tap_marks', [B, []])).toEqual({ ok: false, error: 'session_changed' });
  });
});

describe('the title item (section 5, Rules; S3-1): the database refuses a value outside the bounds and cuts nothing', () => {
  const at = (title: unknown) => d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title }]]);

  it('refuses each value outside its bounds', async () => {
    const outside: Record<string, unknown>[] = [
      { name: 'x'.repeat(301) }, { name: '' }, { name: 5 }, { name: undefined }, { originalName: 'x'.repeat(301) }, { originalName: '' }, { originalName: undefined },
      { year: 1869 }, { year: 2101 }, { year: 1995.5 }, { year: '1995' },
      { poster: 'p.jpg' }, { poster: '/p.gif' }, { poster: '/a b.jpg' }, { poster: `/${'a'.repeat(97)}.jpg` }, { poster: 7 },
      { language: 'eng' }, { language: 'EN' }, { language: 1 },
      { genreIds: Array.from({ length: 11 }, (_, i) => i + 1) }, { genreIds: [0] }, { genreIds: [-1] }, { genreIds: [1.5] }, { genreIds: ['1'] }, { genreIds: undefined }, { genreIds: 'x' },
      { voteCount: -1 }, { voteCount: 1.5 }, { voteCount: undefined }, { voteCount: 2147483648 },
    ];
    for (const o of outside) expect([o, await at(titleItem(1, o))]).toEqual([o, { ok: false, error: 'bad_input' }]);
    expect(await at('a title')).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.su(`select * from ${S}.titles`)).toEqual([]);
    expect(await d.su(`select * from ${S}.marks`)).toEqual([]);
  });

  it('takes every value at its bounds unchanged, ignores other keys, and takes null where null is allowed', async () => {
    const edge = titleItem(1, { name: 'é'.repeat(300), originalName: '🎬'.repeat(300), year: 2100, poster: `/${'a'.repeat(95)}.png`, language: 'zz', genreIds: Array.from({ length: 10 }, (_, i) => i + 1), voteCount: 2147483647, extra: 'ignored', adult: true });
    expect(await at(edge)).toEqual({ ok: true, saved: 1 });
    const row = (await d.su<Record<string, unknown>>(`select name, original_name, year, poster_path, language, cardinality(genre_ids) g, vote_count from ${S}.titles`))[0];
    expect(row).toEqual({ name: 'é'.repeat(300), original_name: '🎬'.repeat(300), year: 2100, poster_path: `/${'a'.repeat(95)}.png`, language: 'zz', g: 10, vote_count: 2147483647 });
    expect(await at(titleItem(1, { year: null, poster: null, language: null, genreIds: [], voteCount: 0 }))).toEqual({ ok: true, saved: 1 });
    expect(await d.su(`select year, poster_path, language, genre_ids, vote_count from ${S}.titles`)).toEqual([{ year: null, poster_path: null, language: null, genre_ids: [], vote_count: 0 }]);
    const { year: _y, poster: _p, language: _l, ...bare } = titleItem(1);
    expect(await at({ ...bare, year: 1870 })).toEqual({ ok: true, saved: 1 });
  });
});

describe('set_marks (AC-10, AC-11, AC-21)', () => {
  it('replaces seen, rating and skipped; a new row gets source tap; Undo puts the row back as it was', async () => {
    await tap(A, [['movie', 1, true]]);
    await d.su(`update ${S}.marks set intent = 'want', private = true, episodes = 3, source = 'prime'`);
    const before = await mark(A, 'movie', 1);
    expect(await rate(A, 'movie', 1, 4)).toEqual({ ok: true, saved: 1 });
    expect(await mark(A, 'movie', 1)).toEqual({ ...before, rating: 4 });
    // Undo: the page sends the state before the press
    expect(await rate(A, 'movie', 1, null)).toEqual({ ok: true, saved: 1 });
    expect(await mark(A, 'movie', 1)).toEqual(before);
    // "Can't remember", then Undo
    await rate(A, 'movie', 1, null, true);
    expect(await mark(A, 'movie', 1)).toEqual({ ...before, skipped: true });
    await rate(A, 'movie', 1, null, false);
    expect(await mark(A, 'movie', 1)).toEqual(before);
    // a new row
    expect(await rate(A, 'tv', 9, 2)).toEqual({ ok: true, saved: 1 });
    expect(await mark(A, 'tv', 9)).toMatchObject({ seen: true, rating: 2, skipped: false, source: 'tap' });
  });

  it('lets the last press win, from any tab, without an error', async () => {
    await tap(A, [['movie', 1, true]]);
    expect(await rate(A, 'movie', 1, 4)).toEqual({ ok: true, saved: 1 });
    expect(await rate(A, 'movie', 1, 1)).toEqual({ ok: true, saved: 1 });
    expect(await mark(A, 'movie', 1)).toMatchObject({ rating: 1 });
  });

  it('refuses a rating on a title not seen, a rating with "Can\'t remember", and "Can\'t remember" on a title not seen', async () => {
    const items = [
      { media: 'movie', id: 1, seen: false, rating: 3, skipped: false, title: null },
      { media: 'movie', id: 1, seen: true, rating: 3, skipped: true, title: null },
      { media: 'movie', id: 1, seen: false, rating: null, skipped: true, title: null },
      { media: 'movie', id: 1, seen: true, rating: 5, skipped: false, title: null },
      { media: 'movie', id: 1, seen: true, rating: 0, skipped: false, title: null },
      { media: 'movie', id: 1, seen: true, rating: 2.5, skipped: false, title: null },
      { media: 'movie', id: 1, seen: true, rating: null, title: null },
    ];
    for (const it of items) expect([it, await d.rpc(A, 'set_marks', [A, [it]])]).toEqual([it, { ok: false, error: 'bad_input' }]);
    expect(await d.su(`select * from ${S}.marks`)).toEqual([]);
    expect(await d.rpc(A, 'set_marks', [B, []])).toEqual({ ok: false, error: 'session_changed' });
  });

  it('removes the caller\'s together row when a mark is set to not seen, and only that one (AC-25)', async () => {
    await tap(A, [['movie', 1, true], ['movie', 2, true]]);
    await tap(B, [['movie', 1, true]]);
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1), ($1, $2, 'movie', 2), ($2, $1, 'movie', 1)`, [A, B]);
    await rate(A, 'movie', 1, 3);
    expect(await d.su(`select count(*)::int n from ${S}.together`)).toEqual([{ n: 3 }]);
    await rate(A, 'movie', 1, null, false, false);
    expect(await d.su(`select user_id, tmdb_id from ${S}.together order by 1, 2`)).toEqual([{ user_id: A, tmdb_id: 2 }, { user_id: B, tmdb_id: 1 }]);
  });
});

describe('my_marks', () => {
  it('answers the caller\'s own marks among at most 200 keys, in (media, id) order', async () => {
    await tap(A, [['tv', 5, true], ['movie', 9, false], ['movie', 2, true]]);
    await tap(B, [['movie', 3, true]]);
    const keys = [{ media: 'movie', id: 9 }, { media: 'movie', id: 3 }, { media: 'tv', id: 5 }, { media: 'movie', id: 2 }];
    const r = await d.rpc<{ ok: boolean; me: string; marks: Record<string, unknown>[] }>(A, 'my_marks', [keys]);
    expect(r).toEqual({ ok: true, me: A, marks: [
      { media: 'movie', id: 2, seen: true, rating: null, skipped: false, intent: null, private: false },
      { media: 'movie', id: 9, seen: false, rating: null, skipped: false, intent: null, private: false },
      { media: 'tv', id: 5, seen: true, rating: null, skipped: false, intent: null, private: false },
    ] });
    const many = Array.from({ length: 200 }, (_, i) => ({ media: 'movie', id: i + 1 }));
    expect(await d.rpc(A, 'my_marks', [many])).toMatchObject({ ok: true });
    expect(await d.rpc(A, 'my_marks', [[...many, { media: 'tv', id: 1 }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'my_marks', [[{ media: 'x', id: 1 }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'my_marks', [null])).toEqual({ ok: false, error: 'bad_input' });
  });
});

describe('next_to_rate (AC-10, AC-12)', () => {
  it('lists own seen titles of one kind with no rating and no "Can\'t remember", by votes (M3, AC-47: no longer by when marked); waiting counts them', async () => {
    await tap(A, [['movie', 1, true], ['movie', 2, false], ['movie', 3, true], ['tv', 4, true]]);
    await d.su(`update ${S}.marks set created_at = now() - interval '1 hour' where tmdb_id = 3`);
    await tap(A, [['movie', 5, true], ['movie', 6, true]]);
    await rate(A, 'movie', 5, 4);
    await tap(A, [['movie', 7, true]], false); // no stored title
    await rate(A, 'movie', 6, null, true);
    await tap(B, [['movie', 8, true]]);
    const r = await d.rpc<{ ok: boolean; me: string; items: Record<string, unknown>[]; waiting: number }>(A, 'next_to_rate', ['movie', 20]);
    expect(r.me).toBe(A);
    // title 3 was marked an hour earlier, but 1 has more votes (999 to 997); 7 has no stored title, so no votes
    expect(r.items.map((i) => i.id)).toEqual([1, 3, 7]);
    expect(r.items[1]).toEqual({ media: 'movie', id: 3, name: 'Invented Title 3', year: 1993, poster: '/p3.jpg', language: 'en', stale: false, episodes: null, question: null, together: false, few: false });
    expect(r.items[2]).toEqual({ media: 'movie', id: 7, name: null, year: null, poster: null, language: null, stale: true, episodes: null, question: null, together: false, few: false });
    expect(r.waiting).toBe(3);
    // the Films card never shows a series, and the reverse
    const tv = await d.rpc<{ items: Record<string, unknown>[]; waiting: number }>(A, 'next_to_rate', ['tv', 20]);
    expect(tv.items.map((i) => [i.media, i.id])).toEqual([['tv', 4]]);
    expect(tv.waiting).toBe(1);
    // the limit, and waiting counts beyond it
    const one = await d.rpc<{ items: unknown[]; waiting: number }>(A, 'next_to_rate', ['movie', 1]);
    expect([one.items.length, one.waiting]).toEqual([1, 3]);
    // stale after 150 days
    await d.su(`update ${S}.titles set fetched_at = now() - interval '151 days' where tmdb_id = 1`);
    expect((await d.rpc<{ items: { stale: boolean }[] }>(A, 'next_to_rate', ['movie', 1])).items[0].stale).toBe(true);
  });

  it('orders titles marked at the same moment by votes, then by id', async () => {
    await d.rpc(A, 'tap_marks', [A, [
      { media: 'movie', id: 1, seen: true, title: titleItem(1, { voteCount: 5 }) },
      { media: 'movie', id: 2, seen: true, title: titleItem(2, { voteCount: 50 }) },
      { media: 'movie', id: 3, seen: true, title: titleItem(3, { voteCount: 5 }) },
    ]]);
    expect((await d.rpc<{ items: { id: number }[] }>(A, 'next_to_rate', ['movie', 20])).items.map((i) => i.id)).toEqual([2, 1, 3]);
  });

  it('refuses a missing kind or a limit outside 1 to 20', async () => {
    for (const args of [[null, 5], ['film', 5], ['movie', 0], ['movie', 21], ['movie', null]])
      expect([args, await d.rpc(A, 'next_to_rate', args)]).toEqual([args, { ok: false, error: 'bad_input' }]);
  });
});

describe('both_liked (AC-13, AC-15)', () => {
  async function fixture() {
    // X: A Loved, B Liked. Y: A Liked, B "It was OK". Z: A Loved, B not rated. S (a series): both Loved.
    await d.rpc(A, 'tap_marks', [A, [1, 2, 3].map((id) => ({ media: 'movie', id, seen: true, title: titleItem(id, { name: ['', 'Title X', 'Title Y', 'Title Z'][id] }) }))]);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'tv', id: 1, seen: true, title: titleItem(1, { name: 'Series S', language: 'fr' }) }]]);
    await rate(A, 'movie', 1, 4);
    await rate(B, 'movie', 1, 3);
    await rate(A, 'movie', 2, 3);
    await rate(B, 'movie', 2, 2);
    await rate(A, 'movie', 3, 4);
    await tap(B, [['movie', 3, true]]);
    await rate(A, 'tv', 1, 4);
    await rate(B, 'tv', 1, 4);
  }

  it('lists exactly X and S for each of them, with "mine" and "theirs", highest sum first', async () => {
    await fixture();
    const a = await d.rpc<{ ok: boolean; me: string; items: Record<string, unknown>[]; more: boolean }>(A, 'both_liked', [null, 0, 60, null]);
    // the answer names the partner it was computed with (R1.2-1), as my_status does
    const partner = (await d.rpc<{ partner: unknown }>(A, 'my_status')).partner;
    expect(partner).toEqual({ name: expect.any(String), key: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(a).toEqual({ ok: true, me: A, more: false, partner, items: [
      { media: 'tv', id: 1, name: 'Series S', year: 1991, poster: '/p1.jpg', language: 'fr', stale: false, mine: 4, theirs: 4 },
      { media: 'movie', id: 1, name: 'Title X', year: 1991, poster: '/p1.jpg', language: 'en', stale: false, mine: 4, theirs: 3 },
    ] });
    const b = await d.rpc<{ items: Record<string, unknown>[] }>(B, 'both_liked', [null, 0, 60, null]);
    expect(b.items.map((i) => [i.media, i.id, i.mine, i.theirs])).toEqual([['tv', 1, 4, 4], ['movie', 1, 3, 4]]);
    // the Films / Series filter, and the language filter
    expect((await d.rpc<{ items: { id: number; media: string }[] }>(A, 'both_liked', ['movie', 0, 60, null])).items.map((i) => [i.media, i.id])).toEqual([['movie', 1]]);
    expect((await d.rpc<{ items: { id: number; media: string }[] }>(A, 'both_liked', ['tv', 0, 60, null])).items.map((i) => [i.media, i.id])).toEqual([['tv', 1]]);
    expect((await d.rpc<{ items: { id: number; media: string }[] }>(A, 'both_liked', [null, 0, 60, 'fr'])).items.map((i) => [i.media, i.id])).toEqual([['tv', 1]]);
  });

  it('returns at most 60 per call, with more, ties by name then (media, id); p_limit clamped to 1..60', async () => {
    const ids = Array.from({ length: 65 }, (_, i) => i + 1);
    for (const who of [A, B]) {
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 4 from generate_series(1, 65) g`, [who]);
    }
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) select 'movie', g, 'Name ' || lpad(g::text, 3, '0'), 'N', now() from generate_series(1, 65) g`);
    const first = await d.rpc<{ items: { id: number }[]; more: boolean }>(A, 'both_liked', [null, 0, 60, null]);
    expect(first.items.map((i) => i.id)).toEqual(ids.slice(0, 60));
    expect(first.more).toBe(true);
    const second = await d.rpc<{ items: { id: number }[]; more: boolean }>(A, 'both_liked', [null, 60, 60, null]);
    expect(second.items.map((i) => i.id)).toEqual(ids.slice(60));
    expect(second.more).toBe(false);
    expect((await d.rpc<{ items: unknown[] }>(A, 'both_liked', [null, 0, 500, null])).items).toHaveLength(60);
    expect((await d.rpc<{ items: unknown[]; more: boolean }>(A, 'both_liked', [null, 0, 0, null]))).toMatchObject({ items: [{ id: 1 }], more: true });
    expect((await d.rpc<{ items: unknown[] }>(A, 'both_liked', [null, 0, null, null])).items).toHaveLength(60);
    expect(await d.rpc(A, 'both_liked', [null, -1, 60, null])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'both_liked', ['film', 0, 60, null])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'both_liked', [null, 0, 60, 'eng'])).toEqual({ ok: false, error: 'bad_input' });
  });

  it('is empty with no partner and with nothing in common, and holds no count or date of the other\'s activity', async () => {
    await tap(B, [['movie', 1, true]]);
    await rate(B, 'movie', 1, 4);
    const none = await d.rpc(A, 'both_liked', [null, 0, 60, null]);
    // the partner is a name and an opaque 64-hex key only (CR-9): no date or time of B's, and not B's id
    expect(none).toEqual({ ok: true, me: A, items: [], more: false, partner: { name: expect.any(String), key: expect.stringMatching(/^[0-9a-f]{64}$/) } });
    const joined = await d.su<{ t: string; e: string }>(`select joined_at::text as t, (extract(epoch from joined_at) * 1000000)::bigint::text as e from ${S}.members where user_id = $1`, [B]);
    for (const answer of [none, await d.rpc(A, 'my_status')]) {
      const text = JSON.stringify((answer as { partner: unknown }).partner);
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/);
      expect(text).not.toContain(B);
      expect(text).not.toContain(joined[0].e);
      expect(text).not.toContain(joined[0].t.slice(0, 10));
    }
    await d.rpc(A, 'remove_partner', [A]);
    expect(await d.rpc(A, 'both_liked', [null, 0, 60, null])).toEqual({ ok: true, me: A, items: [], more: false, partner: null });
  });
});

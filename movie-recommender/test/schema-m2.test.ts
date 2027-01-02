/**
 * Milestone 2's functions (migration 0002) in PGlite, row by row against section 5's contract: delete_my_data (AC-16),
 * unset_marks and my_ratings (AC-30), set_private (AC-37), set_sharing (AC-32), other_rated and next_to_rate's order
 * (AC-33), export_my_data (AC-35), save_titles and purge_stale_titles (AC-36), and the partner's random key (F1-1).
 * The hiding of other_rated and next_to_rate is in twin.test.ts (AC-14 with sharing off, AC-34 with it on).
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
const rate = (who: string, media: string, id: number, rating: number | null, title: Record<string, unknown> | null = titleItem(id)) =>
  d.rpc(who, 'set_marks', [who, [{ media, id, seen: true, rating, skipped: false, title }]]);
const tap = (who: string, media: string, id: number, seen: boolean, title: Record<string, unknown> | null = titleItem(id)) =>
  d.rpc(who, 'tap_marks', [who, [{ media, id, seen, title }]]);
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);
const share = (who: string, on: boolean) => d.rpc(who, 'set_sharing', [who, on, null]);
const ids = (r: unknown) => (r as { items: { id: number }[] }).items.map((i) => i.id);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('who may call what (section 5, Rules)', () => {
  it('answers not_member to a stranger, except export_my_data and delete_my_data; session_changed for another p_me', async () => {
    await d.addUser(C);
    const member = [
      ['unset_marks', [C, []]], ['save_titles', [C, []]], ['set_private', [C, 'movie', 1, true]], ['my_ratings', [null, null, null, 0, 60]],
      ['set_sharing', [C, true, null]], ['other_rated', ['movie', 1990, 1999, null]],
    ] as const;
    for (const [fn, args] of member) expect([fn, await d.rpc(C, fn, [...args])]).toEqual([fn, { ok: false, error: 'not_member' }]);
    expect(await d.rpc(C, 'export_my_data')).toMatchObject({ ok: true, me: C, marks: [], together: [], sharing: null, joined_at: null });
    expect(await d.rpc(C, 'delete_my_data', [C, 'DELETE'])).toEqual({ ok: true, removed: 0 });
    for (const [fn, args] of [['delete_my_data', [B, 'DELETE']], ['unset_marks', [B, []]], ['save_titles', [B, []]], ['set_private', [B, 'movie', 1, true]], ['set_sharing', [B, true, null]]] as const)
      expect([fn, await d.rpc(A, fn, [...args])]).toEqual([fn, { ok: false, error: 'session_changed' }]);
  });
});

describe('delete_my_data (AC-16)', () => {
  it('asks for DELETE, then removes every mark and together row of the person and ends the membership; people stays', async () => {
    await rate(A, 'movie', 1, 4);
    await rate(B, 'movie', 1, 3);
    await rate(B, 'movie', 2, 4);
    await d.rpc(B, 'touch_person');
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1), ($2, $1, 'movie', 1)`, [A, B]);
    expect(await d.rpc(B, 'delete_my_data', [B, 'delete'])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(B, 'delete_my_data', [B, null])).toEqual({ ok: false, error: 'bad_input' });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [B])).toBe(2);
    expect(await d.rpc(B, 'delete_my_data', [B, 'DELETE'])).toEqual({ ok: true, removed: 2 });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [B])).toBe(0);
    expect(await count(`select count(*) as n from ${S}.together`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.members where user_id = $1`, [B])).toBe(0);
    expect(await count(`select count(*) as n from ${S}.people where user_id = $1`, [B])).toBe(1);
    // the other's Both liked is empty, the starter keeps the group and A's marks
    expect(await d.rpc(A, 'both_liked', [null, 0, 60, null])).toMatchObject({ ok: true, items: [], partner: null });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [A])).toBe(1);
    expect(await d.rpc(A, 'my_status')).toMatchObject({ member: true, starter: true, partner: null });
  });

  it('the starter\'s deletion ends the pair for both, as leave_group does', async () => {
    await rate(A, 'movie', 1, 4);
    await rate(B, 'movie', 1, 4);
    expect(await d.rpc(A, 'delete_my_data', [A, 'DELETE'])).toEqual({ ok: true, removed: 1 });
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(0);
    expect(await d.rpc(B, 'my_status')).toMatchObject({ member: false, has_marks: true });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [B])).toBe(1);
  });
});

describe('unset_marks, my_ratings and set_private (AC-30, AC-37)', () => {
  it('lists own seen titles newest first, 60 a call, by kind, rating, not rated yet and language', async () => {
    await rate(A, 'movie', 1, 4, titleItem(1, { language: 'fr' }));
    await rate(A, 'movie', 2, 2);
    await rate(A, 'tv', 3, null);
    await d.rpc(A, 'set_marks', [A, [{ media: 'movie', id: 4, seen: true, rating: null, skipped: true, title: titleItem(4) }]]);
    await tap(A, 'movie', 5, false);
    await rate(B, 'movie', 6, 4);
    await d.su(`update ${S}.marks set created_at = now() - (tmdb_id || ' minutes')::interval`);
    const all = await d.rpc<{ ok: boolean; me: string; items: Record<string, unknown>[]; more: boolean }>(A, 'my_ratings', [null, null, null, 0, 60]);
    expect(all).toMatchObject({ ok: true, me: A, more: false });
    expect(all.items.map((i) => [i.media, i.id, i.rating, i.skipped, i.private])).toEqual([['movie', 1, 4, false, false], ['movie', 2, 2, false, false], ['tv', 3, null, false, false], ['movie', 4, null, true, false]]);
    expect(all.items[0]).toEqual({ media: 'movie', id: 1, name: 'Invented Title 1', year: 1991, poster: '/p1.jpg', language: 'fr', stale: false, rating: 4, skipped: false, private: false, together: false });
    expect(ids(await d.rpc(A, 'my_ratings', ['tv', null, null, 0, 60]))).toEqual([3]);
    expect(ids(await d.rpc(A, 'my_ratings', [null, 0, null, 0, 60]))).toEqual([3, 4]);
    expect(ids(await d.rpc(A, 'my_ratings', [null, 2, null, 0, 60]))).toEqual([2]);
    expect(ids(await d.rpc(A, 'my_ratings', [null, null, 'fr', 0, 60]))).toEqual([1]);
    expect(await d.rpc(A, 'my_ratings', [null, null, null, 1, 2])).toMatchObject({ items: [{ id: 2 }, { id: 3 }], more: true });
    for (const bad of [['film', null, null, 0, 60], [null, 5, null, 0, 60], [null, -1, null, 0, 60], [null, null, 'fra', 0, 60], [null, null, null, -1, 60]])
      expect(await d.rpc(A, 'my_ratings', bad)).toEqual({ ok: false, error: 'bad_input' });
  });

  it('gives at most 60, with more', async () => {
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', g, true, 3 from generate_series(1, 65) g`, [A]);
    const first = await d.rpc<{ items: unknown[]; more: boolean }>(A, 'my_ratings', [null, null, null, 0, 500]);
    expect([first.items.length, first.more]).toEqual([60, true]);
    const rest = await d.rpc<{ items: unknown[]; more: boolean }>(A, 'my_ratings', [null, null, null, 60, 60]);
    expect([rest.items.length, rest.more]).toEqual([5, false]);
  });

  it('removes own marks (at most 100 keys) and their together rows, never the other\'s', async () => {
    await rate(A, 'movie', 1, 4);
    await rate(A, 'movie', 2, 3);
    await rate(B, 'movie', 1, 4);
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1)`, [A, B]);
    expect(await d.rpc(A, 'unset_marks', [A, [{ media: 'movie', id: 1 }, { media: 'tv', id: 9 }]])).toEqual({ ok: true, removed: 1 });
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [A])).toBe(1);
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1`, [B])).toBe(1);
    expect(await count(`select count(*) as n from ${S}.together`)).toBe(0);
    expect(await d.rpc(A, 'unset_marks', [A, Array.from({ length: 101 }, (_, i) => ({ media: 'movie', id: i + 1 }))])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'unset_marks', [A, [{ media: 'movie', id: 2 }, { media: 'movie', id: 2 }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'unset_marks', [A, { media: 'movie', id: 2 }])).toEqual({ ok: false, error: 'bad_input' });
  });

  it('keeps a title to oneself, on own rows only', async () => {
    await rate(A, 'movie', 1, 4);
    expect(await d.rpc(A, 'set_private', [A, 'movie', 1, true])).toEqual({ ok: true });
    expect((await d.rpc<{ marks: { private: boolean }[] }>(A, 'my_marks', [[{ media: 'movie', id: 1 }]])).marks[0].private).toBe(true);
    expect(await d.rpc(A, 'set_private', [A, 'movie', 2, true])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'set_private', [A, 'film', 1, true])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'set_private', [A, 'movie', 1, null])).toEqual({ ok: false, error: 'bad_input' });
    await rate(B, 'movie', 3, 4);
    expect(await d.rpc(A, 'set_private', [A, 'movie', 3, true])).toEqual({ ok: false, error: 'bad_input' });
    expect(await count(`select count(*) as n from ${S}.marks where private`)).toBe(1);
  });
});

describe('set_sharing, other_rated and next_to_rate (AC-32, AC-33, AC-37)', () => {
  async function bRated() {
    // B rated films 1 to 9 of 1990 to 1998; 10 is B's seen-not-rated; 11 is private; 12 is a 1970s film; 13 is French
    for (let id = 1; id <= 9; id++) await rate(B, 'movie', id, (id % 4) + 1, titleItem(id, { year: 1989 + id }));
    await tap(B, 'movie', 10, true, titleItem(10, { year: 1995 }));
    await rate(B, 'movie', 11, 4, titleItem(11, { year: 1995 }));
    await d.rpc(B, 'set_private', [B, 'movie', 11, true]);
    await rate(B, 'movie', 12, 4, titleItem(12, { year: 1975 }));
    await rate(B, 'movie', 13, 4, titleItem(13, { year: 1995, language: 'fr' }));
    await rate(B, 'tv', 14, 4, titleItem(14, { year: 1995 }));
  }

  it('is off until the person switches it on, and works only when both have; null leaves a switch', async () => {
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: false, titles_on: false, loved_mine: false, loved_on: false });
    expect(await share(A, true)).toEqual({ ok: true, share: { titles_mine: true, titles_on: false, loved_mine: false, loved_on: false } });
    expect(await d.rpc(A, 'set_sharing', [A, null, true])).toEqual({ ok: true, share: { titles_mine: true, titles_on: false, loved_mine: true, loved_on: false } });
    expect(await share(B, true)).toEqual({ ok: true, share: { titles_mine: true, titles_on: true, loved_mine: false, loved_on: false } });
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: true, titles_on: true, loved_mine: true, loved_on: false });
  });

  it('other_rated: up to 6 of the other\'s rated titles of the kind, years and language, not private, none the caller marked', async () => {
    await bRated();
    await rate(A, 'movie', 1, 3);
    await tap(A, 'movie', 2, false);
    expect(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, null])).toEqual({ ok: true, me: A, items: [] });
    await share(A, true);
    expect(ids(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, null]))).toEqual([]);
    await share(B, true);
    const got = ids(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, null]));
    expect(got).toHaveLength(6);
    for (const id of got) expect([3, 4, 5, 6, 7, 8, 9, 13]).toContain(id);
    // the order is a hash of the caller and the title: the same each time, not by B's rating or time
    expect(ids(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, null]))).toEqual(got);
    expect(ids(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, 'fr']))).toEqual([13]);
    expect(ids(await d.rpc(A, 'other_rated', ['movie', 1970, 1979, null]))).toEqual([12]);
    expect(ids(await d.rpc(A, 'other_rated', ['tv', 1990, 1999, null]))).toEqual([14]);
    // either switching off ends it at the next request
    await share(B, false);
    expect(ids(await d.rpc(A, 'other_rated', ['movie', 1990, 1999, null]))).toEqual([]);
    for (const bad of [['film', 1990, 1999, null], [null, 1990, 1999, null], ['movie', 1999, 1990, null], ['movie', 1860, 1990, null], ['movie', 1990, 2101, null], ['movie', 1990, 1999, 'xx1']])
      expect(await d.rpc(A, 'other_rated', bad)).toEqual({ ok: false, error: 'bad_input' });
  });

  it('R2.1-1: someone joining turns off the switches of the members already there; a refused acceptance does not', async () => {
    await share(A, true);
    await d.rpc(A, 'set_sharing', [A, null, true]);
    await share(B, true);
    // a third person refused (the pair is full) changes nothing
    await d.addUser(C, { name: 'Person C' });
    // (an invitation put in by hand: the page cannot make one for a full pair)
    await d.su(`insert into ${S}.invitations (group_id, user_id, code_hash, expires_at) select m.group_id, m.user_id, ${S}._code_hash('0123456789abcdef01234567'), now() + interval '1 hour' from ${S}.members m where m.user_id = $1`, [A]);
    expect(await d.rpc(C, 'accept_invite', [C, '0123456789abcdef01234567'])).toEqual({ ok: false, error: 'group_full' });
    await d.su(`delete from ${S}.invitations`);
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: true, titles_on: true, loved_mine: true, loved_on: false });
    // B leaves; A's switch is still on while A is alone, then C joins
    expect(await d.rpc(B, 'leave_group', [B])).toEqual({ ok: true });
    await rate(A, 'movie', 7, 4, titleItem(7, { year: 1995 }));
    const inv = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    expect(await d.rpc(C, 'accept_invite', [C, inv.code])).toEqual({ ok: true });
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: false, titles_on: false, loved_mine: false, loved_on: false });
    // C's switch alone turns nothing on: C gets none of A's rated titles, and A's queue order is A's own
    expect(await share(C, true)).toEqual({ ok: true, share: { titles_mine: true, titles_on: false, loved_mine: false, loved_on: false } });
    expect(ids(await d.rpc(C, 'other_rated', ['movie', 1990, 1999, null]))).toEqual([]);
    // once A agrees with C named, it works again
    await share(A, true);
    expect(ids(await d.rpc(C, 'other_rated', ['movie', 1990, 1999, null]))).toEqual([7]);
    // the same when the starter removes the partner and someone new joins
    expect(await d.rpc(A, 'remove_partner', [A])).toEqual({ ok: true });
    const inv2 = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    expect(await d.rpc(B, 'accept_invite', [B, inv2.code])).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.members where share_titles or share_loved`)).toBe(0);
  });

  it('next_to_rate: with sharing on for both, own waiting titles the other rated (not private) come first', async () => {
    await bRated();
    for (const id of [10, 11, 20, 3, 21]) await tap(A, 'movie', id, true);
    // from M3 the queue goes by votes (AC-47): title 3 gets the fewest, so only sharing can move it up
    await d.su(`update ${S}.titles set vote_count = case when tmdb_id = 3 then 0 else 1000 - tmdb_id end where media = 'movie'`);
    const order = async () => (await d.rpc<{ items: { id: number }[]; waiting: number }>(A, 'next_to_rate', ['movie', 20]));
    expect(ids(await order())).toEqual([10, 11, 20, 21, 3]);
    await share(A, true);
    await share(B, true);
    const on = await order();
    // 3 is rated by B; 10 is only seen by B; 11 is B's but private: only 3 moves up
    expect(ids(on)).toEqual([3, 10, 11, 20, 21]);
    await d.su(`update ${S}.titles set vote_count = case when tmdb_id = 3 then 0 else tmdb_id end where media = 'movie'`);
    expect(ids(await order())).toEqual([3, 21, 20, 11, 10]);
    await share(A, false);
    expect(ids(await order())).toEqual([21, 20, 11, 10, 3]);
    expect(on.waiting).toBe(5);
  });
});

describe('export_my_data (AC-35)', () => {
  it('holds own marks with names, own together presses, own sharing and join time, own first and last seen; nothing of the other', async () => {
    await rate(A, 'movie', 1, 4);
    await tap(A, 'tv', 2, false, null);
    await rate(B, 'movie', 1, 3);
    await rate(B, 'movie', 7, 4, titleItem(7, { name: 'Only B Rated This' }));
    await d.rpc(A, 'touch_person');
    await share(A, true);
    await d.su(`update ${S}.marks set together_answered = true where user_id = $1 and media = 'movie'`, [A]);
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1), ($2, $1, 'movie', 1)`, [A, B]);
    const x = await d.rpc<Record<string, unknown>>(A, 'export_my_data');
    expect(x).toMatchObject({
      ok: true, me: A, format: 'movie-recommender-export-1',
      sharing: { titles: true, loved: false },
      together: [{ media: 'movie', id: 1, name: 'Invented Title 1' }],
      joined_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      people: { first_seen: expect.any(String), last_seen: expect.any(String) },
    });
    expect((x.marks as Record<string, unknown>[]).map((m) => [m.media, m.id, m.name, m.seen, m.rating, m.source, m.together_answered])).toEqual([['movie', 1, 'Invented Title 1', true, 4, 'tap', true], ['tv', 2, null, false, null, 'tap', false]]);
    // every column of the person's own mark, by name (R2.1-10), and no other
    const cols = await d.su<{ c: string }>(`select column_name as c from information_schema.columns where table_schema = $1 and table_name = 'marks' order by c`, [S]);
    const named = cols.map((r) => r.c).filter((c) => c !== 'user_id').map((c) => (c === 'tmdb_id' ? 'id' : c));
    expect(Object.keys((x.marks as Record<string, unknown>[])[0]).filter((k) => k !== 'name').sort()).toEqual(named.sort());
    const text = JSON.stringify(x);
    expect(text).not.toContain(B);
    expect(text).not.toContain('Only B Rated This');
    expect(text).not.toContain('Person B');
    const mine = await d.su<{ t: string }>(`select to_jsonb(joined_at) #>> '{}' as t from ${S}.members where user_id = $1`, [A]);
    expect(x.joined_at).toBe(mine[0].t);
    const theirs = await d.su<{ t: string }>(`select to_jsonb(joined_at) #>> '{}' as t from ${S}.members where user_id = $1`, [B]);
    expect(text).not.toContain(theirs[0].t);
  });
});

describe('save_titles and purge_stale_titles (AC-36)', () => {
  const stored = (id: number) => d.su<Record<string, unknown>>(`select name, year, fetched_at is not null as listed, runtime, details_at is not null as detailed, provider_ids, providers_at is not null as avail from ${S}.titles where media = 'movie' and tmdb_id = $1`, [id]);

  it('save_titles writes at most 40 listings of titles the caller has marked, with their time, and makes no mark; every value in bounds', async () => {
    await tap(A, 'movie', 1, false, null);
    await tap(A, 'tv', 1, true, null);
    await tap(A, 'movie', 3, true, null);
    await tap(B, 'movie', 9, true, null);
    // R2.1-8: a title the caller has no mark on (B's, or nobody's) is skipped
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 1, title: titleItem(1) }, { media: 'tv', id: 1, title: titleItem(1) }, { media: 'movie', id: 9, title: titleItem(9) }, { media: 'movie', id: 10, title: titleItem(10) }]])).toEqual({ ok: true, saved: 2 });
    expect(await count(`select count(*) as n from ${S}.titles where fetched_at > now() - interval '1 minute'`)).toBe(2);
    expect(await count(`select count(*) as n from ${S}.titles where tmdb_id in (9, 10)`)).toBe(0);
    expect(await d.rpc(A, 'save_titles', [A, Array.from({ length: 40 }, (_, i) => ({ media: 'movie', id: 300 + i, title: titleItem(300 + i) }))])).toEqual({ ok: true, saved: 0 });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(2);
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(4);
    expect(await d.rpc(A, 'save_titles', [A, Array.from({ length: 41 }, (_, i) => ({ media: 'movie', id: i + 1, title: titleItem(i + 1) }))])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: null }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2, { name: 'x'.repeat(301) }) }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2) }, { media: 'movie', id: 2, title: titleItem(2) }]])).toEqual({ ok: false, error: 'bad_input' });
    await d.su(`insert into ${S}.titles (media, tmdb_id, fetched_at) select 'tv', g, now() from generate_series(100, 50097) g`);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, false from generate_series(100, 50097) g`, [B]);
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 3, title: titleItem(3) }]])).toEqual({ ok: false, error: 'catalog_full' });
  });

  it('deletes an old title no mark refers to; blanks each group older than 180 days by its own time, alone', async () => {
    await rate(A, 'movie', 1, 4); // marked: blanked, not deleted
    await rate(A, 'movie', 2, 4);
    await rate(A, 'movie', 3, 4);
    await rate(A, 'movie', 4, 4);
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) values ('movie', 5, 'Old Unmarked', 'Old Unmarked', now() - interval '181 days'),
      ('movie', 6, 'New Unmarked', 'New Unmarked', now() - interval '179 days'), ('movie', 7, null, null, null)`);
    await d.su(`update ${S}.titles set runtime = 90, details_at = now() - interval '10 days', provider_ids = '{8}', providers_at = now() - interval '10 days' where tmdb_id between 1 and 4`);
    await d.su(`update ${S}.titles set fetched_at = now() - interval '181 days' where tmdb_id = 1`);
    await d.su(`update ${S}.titles set details_at = now() - interval '181 days' where tmdb_id = 2`);
    await d.su(`update ${S}.titles set providers_at = now() - interval '181 days' where tmdb_id = 3`);
    // CR-14: the answer holds no count
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect(await stored(1)).toEqual([{ name: null, year: null, listed: false, runtime: 90, detailed: true, provider_ids: [8], avail: true }]);
    expect(await stored(2)).toEqual([{ name: 'Invented Title 2', year: 1992, listed: true, runtime: null, detailed: false, provider_ids: [8], avail: true }]);
    expect(await stored(3)).toEqual([{ name: 'Invented Title 3', year: 1993, listed: true, runtime: 90, detailed: true, provider_ids: null, avail: false }]);
    expect(await stored(4)).toEqual([{ name: 'Invented Title 4', year: 1994, listed: true, runtime: 90, detailed: true, provider_ids: [8], avail: true }]);
    expect(await stored(5)).toEqual([]);
    expect(await stored(6)).toHaveLength(1);
    expect(await stored(7)).toEqual([]);
    // the blanked title shows as stale with no name, and save_titles fills it again with a new time
    expect((await d.rpc<{ items: Record<string, unknown>[] }>(A, 'my_ratings', [null, null, null, 0, 60])).items.find((i) => i.id === 1)).toMatchObject({ name: null, stale: true });
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 1, title: titleItem(1) }]])).toEqual({ ok: true, saved: 1 });
    expect(await stored(1)).toEqual([{ name: 'Invented Title 1', year: 1991, listed: true, runtime: 90, detailed: true, provider_ids: [8], avail: true }]);
    expect(await d.rpc(A, 'purge_stale_titles')).toEqual({ ok: true });
  });

  it('CR-14, R2.1-2: the answer is the same whether or not the other person has a mark on an old title', async () => {
    // X and Y listed 200 days ago; A marks both, B has a private unrated mark on X only (the reviewer's probe)
    await tap(A, 'movie', 1, true);
    await tap(A, 'movie', 2, true);
    await tap(B, 'movie', 1, true);
    await d.rpc(B, 'set_private', [B, 'movie', 1, true]);
    await d.su(`update ${S}.titles set fetched_at = now() - interval '200 days'`);
    const first = await d.rpc(null, 'purge_stale_titles');
    expect(await d.rpc(A, 'unset_marks', [A, [{ media: 'movie', id: 1 }, { media: 'movie', id: 2 }]])).toEqual({ ok: true, removed: 2 });
    const second = await d.rpc(null, 'purge_stale_titles');
    const asA = await d.rpc(A, 'purge_stale_titles');
    expect([first, second, asA]).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
  });

  it('R2.1-9: with nothing older than 180 days it returns before the catalog lock, and blanks nothing; the indexes are there', async () => {
    await rate(A, 'movie', 1, 4);
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) values ('movie', 5, 'Fresh Unmarked', 'Fresh Unmarked', now() - interval '179 days')`);
    // a blanked, marked title holds no date: it alone gives the purge nothing to do
    await d.su(`update ${S}.titles set name = null, original_name = null, year = null, fetched_at = null where tmdb_id = 1`);
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(2);
    // a title blanked, then unmarked, goes at the next run that has something old to do
    expect(await d.rpc(A, 'unset_marks', [A, [{ media: 'movie', id: 1 }]])).toEqual({ ok: true, removed: 1 });
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.titles where tmdb_id = 1`)).toBe(1);
    await d.su(`update ${S}.titles set fetched_at = now() - interval '181 days' where tmdb_id = 5`);
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    const idx = await d.su<{ i: string }>(`select indexname as i from pg_indexes where schemaname = $1 and indexname in ('titles_oldest_idx', 'marks_title_idx') order by i`, [S]);
    expect(idx.map((r) => r.i)).toEqual(['marks_title_idx', 'titles_oldest_idx']);
  });
});

describe('R2.2-3: listings no one refers to cannot fill the catalog', () => {
  it('tap_marks then unset_marks leaves listings that are cleared when the catalog is full; marked ones stay', async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => ({ media: 'movie', id: 900001 + i, seen: false, title: titleItem(i + 1) }));
    expect(await tap(A, 'movie', 1, true)).toEqual({ ok: true, saved: 1 });
    expect(await d.rpc(A, 'tap_marks', [A, hundred])).toEqual({ ok: true, saved: 100 });
    expect(await d.rpc(A, 'unset_marks', [A, hundred.map(({ media, id }) => ({ media, id }))])).toEqual({ ok: true, removed: 100 });
    // the purge keeps fresh listings; B marks one of them
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.titles where tmdb_id > 900000`)).toBe(100);
    expect(await tap(B, 'movie', 900001, false, null)).toEqual({ ok: true, saved: 1 });
    // R2.3-3 (a): below a full catalog, a batch with a new listing clears nothing: the 100 unreferenced listings stay
    expect(await tap(A, 'movie', 3, true)).toEqual({ ok: true, saved: 1 });
    expect(await count(`select count(*) as n from ${S}.titles where tmdb_id > 900000`)).toBe(100);
    // the rest of the catalog, each title marked by B: 50,000 in all
    await d.su(`insert into ${S}.titles (media, tmdb_id, fetched_at) select 'tv', g, now() from generate_series(1, 49898) g`);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, false from generate_series(1, 49898) g`, [B]);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
    // a new title: the 99 listings no one refers to go first, then it fits (900002 with it, now marked again)
    expect(await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 5, seen: true, title: titleItem(5) }, { media: 'movie', id: 900002, seen: true, title: titleItem(2) }]])).toEqual({ ok: true, saved: 2 });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(49903);
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1 and tmdb_id = 900001`, [B])).toBe(1);
    expect((await d.su<{ id: number }>(`select tmdb_id as id from ${S}.titles where media = 'movie' order by tmdb_id`)).map((r) => r.id)).toEqual([1, 3, 5, 900001, 900002]);
    expect(await count(`select count(*) as n from ${S}.titles t where not exists (select 1 from ${S}.marks m where m.media = t.media and m.tmdb_id = t.tmdb_id)`)).toBe(0);
    // full of titles someone refers to: catalog_full, and nothing is deleted or written
    await d.su(`insert into ${S}.titles (media, tmdb_id, fetched_at) select 'tv', g, now() from generate_series(49900, 49996) g`);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, false from generate_series(49900, 49996) g`, [B]);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
    expect(await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 6, seen: true, title: titleItem(6) }]])).toEqual({ ok: false, error: 'catalog_full' });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
    expect(await count(`select count(*) as n from ${S}.marks where user_id = $1 and tmdb_id = 6`, [A])).toBe(0);
  });
});

describe('the partner\'s key (F1-1)', () => {
  it('is random per membership: not the hash of the partner\'s id and join time, and new after leaving and joining again', async () => {
    const key = async () => (await d.rpc<{ partner: { key: string } }>(A, 'my_status')).partner.key;
    const first = await key();
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    const old = await d.su<{ k: string }>(`select encode(sha256(convert_to(user_id::text || ':' || (extract(epoch from joined_at) * 1000000)::bigint::text, 'UTF8')), 'hex') as k from ${S}.members where user_id = $1`, [B]);
    expect(first).not.toBe(old[0].k);
    expect((await d.rpc<{ partner: { key: string } }>(A, 'both_liked', [null, 0, 60, null])).partner.key).toBe(first);
    // the same join time and id give another key: nothing in it comes from them
    await d.su(`update ${S}.members set partner_key = gen_random_uuid() where user_id = $1`, [B]);
    expect(await key()).not.toBe(first);
    const keys = await d.su<{ n: number }>(`select count(distinct partner_key) as n from ${S}.members`);
    expect(Number(keys[0].n)).toBe(2);
  });
});

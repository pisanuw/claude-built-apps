/**
 * Milestone 3's functions (migration 0003) in PGlite, row by row against section 5's contract: import_marks (AC-44,
 * AC-45), set_together and my_ratings' together (AC-49), answer_together and next_to_rate's questions (AC-50), the
 * queue's order by episodes (AC-47), and the replaced set_private. The hiding twins are in twin-m3.test.ts (AC-49,
 * AC-50) and twin.test.ts (AC-14: every milestone 3 function with sharing off); the races (R1.1-6, AC-44's cap) in
 * schema-race.test.ts.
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
type Item = { media: string; id: number; source?: string; episodes?: number | null; title?: Record<string, unknown> | null };
const imp = (who: string, items: Item[]) =>
  d.rpc(who, 'import_marks', [who, items.map((x) => ({ source: 'netflix', episodes: null, title: titleItem(x.id), ...x }))]);
const rate = (who: string, media: string, id: number, rating: number | null, skipped = false) =>
  d.rpc(who, 'set_marks', [who, [{ media, id, seen: true, rating, skipped, title: titleItem(id) }]]);
const together = (who: string, media: string, id: number, on: boolean) => d.rpc(who, 'set_together', [who, media, id, on]);
const answer = (who: string, media: string, id: number, seen: boolean) => d.rpc(who, 'answer_together', [who, media, id, seen]);
const queue = (who: string, media = 'movie') => d.rpc<{ items: Record<string, unknown>[]; waiting: number }>(who, 'next_to_rate', [media, 20]);
const mark = async (who: string, media: string, id: number) =>
  (await d.su(`select seen, rating, skipped, intent, private, source, episodes, together_answered, updated_at from ${S}.marks where user_id = $1 and media = $2 and tmdb_id = $3`, [who, media, id]))[0];
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);
const ids = (r: unknown) => (r as { items: { id: number }[] }).items.map((i) => i.id);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('who may call what (section 5, Rules)', () => {
  it('answers not_member to a stranger and session_changed for another p_me, writing nothing', async () => {
    await d.addUser(C);
    expect(await d.rpc(C, 'import_marks', [C, []])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(C, 'set_together', [C, 'movie', 1, true])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(C, 'answer_together', [C, 'movie', 1, true])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'import_marks', [B, [{ media: 'movie', id: 1, source: 'netflix', episodes: null, title: null }]])).toEqual({ ok: false, error: 'session_changed' });
    expect(await d.rpc(A, 'set_together', [B, 'movie', 1, true])).toEqual({ ok: false, error: 'session_changed' });
    expect(await d.rpc(A, 'answer_together', [B, 'movie', 1, true])).toEqual({ ok: false, error: 'session_changed' });
    expect(await count(`select count(*) n from ${S}.marks`)).toBe(0);
  });
});

describe('import_marks (AC-44, AC-45)', () => {
  it('sets seen, the source and the episode count, and saves the titles\' listing fields', async () => {
    expect(await imp(A, [{ media: 'movie', id: 1 }, { media: 'tv', id: 2, episodes: 12 }, { media: 'tv', id: 3, source: 'prime', episodes: 1, title: null }])).toEqual({ ok: true, saved: 3 });
    expect(await mark(A, 'movie', 1)).toMatchObject({ seen: true, rating: null, skipped: false, source: 'netflix', episodes: null, together_answered: false });
    expect(await mark(A, 'tv', 2)).toMatchObject({ seen: true, source: 'netflix', episodes: 12 });
    expect(await mark(A, 'tv', 3)).toMatchObject({ seen: true, source: 'prime', episodes: 1 });
    expect(await d.su(`select media, tmdb_id, name from ${S}.titles order by 1, 2`)).toEqual([{ media: 'movie', tmdb_id: 1, name: 'Invented Title 1' }, { media: 'tv', tmdb_id: 2, name: 'Invented Title 2' }]);
  });

  it('never touches a rating, "Can\'t remember", intent or "Keep to myself", and keeps the larger episode count', async () => {
    await rate(A, 'movie', 1, 4);
    await rate(A, 'movie', 2, null, true);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 3, seen: false, title: null }]]);
    await imp(A, [{ media: 'tv', id: 4, episodes: 9 }]);
    await d.su(`update ${S}.marks set intent = 'want', private = true where user_id = $1 and tmdb_id in (1, 4)`, [A]);
    expect(await imp(A, [{ media: 'movie', id: 1 }, { media: 'movie', id: 2 }, { media: 'movie', id: 3 }, { media: 'tv', id: 4, episodes: 5 }])).toEqual({ ok: true, saved: 4 });
    expect(await mark(A, 'movie', 1)).toMatchObject({ seen: true, rating: 4, skipped: false, intent: 'want', private: true, source: 'netflix' });
    expect(await mark(A, 'movie', 2)).toMatchObject({ seen: true, rating: null, skipped: true });
    // a "not seen" mark becomes seen: the file says it was watched
    expect(await mark(A, 'movie', 3)).toMatchObject({ seen: true, rating: null, skipped: false });
    expect(await mark(A, 'tv', 4)).toMatchObject({ episodes: 9, intent: 'want', private: true });
    await imp(A, [{ media: 'tv', id: 4, episodes: 30 }]);
    expect(await mark(A, 'tv', 4)).toMatchObject({ episodes: 30 });
    // another form of the same input: an episode count of null leaves the count there
    await imp(A, [{ media: 'tv', id: 4, episodes: null }]);
    expect(await mark(A, 'tv', 4)).toMatchObject({ episodes: 30 });
  });

  it('changes nothing when the same file is imported twice (every column, updated_at included)', async () => {
    const batch: Item[] = [{ media: 'movie', id: 1 }, { media: 'tv', id: 2, episodes: 7 }, { media: 'movie', id: 5 }];
    await imp(A, batch);
    const before = await d.su(`select * from ${S}.marks where user_id = $1 order by media, tmdb_id`, [A]);
    expect(await imp(A, batch)).toEqual({ ok: true, saved: 3 });
    expect(await d.su(`select * from ${S}.marks where user_id = $1 order by media, tmdb_id`, [A])).toEqual(before);
  });

  it('refuses a batch outside the bounds as bad_input and writes nothing', async () => {
    const one = { media: 'movie', id: 1, source: 'netflix', episodes: null, title: null };
    const bad: unknown[] = [
      42, { media: 'movie' }, Array.from({ length: 101 }, (_, i) => ({ ...one, id: i + 1 })),
      [{ ...one, source: 'tap' }], [{ ...one, source: null }], [{ ...one, episodes: -1 }], [{ ...one, episodes: 100001 }], [{ ...one, episodes: 1.5 }],
      [{ ...one, episodes: '3' }], [{ ...one, title: titleItem(1, { name: '' }) }], [{ ...one, title: titleItem(1, { year: 1800 }) }],
      [one, { ...one, episodes: 2 }], [{ ...one, media: 'book' }], [{ ...one, id: 0 }],
    ];
    for (const b of bad) expect([b, await d.rpc(A, 'import_marks', [A, b])]).toEqual([b, { ok: false, error: 'bad_input' }]);
    // the bounds themselves pass
    expect(await d.rpc(A, 'import_marks', [A, Array.from({ length: 100 }, (_, i) => ({ ...one, id: i + 1, episodes: i === 0 ? 100000 : 0 }))])).toEqual({ ok: true, saved: 100 });
    expect(await count(`select count(*) n from ${S}.marks where user_id = $1`, [A])).toBe(100);
  });

  it('answers too_many past the 10,000-mark cap and writes nothing; a batch of titles already marked still passes', async () => {
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 9990) g`, [A]);
    expect(await imp(A, Array.from({ length: 11 }, (_, i) => ({ media: 'movie', id: i + 1 })))).toEqual({ ok: false, error: 'too_many' });
    expect(await count(`select count(*) n from ${S}.marks where user_id = $1`, [A])).toBe(9990);
    expect(await count(`select count(*) n from ${S}.titles`)).toBe(0);
    expect(await imp(A, Array.from({ length: 10 }, (_, i) => ({ media: 'movie', id: i + 1 })))).toEqual({ ok: true, saved: 10 });
    expect(await imp(A, [{ media: 'tv', id: 5, episodes: 3 }, { media: 'movie', id: 1 }])).toEqual({ ok: true, saved: 2 });
  });

  it('answers catalog_full when the listings would not fit, and writes no mark', async () => {
    // a full catalog whose every listing some mark refers to (set up as the owner, past the per-person cap), so nothing can be cleared
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) select 'tv', g, 'Invented', 'Invented', now() from generate_series(1, 50000) g`);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 50000) g`, [B]);
    expect(await imp(A, [{ media: 'movie', id: 2 }])).toEqual({ ok: false, error: 'catalog_full' });
    expect(await mark(A, 'movie', 2)).toBeUndefined();
    // a title already in the catalog still imports
    expect(await imp(A, [{ media: 'tv', id: 2, episodes: 4 }])).toEqual({ ok: true, saved: 1 });
  }, 60_000);
});

describe('set_together and my_ratings\' together (AC-49)', () => {
  it('presses and takes back on an own seen title; a title not seen or not marked is bad_input; nothing is written for the other', async () => {
    await rate(A, 'movie', 1, null);
    expect(await together(A, 'movie', 1, true)).toEqual({ ok: true });
    expect(await d.su(`select user_id, with_user, media, tmdb_id from ${S}.together`)).toEqual([{ user_id: A, with_user: B, media: 'movie', tmdb_id: 1 }]);
    // pressing again changes nothing
    expect(await together(A, 'movie', 1, true)).toEqual({ ok: true });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(1);
    expect(await count(`select count(*) n from ${S}.marks where user_id = $1`, [B])).toBe(0);
    expect(await together(A, 'movie', 1, false)).toEqual({ ok: true });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(0);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 2, seen: false, title: null }]]);
    for (const [m, id] of [['movie', 2], ['movie', 3], ['tv', 1]] as const) expect(await together(A, m, id, true)).toEqual({ ok: false, error: 'bad_input' });
    for (const args of [['book', 1, true], ['movie', 0, true], ['movie', 1, null], [null, 1, true]]) expect(await d.rpc(A, 'set_together', [A, ...args])).toEqual({ ok: false, error: 'bad_input' });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(0);
  });

  it('answers no_partner when alone, and the press goes when the pair ends', async () => {
    await rate(A, 'movie', 1, 3);
    await rate(B, 'movie', 1, null);
    await together(A, 'movie', 1, true);
    await together(B, 'movie', 1, true);
    expect(await d.rpc(A, 'remove_partner', [A])).toEqual({ ok: true });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(0);
    expect(await together(A, 'movie', 1, true)).toEqual({ ok: false, error: 'no_partner' });
    expect(await together(A, 'movie', 1, false)).toEqual({ ok: false, error: 'no_partner' });
  });

  it('ends "Keep to myself" on that title, and "Keep to myself" takes the press back', async () => {
    await rate(A, 'movie', 1, 2);
    await d.rpc(A, 'set_private', [A, 'movie', 1, true]);
    await together(A, 'movie', 1, true);
    expect(await mark(A, 'movie', 1)).toMatchObject({ private: false });
    expect(await d.rpc(A, 'set_private', [A, 'movie', 1, true])).toEqual({ ok: true });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(0);
    // the nearest case the old function got right: turning it off leaves a press alone
    await together(A, 'movie', 1, true);
    expect(await d.rpc(A, 'set_private', [A, 'movie', 1, false])).toEqual({ ok: true });
    expect(await count(`select count(*) n from ${S}.together`)).toBe(1);
  });

  it('is taken back by marking the title not seen, removing the mark, or "Delete my data"', async () => {
    for (const id of [1, 2, 3]) {
      await rate(A, 'movie', id, null);
      await together(A, 'movie', id, true);
    }
    await d.rpc(A, 'set_marks', [A, [{ media: 'movie', id: 1, seen: false, rating: null, skipped: false, title: null }]]);
    await d.rpc(A, 'unset_marks', [A, [{ media: 'movie', id: 2 }]]);
    expect((await d.su(`select tmdb_id from ${S}.together`)).map((r) => r.tmdb_id)).toEqual([3]);
    await d.rpc(A, 'delete_my_data', [A, 'DELETE']);
    expect(await count(`select count(*) n from ${S}.together`)).toBe(0);
  });

  it('my_ratings and the export show only which titles the person pressed', async () => {
    await rate(A, 'movie', 1, 4);
    await rate(A, 'movie', 2, null);
    await rate(B, 'movie', 2, 3);
    await together(A, 'movie', 1, true);
    await together(B, 'movie', 2, true);
    const mine = await d.rpc<{ items: { id: number; together: boolean }[] }>(A, 'my_ratings', [null, null, null, 0, 60]);
    expect(mine.items.map((i) => [i.id, i.together])).toEqual([[2, false], [1, true]]);
    const theirs = await d.rpc<{ items: { id: number; together: boolean }[] }>(B, 'my_ratings', [null, null, null, 0, 60]);
    expect(theirs.items.map((i) => [i.id, i.together])).toEqual([[2, true]]);
    const ex = await d.rpc<{ together: unknown[] }>(A, 'export_my_data');
    expect(ex.together).toEqual([{ media: 'movie', id: 1, name: 'Invented Title 1' }]);
  });
});

describe('answer_together and the questions in next_to_rate (AC-50)', () => {
  it('asks "Seen it?" first in the queue of that kind when the other pressed a title the person has no mark on', async () => {
    await rate(A, 'movie', 1, null);
    await rate(A, 'movie', 2, null);
    await rate(B, 'movie', 9, 4);
    await together(B, 'movie', 9, true);
    const q = await queue(A);
    expect(ids(q)).toEqual([9, 1, 2]);
    // the question carries only the card, the person's own episodes and press, and the kind of question
    expect(q.items[0]).toEqual({ media: 'movie', id: 9, name: 'Invented Title 9', year: 1999, poster: '/p9.jpg', language: 'en', stale: false, episodes: null, question: 'seen_it', together: false, few: false });
    expect(q.items[1]).toMatchObject({ question: null });
    // waiting stays the person's own count
    expect(q.waiting).toBe(2);
    expect(ids(await queue(A, 'tv'))).toEqual([]);
  });

  it('"Yes" saves seen and the answer, and the title stays to be rated without the question', async () => {
    await rate(B, 'tv', 9, 2);
    await together(B, 'tv', 9, true);
    expect(await answer(A, 'tv', 9, true)).toEqual({ ok: true });
    expect(await mark(A, 'tv', 9)).toMatchObject({ seen: true, rating: null, skipped: false, together_answered: true, source: 'tap' });
    expect((await queue(A, 'tv')).items).toEqual([expect.objectContaining({ id: 9, question: null })]);
    // B's rows are as they were
    expect(await mark(B, 'tv', 9)).toMatchObject({ seen: true, rating: 2, together_answered: false });
    // asked once: a take-back and a new press do not ask again
    await together(B, 'tv', 9, false);
    await together(B, 'tv', 9, true);
    expect((await queue(A, 'tv')).items[0]).toMatchObject({ id: 9, question: null });
    expect(await answer(A, 'tv', 9, true)).toEqual({ ok: false, error: 'bad_input' });
  });

  it('"No" saves not seen and the answer, takes back the person\'s own press, and the title leaves the queue', async () => {
    await rate(A, 'movie', 3, null);
    await together(A, 'movie', 3, true);
    await rate(B, 'movie', 3, null);
    await together(B, 'movie', 3, true);
    expect((await queue(A)).items[0]).toMatchObject({ id: 3, question: 'note', together: true });
    expect(await answer(A, 'movie', 3, false)).toEqual({ ok: true });
    expect(await mark(A, 'movie', 3)).toMatchObject({ seen: false, together_answered: true });
    expect((await d.su(`select user_id from ${S}.together`)).map((r) => r.user_id)).toEqual([B]);
    expect(ids(await queue(A))).toEqual([]);
    await together(B, 'movie', 3, false);
    await together(B, 'movie', 3, true);
    expect(ids(await queue(A))).toEqual([]);
  });

  it('a title the person marked seen shows the note above its rating; a rating or "Can\'t remember" ends the question', async () => {
    await rate(A, 'movie', 4, null);
    await rate(A, 'movie', 5, null);
    for (const id of [4, 5]) {
      await rate(B, 'movie', id, 3);
      await together(B, 'movie', id, true);
    }
    expect((await queue(A)).items.map((i) => [i.id, i.question])).toEqual([[4, 'note'], [5, 'note']]);
    await rate(A, 'movie', 4, 3);
    await rate(A, 'movie', 5, null, true);
    expect(ids(await queue(A))).toEqual([]);
    for (const id of [4, 5]) expect(await answer(A, 'movie', id, true)).toEqual({ ok: false, error: 'bad_input' });
  });

  it('a question on a title marked "not seen" asks "Seen it?"; no question is bad_input', async () => {
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 6, seen: false, title: titleItem(6) }]]);
    await rate(B, 'movie', 6, null);
    expect(await answer(A, 'movie', 6, true)).toEqual({ ok: false, error: 'bad_input' });
    await together(B, 'movie', 6, true);
    expect((await queue(A)).items[0]).toMatchObject({ id: 6, question: 'seen_it' });
    for (const args of [['movie', 7, true], ['tv', 6, true], ['book', 6, true], ['movie', 6, null]]) expect(await d.rpc(A, 'answer_together', [A, ...args])).toEqual({ ok: false, error: 'bad_input' });
    // the person's own press is not a question for themselves
    await rate(A, 'movie', 8, null);
    await together(A, 'movie', 8, true);
    expect(await answer(A, 'movie', 8, true)).toEqual({ ok: false, error: 'bad_input' });
    expect(await answer(A, 'movie', 6, true)).toEqual({ ok: true });
  });

  it('taking the press back, leaving the pair or "Delete my data" removes an open question', async () => {
    for (const id of [1, 2]) {
      await rate(B, 'movie', id, null);
      await together(B, 'movie', id, true);
    }
    expect(ids(await queue(A))).toEqual([1, 2]);
    await together(B, 'movie', 1, false);
    expect(ids(await queue(A))).toEqual([2]);
    expect(await answer(A, 'movie', 1, true)).toEqual({ ok: false, error: 'bad_input' });
    await d.rpc(B, 'leave_group', [B]);
    expect(ids(await queue(A))).toEqual([]);
    expect(await answer(A, 'movie', 2, true)).toEqual({ ok: false, error: 'bad_input' });
    // again with "Delete my data"
    const inv = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    await d.rpc(B, 'accept_invite', [B, inv.code]);
    await rate(B, 'movie', 3, null);
    await together(B, 'movie', 3, true);
    expect(ids(await queue(A))).toEqual([3]);
    await d.rpc(B, 'delete_my_data', [B, 'DELETE']);
    expect(ids(await queue(A))).toEqual([]);
  });

  it('answers too_many when a "Yes" or "No" would be the 10,001st mark, and writes nothing', async () => {
    await rate(B, 'movie', 1, null);
    await together(B, 'movie', 1, true);
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 10000) g`, [A]);
    expect(await answer(A, 'movie', 1, false)).toEqual({ ok: false, error: 'too_many' });
    expect(await mark(A, 'movie', 1)).toBeUndefined();
    await d.su(`delete from ${S}.marks where user_id = $1 and tmdb_id = 1 and media = 'tv'`, [A]);
    expect(await answer(A, 'movie', 1, false)).toEqual({ ok: true });
  });
});

describe('next_to_rate\'s order (AC-47)', () => {
  it('series: the other\'s rated (sharing on), then 3 or more episodes, most first, then tapped by votes, then 1 or 2 episodes last', async () => {
    // votes 1000 - id: a lower id has more votes
    await imp(A, [{ media: 'tv', id: 20, episodes: 3 }, { media: 'tv', id: 21, episodes: 40 }, { media: 'tv', id: 22, episodes: 2 }, { media: 'tv', id: 23, episodes: 1 }, { media: 'tv', id: 24, episodes: 5 }]);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'tv', id: 30, seen: true, title: titleItem(30) }, { media: 'tv', id: 10, seen: true, title: titleItem(10) }]]);
    expect(ids(await queue(A, 'tv'))).toEqual([21, 24, 20, 10, 30, 22, 23]);
    expect((await queue(A, 'tv')).items.map((i) => i.episodes)).toEqual([40, 5, 3, null, null, 2, 1]);
    const few = async () => (await queue(A, 'tv')).items.map((i) => [i.id, i.few]);
    expect(await few()).toEqual([[21, false], [24, false], [20, false], [10, false], [30, false], [22, true], [23, true]]);
    // with sharing on for both, every title B rated comes first, a series with a single episode included (D-67;
    // Manager's ruling, D-87); it is then not in the last group, so no "only a few episodes" heading over it
    await rate(B, 'tv', 23, 4);
    await d.rpc(A, 'set_sharing', [A, true, null]);
    expect(ids(await queue(A, 'tv'))).toEqual([21, 24, 20, 10, 30, 22, 23]);
    await d.rpc(B, 'set_sharing', [B, true, null]);
    expect(ids(await queue(A, 'tv'))).toEqual([23, 21, 24, 20, 10, 30, 22]);
    expect(await few()).toEqual([[23, false], [21, false], [24, false], [20, false], [10, false], [30, false], [22, true]]);
    // R3.2-2: a page of 5 or 2 holds the first five or two of that order (the order inside the limited subquery)
    const five = await d.rpc<{ items: { id: number }[] }>(A, 'next_to_rate', ['tv', 5]);
    expect(ids(five)).toEqual([23, 21, 24, 20, 10]);
    const two = await d.rpc<{ items: { id: number }[] }>(A, 'next_to_rate', ['tv', 2]);
    expect(ids(two)).toEqual([23, 21]);
    // a question is never in the last group: 22 (2 episodes, not rated by B) becomes a note and leads
    await rate(B, 'tv', 22, null);
    await d.rpc(B, 'set_together', [B, 'tv', 22, true]);
    expect((await queue(A, 'tv')).items[0]).toMatchObject({ id: 22, question: 'note', few: false });
  });

  it('series: the last group goes by episodes, then votes (D-67)', async () => {
    await imp(A, [{ media: 'tv', id: 41, episodes: 1 }, { media: 'tv', id: 42, episodes: 2 }, { media: 'tv', id: 43, episodes: 1 }]);
    // 41 has the most votes, 42 the fewest: 2 episodes still come before 1
    await d.su(`update ${S}.titles set vote_count = case tmdb_id when 41 then 900 when 42 then 5 else 100 end where media = 'tv'`);
    expect(ids(await queue(A, 'tv'))).toEqual([42, 41, 43]);
    // and a page of 2 holds the first two (the order inside the limited subquery)
    expect(ids(await d.rpc(A, 'next_to_rate', ['tv', 2]))).toEqual([42, 41]);
  });

  it('films: the other\'s rated, then votes; an imported film\'s episode count does not move it', async () => {
    await imp(A, [{ media: 'movie', id: 7, episodes: 9 }, { media: 'movie', id: 3 }]);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 5, seen: true, title: titleItem(5) }]]);
    expect(ids(await queue(A))).toEqual([3, 5, 7]);
    // an episode count never sets a rating
    expect(await count(`select count(*) n from ${S}.marks where rating is not null`)).toBe(0);
  });
});

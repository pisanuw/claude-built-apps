/**
 * Milestone 4's functions (migration 0004) in PGlite, row by row against section 5's contract and "Scoring":
 * save_titles with details and the well-known mark, missing_details and my_seeds (AC-52), the score to 6 decimals
 * (AC-53, against test/score-ref.ts, the formula written again from section 5's words), new_for_both's list, order,
 * cut and refusals (AC-54), its readiness (AC-55), test_suggestions (AC-56), the heading's one yes or no (AC-57), and
 * the constants (AC-59). The hiding twins are in twin-m4.test.ts (AC-58) and twin.test.ts (AC-14: every milestone 4
 * function with sharing off); the timing on a real Postgres in schema-perf.test.ts (AC-60). Every title is invented.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS, pairUp, S, startDb, titleItem, uid, type Db } from './db';
import { lcg, refScore, refTest, type Rated, type RefTitle } from './score-ref';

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

interface Row { id: number; genres?: number[]; makers?: number[] | null; cast?: number[] | null; recs?: number[] | null; year?: number | null; votes?: number | null; wellKnown?: boolean; name?: string | null; details?: boolean }
/** Stores a title as the owner (no person in it). */
async function title(media: string, r: Row) {
  const details = r.details ?? true;
  await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, language, genre_ids, vote_count, well_known, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
              values ($1, $2, $3, $3, $4, 'en', $5, $6, $7, now(), $8, $9, $10, $11, $12)`,
    [media, r.id, r.name === undefined ? `Invented ${media} ${r.id}` : r.name, r.year === undefined ? 1995 : r.year, r.genres ?? [], r.votes === undefined ? 100 : r.votes, r.wellKnown ?? false,
      details ? r.makers ?? [] : null, details ? r.cast ?? [] : null, details ? r.recs ?? [] : null, details ? 100 : null, details ? new Date().toISOString() : null]);
}
async function rate(who: string, media: string, id: number, rating: number | null, extra: { seen?: boolean; skipped?: boolean; intent?: string | null; private?: boolean } = {}) {
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, intent, private) values ($1, $2, $3, $4, $5, $6, $7, $8)
              on conflict (user_id, media, tmdb_id) do update set seen = excluded.seen, rating = excluded.rating, skipped = excluded.skipped, intent = excluded.intent, private = excluded.private`,
    [who, media, id, extra.seen ?? rating !== null, rating, extra.skipped ?? false, extra.intent ?? null, extra.private ?? false]);
}
const scores = async (who: string, media: string, ids: number[]) =>
  new Map((await d.su<{ tmdb_id: number; score: string }>(`select tmdb_id, score::text as score from ${S}._scores($1, $2, $3)`, [who, media, ids])).map((r) => [r.tmdb_id, Number(r.score)]));
const nfb = (who: string, media = 'movie') => d.rpc<{ ok: boolean; error?: string; ready: boolean; need_mine: number; partner_ready: boolean; tested: boolean; items: { id: number; name: string; reasons: unknown[]; want: boolean }[] }>(who, 'new_for_both', [media]);
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

/** A random catalog with overlapping features, and ratings of A and B over part of it (deterministic). */
function fixture(seed: number, nRated: number, nCand: number) {
  const rnd = lcg(seed);
  const pick = (n: number, max: number) => [...new Set(Array.from({ length: n }, () => 1 + Math.floor(rnd() * max)))];
  const cands: RefTitle[] = Array.from({ length: nCand }, (_, i) => ({ id: 5000 + i, genres: pick(1 + Math.floor(rnd() * 3), 8), makers: pick(Math.floor(rnd() * 3), 6), cast: pick(Math.floor(rnd() * 6), 15).slice(0, 5), recs: [], year: rnd() < 0.1 ? null : 1950 + Math.floor(rnd() * 75), votes: rnd() < 0.1 ? null : Math.floor(rnd() * 20) }));
  const rated: RefTitle[] = Array.from({ length: nRated }, (_, i) => ({ id: 1 + i, genres: pick(1 + Math.floor(rnd() * 3), 8), makers: pick(Math.floor(rnd() * 3), 6), cast: pick(Math.floor(rnd() * 6), 15).slice(0, 5),
    recs: [...new Set([...pick(Math.floor(rnd() * 4), nCand).map((k) => 4999 + k), ...pick(Math.floor(rnd() * 2), nRated)])].slice(0, 20), year: rnd() < 0.1 ? null : 1950 + Math.floor(rnd() * 75), votes: rnd() < 0.1 ? null : Math.floor(rnd() * 20) }));
  const ratingsOf = () => rated.map((t) => ({ t, rating: (1 + Math.floor(rnd() * 4)) as Rated['rating'] }));
  return { cands, rated, a: ratingsOf(), b: ratingsOf() };
}
async function store(f: ReturnType<typeof fixture>, media = 'movie') {
  for (const t of [...f.cands, ...f.rated]) await title(media, { id: t.id, genres: t.genres, makers: t.makers, cast: t.cast, recs: t.recs, year: t.year, votes: t.votes });
  for (const r of f.a) await rate(A, media, r.t.id, r.rating);
  for (const r of f.b) await rate(B, media, r.t.id, r.rating);
}

describe('AC-53: each person\'s score equals section 5\'s formula to 6 decimals', () => {
  it('on a worked example, by hand', async () => {
    // A rated 1 Loved (genres 1, 2; maker 7; cast 20, 21; 1994; recommends 100), 2 Didn't like (genre 1; maker 7; 1991),
    // 3 Liked (genre 2; cast 21; 1985; recommends 100), 4 It was OK (no stored details, genre 3)
    await title('movie', { id: 1, genres: [1, 2], makers: [7], cast: [20, 21], recs: [100], year: 1994 });
    await title('movie', { id: 2, genres: [1], makers: [7], year: 1991 });
    await title('movie', { id: 3, genres: [2], cast: [21], recs: [100], year: 1985 });
    await title('movie', { id: 4, genres: [3], details: false, year: null });
    await title('movie', { id: 100, genres: [1, 2, 9], makers: [7, 8], cast: [21, 30], year: 1999 });
    await title('movie', { id: 101, genres: [], year: null, details: false });
    for (const [id, r] of [[1, 4], [2, 1], [3, 3], [4, 2]]) await rate(A, 'movie', id, r);
    const s = await scores(A, 'movie', [100, 101, 102]);
    // genres: g1 (2 - 2) / 4 = 0, g2 (2 + 1) / 4 = 0.75, g9 0: mean 0.25; makers: max(m7 (2 - 2) / 4 = 0, m8 0) = 0;
    // cast: c21 (2 + 1) / 4 = 0.75, c30 0: mean 0.375; decade 1990s (2 - 2) / 4 = 0; recommended by 1 and 3: (2 + 1) / 3 = 1
    expect(s.get(100)).toBeCloseTo(0.25 + 1.5 * 0 + 0.375 + 0.5 * 0 + 1.5 * 1, 6);
    // nothing known, or not stored at all: every part is missing and counts 0
    expect(s.get(101)).toBe(0);
    expect(s.get(102)).toBe(0);
  });

  it('on a random fixture of 60 rated titles and 80 candidates, for both people, every candidate', async () => {
    const f = fixture(7, 60, 80);
    await store(f);
    const ids = f.cands.map((c) => c.id);
    for (const [who, T] of [[A, f.a], [B, f.b]] as const) {
      const got = await scores(who, 'movie', ids);
      for (const c of f.cands) expect([c.id, Number(got.get(c.id)!.toFixed(6))]).toEqual([c.id, Number(refScore(T, c).toFixed(6))]);
    }
  });

  it('series are scored on series only, films on films only', async () => {
    const f = fixture(11, 30, 20);
    await store(f, 'tv');
    // the same ids as films, rated the other way round by A: the series' scores do not move
    for (const r of f.a) await title('movie', { id: r.t.id + 100000, genres: r.t.genres });
    for (const r of f.a) await rate(A, 'movie', r.t.id, 5 - r.rating);
    const got = await scores(A, 'tv', f.cands.map((c) => c.id));
    for (const c of f.cands) expect(Number(got.get(c.id)!.toFixed(6))).toBe(Number(refScore(f.a, c).toFixed(6)));
  });
});

describe('AC-56: test_suggestions', () => {
  it('equals the fifths, the pairs and the ties of the reference, for both people, on two random fixtures', async () => {
    for (const seed of [3, 5]) {
      await clean();
      const f = fixture(seed, 70, 5);
      await store(f);
      for (const [who, T] of [[A, f.a], [B, f.b]] as const) {
        const want = refTest(T);
        const got = await d.rpc<{ ok: boolean; me: string; liked: number; not_liked: number; ours: number; popular: number; passes: boolean }>(who, 'test_suggestions', ['movie']);
        expect(got).toEqual({ ok: true, me: who, liked: want.liked, not_liked: want.not_liked, ours: Number(want.ours!.toFixed(4)), popular: Number(want.popular!.toFixed(4)), passes: want.passes });
      }
    }
  });

  /** n liked with genre 1 and few votes, m not liked with genre 2 and many votes: ours 1, popular 0, unless flipped. */
  async function clear(who: string, liked: number, notLiked: number, opts: { tie?: boolean; media?: string } = {}) {
    const media = opts.media ?? 'movie';
    for (let i = 1; i <= liked; i++) {
      await title(media, { id: 300 + i, genres: opts.tie ? [5] : [1], votes: opts.tie ? 10 : i });
      await rate(who, media, 300 + i, i % 2 ? 4 : 3);
    }
    for (let i = 1; i <= notLiked; i++) {
      await title(media, { id: 400 + i, genres: opts.tie ? [5] : [2], votes: opts.tie ? 10 : 1000 + i });
      await rate(who, media, 400 + i, i % 2 ? 1 : 2);
    }
  }

  it('passes only with at least 10 liked, 5 not liked and a lead of 0.05', async () => {
    await clear(A, 10, 5);
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toMatchObject({ liked: 10, not_liked: 5, ours: 1, popular: 0, passes: true });
    await clean();
    await clear(A, 9, 5);
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toMatchObject({ liked: 9, not_liked: 5, ours: 1, popular: 0, passes: false });
    await clean();
    await clear(A, 10, 4);
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toMatchObject({ liked: 10, not_liked: 4, passes: false });
    // every score and every count the same: ties half on both sides, a lead of 0
    await clean();
    await clear(A, 10, 5, { tie: true });
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toMatchObject({ liked: 10, not_liked: 5, ours: 0.5, popular: 0.5, passes: false });
  });

  it('a lead of exactly 0.05 passes, just under does not', async () => {
    // 10 liked (genre 1) and 5 not liked (genre 2): ours is 1 (50 of 50 pairs). By votes, not-liked 401 has 75 and the
    // rest 0; liked titles have 100, except `lost` with 50 (they lose their pair with 401) and `tied` with 75 (half)
    const build = async (lost: number, tied: number) => {
      await clean();
      for (let i = 1; i <= 10; i++) {
        await title('movie', { id: 300 + i, genres: [1], votes: i <= lost ? 50 : i <= lost + tied ? 75 : 100 });
        await rate(A, 'movie', 300 + i, 4);
      }
      for (let i = 1; i <= 5; i++) {
        await title('movie', { id: 400 + i, genres: [2], votes: i === 1 ? 75 : 0 });
        await rate(A, 'movie', 400 + i, 1);
      }
      return d.rpc<{ ours: number; popular: number; passes: boolean }>(A, 'test_suggestions', ['movie']);
    };
    // a lead of 0.04 fails, exactly 0.05 passes, 0.06 passes
    expect(await build(2, 0)).toMatchObject({ ours: 1, popular: 0.96, passes: false });
    expect(await build(2, 1)).toMatchObject({ ours: 1, popular: 0.95, passes: true });
    expect(await build(3, 0)).toMatchObject({ ours: 1, popular: 0.94, passes: true });
  });

  it('reads the caller\'s rows only, refuses a missing kind, and answers nothing to a non-member', async () => {
    await clear(B, 12, 6);
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toEqual({ ok: true, me: A, liked: 0, not_liked: 0, ours: null, popular: null, passes: false });
    expect(await d.rpc(A, 'test_suggestions', [null])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'test_suggestions', ['book'])).toEqual({ ok: false, error: 'bad_input' });
    await d.addUser(C);
    expect(await d.rpc(C, 'test_suggestions', ['movie'])).toEqual({ ok: false, error: 'not_member' });
  });
});

describe('AC-54, AC-55, AC-57: new_for_both', () => {
  /** A and B each rate 20 films 1 to 20 Liked (genre 1) or Didn't like (genre 2): 1 to 12 liked, 13 to 20 not. */
  async function ready(opts: { bRatings?: (i: number) => number } = {}) {
    for (let i = 1; i <= 20; i++) await title('movie', { id: i, genres: [i <= 12 ? 1 : 2], votes: i <= 12 ? i : 1000 + i, makers: [i <= 12 ? 50 : 51] });
    for (let i = 1; i <= 20; i++) await rate(A, 'movie', i, i <= 12 ? (i % 2 ? 4 : 3) : 1);
    for (let i = 1; i <= 20; i++) await rate(B, 'movie', i, opts.bRatings ? opts.bRatings(i) : i <= 12 ? 4 : (i % 2 ? 1 : 2));
  }

  it('AC-55: not shown before both have rated 20 films (10 series); says how many the caller needs, and only yes or no of the other', async () => {
    for (let i = 1; i <= 19; i++) await rate(A, 'movie', i, 3);
    for (let i = 1; i <= 5; i++) await rate(B, 'movie', i, 3);
    expect(await nfb(A)).toEqual({ ok: true, me: A, ready: false, need_mine: 1, partner_ready: false, tested: false, items: [] });
    expect(await nfb(B)).toEqual({ ok: true, me: B, ready: false, need_mine: 15, partner_ready: false, tested: false, items: [] });
    await rate(A, 'movie', 20, 3);
    for (let i = 6; i <= 20; i++) await rate(B, 'movie', i, 3);
    expect(await nfb(A)).toMatchObject({ ready: true, need_mine: 0, partner_ready: true });
    // B's count is a yes or no for A: 20 or 200 ratings of B's give A the same answer when A is short
    await d.su(`delete from ${S}.marks where user_id = $1 and tmdb_id = 20`, [A]);
    const short = await nfb(A);
    for (let i = 21; i <= 200; i++) await rate(B, 'movie', i, 3);
    expect(await nfb(A)).toEqual(short);
    // "Can't remember", seen without a rating, and a rating kept to oneself: only ratings count, kept ones too
    await rate(A, 'movie', 20, null, { seen: true, skipped: true });
    expect((await nfb(A)).need_mine).toBe(1);
    await rate(A, 'movie', 20, 4, { private: true });
    expect((await nfb(A)).ready).toBe(true);
    // series need 10
    for (let i = 1; i <= 9; i++) {
      await rate(A, 'tv', i, 3);
      await rate(B, 'tv', i, 3);
    }
    expect(await nfb(A, 'tv')).toMatchObject({ ready: false, need_mine: 1, partner_ready: false });
    await rate(A, 'tv', 10, 3);
    await rate(B, 'tv', 10, 3);
    expect(await nfb(A, 'tv')).toMatchObject({ ready: true });
  });

  it('AC-54: lists the caller\'s candidates both score above 0, by the caller\'s score then votes, and never a title either marked seen, rated or "Not for me"', async () => {
    await ready();
    // well-known candidates: 101 to 110 genre 1 (both like it), 111 genre 2 (neither), 112 maker 50 only (both), 113 with no
    // name stored (left out), 114 genre 1 but seen by B without a rating, 115 kept to themselves by B (still marked),
    // 116 "Not for me" of A's, 117 "Not for me" of B's, 118 "Want to see" of A's (listed, with want)
    for (let i = 101; i <= 118; i++) await title('movie', { id: i, genres: i === 111 ? [2] : i === 112 ? [] : [1], makers: i === 112 ? [50] : [], votes: 200 - i, wellKnown: true, name: i === 113 ? null : undefined });
    await rate(B, 'movie', 114, null, { seen: true });
    await rate(B, 'movie', 115, 2, { private: true });
    await rate(A, 'movie', 116, null, { seen: false, intent: 'not_for_me' });
    await rate(B, 'movie', 117, null, { seen: false, intent: 'not_for_me' });
    await rate(A, 'movie', 118, null, { seen: false, intent: 'want' });
    const r = await nfb(A);
    expect(r.ok).toBe(true);
    const got = r.items.map((x) => x.id);
    expect(got.sort((a, b) => a - b)).toEqual([101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 112, 118]);
    const s = await scores(A, 'movie', got);
    const ordered = [...r.items].map((x) => x.id);
    // by A's own score, then votes (200 - id: lower id first on a tie)
    const want = [...got].sort((x, y) => (s.get(y)! - s.get(x)!) || x - y);
    expect(ordered).toEqual(want);
    expect(r.items.find((x) => x.id === 118)!.want).toBe(true);
    expect(r.items.find((x) => x.id === 101)!.want).toBe(false);
    // series apart: none of these is a series
    expect((await nfb(A, 'tv')).items).toEqual([]);
  });

  it('AC-54: at most 30, the caller\'s top 30; a title B scores 0 or less is left out', async () => {
    await ready();
    for (let i = 101; i <= 140; i++) await title('movie', { id: i, genres: [1], votes: 1000 - i, wellKnown: true });
    // 141: A Loved the films of maker 60 (21 to 25), B did not like them: A scores 141 highest of all, B below 0
    for (let i = 21; i <= 25; i++) {
      await title('movie', { id: i, genres: [], makers: [60] });
      await rate(A, 'movie', i, 4);
      await rate(B, 'movie', i, 1);
    }
    await title('movie', { id: 141, genres: [], makers: [60], votes: 5, wellKnown: true });
    const s = await scores(A, 'movie', [141, 101]);
    expect(s.get(141)).toBeGreaterThan(s.get(101)!);
    expect((await scores(B, 'movie', [141])).get(141)).toBeLessThan(0);
    // 142: A Loved the films of maker 61 (26 to 30), B found them OK: A scores it highest, B only just above 0, so
    // the lower of the two scores would cut it from the 30; the caller's own order puts it first
    for (let i = 26; i <= 30; i++) {
      await title('movie', { id: i, genres: [], makers: [61] });
      await rate(A, 'movie', i, 4);
      await rate(B, 'movie', i, 2);
    }
    await title('movie', { id: 142, genres: [], makers: [61], votes: 5, wellKnown: true });
    const b142 = (await scores(B, 'movie', [142, 101]));
    expect(b142.get(142)).toBeGreaterThan(0);
    expect(b142.get(142)).toBeLessThan(b142.get(101)!);
    const r = await nfb(A);
    expect(r.items).toHaveLength(30);
    expect(r.items.map((x) => x.id)).toEqual([142, ...Array.from({ length: 29 }, (_, k) => 101 + k)]);
  });

  it('AC-54: the order is the caller\'s own score only, not the other\'s and not the lower of the two', async () => {
    // both rate 20 films of genre 1: 1 to 5 by maker 50, 6 to 10 by maker 70. A: 1 to 10 Loved or Liked; B: maker 50's
    // It was OK, maker 70's Loved. Z (maker 50): A high, B low; W (maker 70): A lower, B high; V: genre only
    for (let i = 1; i <= 20; i++) await title('movie', { id: i, genres: [1], makers: i <= 5 ? [50] : i <= 10 ? [70] : [] });
    for (let i = 1; i <= 20; i++) await rate(A, 'movie', i, i <= 5 ? 4 : 3);
    for (let i = 1; i <= 20; i++) await rate(B, 'movie', i, i <= 5 ? 2 : i <= 10 ? 4 : 3);
    const [Z, W, V] = [101, 102, 103];
    await title('movie', { id: Z, genres: [1], makers: [50], wellKnown: true, votes: 1 });
    await title('movie', { id: W, genres: [1], makers: [70], wellKnown: true, votes: 1 });
    await title('movie', { id: V, genres: [1], wellKnown: true, votes: 1 });
    const a = await scores(A, 'movie', [Z, W, V]);
    const b = await scores(B, 'movie', [Z, W, V]);
    // the two people order them differently, and the lower of the two puts W first
    expect(a.get(Z)! > a.get(W)! && a.get(W)! > a.get(V)!).toBe(true);
    expect(b.get(W)! > b.get(Z)!).toBe(true);
    expect(Math.min(a.get(W)!, b.get(W)!)).toBeGreaterThan(Math.min(a.get(Z)!, b.get(Z)!));
    expect((await nfb(A)).items.map((x) => x.id)).toEqual([Z, W, V]);
    expect((await nfb(B)).items.map((x) => x.id)[0]).toBe(W);
  });

  it('AC-57: tested is true only when both people\'s tests of that kind pass', async () => {
    await ready();
    await title('movie', { id: 101, genres: [1], wellKnown: true });
    // both: 12 liked (genre 1, few votes), 8 not liked (genre 2, many votes): both pass
    expect(await d.rpc(A, 'test_suggestions', ['movie'])).toMatchObject({ passes: true });
    expect(await d.rpc(B, 'test_suggestions', ['movie'])).toMatchObject({ passes: true });
    expect(await nfb(A)).toMatchObject({ ready: true, tested: true });
    // B's test fails (B liked everything: no not-liked title): tested is false for A and for B
    await clean();
    await ready({ bRatings: () => 4 });
    await title('movie', { id: 101, genres: [1], wellKnown: true });
    expect(await d.rpc(B, 'test_suggestions', ['movie'])).toMatchObject({ passes: false });
    expect(await nfb(A)).toMatchObject({ ready: true, tested: false });
    expect(await nfb(B)).toMatchObject({ ready: true, tested: false });
  });

  it('refuses no_partner alone, bad_input without a kind, and not_member to a stranger', async () => {
    expect(await nfb(A, 'book')).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'new_for_both', [null])).toEqual({ ok: false, error: 'bad_input' });
    await d.rpc(A, 'remove_partner', [A]);
    expect(await nfb(A)).toEqual({ ok: false, error: 'no_partner' });
    await d.addUser(C);
    for (const [fn, args] of [['new_for_both', ['movie']], ['my_seeds', ['movie']], ['missing_details', []], ['test_suggestions', ['movie']]] as const)
      expect([fn, await d.rpc(C, fn, [...args])]).toEqual([fn, { ok: false, error: 'not_member' }]);
    expect(await d.rpc(C, 'save_titles', [C, []])).toEqual({ ok: false, error: 'not_member' });
  });
});

describe('AC-52: candidates, seeds and details', () => {
  it('my_seeds: what the caller\'s own Liked or Loved titles recommend, most recommended first, never what the other\'s point to', async () => {
    await title('movie', { id: 1, recs: [50, 51, 52] });
    await title('movie', { id: 2, recs: [51, 52, 53] });
    await title('movie', { id: 3, recs: [52, 54] });
    await title('movie', { id: 4, recs: [60] }); // It was OK: not a seed
    await title('movie', { id: 5, recs: [70, 71] }); // B's Loved title
    await title('tv', { id: 1, recs: [80] }); // a series
    for (const [id, r] of [[1, 4], [2, 3], [3, 4], [4, 2]]) await rate(A, 'movie', id, r);
    await rate(A, 'movie', 54, 3); // already seen: not a seed
    await rate(A, 'movie', 53, null, { seen: false, intent: 'not_for_me' });
    await rate(B, 'movie', 5, 4);
    const r = await d.rpc<{ ids: number[]; missing: number[] }>(A, 'my_seeds', ['movie']);
    expect(r.ids).toEqual([52, 51, 50]);
    // none of them is stored, so each needs its details (and its listing)
    expect(r.missing).toEqual([52, 51, 50]);
    expect((await d.rpc<{ ids: number[] }>(B, 'my_seeds', ['movie'])).ids).toEqual([70, 71]);
    expect(await d.rpc(A, 'my_seeds', ['book'])).toEqual({ ok: false, error: 'bad_input' });
  });

  it('my_seeds: at most 500 ids; missing: at most 100, seeds first, then well-known titles by votes, only those without details', async () => {
    // 30 liked titles, each recommending 20 of 700 titles: well over 500 distinct seeds
    for (let i = 1; i <= 30; i++) {
      await title('movie', { id: i, recs: Array.from({ length: 20 }, (_, k) => 1000 + ((i * 37 + k * 23) % 700)) });
      await rate(A, 'movie', i, 3);
    }
    const r = await d.rpc<{ ids: number[]; missing: number[] }>(A, 'my_seeds', ['movie']);
    expect(r.ids.length).toBe(500);
    expect(r.missing.length).toBe(100);
    expect(r.missing).toEqual(r.ids.slice(0, 100));
    // the seeds stored with details drop out of missing; well-known titles without details follow the seeds
    await clean();
    await title('movie', { id: 1, recs: [50, 51] });
    await rate(A, 'movie', 1, 4);
    await title('movie', { id: 50 });
    for (const [id, votes, det] of [[60, 5, false], [61, 9, false], [62, 7, true]] as const) await title('movie', { id, votes, wellKnown: true, details: det });
    expect((await d.rpc<{ missing: number[] }>(A, 'my_seeds', ['movie'])).missing).toEqual([51, 61, 60]);
  });

  it('candidates are the well-known titles and the caller\'s seeds only', async () => {
    // A rates 1 to 20, B rates 2 to 21: only A's title 1 recommends 200
    for (let i = 1; i <= 21; i++) {
      await title('movie', { id: i, genres: [1], recs: i === 1 ? [200] : [] });
      if (i <= 20) await rate(A, 'movie', i, 4);
      if (i >= 2) await rate(B, 'movie', i, 4);
    }
    // B's own Loved title 30 recommends 300; both like genre 1, so both would score 300 above 0
    await title('movie', { id: 30, genres: [1], recs: [300] });
    await rate(B, 'movie', 30, 4);
    await title('movie', { id: 200, genres: [1] });
    await title('movie', { id: 300, genres: [1] });
    await title('movie', { id: 400, genres: [1], wellKnown: true });
    await title('movie', { id: 500, genres: [1] }); // nobody's candidate
    expect((await scores(A, 'movie', [300])).get(300)).toBeGreaterThan(0);
    expect((await nfb(A)).items.map((x) => x.id).sort()).toEqual([200, 400]);
    // for B, 300 is a seed; 200 is not (A's)
    expect((await nfb(B)).items.map((x) => x.id).sort()).toEqual([300, 400]);
  });

  it('missing_details: the caller\'s rated titles without details, at most 40, the latest changed first', async () => {
    await title('movie', { id: 1 });
    await title('movie', { id: 2, details: false });
    await rate(A, 'movie', 1, 3);
    await rate(A, 'movie', 2, 3);
    await rate(A, 'movie', 3, 4); // not stored at all
    await rate(A, 'tv', 4, 1);
    await rate(A, 'movie', 5, null, { seen: true }); // seen, not rated: not asked
    await rate(B, 'movie', 6, 4); // B's
    await d.su(`update ${S}.marks set updated_at = '2027-01-01T00:00:00Z'::timestamptz + tmdb_id * interval '1 minute' where user_id = $1`, [A]);
    expect(await d.rpc(A, 'missing_details')).toEqual({ ok: true, me: A, items: [{ media: 'tv', id: 4 }, { media: 'movie', id: 3 }, { media: 'movie', id: 2 }] });
    for (let i = 10; i < 60; i++) await rate(A, 'movie', i, 3);
    expect((await d.rpc<{ items: unknown[] }>(A, 'missing_details')).items).toHaveLength(40);
  });

  it('missing_details passes over the keys in p_skip (D-110), which are at most 200 keys, none twice', async () => {
    for (let i = 1; i <= 50; i++) await rate(A, 'movie', i, 3);
    await rate(A, 'tv', 7, 4);
    await d.su(`update ${S}.marks set updated_at = '2027-01-01T00:00:00Z'::timestamptz + (tmdb_id + case when media = 'tv' then 100 else 0 end) * interval '1 minute' where user_id = $1`, [A]);
    const head = (await d.rpc<{ items: { media: string; id: number }[] }>(A, 'missing_details', [[]])).items;
    expect(head[0]).toEqual({ media: 'tv', id: 7 });
    expect(head.map((x) => x.id).slice(1, 4)).toEqual([50, 49, 48]);
    // the first 40 passed over: the older ones come, and a film 7 is not the series 7
    const skip = head.map((x) => ({ media: x.media, id: x.id }));
    const next = (await d.rpc<{ items: { media: string; id: number }[] }>(A, 'missing_details', [skip])).items;
    expect(next.map((x) => `${x.media}:${x.id}`)).toEqual(Array.from({ length: 11 }, (_, k) => `movie:${11 - k}`));
    for (const bad of [null, '"x"', [{ media: 'movie' }], [{ media: 'film', id: 1 }], [{ media: 'movie', id: 1 }, { media: 'movie', id: 1 }], Array.from({ length: 201 }, (_, k) => ({ media: 'movie', id: k + 1 }))])
      expect(await d.rpc(A, 'missing_details', [bad])).toEqual({ ok: false, error: 'bad_input' });
    expect((await d.rpc<{ items: unknown[] }>(A, 'missing_details', [Array.from({ length: 200 }, (_, k) => ({ media: 'movie', id: k + 1 }))])).items).toEqual([{ media: 'tv', id: 7 }]);
  });

  it('AC-36 with AC-52: details the purge blanked (older than 180 days) are missing again, and the well-known mark goes with an old listing', async () => {
    await title('movie', { id: 1 });
    await title('movie', { id: 2, wellKnown: true });
    await rate(A, 'movie', 1, 4);
    await d.su(`update ${S}.titles set details_at = now() - interval '181 days' where tmdb_id = 1`);
    await d.su(`update ${S}.titles set fetched_at = now() - interval '181 days' where tmdb_id = 2`);
    expect((await d.rpc<{ items: unknown[] }>(A, 'missing_details')).items).toEqual([]);
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
    expect((await d.rpc<{ items: unknown[] }>(A, 'missing_details')).items).toEqual([{ media: 'movie', id: 1 }]);
    // 2 had no mark: deleted with its old listing, so it is no longer a well-known candidate
    expect(await count(`select count(*) as n from ${S}.titles where well_known`)).toBe(0);
  });

  it('save_titles: details with their time, the well-known mark, and only titles the caller has a reason to write', async () => {
    await title('movie', { id: 1, recs: [11] });
    await rate(A, 'movie', 1, 4);
    await rate(A, 'movie', 2, 3);
    await title('movie', { id: 30, wellKnown: true, details: false });
    const det = { runtime: 95, makers: [7, 8], cast: [1, 2, 3, 4, 5], recs: [40, 41] };
    const items = [
      { media: 'movie', id: 2, title: titleItem(2), details: det }, // A's mark
      { media: 'movie', id: 11, title: titleItem(11), details: det }, // A's seed
      { media: 'movie', id: 20, title: titleItem(20), well_known: true }, // the most-voted list
      { media: 'movie', id: 30, title: titleItem(30), details: det }, // well known already
      { media: 'movie', id: 31, title: titleItem(31), details: det }, // nobody's reason: skipped
      { media: 'tv', id: 11, title: titleItem(11), details: det }, // a series with a film seed's number: skipped
    ];
    expect(await d.rpc(A, 'save_titles', [A, items])).toEqual({ ok: true, saved: 4 });
    const rows = await d.su<{ media: string; tmdb_id: number; well_known: boolean; runtime: number | null; maker_ids: number[] | null; cast_ids: number[] | null; rec_ids: number[] | null; has_details: boolean; has_listing: boolean }>(
      `select media, tmdb_id, well_known, runtime, maker_ids, cast_ids, rec_ids, details_at is not null as has_details, fetched_at is not null as has_listing from ${S}.titles where tmdb_id in (2, 11, 20, 30, 31) order by media, tmdb_id`);
    expect(rows).toEqual([
      { media: 'movie', tmdb_id: 2, well_known: false, runtime: 95, maker_ids: [7, 8], cast_ids: [1, 2, 3, 4, 5], rec_ids: [40, 41], has_details: true, has_listing: true },
      { media: 'movie', tmdb_id: 11, well_known: false, runtime: 95, maker_ids: [7, 8], cast_ids: [1, 2, 3, 4, 5], rec_ids: [40, 41], has_details: true, has_listing: true },
      { media: 'movie', tmdb_id: 20, well_known: true, runtime: null, maker_ids: null, cast_ids: null, rec_ids: null, has_details: false, has_listing: true },
      { media: 'movie', tmdb_id: 30, well_known: true, runtime: 95, maker_ids: [7, 8], cast_ids: [1, 2, 3, 4, 5], rec_ids: [40, 41], has_details: true, has_listing: true },
    ]);
    // the listing alone keeps the details and their time; well_known is never cleared by a save
    const before = await d.su(`select details_at from ${S}.titles where tmdb_id = 2 and media = 'movie'`);
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2, { name: 'Renamed Invented' }) }, { media: 'movie', id: 20, title: titleItem(20), well_known: false }]])).toEqual({ ok: true, saved: 2 });
    expect(await d.su(`select details_at from ${S}.titles where tmdb_id = 2 and media = 'movie'`)).toEqual(before);
    expect(await count(`select count(*) as n from ${S}.titles where tmdb_id = 20 and well_known`)).toBe(1);
  });

  it('save_titles refuses details outside their bounds as bad_input, and writes nothing', async () => {
    await rate(A, 'movie', 2, 3);
    const ok = { runtime: 95, makers: [7], cast: [1], recs: [40] };
    const bad: unknown[] = [
      'x', [], { ...ok, runtime: -1 }, { ...ok, runtime: 100001 }, { ...ok, runtime: 9.5 }, { ...ok, makers: 'x' }, { runtime: 1, cast: [], recs: [] },
      { ...ok, makers: Array.from({ length: 11 }, (_, i) => i + 1) }, { ...ok, cast: [1, 2, 3, 4, 5, 6] }, { ...ok, recs: Array.from({ length: 21 }, (_, i) => i + 1) },
      { ...ok, cast: [1, 1] }, { ...ok, recs: [0] }, { ...ok, makers: [2147483648] }, { ...ok, makers: ['7'] },
    ];
    for (const b of bad) expect([b, await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2), details: b }]])]).toEqual([b, { ok: false, error: 'bad_input' }]);
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2), well_known: 'yes' }]])).toEqual({ ok: false, error: 'bad_input' });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, title: titleItem(2), details: { runtime: null, makers: [], cast: [], recs: [] } }]])).toEqual({ ok: true, saved: 1 });
  });
});

describe('R4.1-3: save_titles records a title TMDB no longer knows', () => {
  it('a gone title the caller rated or that is a seed is recorded as checked, with no details; others are skipped', async () => {
    await title('movie', { id: 1, recs: [11, 12] });
    await rate(A, 'movie', 1, 4);
    await title('movie', { id: 2, makers: [7], cast: [1], recs: [40] }); // A's, with details and a listing
    await rate(A, 'movie', 2, 3);
    await rate(A, 'movie', 3, 1); // A's, stored nowhere
    await title('movie', { id: 12, details: false }); // A's seed with a listing
    const before = await d.su<{ fetched_at: string }>(`select fetched_at::text from ${S}.titles where tmdb_id = 2`);
    const items = [
      { media: 'movie', id: 2, gone: true },
      { media: 'movie', id: 3, gone: true },
      { media: 'movie', id: 11, gone: true }, // a seed stored nowhere
      { media: 'movie', id: 12, gone: true },
      { media: 'movie', id: 31, gone: true }, // nobody's reason: skipped
    ];
    expect(await d.rpc(A, 'save_titles', [A, items])).toEqual({ ok: true, saved: 4 });
    const rows = await d.su<{ tmdb_id: number; name: string | null; runtime: number | null; maker_ids: number[]; cast_ids: number[]; rec_ids: number[]; checked: boolean; listing: boolean }>(
      `select tmdb_id, name, runtime, maker_ids, cast_ids, rec_ids, details_at is not null as checked, fetched_at is not null as listing from ${S}.titles where tmdb_id in (2, 3, 11, 12, 31) order by tmdb_id`);
    expect(rows).toEqual([
      { tmdb_id: 2, name: 'Invented movie 2', runtime: null, maker_ids: [], cast_ids: [], rec_ids: [], checked: true, listing: true },
      { tmdb_id: 3, name: null, runtime: null, maker_ids: [], cast_ids: [], rec_ids: [], checked: true, listing: false },
      { tmdb_id: 11, name: null, runtime: null, maker_ids: [], cast_ids: [], rec_ids: [], checked: true, listing: false },
      { tmdb_id: 12, name: 'Invented movie 12', runtime: null, maker_ids: [], cast_ids: [], rec_ids: [], checked: true, listing: true },
    ]);
    // the listing and its time are kept
    expect(await d.su(`select fetched_at::text from ${S}.titles where tmdb_id = 2`)).toEqual(before);
    // gone: false is an ordinary item
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, gone: false, title: titleItem(2) }]])).toEqual({ ok: true, saved: 1 });
    // nothing asks for them again, and a nameless one is no candidate
    expect((await d.rpc<{ items: unknown[] }>(A, 'missing_details')).items).toEqual([]);
    expect((await d.rpc<{ missing: number[] }>(A, 'my_seeds', ['movie'])).missing).toEqual([]);
  });

  it('a gone item carries nothing else, and gone must be a boolean', async () => {
    await rate(A, 'movie', 2, 3);
    for (const it of [
      { media: 'movie', id: 2, gone: true, title: titleItem(2) },
      { media: 'movie', id: 2, gone: true, details: { runtime: 1, makers: [], cast: [], recs: [] } },
      { media: 'movie', id: 2, gone: true, well_known: true },
      { media: 'movie', id: 2, gone: 'yes' },
      { media: 'movie', id: 2, gone: 1 },
      // R4.2-2: a well-known mark that is no boolean is bad_input, never a raised error
      { media: 'movie', id: 2, gone: true, well_known: 'abc' },
      { media: 'movie', id: 2, gone: true, well_known: 5 },
      { media: 'movie', id: 2, gone: true, well_known: {} },
      { media: 'movie', id: 2, gone: true, well_known: 'no' },
      { media: 'movie', id: 2, gone: true, well_known: 'yes' },
      { media: 'movie', id: 2, title: titleItem(2), well_known: 'abc' },
    ]) expect([it, await d.rpc(A, 'save_titles', [A, [it]])]).toEqual([it, { ok: false, error: 'bad_input' }]);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    // well_known false and null details are nothing, so allowed
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, gone: true, well_known: false, title: null, details: null }]])).toEqual({ ok: true, saved: 1 });
  });

  it('a record of a gone title stored nowhere is not made at a full catalog; a stored one is still marked checked', async () => {
    await title('movie', { id: 1, recs: [11] });
    await rate(A, 'movie', 1, 4);
    await title('movie', { id: 2 });
    await rate(A, 'movie', 2, 3);
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, fetched_at) select 'tv', g, 'Invented Filler', now() from generate_series(1, 49998) g`);
    await rate(A, 'tv', 1, 4); // keeps one filler row
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
    expect(await d.rpc(A, 'save_titles', [A, [{ media: 'movie', id: 2, gone: true }, { media: 'movie', id: 11, gone: true }]])).toEqual({ ok: true, saved: 2 });
    expect(await count(`select count(*) as n from ${S}.titles where media = 'movie' and tmdb_id = 11`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.titles where media = 'movie' and tmdb_id = 2 and details_at is not null and maker_ids = '{}'`)).toBe(1);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
  });
});

describe('R4.1-6: the rules of D-93 and D-94', () => {
  it('my_seeds\' missing leaves out titles the caller marked seen or "Not for me", seeds and well-known alike', async () => {
    await title('movie', { id: 1, recs: [50, 51, 52] });
    await rate(A, 'movie', 1, 4);
    for (const [id, votes] of [[60, 9], [61, 8], [62, 7]] as const) await title('movie', { id, votes, wellKnown: true, details: false });
    await rate(A, 'movie', 61, null, { seen: true }); // seen well-known title without details
    await rate(A, 'movie', 62, null, { seen: false, intent: 'not_for_me' });
    await rate(A, 'movie', 51, null, { seen: true }); // a seen seed
    await rate(B, 'movie', 60, null, { seen: true }); // B's marks change nothing of A's
    expect((await d.rpc<{ missing: number[] }>(A, 'my_seeds', ['movie'])).missing).toEqual([50, 52, 60]);
  });

  it('missing lists candidates whose details are not stored; one with details and a blanked listing is not in it', async () => {
    await title('movie', { id: 1, recs: [50] });
    await rate(A, 'movie', 1, 4);
    await title('movie', { id: 50, name: null });
    expect((await d.rpc<{ missing: number[] }>(A, 'my_seeds', ['movie'])).missing).toEqual([]);
  });

  it('_well_known holds at most 500 titles of the kind, by votes, with a name', async () => {
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, vote_count, well_known, fetched_at) select 'movie', g, 'Invented ' || g, 1000 - g, true, now() from generate_series(1, 501) g`);
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, vote_count, well_known, fetched_at) values ('movie', 9000, null, 100000, true, now()), ('tv', 9001, 'Invented Series', 100000, true, now())`);
    const ids = (await d.su<{ tmdb_id: number }>(`select tmdb_id from ${S}._well_known('movie')`)).map((r) => r.tmdb_id);
    expect(ids.length).toBe(500);
    expect(ids[0]).toBe(1);
    expect(ids).not.toContain(501);
    expect(ids).not.toContain(9000);
  });
});

describe('AC-59: the weights are section 5\'s constants, and nothing learns them', () => {
  it('the migration writes the weights and the factors as constants; no table holds a weight', async () => {
    const sql = MIGRATIONS[3];
    expect(sql).toContain('case p_rating when 4 then 2 when 3 then 1 when 2 then 0 when 1 then -2 end');
    expect(sql).toContain('coalesce(p_genres, 0) + 1.5 * coalesce(p_makers, 0) + coalesce(p_cast, 0) + 0.5 * coalesce(p_decade, 0) + 1.5 * coalesce(p_recs, 0)');
    expect(sql).toContain('/ (count(*) + 2)');
    expect(sql).toContain('rec.s / (rec.n + 1)');
    // no table or column was added: the tables of 0001 (and 0002's partner_key) are all there is
    expect(sql).not.toMatch(/create\s+table|alter\s+table/i);
    const cols = await d.su<{ n: number }>(`select count(*)::int as n from information_schema.columns where table_schema = $1`, [S]);
    expect(cols[0].n).toBe(54);
    // the functions that score are stable or immutable: they write nothing
    const vol = await d.su<{ proname: string; provolatile: string }>(`select proname, provolatile from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and proname in ('_weight', '_score_of', '_scores', '_test', 'new_for_both', 'test_suggestions')`, [S]);
    for (const v of vol) expect([v.proname, v.provolatile === 'v']).toEqual([v.proname, false]);
  });
});

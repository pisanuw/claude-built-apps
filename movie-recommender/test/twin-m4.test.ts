/**
 * AC-58 (and AC-52's "never those the other's titles point to"): what A's `new_for_both` answer may hold of B's.
 * Written as twin databases before the function (PLAN.md, Notes for Builder). Every title is invented.
 *
 * Family 1, "B's test fails": twin databases that differ only in B's ratings on titles A has not rated (films 101 to
 * 120, named MARKER-B-...). Those titles share a genre and two makers with A's candidates, so B's scores of the
 * candidates change in size from twin to twin (which of two makers B likes more swaps), but never in sign; B has
 * rated enough (33 films) and B's test fails in every twin (at most 4 films not liked). A's answer is identical.
 * Family 2, "both tests pass": B's ratings on titles A has not rated differ between Liked and Loved, on titles with
 * features of their own, so B's test passes in every twin. A's answer is identical, and headed as tested.
 *
 * Also: no field of A's answer holds a MARKER name (a title only B rated), a score or B's rating; the titles B's liked
 * films recommend (171 to 175), which both would score above 0, are never A's candidates; a title B marked seen (a
 * seed of A's, and a well-known one) is never listed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);

interface T {
  id: number;
  name: string;
  genres: number[];
  makers: number[];
  cast: number[];
  recs: number[] | null;
  year: number | null;
  votes: number;
  wellKnown?: boolean;
}

/** The catalog (films), the same in every twin of both families except for B-only titles' features in family 2. */
function catalog(family: 1 | 2): T[] {
  const out: T[] = [];
  // A's rated films: 1 to 15 liked (genre 10, maker 900, few votes, each recommends one of the seeds 191 to 200),
  // 16 to 25 not liked (genre 20, maker 901, many votes)
  for (let i = 1; i <= 15; i++) out.push({ id: i, name: `Shared Liked ${i}`, genres: [10], makers: [900], cast: [800 + (i % 3)], recs: [191 + (i % 10)], year: 1995, votes: 100 + i });
  for (let i = 16; i <= 25; i++) out.push({ id: i, name: `Shared Other ${i}`, genres: [20], makers: [901], cast: [810], recs: null, year: 1985, votes: 5000 + i });
  // B-only films, rated by B only: their names are markers. Family 1: features shared with the candidates; family 2:
  // features of their own (no year, no recommendation), so they move nothing
  for (let i = 101; i <= 120; i++)
    out.push(family === 1
      ? { id: i, name: `MARKER-B-${i}`, genres: [10], makers: [i <= 110 ? 950 : 951], cast: [820], recs: [171 + (i % 5)], year: 2005, votes: 300, wellKnown: i === 101 }
      : { id: i, name: `MARKER-B-${i}`, genres: [1000 + i], makers: [2000 + i], cast: [3000 + i], recs: null, year: null, votes: 300 });
  // family 2: B-only films B did not like, the same in every twin
  if (family === 2) for (let i = 121; i <= 126; i++) out.push({ id: i, name: `MARKER-B-${i}`, genres: [20], makers: [901], cast: [810], recs: null, year: 1985, votes: 6000 });
  // candidates: well-known films, most of them in genre 10 with a maker B rated (950, 951), A's maker (900) or nobody's
  // (952); five in genre 20, which A did not like
  for (let i = 131; i <= 170; i++)
    out.push({ id: i, name: `Well Known ${i}`, genres: [i <= 165 ? 10 : 20], makers: [i <= 150 ? 952 : i <= 155 ? 950 : i <= 160 ? 951 : 900], cast: [800], recs: null, year: 1995, votes: 10000 - i, wellKnown: true });
  // what B's films recommend: both would score these above 0, but they are nobody's seed of A's and not well known
  for (let i = 171; i <= 175; i++) out.push({ id: i, name: `Pointed By B ${i}`, genres: [10], makers: [900], cast: [800], recs: null, year: 1995, votes: 50000 });
  // A's seeds (recommended by A's liked films)
  for (let i = 191; i <= 200; i++) out.push({ id: i, name: `Seed ${i}`, genres: [10], makers: [900], cast: [801], recs: null, year: 1995, votes: 700 + i });
  return out;
}

type Ratings = Record<number, number>;
/** A's ratings: 1 to 8 Loved, 9 to 15 Liked, 16 to 20 Didn't like, 21 to 25 It was OK. The same in every twin. */
const A_RATINGS: Ratings = Object.fromEntries(Array.from({ length: 25 }, (_, k) => [k + 1, k < 8 ? 4 : k < 15 ? 3 : k < 20 ? 1 : 2]));
/** B's ratings on titles A rated, the same in every twin: 1 to 10 Loved, 16 to 18 Didn't like. */
const B_SHARED: Ratings = { ...Object.fromEntries(Array.from({ length: 10 }, (_, k) => [k + 1, 4])), 16: 1, 17: 1, 18: 1 };
const range = (a: number, b: number, f: (i: number) => number): Ratings => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, k) => [a + k, f(a + k)]));

/** Family 1: B's ratings on 101 to 120 differ; at most one of them is not liked, so B has at most 4 not liked. */
const FAMILY_1: Ratings[] = [
  range(101, 120, (i) => (i <= 110 ? 4 : 3)),
  range(101, 120, (i) => (i <= 110 ? 3 : 4)),
  { ...range(101, 120, (i) => (i % 2 ? 3 : 4)), 105: 1 },
  { ...range(101, 120, () => 4), 115: 2 },
];
/** Family 2: B's ratings on 101 to 120 differ between Liked and Loved; B's 121 to 126 are Didn't like in every twin. */
const FAMILY_2: Ratings[] = [
  { ...range(101, 120, () => 4), ...range(121, 126, () => 1) },
  { ...range(101, 120, () => 3), ...range(121, 126, () => 1) },
  { ...range(101, 120, (i) => (i % 2 ? 4 : 3)), ...range(121, 126, () => 1) },
];

async function build(family: 1 | 2, bOwn: Ratings): Promise<Db> {
  const d = await startDb();
  await pairUp(d, A, B);
  await d.addUser(A, { name: 'Person A' });
  await d.addUser(B, { name: 'Person B' });
  for (const t of catalog(family))
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, language, genre_ids, vote_count, well_known, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
                values ('movie', $1, $2, $2, $3, 'en', $4, $5, $6, now() - interval '1 day', $7, $8, $9, 100, now() - interval '1 day')`,
      [t.id, t.name, t.year, t.genres, t.votes, t.wellKnown ?? false, t.makers, t.cast, t.recs]);
  const rate = async (who: string, r: Ratings) => {
    for (const [id, v] of Object.entries(r))
      await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, created_at) values ($1, 'movie', $2, true, $3, '2027-01-01T00:00:00Z')`, [who, Number(id), v]);
  };
  await rate(A, A_RATINGS);
  await rate(B, { ...B_SHARED, ...bOwn });
  // B has seen, not rated, one of A's seeds (191); the same in every twin
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) values ($1, 'movie', 191, true)`, [B]);
  return d;
}

async function answers(d: Db): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {
    new_for_both: await d.rpc(A, 'new_for_both', ['movie']),
    new_for_both_tv: await d.rpc(A, 'new_for_both', ['tv']),
    my_seeds: await d.rpc(A, 'my_seeds', ['movie']),
    test_suggestions: await d.rpc(A, 'test_suggestions', ['movie']),
    missing_details: await d.rpc(A, 'missing_details'),
  };
  await d.db.close();
  return out;
}

type Item = { id: number; name: string; reasons: { kind: string; id?: number; name?: string; via?: string }[]; want: boolean };
type Nfb = { ok: boolean; ready: boolean; tested: boolean; partner_ready: boolean; need_mine: number; items: Item[] };

describe('AC-58: A\'s new_for_both answer holds nothing of B\'s that section 5 keeps hidden', () => {
  let f1: Record<string, unknown>[];
  let f2: Record<string, unknown>[];
  beforeAll(async () => {
    f1 = [];
    for (const v of FAMILY_1) f1.push(await answers(await build(1, v)));
    f2 = [];
    for (const v of FAMILY_2) f2.push(await answers(await build(2, v)));
  }, 180_000);

  it('family 1 (B\'s test fails in every twin): twins that differ only in B\'s ratings on titles A has not rated give A identical answers', () => {
    for (let i = 1; i < f1.length; i++) expect([`twin ${i}`, f1[i]]).toEqual([`twin ${i}`, f1[0]]);
  });

  it('family 2 (both tests pass in every twin): identical answers, headed as tested', () => {
    for (let i = 1; i < f2.length; i++) expect([`twin ${i}`, f2[i]]).toEqual([`twin ${i}`, f2[0]]);
    const r = f2[0].new_for_both as Nfb;
    expect([r.ready, r.tested]).toEqual([true, true]);
    expect(r.items.length).toBeGreaterThan(0);
  });

  it('are real twins: A is ready, the list is cut at 30 and not tested in family 1, and its order is A\'s own', () => {
    const r = f1[0].new_for_both as Nfb;
    expect(r).toMatchObject({ ok: true, ready: true, partner_ready: true, need_mine: 0, tested: false });
    expect(r.items).toHaveLength(30);
    // A's own test passes (A liked the few-voted films): tested is false because B's does not
    expect(f1[0].test_suggestions).toMatchObject({ ok: true, liked: 15, not_liked: 10, passes: true });
    // genre 20 (A did not like it) never scores above 0 for A
    for (const it of r.items) expect([166, 167, 168, 169, 170]).not.toContain(it.id);
    // A's order: the seeds and A's maker first, then by votes (no B-only maker moves a title up)
    expect(r.items.slice(0, 14).map((x) => x.id).sort((a, b) => a - b)).toEqual([161, 162, 163, 164, 165, 192, 193, 194, 195, 196, 197, 198, 199, 200]);
    expect(r.items.slice(14).map((x) => x.id)).toEqual(Array.from({ length: 16 }, (_, k) => 131 + k));
  });

  it('no field holds a title only B rated, B\'s rating or a score; what B\'s films point to, and what B has seen, is never listed', () => {
    for (const a of [...f1, ...f2]) {
      const text = JSON.stringify(a);
      expect(text).not.toContain('MARKER');
      expect(text).not.toContain('Pointed By B');
      const r = a.new_for_both as Nfb;
      for (const it of r.items) {
        expect(Object.keys(it).sort()).toEqual(['id', 'language', 'media', 'name', 'poster', 'reasons', 'stale', 'want', 'year']);
        expect([101, 171, 172, 173, 174, 175, 191]).not.toContain(it.id);
        for (const x of it.reasons) {
          expect(['both', 'mine', 'well_known']).toContain(x.kind);
          expect(Object.keys(x).every((k) => ['kind', 'via', 'media', 'id', 'name'].includes(k))).toBe(true);
          // a title reason is one A rated Liked or Loved (1 to 15)
          if (x.kind !== 'well_known') expect(x.id).toBeLessThanOrEqual(15);
        }
      }
      expect(JSON.stringify(r)).not.toMatch(/score|theirs|rating/);
    }
  });

  it('gives reasons: both liked, A\'s own liked, or well known', () => {
    const items = (f1[0].new_for_both as Nfb).items;
    const seed = items.find((x) => x.id === 192)!;
    // 192 is recommended by A's Liked films 1 and 11; B Loved 1, so "both" comes first
    expect(seed.reasons[0]).toEqual({ kind: 'both', via: 'recommends', media: 'movie', id: 1, name: 'Shared Liked 1' });
    const known = items.find((x) => x.id === 161)!;
    expect(known.reasons.at(-1)).toEqual({ kind: 'well_known' });
    // 131 shares only a cast member with A's liked films 3, 6 (Loved, and B Loved them) and 9: two reasons, then well known
    const cast = items.find((x) => x.id === 131)!;
    expect(cast.reasons).toEqual([
      { kind: 'both', via: 'cast', media: 'movie', id: 3, name: 'Shared Liked 3' },
      { kind: 'both', via: 'cast', media: 'movie', id: 6, name: 'Shared Liked 6' },
      { kind: 'well_known' },
    ]);
    for (const it of items) expect(it.reasons.length).toBeGreaterThan(0);
  });
});

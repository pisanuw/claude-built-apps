/**
 * AC-63 and AC-64 ("Show me" and "Show <name>"): what A's `show_lists` answer may hold of B's. Written as twin
 * databases before the function (PLAN.md, Notes for Builder). Every title and person is invented.
 *
 * Films 1 to 60, each stored with a name and a genre. A rated 1 to 20 (Loved 1 to 8, Liked 9 to 12, Didn't like 13 to
 * 20, those in genre 99, so a title of genre 99 scores below 0 for A). B Loved 31 to 40 (the same in every twin): A
 * has no mark on 31, 32 (genre 99: A's score below 0), 35 (no stored name) or 36 to 40; A marked 33 seen, 34 "Not
 * for me", 36 "Want to see" and 37 not seen. B Loved 41 too, kept to themselves.
 *
 * - AC-63: twins that differ only in B's ratings below Loved and B's unrated marks (films 50 to 60, which A has not
 *   rated) give A identical answers, sharing on for both.
 * - AC-64, sharing on: B's rows on A's Loved films 1 to 8 vary only between forms that are "marked" (seen with any
 *   rating, seen unrated, "Can't remember", "Not for me") or only between forms that are "not marked" (no row, not
 *   seen, "Want to see", and any of these kept to themselves): A's answer is identical within each family, so it
 *   never tells which of the two marks, or any rating.
 * - S3-5: after A presses "We watched this together" on a Loved film and takes it back, B's answer Yes (seen, not
 *   rated) or No (not seen), each with together_answered, kept to themselves or not, gives A the same answer.
 * - With either switch off: both lists empty, and identical whatever B's rows.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { pairUp, S, startDb, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);

interface BRow { seen: boolean; rating: number | null; skipped?: boolean; intent?: 'want' | 'not_for_me' | null; private?: boolean; answered?: boolean }

const rated = (rating: number, priv = false): BRow => ({ seen: true, rating, private: priv });
const SEEN: BRow = { seen: true, rating: null };
const SKIPPED: BRow = { seen: true, rating: null, skipped: true };
const NOT_SEEN: BRow = { seen: false, rating: null };
const WANT: BRow = { seen: false, rating: null, intent: 'want' };
const NOT_FOR_ME: BRow = { seen: false, rating: null, intent: 'not_for_me' };

async function world(opts: { bRows?: Record<number, BRow | undefined>; share?: [boolean, boolean] } = {}): Promise<Db> {
  const d = await startDb();
  await pairUp(d, A, B);
  await d.addUser(A, { name: 'Person A' });
  await d.addUser(B, { name: 'Person B' });
  await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, details_at)
              select 'movie', g, case when g = 35 then null else 'Invented Film ' || g end, case when g = 35 then null else 'Invented Film ' || g end,
                     1990 + g % 10, case when g between 13 and 20 or g = 32 then array[99] else array[18] end, 1000 - g,
                     now() - interval '1 day', '{}', '{}', '{}', now()
              from generate_series(1, 60) g`);
  // A's ratings, at fixed times (Show <name> is ordered by when A rated, newest first)
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, created_at, updated_at)
              select $1, 'movie', g, true, case when g <= 8 then 4 when g <= 12 then 3 else 1 end,
                     '2027-01-01T00:00:00Z'::timestamptz + g * interval '1 minute', '2027-01-01T00:00:00Z'::timestamptz + g * interval '1 minute'
              from generate_series(1, 20) g`, [A]);
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, intent) values ($1, 'movie', 33, true, null), ($1, 'movie', 34, false, 'not_for_me'),
              ($1, 'movie', 36, false, 'want'), ($1, 'movie', 37, false, null)`, [A]);
  // B's Loved films, the same in every twin
  await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, private) select $1, 'movie', g, true, 4, g = 41 from generate_series(31, 41) g`, [B]);
  for (const [id, r] of Object.entries(opts.bRows ?? {})) {
    if (!r) continue;
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, intent, private, together_answered) values ($1, 'movie', $2, $3, $4, $5, $6, $7, $8)`,
      [B, Number(id), r.seen, r.rating, r.skipped ?? false, r.intent ?? null, r.private ?? false, r.answered ?? false]);
  }
  const [a, b] = opts.share ?? [true, true];
  await d.rpc(A, 'set_sharing', [A, null, a]);
  await d.rpc(B, 'set_sharing', [B, null, b]);
  return d;
}

/** The answer with the partner's key taken out: it is random per membership, so it differs between two databases. */
function aside(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(aside);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'key' ? '(aside)' : aside(x)]));
  return v;
}

async function answers(d: Db): Promise<[string, unknown][]> {
  const out: [string, unknown][] = [];
  for (const m of [null, 'movie', 'tv']) for (const [o, l] of [[0, 60], [0, 1], [1, 1], [2, 3], [0, 5], [5, 5]])
    out.push([`show_lists ${m} ${o} ${l}`, aside(await d.rpc(A, 'show_lists', [m, o, l]))]);
  await d.db.close();
  return out;
}

const ids = (xs: { id: number }[]) => xs.map((x) => x.id);
function same(all: [string, unknown][][]): void {
  for (let i = 1; i < all.length; i++) expect([`twin ${i}`, all[i]]).toEqual([`twin ${i}`, all[0]]);
}

describe('AC-63: twins that differ only in B\'s ratings below Loved and B\'s unrated marks', () => {
  const at = (f: (i: number) => BRow | undefined) => Object.fromEntries(Array.from({ length: 11 }, (_, k) => [50 + k, f(k)]));
  const TWINS = [
    at(() => undefined),
    at((k) => rated((k % 3) + 1)),
    at(() => rated(3)),
    at((k) => [SEEN, SKIPPED, NOT_SEEN, WANT, NOT_FOR_ME, rated(1, true), undefined][k % 7]),
    at((k) => ({ ...[SEEN, NOT_SEEN, rated(2)][k % 3], private: true, answered: true })),
  ];
  let all: [string, unknown][][];
  beforeAll(async () => {
    all = [];
    for (const t of TWINS) all.push(await answers(await world({ bRows: t })));
  }, 120_000);

  it('give A an identical show_lists answer', () => same(all));

  it('are real twins: Show me lists B\'s Loved films A has not rated, seen or marked "Not for me", with a stored name and a score of 0 or more, by A\'s score', () => {
    const full = new Map(all[0]).get('show_lists null 0 60') as { on: boolean; for_me: { id: number; want: boolean }[]; for_them: { id: number }[]; partner: { name: string } };
    expect(full.on).toBe(true);
    expect(full.partner.name).toBe('Person B');
    // 31, 36 to 40 (36 with A's "Want to see", 37 A marked not seen); not 32 (score below 0), 33 (seen), 34 (Not for
    // me), 35 (no name), 41 (kept by B); every score here is the same, so the votes decide (1000 - id)
    expect(ids(full.for_me)).toEqual([31, 36, 37, 38, 39, 40]);
    expect(full.for_me.find((x) => x.id === 36)!.want).toBe(true);
    expect(full.for_me.filter((x) => x.want).length).toBe(1);
    // Show <name>: A's Loved films B has not marked, newest rating first
    expect(ids(full.for_them)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  });
});

describe('AC-64: with sharing on, B\'s rows on A\'s Loved films tell only "marked" or "not marked"', () => {
  const at = (f: (i: number) => BRow | undefined) => Object.fromEntries(Array.from({ length: 8 }, (_, k) => [1 + k, f(k)]));
  const MARKED = [
    at((k) => (k < 4 ? rated((k % 4) + 1) : undefined)),
    at((k) => (k < 4 ? [SEEN, SKIPPED, NOT_FOR_ME, rated(4)][k] : undefined)),
    at((k) => (k < 4 ? [{ ...NOT_FOR_ME, seen: true }, rated(1), SEEN, rated(2)][k] : undefined)),
  ];
  const NOT_MARKED = [
    at(() => undefined),
    at((k) => [NOT_SEEN, WANT, rated(4, true), { ...SKIPPED, private: true }, { ...NOT_FOR_ME, private: true }, { ...SEEN, private: true }, undefined, WANT][k]),
    at((k) => [WANT, NOT_SEEN, NOT_SEEN, rated(1, true), rated(3, true), undefined, { ...WANT, private: true }, NOT_SEEN][k]),
  ];
  let marked: [string, unknown][][];
  let notMarked: [string, unknown][][];
  beforeAll(async () => {
    marked = [];
    notMarked = [];
    for (const t of MARKED) marked.push(await answers(await world({ bRows: t })));
    for (const t of NOT_MARKED) notMarked.push(await answers(await world({ bRows: t })));
  }, 180_000);

  it('the forms that are marked give A identical answers: Show <name> never tells which of the two marks, or a rating', () => same(marked));
  it('the forms that are not marked (a title B keeps to themselves counts as not marked) give A identical answers', () => same(notMarked));

  it('are real twins: a marked film leaves Show <name>, a film not marked stays in it', () => {
    const m = new Map(marked[0]).get('show_lists null 0 60') as { for_them: { id: number }[] };
    const n = new Map(notMarked[0]).get('show_lists null 0 60') as { for_them: { id: number }[] };
    expect(ids(m.for_them)).toEqual([8, 7, 6, 5]);
    expect(ids(n.for_them)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  });
});

describe('S3-5: after A presses "We watched this together" and takes it back, B\'s answer does not show', () => {
  /** A presses on Loved films 1 and 2 and B is asked; B answers film 1 (Yes, No, Yes and keeps it); nobody answers 2. */
  async function pressed(answer: 'yes' | 'no' | 'yes-kept' | 'none'): Promise<[string, unknown][]> {
    const d = await world();
    for (const id of [1, 2]) expect(await d.rpc(A, 'set_together', [A, 'movie', id, true])).toEqual({ ok: true });
    if (answer !== 'none') expect(await d.rpc(B, 'answer_together', [B, 'movie', 1, answer !== 'no'])).toEqual({ ok: true });
    if (answer === 'yes-kept') expect(await d.rpc(B, 'set_private', [B, 'movie', 1, true])).toEqual({ ok: true });
    // while pressed, neither film is in Show <name>
    const during = await d.rpc<{ for_them: { id: number }[] }>(A, 'show_lists', [null, 0, 60]);
    expect(ids(during.for_them)).toEqual([8, 7, 6, 5, 4, 3]);
    for (const id of [1, 2]) expect(await d.rpc(A, 'set_together', [A, 'movie', id, false])).toEqual({ ok: true });
    return answers(d);
  }

  it('B answered Yes, No, or Yes and kept it to themselves: A\'s answers are identical; film 1 stays out', async () => {
    const all = [await pressed('yes'), await pressed('no'), await pressed('yes-kept')];
    same(all);
    const full = new Map(all[0]).get('show_lists null 0 60') as { for_them: { id: number }[] };
    // film 2, which B was asked about and did not answer, comes back after the take-back; film 1 does not
    expect(ids(full.for_them)).toEqual([8, 7, 6, 5, 4, 3, 2]);
  }, 60_000);

  it('the nearest case: nobody answered, so after the take-back both films come back', async () => {
    const full = new Map(await pressed('none')).get('show_lists null 0 60') as { for_them: { id: number }[] };
    expect(ids(full.for_them)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  }, 60_000);
});

describe('AC-64: with either switch off, both lists are empty and identical whatever B\'s rows', () => {
  const VARIANTS: Record<number, BRow | undefined>[] = [
    {},
    { 1: rated(2), 2: NOT_FOR_ME, 3: SEEN, 50: rated(4), 51: rated(1), 52: WANT },
    { 1: rated(4, true), 4: SKIPPED, 5: NOT_SEEN, 50: SEEN, 53: rated(4, true) },
  ];
  for (const share of [[true, false], [false, true], [false, false]] as [boolean, boolean][]) {
    it(`A's switch ${share[0] ? 'on' : 'off'}, B's ${share[1] ? 'on' : 'off'}`, async () => {
      const all: [string, unknown][][] = [];
      for (const v of VARIANTS) all.push(await answers(await world({ bRows: v, share })));
      same(all);
      expect(new Map(all[0]).get('show_lists null 0 60')).toEqual({ ok: true, me: A, on: false, for_me: [], for_them: [], more_for_me: false, more_for_them: false, partner: { name: 'Person B', key: '(aside)' } });
    }, 60_000);
  }
});

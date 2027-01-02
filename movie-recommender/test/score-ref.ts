/**
 * Section 5's "Scoring", written a second time from its words, for the tests only (AC-53, AC-56): the migration's SQL
 * is checked against it to 6 decimals. It is not used by the app; the app scores in the database (0004).
 *
 *   weight w: Loved 2, Liked 1, It was OK 0, Didn't like -2.
 *   affinity(f) = sum of w over titles of T having feature f, divided by (number of them + 2); 0 when none.
 *   score(x) = average of affinity over x's genres + 1.5 x the highest affinity among x's directors or creators
 *              + average affinity over x's first 5 cast + 0.5 x affinity of x's decade
 *              + 1.5 x (sum of w over titles of T that recommend x) / (their number + 1). A missing part counts 0.
 */
export interface RefTitle {
  id: number;
  genres: number[];
  makers: number[];
  cast: number[];
  recs: number[];
  year: number | null;
  votes: number | null;
}
export interface Rated {
  t: RefTitle;
  rating: 1 | 2 | 3 | 4;
}

export const WEIGHT: Record<number, number> = { 4: 2, 3: 1, 2: 0, 1: -2 };

const decadeOf = (year: number | null) => (year === null ? null : Math.floor(year / 10) * 10);

function affinity(T: Rated[], has: (t: RefTitle) => boolean): number {
  const them = T.filter((r) => has(r.t));
  if (!them.length) return 0;
  return them.reduce((s, r) => s + WEIGHT[r.rating], 0) / (them.length + 2);
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function refScore(T: Rated[], x: RefTitle): number {
  const genres = mean(x.genres.map((g) => affinity(T, (t) => t.genres.includes(g))));
  const makers = x.makers.length ? Math.max(...x.makers.map((m) => affinity(T, (t) => t.makers.includes(m)))) : 0;
  const cast = mean(x.cast.slice(0, 5).map((c) => affinity(T, (t) => t.cast.includes(c))));
  const dx = decadeOf(x.year);
  const decade = dx === null ? 0 : affinity(T, (t) => decadeOf(t.year) === dx);
  const recommenders = T.filter((r) => r.t.recs.includes(x.id));
  const recs = recommenders.length ? recommenders.reduce((s, r) => s + WEIGHT[r.rating], 0) / (recommenders.length + 1) : 0;
  return genres + 1.5 * makers + cast + 0.5 * decade + 1.5 * recs;
}

/**
 * AC-56: fifths by tmdb_id % 5; each title scored from the other four; over every pair of a liked (3, 4) and a not
 * liked (1, 2) title, how often the liked one is higher (ties half), and the same by vote count alone.
 */
export function refTest(T: Rated[]): { liked: number; not_liked: number; ours: number | null; popular: number | null; passes: boolean } {
  const scored = T.map((r) => ({ r, score: refScore(T.filter((o) => o.t.id % 5 !== r.t.id % 5), r.t) }));
  const liked = scored.filter((x) => x.r.rating >= 3);
  const notLiked = scored.filter((x) => x.r.rating <= 2);
  const cmp = (a: number, b: number) => (Math.abs(a - b) < 1e-9 ? 0.5 : a > b ? 1 : 0);
  let ours = 0;
  let popular = 0;
  for (const l of liked)
    for (const d of notLiked) {
      ours += cmp(l.score, d.score);
      const lv = l.r.t.votes ?? 0;
      const dv = d.r.t.votes ?? 0;
      popular += lv === dv ? 0.5 : lv > dv ? 1 : 0;
    }
  const pairs = liked.length * notLiked.length;
  const o = pairs ? ours / pairs : null;
  const p = pairs ? popular / pairs : null;
  return { liked: liked.length, not_liked: notLiked.length, ours: o, popular: p, passes: liked.length >= 10 && notLiked.length >= 5 && o !== null && p !== null && o - p >= 0.05 };
}

/** A small deterministic generator, so a fixture is the same on every run. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

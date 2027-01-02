/**
 * A made-up TMDB for tests and the walkthrough: answers `/3/discover/{movie,tv}` and `/3/authentication` the way
 * TMDB's API reference describes them, with invented titles only (no real title, person or rating). No test or role
 * reads a live TMDB answer (PLAN.md, Notes for Builder).
 */
export const GOOD_TOKEN = 'made-up-read-token';

/** An invented list result of a kind, n from 1: "Invented Film 0001" or "Invented Series 0001". */
export function fakeResult(media: 'movie' | 'tv', n: number): Record<string, unknown> {
  const name = `Invented ${media === 'movie' ? 'Film' : 'Series'} ${String(n).padStart(4, '0')}`;
  const date = `199${n % 10}-0${(n % 9) + 1}-15`;
  const common = { id: (media === 'movie' ? 100000 : 200000) + n, poster_path: `/inv${media}${n}.jpg`, original_language: n % 7 === 0 ? 'fr' : 'en', genre_ids: [18, 35], vote_count: 100000 - n, adult: false, overview: 'An invented overview.', popularity: 1.5 };
  return media === 'movie' ? { ...common, title: name, original_title: name, release_date: date } : { ...common, name, original_name: name, first_air_date: date };
}

export interface FakeTmdb {
  fetch: typeof fetch;
  /** Every request's URL and authorization header. */
  calls: { url: string; authorization: string | null }[];
  /** 'ok' answers; 'refused' answers 401; 'down' throws as a lost connection; 'error' answers 500. */
  mode: 'ok' | 'refused' | 'down' | 'error';
  /** Results per kind (20 a page). */
  total: number;
  /** Replaces the results of a page when set. */
  override?: (media: 'movie' | 'tv', page: number) => unknown[] | undefined;
  /** The results of `/3/search/{movie,tv}` for a query (TMDB's list shape); none when unset. */
  search?: (media: 'movie' | 'tv', query: string) => unknown[];
  /** Replaces a title's details answer when it returns something (TMDB's shape, with credits and recommendations). */
  detailsOf?: (media: 'movie' | 'tv', id: number) => Record<string, unknown> | undefined;
  /** When set, a request waits for the promise it returns (a held answer: a slow TMDB, without a clock). */
  hold?: (url: URL) => Promise<void> | undefined;
}

/** An invented search result of a kind with a given id, name and year (TMDB's list shape). */
export function namedResult(media: 'movie' | 'tv', id: number, name: string, year = 1999, over: Record<string, unknown> = {}): Record<string, unknown> {
  const common = { id, poster_path: `/s${id}.jpg`, original_language: 'en', genre_ids: [18], vote_count: 500, adult: false, ...over };
  return media === 'movie' ? { title: name, original_title: name, release_date: `${year}-05-01`, ...common } : { name, original_name: name, first_air_date: `${year}-05-01`, ...common };
}

/**
 * The made-up details of title n (TMDB's shape): a running time, a director (films) or a creator (series), six billed
 * cast members (TMDB's `order` out of step with the list's), and two recommendations of the same kind; `credits` and
 * `recommendations` only when the request appends them. Invented people: ids only, names "Invented Person".
 */
export function fakeDetails(media: 'movie' | 'tv', n: number, total: number, appended: string[] = ['credits', 'recommendations']): Record<string, unknown> {
  const base = media === 'movie' ? 100000 : 200000;
  const out: Record<string, unknown> = media === 'movie'
    ? { runtime: 90 + (n % 40) }
    : { episode_run_time: [40 + (n % 20)], created_by: [{ id: 700000 + (n % 5), name: 'Invented Person' }] };
  if (appended.includes('credits'))
    out.credits = {
      cast: [5, 0, 1, 2, 3, 4].map((order, k) => ({ id: 800000 + ((n + k) % 11), name: 'Invented Person', order })),
      crew: media === 'movie' ? [{ id: 900000 + (n % 7), job: 'Director', name: 'Invented Person' }, { id: 990000 + n, job: 'Writer', name: 'Invented Person' }] : [],
    };
  if (appended.includes('recommendations'))
    out.recommendations = { page: 1, results: [n + 1, n + 2].filter((k) => k <= total).map((k) => ({ ...fakeResult(media, k), id: base + k })) };
  return out;
}

/** A gate for `hold`: `wait` is pending until `open()` is called. */
export function gate(): { wait: Promise<void>; open: () => void } {
  let open = () => undefined as void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

export function fakeTmdb(total = 200): FakeTmdb {
  const f: FakeTmdb = {
    calls: [],
    mode: 'ok',
    total,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const authorization = new Headers(init?.headers).get('authorization');
      f.calls.push({ url, authorization });
      if (f.mode === 'down') throw new TypeError('fetch failed');
      if (f.mode === 'error') return new Response('{"status_message":"Internal error."}', { status: 500 });
      if (authorization !== `Bearer ${GOOD_TOKEN}`) {
        // TMDB's refusal; it echoes nothing of the token, but the test checks the function would not pass it on anyway
        return new Response(JSON.stringify({ status_code: 7, status_message: `Invalid API key: You must be granted a valid key. (${authorization})`, success: false }), { status: 401 });
      }
      if (f.mode === 'refused') return new Response('{"success":false}', { status: 401 });
      const u = new URL(url);
      await f.hold?.(u);
      if (u.pathname === '/3/authentication') return Response.json({ success: true, status_code: 1, status_message: 'Success.' });
      const found = /^\/3\/search\/(movie|tv)$/.exec(u.pathname);
      if (found) {
        const media = found[1] as 'movie' | 'tv';
        const results = f.search?.(media, u.searchParams.get('query') ?? '') ?? [];
        return Response.json({ page: 1, results, total_pages: 1, total_results: results.length });
      }
      const one = /^\/3\/(movie|tv)\/(\d+)$/.exec(u.pathname);
      if (one) {
        // a title's details: genres as objects, as TMDB gives them; an id beyond the made-up list is unknown (404)
        const media = one[1] as 'movie' | 'tv';
        const override = f.detailsOf?.(media, Number(one[2]));
        if (override) return Response.json(override);
        const n = Number(one[2]) - (media === 'movie' ? 100000 : 200000);
        if (n < 1 || n > f.total) return Response.json({ success: false, status_code: 34 }, { status: 404 });
        const { genre_ids: genreIds, ...rest } = fakeResult(media, n) as Record<string, unknown> & { genre_ids: number[] };
        const appended = (u.searchParams.get('append_to_response') ?? '').split(',');
        return Response.json({ ...rest, genres: genreIds.map((id) => ({ id, name: `Genre ${id}` })), ...fakeDetails(media, n, f.total, appended) });
      }
      const m = /^\/3\/discover\/(movie|tv)$/.exec(u.pathname);
      if (!m) return new Response('{}', { status: 404 });
      const media = m[1] as 'movie' | 'tv';
      const page = Number(u.searchParams.get('page') ?? '1');
      const pages = Math.ceil(f.total / 20);
      const lang = u.searchParams.get('with_original_language');
      // each decade its own made-up titles: the 1990s are 1 to total, another decade d starts at (d - 1900) * 100 + 1
      const from = u.searchParams.get(media === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte') ?? '1990';
      const decade = Number(from.slice(0, 4));
      const offset = decade === 1990 ? 0 : (decade - 1900) * 100;
      // with a language, the made-up list holds only the results of that language (every seventh is French)
      const all = Array.from({ length: f.total }, (_, i) => i + 1).filter((n) => !lang || (n % 7 === 0 ? 'fr' : 'en') === lang);
      const results = f.override?.(media, page) ?? all.slice((page - 1) * 20, page * 20).map((n) => fakeResult(media, n + offset));
      return Response.json({ page, results, total_pages: lang ? Math.ceil(all.length / 20) : pages, total_results: lang ? all.length : f.total });
    }) as typeof fetch,
  };
  return f;
}

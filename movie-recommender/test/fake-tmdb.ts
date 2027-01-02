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
      if (u.pathname === '/3/authentication') return Response.json({ success: true, status_code: 1, status_message: 'Success.' });
      const m = /^\/3\/discover\/(movie|tv)$/.exec(u.pathname);
      if (!m) return new Response('{}', { status: 404 });
      const media = m[1] as 'movie' | 'tv';
      const page = Number(u.searchParams.get('page') ?? '1');
      const pages = Math.ceil(f.total / 20);
      const results = f.override?.(media, page) ?? Array.from({ length: 20 }, (_, i) => (page - 1) * 20 + i + 1).filter((n) => n <= f.total).map((n) => fakeResult(media, n));
      return Response.json({ page, results, total_pages: pages, total_results: f.total });
    }) as typeof fetch,
  };
  return f;
}

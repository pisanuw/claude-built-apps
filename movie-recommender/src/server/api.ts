/**
 * The function `api`'s logic (SPEC.md section 5, "Reading files and TMDB"; AC-17, AC-18): a plain function of a
 * request and its dependencies. The deploy rewrites `/api/*` to the function named `api`, so a path arrives as
 * `/api/...` or `/.netlify/functions/api/...`.
 *
 * - `GET /api/health`: 200 `{"status":"ok","tmdb":"ok"}` when TMDB accepts the token, else 503 with `tmdb` equal to
 *   `missing`, `refused` or `unreachable`. The check is remembered for 10 minutes.
 * - `GET /api/titles?kind=movie|tv&decade=1950..2020&page=N[&language=xx]`: 401 without a signed-in token, 400 for
 *   any other parameter or value, 403 to a non-member (the caller's own token asks `my_status`), else the mapped
 *   fields only. `language` is one of the grid's fixed list (AC-28).
 * - `GET /api/titles?kind=movie|tv&list=top&page=1..25` (AC-52): the same, one page of TMDB's 500 most-voted titles of
 *   the kind, which "New for both" stores as well known.
 * - `GET /api/details?kind=movie|tv&ids=1,2,...` (at most 20 ids, AC-36, AC-52): the same 401, 400 and 403, else the
 *   listing fields of those titles, mapped the same way, and their details (running time, directors or creators,
 *   first 5 cast, recommendations), as `{"items":[...],"gone":[...]}`: `gone` holds the ids TMDB no longer knows
 *   (404) or answers with no usable title, which the page records as checked (R4.1-3, D-108); an id whose request
 *   failed is in neither list (D-109), and the call answers 503 only when every request failed or TMDB refused.
 * - `POST /api/search` with the body `{"kind":"movie"|"tv","names":[...]}` (1 to 20 names of 1 to 300 characters,
 *   AC-51): the same 401, 400 and 403, else `{"results":[[...],...]}`, at most 5 mapped results for each name, in the
 *   order of the names. Names come in the body only, never in the address, and no name is logged (AC-45): an
 *   imported name is a viewing history. The body is capped before it is parsed.
 *
 * Nothing here logs, and no answer carries the token or TMDB's reply.
 */
import { checkToken, DECADES, details, discover, MAX_PAGE, search, TmdbError, topList, type TmdbState } from './tmdb';
import { cleanText } from './tmdb';
import { isGridLanguage, MAX_DETAIL_IDS, MAX_INT, MAX_NAME, MAX_SEARCH_NAMES, TOP_PAGES, type Media } from '../core/title';

export interface ApiRequest {
  readonly method: string;
  /** The path, with or without the query. */
  readonly path: string;
  /** The query, when it comes apart from the path (Netlify's event). */
  readonly query?: string;
  readonly headers?: Record<string, string | undefined>;
  /** The body of a POST, as text. */
  readonly body?: string;
}

export interface ApiResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

export type Membership = 'member' | 'not_member' | 'unauthorized' | 'unavailable';

export interface ApiDeps {
  /** The TMDB read token, read when a request needs it. */
  token: () => string | undefined;
  /** fetch for api.themoviedb.org. */
  tmdbFetch: typeof fetch;
  /** Asks the database, with the caller's token, whether they are a member. */
  membership: (accessToken: string) => Promise<Membership>;
  now: () => number;
  /** Where the health check is remembered (one per function instance). */
  health: HealthMemo;
  /** The time limit of one call's TMDB requests (R3.2-3); by default `AbortSignal.timeout(API_DEADLINE_MS)`. */
  deadline?: () => AbortSignal;
  /** The time limit of each TMDB request (R3.2-3); by default `AbortSignal.timeout(TMDB_REQUEST_MS)`. */
  requestLimit?: () => AbortSignal;
}

export interface HealthMemo {
  state?: TmdbState;
  at?: number;
}

export const HEALTH_MEMO_MS = 10 * 60 * 1000;

/**
 * The longest one call waits for TMDB, all its requests together (R3.2-3): Netlify stops a synchronous function after
 * 10 seconds and answers with its own error, so the function gives up first and answers its own 503 with `tmdb`
 * `unreachable`, which the page shows as "Try again".
 */
export const API_DEADLINE_MS = 8_000;

/**
 * The longest one TMDB request may take (R3.2-3), well inside the call's deadline: a search call of 20 names runs at
 * most four rounds of 5, and one slow request ends its call at once with 503 `unreachable`, so the page stops at
 * "Stopped at n of m. Try again" with what it found kept, and goes on from there.
 */
export const TMDB_REQUEST_MS = 3_000;

/**
 * fetch for TMDB that gives up when the call's deadline passes or the request's own limit does, whether the headers
 * or the body are late: the request is aborted and its promise rejects as TMDB unreachable. It resolves only once the
 * whole body has arrived, with a Response holding it.
 */
export function withDeadline(fetchImpl: typeof fetch, deadline: AbortSignal, perRequest: () => AbortSignal = () => AbortSignal.timeout(TMDB_REQUEST_MS)): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    if (deadline.aborted) return Promise.reject(new TmdbError('unreachable'));
    // the two limits as one signal (by hand: AbortSignal.any is missing from some runtimes, jsdom's among them)
    const own = perRequest();
    const both = new AbortController();
    let stop = () => undefined as void;
    const stopped = new Promise<never>((_, reject) => {
      stop = () => {
        both.abort();
        reject(new TmdbError('unreachable'));
      };
      if (own.aborted) stop();
      deadline.addEventListener('abort', stop, { once: true });
      own.addEventListener('abort', stop, { once: true });
    });
    // a fetch that ignores the signal still gives up at the limit; and the body is read inside the limits too, so a
    // body that is slow to arrive is cut off as well (R3.2-3, round 1 of milestone 4): the answer handed on is whole
    const whole = (async () => {
      const res = await Promise.race([fetchImpl(input, { ...init, signal: both.signal }), stopped]);
      const text = await Promise.race([res.text(), stopped]);
      return new Response(res.status === 204 || res.status === 304 ? null : text, { status: res.status, statusText: res.statusText, headers: res.headers });
    })();
    return whole.finally(() => {
      deadline.removeEventListener('abort', stop);
      own.removeEventListener('abort', stop);
    });
  }) as typeof fetch;
}

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  // the function's own answers carry the noindex too, whether or not Netlify applies _headers to them
  'x-robots-tag': 'noindex, nofollow',
};

const json = (status: number, value: unknown, method = 'GET', extra: Record<string, string> = {}): ApiResponse => ({
  status,
  headers: { ...HEADERS, ...extra },
  body: method === 'HEAD' ? '' : JSON.stringify(value),
});

/** The route inside the function: the path without `/api` or `/.netlify/functions/api`, and without a trailing slash. */
export function routeOf(path: string): string {
  const bare = path.split('?')[0].replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '').replace(/^\/api(?=\/|$)/, '');
  return bare.replace(/\/+$/, '') || '/';
}

function queryOf(req: ApiRequest): string {
  if (req.query !== undefined) return req.query;
  const i = req.path.indexOf('?');
  return i >= 0 ? req.path.slice(i + 1) : '';
}

/** The longest query `/api/titles` reads; anything longer is refused before it is parsed. */
export const MAX_QUERY = 200;

/** The parameters of a query: each key once, exactly the required ones and at most the optional ones, or null. */
function paramsOf(query: string, required: string[], optional: string[] = []): URLSearchParams | null {
  if (query.length > MAX_QUERY) return null;
  const q = new URLSearchParams(query);
  const keys = [...q.keys()];
  if (new Set(keys).size !== keys.length) return null;
  if (!required.every((k) => keys.includes(k))) return null;
  if (!keys.every((k) => required.includes(k) || optional.includes(k))) return null;
  return q;
}

/** The parameters of `/api/titles`: kind, decade and page, each once, and an optional language; or kind, `list=top`
 * and a page from 1 to 25, TMDB's most-voted titles of the kind (AC-52); or null. */
export function titleParams(query: string): { kind: Media; decade: number; page: number; language: string | null } | { kind: Media; top: true; page: number } | null {
  const top = paramsOf(query, ['kind', 'list', 'page']);
  if (top) {
    const kind = top.get('kind');
    const page = top.get('page');
    if ((kind !== 'movie' && kind !== 'tv') || top.get('list') !== 'top') return null;
    if (page === null || !/^[1-9]\d?$/.test(page) || Number(page) > TOP_PAGES) return null;
    return { kind, top: true, page: Number(page) };
  }
  const q = paramsOf(query, ['kind', 'decade', 'page'], ['language']);
  if (!q) return null;
  const kind = q.get('kind');
  const decade = q.get('decade');
  const page = q.get('page');
  const language = q.get('language');
  if (kind !== 'movie' && kind !== 'tv') return null;
  if (decade === null || !DECADES.map(String).includes(decade)) return null;
  if (page === null || !/^[1-9]\d{0,2}$/.test(page) || Number(page) > MAX_PAGE) return null;
  if (language !== null && !isGridLanguage(language)) return null;
  return { kind, decade: Number(decade), page: Number(page), language };
}

/** The parameters of `/api/details`: a kind and 1 to 20 distinct ids, or null. */
export function detailParams(query: string): { kind: Media; ids: number[] } | null {
  const q = paramsOf(query, ['kind', 'ids']);
  if (!q) return null;
  const kind = q.get('kind');
  const raw = q.get('ids');
  if (kind !== 'movie' && kind !== 'tv') return null;
  if (raw === null || !/^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(raw)) return null;
  const ids = raw.split(',').map(Number);
  if (ids.length > MAX_DETAIL_IDS || new Set(ids).size !== ids.length || ids.some((n) => n > MAX_INT)) return null;
  return { kind, ids };
}

/** The most TMDB searches one `/api/search` call runs at once (R3.1-8). */
export const SEARCH_PARALLEL = 5;

/** The longest body `/api/search` reads: 20 names of 300 characters, each quote or backslash escaped, fit well inside it. */
export const MAX_SEARCH_BODY = 16_000;

/** The body of `/api/search`: exactly a kind and 1 to 20 names, each 1 to 300 characters once cleaned; or null. */
export function searchParams(text: string | undefined): { kind: Media; names: string[] } | null {
  if (typeof text !== 'string' || text.length > MAX_SEARCH_BODY) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 2 || !keys.includes('kind') || !keys.includes('names')) return null;
  if (o.kind !== 'movie' && o.kind !== 'tv') return null;
  if (!Array.isArray(o.names) || o.names.length < 1 || o.names.length > MAX_SEARCH_NAMES) return null;
  const names: string[] = [];
  for (const n of o.names) {
    if (typeof n !== 'string') return null;
    const c = cleanText(n);
    const len = Array.from(c).length;
    if (len < 1 || len > MAX_NAME) return null;
    names.push(c);
  }
  return { kind: o.kind, names };
}

/** The bearer token of a request, or null. */
export function bearerOf(headers: Record<string, string | undefined> | undefined): string | null {
  let value: string | undefined;
  for (const [k, v] of Object.entries(headers ?? {})) if (k.toLowerCase() === 'authorization') value = v;
  const m = /^Bearer ([A-Za-z0-9._~+/=-]{1,4096})$/.exec(value ?? '');
  return m ? m[1] : null;
}

async function health(deps: ApiDeps): Promise<TmdbState> {
  const memo = deps.health;
  const now = deps.now();
  if (memo.state && memo.at !== undefined && now - memo.at < HEALTH_MEMO_MS) return memo.state;
  const state = await checkToken(deps.token(), deps.tmdbFetch);
  memo.state = state;
  memo.at = now;
  return state;
}

export async function handle(req: ApiRequest, given: ApiDeps): Promise<ApiResponse> {
  const route = routeOf(req.path);
  const deadline = given.deadline ? given.deadline() : AbortSignal.timeout(API_DEADLINE_MS);
  const deps: ApiDeps = { ...given, tmdbFetch: withDeadline(given.tmdbFetch, deadline, given.requestLimit) };
  const method = req.method.toUpperCase();
  if (route === '/health') {
    if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'method_not_allowed' }, method, { allow: 'GET, HEAD' });
    const state = await health(deps);
    return state === 'ok' ? json(200, { status: 'ok', tmdb: 'ok' }, method) : json(503, { status: 'error', tmdb: state }, method);
  }
  if (route === '/titles' || route === '/details') {
    if (method !== 'GET') return json(405, { error: 'method_not_allowed' }, method, { allow: 'GET' });
    const token = bearerOf(req.headers);
    if (!token) return json(401, { error: 'sign_in' });
    const query = queryOf(req);
    const listing = route === '/titles' ? titleParams(query) : null;
    const byId = route === '/details' ? detailParams(query) : null;
    if (!listing && !byId) return json(400, { error: 'bad_request' });
    const who = await deps.membership(token);
    if (who === 'unauthorized') return json(401, { error: 'sign_in' });
    if (who === 'not_member') return json(403, { error: 'not_member' });
    if (who === 'unavailable') return json(503, { error: 'unavailable' });
    try {
      const body = listing
        ? 'top' in listing
          ? await topList(listing.kind, listing.page, deps.token(), deps.tmdbFetch)
          : await discover(listing.kind, listing.decade, listing.page, deps.token(), deps.tmdbFetch, listing.language)
        : await details(byId!.kind, byId!.ids, deps.token(), deps.tmdbFetch);
      // The browser may keep the answer a day at most, and no shared cache at all (SPEC.md section 6, TMDB's terms).
      return json(200, body, 'GET', { 'cache-control': 'private, max-age=86400' });
    } catch (e) {
      if (e instanceof TmdbError) return json(503, { error: 'tmdb', tmdb: e.state });
      return json(503, { error: 'tmdb', tmdb: 'unreachable' });
    }
  }
  if (route === '/search') {
    if (method !== 'POST') return json(405, { error: 'method_not_allowed' }, method, { allow: 'POST' });
    const token = bearerOf(req.headers);
    if (!token) return json(401, { error: 'sign_in' });
    const asked = searchParams(req.body);
    if (!asked) return json(400, { error: 'bad_request' });
    const who = await deps.membership(token);
    if (who === 'unauthorized') return json(401, { error: 'sign_in' });
    if (who === 'not_member') return json(403, { error: 'not_member' });
    if (who === 'unavailable') return json(503, { error: 'unavailable' });
    try {
      // at most SEARCH_PARALLEL of TMDB's searches at a time, so one call is not a burst of 20 (R3.1-8)
      const results: Awaited<ReturnType<typeof search>>[] = [];
      for (let i = 0; i < asked.names.length; i += SEARCH_PARALLEL) {
        results.push(...(await Promise.all(asked.names.slice(i, i + SEARCH_PARALLEL).map((n) => search(asked.kind, n, deps.token(), deps.tmdbFetch)))));
      }
      return json(200, { results }, 'POST');
    } catch (e) {
      if (e instanceof TmdbError) return json(503, { error: 'tmdb', tmdb: e.state });
      return json(503, { error: 'tmdb', tmdb: 'unreachable' });
    }
  }
  return json(404, { error: 'not_found' }, method);
}

/**
 * Membership through the Data API with the caller's own token: `my_status` answers `member`. A token Supabase
 * refuses is `unauthorized` (401 to the page); a database that cannot be reached is `unavailable`.
 */
export function membershipVia(supabaseUrl: string, anonKey: string, fetchImpl: typeof fetch, schema = 'app_movie_recommender') {
  return async (accessToken: string): Promise<Membership> => {
    if (!supabaseUrl || !anonKey) return 'unavailable';
    let res: Response;
    try {
      res = await fetchImpl(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/my_status`, {
        method: 'POST',
        headers: { apikey: anonKey, authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', 'content-profile': schema, accept: 'application/json' },
        body: '{}',
      });
    } catch {
      return 'unavailable';
    }
    if (res.status === 401 || res.status === 403) return 'unauthorized';
    if (!res.ok) return 'unavailable';
    const text = await res.text();
    if (text.length > 10_000) return 'unavailable';
    try {
      const body = JSON.parse(text) as { ok?: unknown; member?: unknown };
      if (body?.ok !== true) return 'unavailable';
      return body.member === true ? 'member' : 'not_member';
    } catch {
      return 'unavailable';
    }
  };
}

/**
 * The function `api`'s logic (SPEC.md section 5, "Reading files and TMDB"; AC-17, AC-18): a plain function of a
 * request and its dependencies. The deploy rewrites `/api/*` to the function named `api`, so a path arrives as
 * `/api/...` or `/.netlify/functions/api/...`.
 *
 * - `GET /api/health`: 200 `{"status":"ok","tmdb":"ok"}` when TMDB accepts the token, else 503 with `tmdb` equal to
 *   `missing`, `refused` or `unreachable`. The check is remembered for 10 minutes.
 * - `GET /api/titles?kind=movie|tv&decade=1990&page=N`: 401 without a signed-in token, 400 for any other parameter or
 *   value, 403 to a non-member (the caller's own token asks `my_status`), else the mapped fields only.
 *
 * Nothing here logs, and no answer carries the token or TMDB's reply.
 */
import { checkToken, DECADES, discover, MAX_PAGE, TmdbError, type TmdbState } from './tmdb';
import type { Media } from '../core/title';

export interface ApiRequest {
  readonly method: string;
  /** The path, with or without the query. */
  readonly path: string;
  /** The query, when it comes apart from the path (Netlify's event). */
  readonly query?: string;
  readonly headers?: Record<string, string | undefined>;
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
}

export interface HealthMemo {
  state?: TmdbState;
  at?: number;
}

export const HEALTH_MEMO_MS = 10 * 60 * 1000;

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

/** The three parameters of `/api/titles`, each once and nothing else, or null. */
export function titleParams(query: string): { kind: Media; decade: number; page: number } | null {
  if (query.length > MAX_QUERY) return null;
  const q = new URLSearchParams(query);
  const keys = [...q.keys()];
  if (keys.length !== 3 || new Set(keys).size !== 3) return null;
  const kind = q.get('kind');
  const decade = q.get('decade');
  const page = q.get('page');
  if (kind !== 'movie' && kind !== 'tv') return null;
  if (decade === null || !DECADES.map(String).includes(decade)) return null;
  if (page === null || !/^[1-9]\d{0,2}$/.test(page) || Number(page) > MAX_PAGE) return null;
  return { kind, decade: Number(decade), page: Number(page) };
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

export async function handle(req: ApiRequest, deps: ApiDeps): Promise<ApiResponse> {
  const route = routeOf(req.path);
  const method = req.method.toUpperCase();
  if (route === '/health') {
    if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'method_not_allowed' }, method, { allow: 'GET, HEAD' });
    const state = await health(deps);
    return state === 'ok' ? json(200, { status: 'ok', tmdb: 'ok' }, method) : json(503, { status: 'error', tmdb: state }, method);
  }
  if (route === '/titles') {
    if (method !== 'GET') return json(405, { error: 'method_not_allowed' }, method, { allow: 'GET' });
    const token = bearerOf(req.headers);
    if (!token) return json(401, { error: 'sign_in' });
    const params = titleParams(queryOf(req));
    if (!params) return json(400, { error: 'bad_request' });
    const who = await deps.membership(token);
    if (who === 'unauthorized') return json(401, { error: 'sign_in' });
    if (who === 'not_member') return json(403, { error: 'not_member' });
    if (who === 'unavailable') return json(503, { error: 'unavailable' });
    try {
      const page = await discover(params.kind, params.decade, params.page, deps.token(), deps.tmdbFetch);
      // The browser may keep the answer a day at most, and no shared cache at all (SPEC.md section 6, TMDB's terms).
      return json(200, page, 'GET', { 'cache-control': 'private, max-age=86400' });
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

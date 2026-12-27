/**
 * The function `api`'s logic (SPEC section 6; AC-19, AC-38): a plain function of a request and a store. The deploy
 * rewrites all of `/api/*` to the function named `api`, so a path arrives as `/api/...` or
 * `/.netlify/functions/api/...`. `GET /api/health` answers `{"status":"ok"}` with no database call; `GET` and `POST
 * /api/answers` are src/server/answers.ts; every other path gets a 404 in JSON. No header is read, so
 * `Authorization` is ignored.
 */
import { getAnswers, postAnswer, StoreUnavailable, type AnswersOutcome, type AnswerStore } from './answers';

export interface ApiRequest {
  readonly method: string;
  /** The path, with or without the query. */
  readonly path: string;
  /** The query, when it comes apart from the path (Netlify's event). */
  readonly query?: string;
  readonly body?: string | null;
}

export interface ApiResponse {
  readonly status: number;
  readonly headers: Record<string, string>;
  readonly body: string;
}

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

const json = (status: number, value: unknown, method = 'GET'): ApiResponse => ({
  status,
  headers: { ...HEADERS },
  body: method === 'HEAD' ? '' : JSON.stringify(value),
});

/** The route inside the function: the path without `/api` or `/.netlify/functions/api`, and without a trailing slash. */
export function routeOf(path: string): string {
  const bare = path.split('?')[0].replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '').replace(/^\/api(?=\/|$)/, '');
  return bare.replace(/\/+$/, '') || '/';
}

const notAllowed = (allow: string): ApiResponse => ({ ...json(405, { error: 'method_not_allowed' }), headers: { ...HEADERS, allow } });

function queryOf(req: ApiRequest): URLSearchParams {
  if (req.query !== undefined) return new URLSearchParams(req.query);
  const i = req.path.indexOf('?');
  return new URLSearchParams(i >= 0 ? req.path.slice(i + 1) : '');
}

/**
 * Answers one request. `store` is asked for only by `/api/answers`, so the health route never touches the database.
 */
export async function handle(req: ApiRequest, store: () => AnswerStore): Promise<ApiResponse> {
  const route = routeOf(req.path);
  const method = req.method.toUpperCase();
  if (route === '/health') {
    if (method === 'GET' || method === 'HEAD') return json(200, { status: 'ok' }, method);
    return notAllowed('GET, HEAD');
  }
  if (route === '/answers') {
    if (method !== 'GET' && method !== 'POST') return notAllowed('GET, POST');
    let out: AnswersOutcome;
    try {
      out = method === 'POST' ? await postAnswer(req.body ?? '', store()) : await getAnswers(queryOf(req), store());
    } catch (e) {
      if (!(e instanceof StoreUnavailable)) throw e;
      out = { status: 503, body: { error: 'unavailable' } };
    }
    const res = json(out.status, out.body);
    // A GET may be cached for 60 seconds (SPEC section 6), but only by the browser (`private`): a shared cache on the
    // way could hand a player, just after their first answer, a copy without it (R1b.1-1 b). A POST's answer is the
    // player's own.
    if (method === 'GET' && out.status === 200) return { ...res, headers: { ...res.headers, 'cache-control': 'private, max-age=60' } };
    return res;
  }
  return json(404, { error: 'not_found' }, method);
}

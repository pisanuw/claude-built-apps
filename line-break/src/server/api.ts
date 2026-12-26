/**
 * The function `api`'s logic (SPEC section 6; AC-38): a plain function of a request. The deploy rewrites all of
 * `/api/*` to the function named `api`, so a path arrives as `/api/...` or `/.netlify/functions/api/...`. Milestone
 * 1a answers `GET /api/health` with `{"status":"ok"}` and no database call; every other path gets a 404 in JSON.
 * Milestone 1b adds `/api/answers` here (AC-19). `Authorization` is never read.
 */
export interface ApiRequest {
  readonly method: string;
  readonly path: string;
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

export function handle(req: ApiRequest): ApiResponse {
  const route = routeOf(req.path);
  const method = req.method.toUpperCase();
  if (route === '/health') {
    if (method === 'GET' || method === 'HEAD') return json(200, { status: 'ok' }, method);
    return { ...json(405, { error: 'method_not_allowed' }), headers: { ...HEADERS, allow: 'GET, HEAD' } };
  }
  return json(404, { error: 'not_found' }, method);
}

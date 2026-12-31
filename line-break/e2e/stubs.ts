/**
 * auth.hintwise.org for the live build's Playwright steps (milestone 3): sign-in cannot finish off hintwise.org, so
 * it is mocked, as the template does. Google's round trip (`/auth/v1/authorize` sends the browser back with
 * `?code=fake`, and the PKCE exchange answers a session), the emailed link (`/auth/v1/verify` answers a session), the
 * user and sign-out are stubs; the Data API is test/pglite-data.ts over PGlite holding 0001, so row level security,
 * the grants and the functions decide. brick-by-constraint's e2e/stubs.ts is the pattern.
 */
import type { BrowserContext, Route } from '@playwright/test';
import { DataApi } from '../test/pglite-data';

export interface Person {
  readonly id: string;
  readonly email: string;
  readonly aud: string;
  readonly role: string;
  readonly app_metadata: Record<string, unknown>;
  readonly user_metadata: Record<string, unknown>;
  readonly created_at: string;
}

export const ANN: Person = {
  id: '00000000-0000-4000-8000-0000000000aa',
  email: 'ann@example.com',
  aud: 'authenticated',
  role: 'authenticated',
  app_metadata: { provider: 'google' },
  user_metadata: { full_name: 'Ann Example' },
  created_at: '2026-12-01T00:00:00Z',
};
export const BOB: Person = { ...ANN, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com', user_metadata: { full_name: 'Bob Example' } };

function jwt(exp: number, user: Person): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp, email: user.email })}.c2ln`;
}

export function session(user: Person) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: jwt(exp, user), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `refresh-${user.id}`, user };
}

export const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, DELETE, PATCH, OPTIONS' };

/** The person a bearer token names (the stubs' tokens are unsigned). */
function personOf(authorization: string | undefined): Person | null {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec(authorization ?? '');
  try {
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : undefined;
    return sub === BOB.id ? BOB : sub === ANN.id ? ANN : null;
  } catch {
    return null;
  }
}

export interface Backend {
  readonly rest: DataApi;
  /** Who the next Google round trip or emailed link signs in. */
  who: Person;
  /** Every auth request, as "METHOD path". */
  readonly auth: string[];
}

/** Starts the stand-in database (once a worker; `reset` empties it between steps). */
export async function backend(): Promise<Backend> {
  const rest = await DataApi.start();
  await rest.d.addUser(ANN.id, ANN.email, 'Ann Example');
  await rest.d.addUser(BOB.id, BOB.email, 'Bob Example');
  return { rest, who: ANN, auth: [] };
}

export async function reset(b: Backend): Promise<void> {
  await b.rest.d.db.exec('delete from app_line_break.progress; delete from app_line_break.rules; delete from app_line_break.people; delete from platform.admins;');
  b.rest.failing = null;
  b.rest.seen.length = 0;
  b.auth.length = 0;
  b.who = ANN;
}

/** Answers auth.hintwise.org and Turnstile's host for every page of the context. */
export async function serve(context: BrowserContext, b: Backend): Promise<void> {
  await context.route('https://challenges.cloudflare.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (u.pathname.startsWith('/rest/v1/')) {
      const r = await b.rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
      if (r === 'network-error') return route.abort('connectionfailed');
      return route.fulfill({ status: r.status, headers: { ...r.headers, ...CORS }, body: r.body });
    }
    b.auth.push(`${req.method()} ${u.pathname}`);
    // The platform's sign-in-link function (the emailed code): sent with a code, and any typed code wrong.
    if (u.pathname === '/functions/v1/sign-in-link') {
      const body = JSON.parse(req.postData() ?? '{}') as { action?: string };
      return route.fulfill({ json: body.action === 'verify' ? { status: 'wrong', left: 4 } : { status: 'sent', withCode: true }, headers: CORS });
    }
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` } });
    if (u.pathname === '/auth/v1/token' || u.pathname === '/auth/v1/verify') return route.fulfill({ json: session(b.who), headers: CORS });
    if (u.pathname.startsWith('/auth/v1/user')) {
      const p = personOf(await req.headerValue('authorization') ?? undefined);
      return p ? route.fulfill({ json: p, headers: CORS }) : route.fulfill({ status: 401, json: { message: 'no session' }, headers: CORS });
    }
    if (u.pathname.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 404, json: { message: 'not stubbed' }, headers: CORS });
  });
}

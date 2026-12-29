/**
 * auth.hintwise.org as the page uses it, for vitest and Playwright: the Data API is test/pglite-rest.ts over migration
 * 0001; the sign-in pieces answer as Supabase Auth does for the calls supabase-js makes (the user, a refresh, the
 * PKCE exchange of Google's return, the emailed link's `verify`, sign-out), and the platform's sign-in-link function
 * answers the emailed code. Sign-in itself cannot finish off hintwise.org (BUILD_ROUTINE.md), so this stands in for it.
 * Tokens are unsigned JWTs naming the person (`tokenFor`); the stand-in trusts them.
 */
import { PgRest, subjectOf, tokenFor, type RestRequest, type RestResponse } from './pglite-rest';

export interface Person {
  id: string;
  email: string;
  name: string;
}

export const ANN: Person = { id: '00000000-0000-4000-8000-0000000000a1', email: 'ann@example.com', name: 'Ann Example' };
export const BOB: Person = { id: '00000000-0000-4000-8000-0000000000b2', email: 'bob@example.com', name: 'Bob Example' };
export const ADA: Person = { id: '00000000-0000-4000-8000-0000000000ad', email: 'ada@hintwise.org', name: 'Ada Admin' };

export const URL_ = 'https://auth.hintwise.org';
export const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
/** supabase-js's storage key for auth.hintwise.org. */
export const STORAGE_KEY = 'sb-auth-auth-token';
/** The code the stand-in's sign-in-link accepts. */
export const GOOD_CODE = '123456';

export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, PATCH, OPTIONS',
  'access-control-expose-headers': '*',
};

export function userJson(p: Person) {
  return {
    id: p.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: p.email,
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: p.name },
    created_at: '2026-12-01T00:00:00Z',
  };
}

/** A session for `p`, as Auth answers it. */
export function sessionFor(p: Person) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: tokenFor(p.id, p.email), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `r-${p.id}`, user: userJson(p) };
}

export class Hub {
  readonly people = new Map<string, Person>();
  /** Who Google's next return signs in (the PKCE exchange). */
  google: Person | null = null;
  /** token_hash of an emailed link or code → its person. */
  readonly links = new Map<string, Person>();
  /** Every call to the sign-in pieces, as "METHOD path". */
  readonly authCalls: string[] = [];

  private constructor(readonly rest: PgRest) {}

  static async start(people: Person[] = [ANN, BOB, ADA]): Promise<Hub> {
    const hub = new Hub(await PgRest.start());
    for (const p of people) await hub.add(p);
    return hub;
  }

  async add(p: Person): Promise<void> {
    this.people.set(p.id, p);
    await this.rest.addUser(p.id, p.email, p.name);
  }

  /** An emailed link for `p`: its token_hash. */
  linkFor(p: Person): string {
    const hash = `h-${p.id.slice(-4)}-${this.links.size}`;
    this.links.set(hash, p);
    return hash;
  }

  /** The number of record_visit() calls each person made. */
  visits(p: Person): number {
    return this.rest.log.filter((e) => e.path.endsWith('/rpc/record_visit') && e.who === p.id).length;
  }

  async handle(req: RestRequest): Promise<RestResponse> {
    const u = new URL(req.url);
    const json = { 'content-type': 'application/json' };
    const ok = (body: unknown, status = 200): RestResponse => ({ status, headers: json, body: JSON.stringify(body) });
    if (req.method === 'OPTIONS') return { status: 204, headers: {}, body: '' };
    if (u.pathname.startsWith('/rest/v1/')) return this.rest.handle(req);
    this.authCalls.push(`${req.method} ${u.pathname}`);
    const body = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    const authz = Object.entries(req.headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
    if (u.pathname === '/auth/v1/user') {
      const p = this.people.get(subjectOf(authz) ?? '');
      return p ? ok(userJson(p)) : ok({ code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' }, 401);
    }
    if (u.pathname === '/auth/v1/logout') return { status: 204, headers: {}, body: '' };
    if (u.pathname === '/auth/v1/token') {
      const grant = u.searchParams.get('grant_type');
      if (grant === 'refresh_token') {
        const p = this.people.get(String(body.refresh_token ?? '').replace(/^r-/, ''));
        return p ? ok(sessionFor(p)) : ok({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
      }
      if (grant === 'pkce' && this.google) {
        const p = this.google;
        this.google = null;
        return ok(sessionFor(p));
      }
      return ok({ code: 400, error_code: 'flow_state_not_found', msg: 'invalid flow state' }, 400);
    }
    if (u.pathname === '/auth/v1/verify') {
      const p = this.links.get(String(body.token_hash ?? ''));
      if (!p) return ok({ code: 403, error_code: 'otp_expired', msg: 'Email link is invalid or has expired' }, 403);
      this.links.delete(String(body.token_hash));
      return ok(sessionFor(p));
    }
    if (u.pathname === '/auth/v1/authorize') {
      return { status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=fake` }, body: '' };
    }
    if (u.pathname === '/functions/v1/sign-in-link') {
      const email = String(body.email ?? '').toLowerCase();
      const p = [...this.people.values()].find((x) => x.email === email);
      if (body.action === 'verify') {
        if (!p || body.code !== GOOD_CODE) return ok({ status: 'wrong', left: 4 });
        return ok({ status: 'verified', tokenHash: this.linkFor(p) });
      }
      return ok({ status: 'sent', withCode: true });
    }
    return ok({ code: 404, msg: 'not found' }, 404);
  }

  /** A fetch for supabase-js (`global.fetch`), answering from this stand-in. */
  fetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      const headers: Record<string, string> = {};
      h.forEach((v, k) => (headers[k] = v));
      const body = typeof init?.body === 'string' ? init.body : null;
      const r = await this.handle({ method: init?.method ?? 'GET', url, headers, body });
      return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
    }) as typeof fetch;
  }
}

/**
 * A small stand-in for Supabase's Data API (PostgREST) over PGlite holding every migration, for the requests the page
 * and the function make: `POST /rest/v1/rpc/<function>` with the arguments by name, and `GET /rest/v1/<table>` with
 * `eq` filters. Each request runs in its own transaction as `authenticated` with the bearer token's `sub` in
 * `request.jwt.claims`, or as `anon` for the anon key, so the grants, row level security and the functions decide as
 * on the live service. A token that is no JWT is PostgREST's 401 (PGRST301); a privilege error is 401 for anon and
 * 403 for a person, as PostgREST answers. share-a-deck's test/pglite-rest.ts is the pattern.
 * Used by the function's tests, the page's tests (through supabase-js) and the Playwright walkthrough.
 */
import { PGlite } from '@electric-sql/pglite';
import { applyAll, S as SCHEMA, STAND_IN, wrap, type Db } from './db';

export interface RestRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}
export interface RestResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** The token's claims, read without checking the signature (the stand-in trusts its own tests), or null. */
export function claimsOf(authorization: string | undefined): { sub?: string; role?: string } | null {
  const m = /^Bearer (.+)$/i.exec(authorization ?? '');
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { sub?: string; role?: string };
  } catch {
    return null;
  }
}

/** A token for `sub` in the shape Supabase's are read in (the signature is not checked here). */
export function tokenFor(sub: string, email = `${sub.slice(-4)}@example.com`, exp = Math.floor(Date.now() / 1000) + 3600): string {
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', email, exp })}.c2ln`;
}

export const ANON_TOKEN = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'anon', iss: 'supabase' })}.c2ln`;

export class PgRest {
  readonly db: PGlite;
  readonly d: Db;
  /** Every request, for tests that check what was sent. */
  readonly calls: { url: string; method: string; headers: Record<string, string>; body: unknown; who: string | null }[] = [];
  /** A hook that can hold a request until its promise settles (a request in flight across a change of person). */
  hold?: (fn: string, who: string | null) => Promise<void> | void;
  /** The same, after the database has answered: the answer, read then, arrives late (an answer older than a change). */
  holdAnswer?: (fn: string, who: string | null) => Promise<void> | void;
  /** When set, every request fails as a lost connection would. */
  down = false;

  private constructor(db: PGlite) {
    this.db = db;
    this.d = wrap(db);
  }

  static async start(): Promise<PgRest> {
    const db = new PGlite();
    await db.exec(STAND_IN);
    await applyAll(db);
    return new PgRest(db);
  }

  addUser(id: string, opts: { email?: string; name?: string; meta?: Record<string, unknown> } = {}): Promise<void> {
    return this.d.addUser(id, opts);
  }

  makeAdmin(id: string): Promise<void> {
    return this.d.makeAdmin(id);
  }

  su<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<R[]> {
    return this.d.su<R>(sql, params);
  }

  /** Calls a function by argument names as `who`, as the Data API would. */
  async rpc<R = Record<string, unknown>>(who: string, fn: string, args: Record<string, unknown> = {}): Promise<R> {
    const r = await this.handle({ method: 'POST', url: `https://stand-in.test/rest/v1/rpc/${fn}`, headers: { authorization: `Bearer ${tokenFor(who)}`, 'content-profile': SCHEMA }, body: JSON.stringify(args) });
    return JSON.parse(r.body) as R;
  }

  /** A pair: `a` (an admin, the starter) and `b`, joined through an invitation. */
  async pair(a: string, b: string, names: [string, string] = ['Person A', 'Person B']): Promise<void> {
    await this.addUser(a, { name: names[0], email: `${names[0].toLowerCase().replace(/\s+/g, '.')}@example.com` });
    await this.makeAdmin(a);
    await this.addUser(b, { name: names[1], email: `${names[1].toLowerCase().replace(/\s+/g, '.')}@example.com` });
    await this.rpc(a, 'start_group', { p_me: a });
    const inv = await this.rpc<{ code: string }>(a, 'create_invite', { p_me: a });
    const ok = await this.rpc<{ ok: boolean }>(b, 'accept_invite', { p_me: b, p_code: inv.code });
    if (!ok.ok) throw new Error('pairing failed');
  }

  async handle(req: RestRequest): Promise<RestResponse> {
    const u = new URL(req.url);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = v;
    const json = { 'content-type': 'application/json' };
    const out = (status: number, value: unknown): RestResponse => ({ status, headers: json, body: JSON.stringify(value) });
    if (req.method === 'OPTIONS') return { status: 204, headers: {}, body: '' };
    const claims = claimsOf(headers.authorization);
    const who = claims?.role === 'authenticated' && typeof claims.sub === 'string' ? claims.sub : null;
    const body = req.body ? (JSON.parse(req.body) as unknown) : null;
    const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(u.pathname);
    this.calls.push({ url: req.url, method: req.method, headers, body, who });
    if (this.down) throw new TypeError('fetch failed');
    if (!m) return out(404, { code: 'PGRST125', message: 'Invalid path specified in request URL' });
    await this.hold?.(m[2], who);
    if (headers.authorization && !claims) return out(401, { code: 'PGRST301', message: 'No suitable key or wrong key type' });
    const profile = headers['content-profile'] ?? headers['accept-profile'] ?? SCHEMA;
    if (profile !== SCHEMA) return out(406, { code: 'PGRST106', message: `The schema must be ${SCHEMA}` });
    if (who) await this.addUser(who);
    try {
      const result = await this.db.transaction(async (tx) => {
        await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
        if (m[1]) {
          if (req.method !== 'POST') throw Object.assign(new Error('rpc needs POST here'), { code: 'PGRST100' });
          const found = await tx.query(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = $2`, [SCHEMA, m[2]]);
          if (!found.rows.length || m[2].startsWith('_')) throw Object.assign(new Error(`Could not find the function ${SCHEMA}.${m[2]}`), { code: 'PGRST202' });
          const args = body && typeof body === 'object' ? Object.entries(body as Record<string, unknown>) : [];
          const values: unknown[] = [];
          const list = args.map(([k, v]) => {
            if (!IDENT.test(k)) throw Object.assign(new Error('bad argument name'), { code: 'PGRST100' });
            values.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
            return `${k} => $${values.length}`;
          });
          return (await tx.query<{ r: unknown }>(`select ${SCHEMA}.${m[2]}(${list.join(', ')}) as r`, values)).rows[0]?.r ?? null;
        }
        if (req.method !== 'GET') throw Object.assign(new Error('only reads of tables here'), { code: 'PGRST100' });
        const values: unknown[] = [];
        const where: string[] = [];
        for (const [k, v] of u.searchParams) {
          if (k === 'select') continue;
          if (!IDENT.test(k) || !v.startsWith('eq.')) throw Object.assign(new Error('unsupported filter'), { code: 'PGRST100' });
          values.push(v.slice(3));
          where.push(`"${k}"::text = $${values.length}`);
        }
        return (await tx.query(`select * from ${SCHEMA}."${m[2]}"${where.length ? ` where ${where.join(' and ')}` : ''}`, values)).rows;
      });
      await this.holdAnswer?.(m[2], who);
      return out(200, result);
    } catch (e) {
      const err = e as { code?: string; message?: string };
      const code = err.code ?? 'PGRST000';
      const status = code === '42501' ? (who ? 403 : 401) : code === 'PGRST202' ? 404 : 400;
      return out(status, { code, message: err.message ?? 'error', details: null, hint: null });
    }
  }

  /** A fetch answering from this stand-in (supabase-js's `global.fetch`, or the function's). */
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

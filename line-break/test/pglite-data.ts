/**
 * A stand-in for Supabase's Data API (PostgREST) over PGlite holding migration 0001, for the requests a signed-in
 * page makes (src/lib/account-api.ts): select with `eq` filters, `order` and `limit`; insert, and upsert with
 * `on_conflict` and `Prefer: resolution=merge-duplicates`; update and delete; and calls of the schema's functions.
 * Each request runs in its own transaction as `authenticated` with the bearer token's `sub` in `request.jwt.claims`,
 * or as `anon`, so row level security, the grants and the triggers decide, as on the live service.
 * `platform.ensure_profile` (the sign-in panel's call) is answered with nothing.
 *
 * brick-by-constraint's test/pglite-rest.ts is the pattern; this one uses test/db.ts's database and adds the upsert.
 * Used by test/account-api.test.ts and the Playwright steps of milestone 3 (e2e/m3.spec.ts). test/pglite-rest.ts
 * stays the function's own (RPC only, as anon).
 */
import { startDb, S, type Db } from './db';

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

function ident(name: string): string {
  if (!IDENT.test(name)) throw Object.assign(new Error(`bad name ${name}`), { code: 'PGRST100' });
  return `"${name}"`;
}

/** The token's subject, read without checking the signature (the stand-in trusts its own tests). */
export function subjectOf(authorization: string | undefined): string | null {
  const m = /^Bearer (.+)$/i.exec(authorization ?? '');
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { sub?: unknown; role?: unknown };
    return claims.role === 'authenticated' && typeof claims.sub === 'string' ? claims.sub : null;
  } catch {
    return null;
  }
}

/** A token for `sub` in the shape Supabase's are read in (the signature is not checked here). */
export function tokenFor(sub: string, email = `${sub.slice(-4)}@example.com`): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', email, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`;
}

const value = (v: unknown) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

function filters(params: URLSearchParams, values: unknown[]): string {
  const parts: string[] = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
    const [op, ...rest] = v.split('.');
    const val = rest.join('.');
    if (op === 'eq') {
      values.push(val);
      parts.push(`${ident(k)}::text = $${values.length}`);
    } else if (op === 'is' && val === 'null') parts.push(`${ident(k)} is null`);
    else throw Object.assign(new Error(`unsupported filter ${k}=${v}`), { code: 'PGRST100' });
  }
  return parts.length ? ` where ${parts.join(' and ')}` : '';
}

function columns(select: string | null): string {
  if (!select || select === '*') return '*';
  return select
    .split(',')
    .map((c) => ident(c.trim()))
    .join(', ');
}

function orderBy(order: string | null): string {
  if (!order) return '';
  return ` order by ${order
    .split(',')
    .map((o) => {
      const [col, dir] = o.split('.');
      return `${ident(col)} ${dir === 'desc' ? 'desc' : 'asc'}`;
    })
    .join(', ')}`;
}

function statusFor(code: string): number {
  if (code === '42501') return 403;
  if (code === '23505') return 409;
  return 400;
}

export class DataApi {
  /** Every request, as "METHOD path?query", for tests that check what the page asked. */
  readonly seen: string[] = [];
  /** Every request body, with its path. */
  readonly bodies: { path: string; body: unknown }[] = [];
  /** When set, a request whose "METHOD path" matches fails as a lost connection does (the page's retry steps). */
  failing: RegExp | null = null;

  private constructor(readonly d: Db) {}

  static async start(): Promise<DataApi> {
    return new DataApi(await startDb());
  }

  async handle(req: RestRequest): Promise<RestResponse | 'network-error'> {
    const u = new URL(req.url);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = v;
    const json = { 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') return { status: 204, headers: {}, body: '' };
    this.seen.push(`${req.method} ${u.pathname}${u.search}`);
    if (this.failing?.test(`${req.method} ${u.pathname}`)) return 'network-error';
    const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(u.pathname);
    if (!m) return { status: 404, headers: json, body: JSON.stringify({ code: 'PGRST404', message: 'Not found' }) };
    const profile = headers['accept-profile'] ?? headers['content-profile'] ?? S;
    if (profile === 'platform' && m[1] && m[2] === 'ensure_profile') return { status: 204, headers: {}, body: '' };
    if (profile !== S) return { status: 406, headers: json, body: JSON.stringify({ code: 'PGRST106', message: `The schema must be ${S}` }) };
    const who = subjectOf(headers.authorization);
    if (who) await this.d.addUser(who);
    const body = req.body ? (JSON.parse(req.body) as unknown) : null;
    this.bodies.push({ path: u.pathname, body });
    try {
      const out = await this.d.db.transaction(async (tx) => {
        await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
        const values: unknown[] = [];
        const p = u.searchParams;
        if (m[1]) {
          const args = body && typeof body === 'object' ? Object.entries(body as Record<string, unknown>) : [];
          const list = args.map(([k, v]) => {
            values.push(value(v));
            return `${ident(k)} => $${values.length}`;
          });
          const r = await tx.query<{ r: unknown }>(`select ${S}.${ident(m[2])}(${list.join(', ')}) as r`, values);
          return { kind: 'scalar' as const, rows: [r.rows[0]?.r ?? null] };
        }
        const table = `${S}.${ident(m[2])}`;
        const sel = columns(p.get('select'));
        if (req.method === 'GET') {
          let sql = `select ${sel} from ${table}${filters(p, values)}${orderBy(p.get('order'))}`;
          const limit = Number(p.get('limit'));
          if (Number.isInteger(limit) && limit > 0) sql += ` limit ${limit}`;
          return { kind: 'rows' as const, rows: (await tx.query(sql, values)).rows };
        }
        const returning = p.has('select') ? ` returning ${sel}` : '';
        if (req.method === 'POST') {
          const merge = /resolution=merge-duplicates/.test(headers.prefer ?? '');
          const conflict = (p.get('on_conflict') ?? '').split(',').filter(Boolean);
          const rows = (Array.isArray(body) ? body : [body]) as Record<string, unknown>[];
          const out: unknown[] = [];
          for (const row of rows) {
            const keys = Object.keys(row);
            const update = keys.filter((k) => !conflict.includes(k));
            const upsert = merge && conflict.length ? ` on conflict (${conflict.map(ident).join(', ')}) do update set ${update.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(', ')}` : '';
            const r = await tx.query(`insert into ${table} (${keys.map(ident).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})${upsert}${returning}`, keys.map((k) => value(row[k])));
            out.push(...r.rows);
          }
          return { kind: 'rows' as const, rows: out };
        }
        if (req.method === 'PATCH') {
          const keys = Object.keys(body as Record<string, unknown>);
          for (const k of keys) values.push(value((body as Record<string, unknown>)[k]));
          const set = keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ');
          return { kind: 'rows' as const, rows: (await tx.query(`update ${table} set ${set}${filters(p, values)}${returning}`, values)).rows };
        }
        if (req.method === 'DELETE') return { kind: 'rows' as const, rows: (await tx.query(`delete from ${table}${filters(p, values)}${returning}`, values)).rows };
        throw Object.assign(new Error(`unsupported method ${req.method}`), { code: 'PGRST100' });
      });
      if (out.kind === 'scalar') return { status: 200, headers: json, body: JSON.stringify(out.rows[0]) };
      if (req.method !== 'GET' && !u.searchParams.has('select')) return { status: req.method === 'POST' ? 201 : 204, headers: {}, body: '' };
      return { status: req.method === 'POST' ? 201 : 200, headers: json, body: JSON.stringify(out.rows) };
    } catch (e) {
      const err = e as { code?: string; message?: string; detail?: string };
      const code = err.code ?? 'PGRST000';
      return { status: statusFor(code), headers: json, body: JSON.stringify({ code, message: err.message ?? 'error', details: err.detail ?? null, hint: null }) };
    }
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
      if (r === 'network-error') throw new TypeError('fetch failed');
      return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
    }) as typeof fetch;
  }
}

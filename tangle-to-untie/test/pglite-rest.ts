/**
 * A small stand-in for Supabase's Data API (PostgREST) over a real Postgres (PGlite) holding migration 0001, for
 * the requests the page makes (src/lib/solves.ts): select with `eq` filters, `order` and `limit`; insert, update and
 * delete with `select=` to read the rows back; one object for `Accept: application/vnd.pgrst.object+json`
 * (`.single()`); and calls of the schema's functions. Each request runs in its own transaction as `authenticated`
 * with the bearer token's `sub` in `request.jwt.claims`, or as `anon`, so row level security, the grants and the
 * triggers decide, as on the live service. brick-by-constraint's test/pglite-rest.ts (itself Bot Ladder's), with this
 * schema, the platform's `ensure_profile()` answered with nothing, and a switch that makes requests fail (`down`).
 * Used by test/solves.test.ts, test/m4.test.ts, test/admin.test.ts and the Playwright steps of milestone 4
 * (e2e/m4.spec.ts, through e2e/stand-in.ts).
 *
 * Supabase's own pieces are stood in for by the same names, as in test/db.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = path.join(HERE, '..', 'supabase', 'migrations');
export const SCHEMA = 'app_tangle_to_untie';

const STAND_IN = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
create table platform.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, display_name text);
`;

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

function filters(params: URLSearchParams, values: unknown[]): string {
  const parts: string[] = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
    const [op, ...rest] = v.split('.');
    const val = rest.join('.');
    if (op === 'eq') {
      values.push(val);
      parts.push(`${ident(k)}::text = $${values.length}`);
    } else if (op === 'neq') {
      values.push(val);
      parts.push(`${ident(k)}::text <> $${values.length}`);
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
  if (code === 'P0002') return 404;
  if (code.startsWith('PGRST')) return 400;
  return 400;
}

export class PgRest {
  readonly db: PGlite;
  /** Every request, as "METHOD path", for tests that check what the page asked. */
  readonly seen: string[] = [];
  /** Every request with the person its token names (null for anon), its method, path and body. */
  readonly log: { who: string | null; method: string; path: string; body: string | null }[] = [];
  /** Requests whose "METHOD path" this matches are answered 500, as a server that fails (null: none). Not 503: supabase-js retries a GET that answers 503 three times, over about 7 s (knowledge, 2026-12-24). */
  down: RegExp | null = null;

  private constructor(db: PGlite) {
    this.db = db;
  }

  static async start(): Promise<PgRest> {
    const db = new PGlite();
    await db.exec(STAND_IN);
    const migration = fs
      .readdirSync(MIGRATIONS)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'))
      .join('\n');
    await db.exec(migration);
    return new PgRest(db);
  }

  /** Adds a person to auth.users (sign-in is not part of the stand-in). */
  async addUser(id: string, email = `${id.slice(-4)}@example.com`, name?: string): Promise<void> {
    await this.db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3) on conflict do nothing', [id, email, JSON.stringify(name ? { full_name: name } : {})]);
  }

  /** Makes a person a HintWise admin. */
  async makeAdmin(id: string, email?: string): Promise<void> {
    await this.addUser(id, email);
    await this.db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  }

  /** The rows of a table of the schema, as the owner sees them. */
  async rows<R = Record<string, unknown>>(table: 'solves' | 'visits'): Promise<R[]> {
    return (await this.db.query<R>(`select * from ${SCHEMA}.${table} order by 1`)).rows;
  }

  async handle(req: RestRequest): Promise<RestResponse> {
    const u = new URL(req.url);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k.toLowerCase()] = v;
    this.seen.push(`${req.method} ${u.pathname}`);
    const json = { 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') return { status: 204, headers: {}, body: '' };
    this.log.push({ who: subjectOf(headers.authorization), method: req.method, path: u.pathname, body: req.body });
    if (this.down?.test(`${req.method} ${u.pathname}`)) return { status: 500, headers: json, body: JSON.stringify({ code: 'XX000', message: 'The server failed' }) };
    const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(u.pathname);
    if (!m) return { status: 404, headers: json, body: JSON.stringify({ code: 'PGRST404', message: 'Not found' }) };
    const profile = headers['accept-profile'] ?? headers['content-profile'] ?? SCHEMA;
    // the template's ensureProfile() (platform.ensure_profile): the platform's own function, answered with nothing
    if (profile === 'platform' && m[1] && m[2] === 'ensure_profile') return { status: 204, headers: {}, body: '' };
    if (profile !== SCHEMA) return { status: 406, headers: json, body: JSON.stringify({ code: 'PGRST106', message: `The schema must be ${SCHEMA}` }) };
    const who = subjectOf(headers.authorization);
    if (who) await this.addUser(who);
    try {
      const rows = await this.db.transaction(async (tx) => {
        await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
        const values: unknown[] = [];
        const p = u.searchParams;
        const body = req.body ? JSON.parse(req.body) : null;
        if (m[1]) {
          const fn = ident(m[2]);
          const args = body && typeof body === 'object' ? Object.entries(body as Record<string, unknown>) : [];
          const list = args.map(([k, v]) => {
            values.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
            return `${ident(k)} => $${values.length}`;
          });
          const info = await tx.query<{ retset: boolean; rettype: string }>(
            `select p.proretset as retset, t.typname as rettype from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type t on t.oid = p.prorettype where n.nspname = $1 and p.proname = $2 limit 1`,
            [SCHEMA, m[2]],
          );
          const fi = info.rows[0];
          if (!fi) throw Object.assign(new Error(`Could not find the function ${m[2]}`), { code: 'PGRST202' });
          if (fi.retset) return { kind: 'rows' as const, rows: (await tx.query(`select * from ${SCHEMA}.${fn}(${list.join(', ')})`, values)).rows };
          const r = await tx.query<{ r: unknown }>(`select ${SCHEMA}.${fn}(${list.join(', ')}) as r`, values);
          return { kind: fi.rettype === 'void' ? ('void' as const) : ('scalar' as const), rows: [r.rows[0]?.r ?? null] };
        }
        const table = `${SCHEMA}.${ident(m[2])}`;
        const sel = columns(p.get('select'));
        if (req.method === 'GET' || req.method === 'HEAD') {
          let sql = `select ${sel} from ${table}${filters(p, values)}${orderBy(p.get('order'))}`;
          const limit = Number(p.get('limit'));
          if (Number.isInteger(limit) && limit > 0) sql += ` limit ${limit}`;
          return { kind: 'rows' as const, rows: (await tx.query(sql, values)).rows };
        }
        const returning = p.has('select') ? ` returning ${sel}` : '';
        if (req.method === 'POST') {
          const list = (Array.isArray(body) ? body : [body]) as Record<string, unknown>[];
          const out: unknown[] = [];
          for (const row of list) {
            const keys = Object.keys(row);
            const vals: unknown[] = keys.map((k) => (row[k] !== null && typeof row[k] === 'object' ? JSON.stringify(row[k]) : row[k]));
            const r = await tx.query(`insert into ${table} (${keys.map(ident).join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})${returning}`, vals);
            out.push(...r.rows);
          }
          return { kind: 'rows' as const, rows: out };
        }
        if (req.method === 'PATCH') {
          const keys = Object.keys(body as Record<string, unknown>);
          for (const k of keys) {
            const v = (body as Record<string, unknown>)[k];
            values.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
          }
          const set = keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ');
          return { kind: 'rows' as const, rows: (await tx.query(`update ${table} set ${set}${filters(p, values)}${returning}`, values)).rows };
        }
        if (req.method === 'DELETE') return { kind: 'rows' as const, rows: (await tx.query(`delete from ${table}${filters(p, values)}${returning}`, values)).rows };
        throw Object.assign(new Error(`unsupported method ${req.method}`), { code: 'PGRST100' });
      });
      if (rows.kind === 'void') return { status: 204, headers: {}, body: '' };
      // `.single()`: one object, or 406 as PostgREST answers for none or several.
      if ((headers.accept ?? '').startsWith('application/vnd.pgrst.object+json') && rows.kind === 'rows') {
        if (rows.rows.length !== 1) return { status: 406, headers: json, body: JSON.stringify({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: null, hint: null }) };
        return { status: req.method === 'POST' && !m[1] ? 201 : 200, headers: json, body: JSON.stringify(rows.rows[0]) };
      }
      if (rows.kind === 'scalar') return { status: 200, headers: json, body: JSON.stringify(rows.rows[0]) };
      if (!m[1] && req.method !== 'GET' && !u.searchParams.has('select')) return { status: req.method === 'POST' ? 201 : 204, headers: {}, body: '' };
      return { status: req.method === 'POST' && !m[1] ? 201 : 200, headers: json, body: JSON.stringify(rows.rows) };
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
      return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
    }) as typeof fetch;
  }
}

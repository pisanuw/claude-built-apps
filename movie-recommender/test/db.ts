/**
 * The database tests' Postgres: a PGlite holding stand-ins for Supabase's own pieces (the roles `anon` and
 * `authenticated`, `auth.users`, `auth.uid()` reading `request.jwt.claims`, `platform.admins` and `platform.profiles`)
 * and every migration file in order, applied as the database owner (the migration role on the live project). `as`
 * runs SQL in a transaction as `authenticated` with a person's claims, or as `anon`, so row level security, the grants
 * and the functions decide as they do behind the Data API. line-break's test/db.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export const S = 'app_movie_recommender';
export const MIGRATIONS_DIR = path.join('supabase', 'migrations');
/** Every migration file, in order (knowledge/README.md, 2026-12-15: reapply every file, not 0001 alone). */
export const MIGRATION_FILES = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
export const MIGRATIONS = MIGRATION_FILES.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'));
export const MIGRATION_0001 = fs.readFileSync(path.join(MIGRATIONS_DIR, '0001_init.sql'), 'utf8');

export const STAND_IN = `
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
create table platform.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, display_name text, created_at timestamptz default now());
`;

export const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface Db {
  db: PGlite;
  /** Runs `sql` in a transaction as `who` (authenticated, with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or sets up rows. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  /** Calls a function of the schema as `who` and returns its jsonb answer (objects are sent as JSON). */
  rpc<R = Record<string, unknown>>(who: string | null, fn: string, args?: unknown[]): Promise<R>;
  addUser(id: string, opts?: { email?: string; name?: string; meta?: Record<string, unknown> }): Promise<void>;
  makeAdmin(id: string): Promise<void>;
}

export async function applyAll(db: PGlite): Promise<void> {
  for (const m of MIGRATIONS) await db.exec(m);
}

export async function startDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(STAND_IN);
  await applyAll(db);
  return wrap(db);
}

export function wrap(db: PGlite): Db {
  const inTx = <T>(who: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
      return fn(tx);
    });
  const as = async <R = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) =>
    inTx(who, async (tx) => (await tx.query<R>(sql, params)).rows);
  const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows;
  const rpc = async <R = Record<string, unknown>>(who: string | null, fn: string, args: unknown[] = []) => {
    const values = args.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    return (await as<{ r: R }>(who, `select ${S}.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, values))[0].r;
  };
  const addUser = async (id: string, opts: { email?: string; name?: string; meta?: Record<string, unknown> } = {}) => {
    const email = opts.email ?? `${id.slice(-4)}@example.com`;
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3) on conflict do nothing', [id, email, JSON.stringify(opts.meta ?? {})]);
    if (opts.name) await db.query('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict (id) do update set display_name = excluded.display_name', [id, email, opts.name]);
  };
  const makeAdmin = async (id: string) => {
    await addUser(id);
    await db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  };
  return { db, as, su, rpc, addUser, makeAdmin };
}

/** The error a promise ends with, as "<SQLSTATE> <message>", or 'no error'. */
export async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return `${err.code ?? ''} ${err.message ?? ''}`;
  }
  return 'no error';
}

/** A made-up title item, as the /api mapping gives it (invented names only). */
export function titleItem(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return { name: `Invented Title ${n}`, originalName: `Invented Title ${n}`, year: 1990 + (n % 10), poster: `/p${n}.jpg`, language: 'en', genreIds: [18], voteCount: 1000 - n, ...over };
}

/** Sets up a pair: A (admin, starter) and B, joined through an invitation. Returns the code used. */
export async function pairUp(d: Db, a: string, b: string): Promise<void> {
  await d.makeAdmin(a);
  await d.addUser(b);
  expect1(await d.rpc(a, 'start_group', [a]));
  const inv = await d.rpc<{ ok: boolean; code: string }>(a, 'create_invite', [a]);
  expect1(inv);
  expect1(await d.rpc(b, 'accept_invite', [b, inv.code]));
}

function expect1(r: unknown): void {
  if (!(r as { ok?: boolean }).ok) throw new Error(`setup step refused: ${JSON.stringify(r)}`);
}

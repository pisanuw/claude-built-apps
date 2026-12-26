/**
 * The Postgres tests' database: a PGlite holding stand-ins for Supabase's own pieces (the roles `anon` and
 * `authenticated`, `auth.users`, `auth.uid()` reading `request.jwt.claims`, `platform.admins` and `platform.profiles`)
 * and migration 0001, applied as the database owner (the migration role on the live project). `as` runs SQL in a
 * transaction as `authenticated` with a person's claims, or as `anon`, so row level security, the grants and the
 * trigger decide as they do behind the Data API. share-a-deck's test/db.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export const S = 'app_worst_case_workshop';
export const MIGRATION = fs.readFileSync(path.join('supabase', 'migrations', '0001_init.sql'), 'utf8');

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
set timezone = 'UTC';
`;

export const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** A Postgres array literal for `cards`. */
export const pgArray = (cards: (number | null)[]) => `{${cards.map((c) => (c === null ? 'NULL' : String(c))).join(',')}}`;

export interface Db {
  db: PGlite;
  /** Runs `sql` in a transaction as `who` (authenticated, with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or moves stored times. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  /** Calls a function of the schema as `who` and returns its answer. */
  rpc<R = unknown>(who: string | null, fn: string): Promise<R>;
  addUser(id: string, email?: string, name?: string): Promise<void>;
  makeAdmin(id: string, email?: string): Promise<void>;
  /** Inserts an arrangement as its owner, through the "Data API", and returns its id. */
  save(owner: string, cards: (number | null)[]): Promise<string>;
}

export async function startDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(STAND_IN);
  await db.exec(MIGRATION);
  const inTx = <T>(who: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
      return fn(tx);
    });
  const as = async <R = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) => inTx(who, async (tx) => (await tx.query<R>(sql, params)).rows);
  const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows;
  const rpc = async <R = unknown>(who: string | null, fn: string) => (await as<{ r: R }>(who, `select ${S}.${fn}() as r`))[0].r;
  const addUser = async (id: string, email = `${id.slice(-4)}@example.com`, name?: string) => {
    await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, email]);
    if (name) await db.query('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict do nothing', [id, email, name]);
  };
  const makeAdmin = async (id: string, email?: string) => {
    await addUser(id, email);
    await db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  };
  const save = async (owner: string, cards: (number | null)[]) =>
    (await as<{ id: string }>(owner, `insert into ${S}.arrangements (cards) values ($1::smallint[]) returning id`, [pgArray(cards)]))[0].id;
  return { db, as, su, rpc, addUser, makeAdmin, save };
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

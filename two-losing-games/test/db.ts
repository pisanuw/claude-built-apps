/**
 * The Postgres tests' database: a PGlite holding stand-ins for Supabase's own pieces (the roles `anon` and
 * `authenticated`, `auth.users`, `auth.uid()` reading `request.jwt.claims`, `platform.admins` and `platform.profiles`,
 * with the columns of platform/supabase/shared/0001 and 0008) and migration 0001, applied as the database owner (the
 * migration role on the live project). `as` runs SQL in a transaction as `authenticated` with a person's claims, or as
 * `anon`, so row level security, the grants and the trigger decide as they do behind the Data API. share-a-deck's
 * test/db.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export const S = 'app_two_losing_games';
export const MIGRATION_FILE = path.join('supabase', 'migrations', '0001_init.sql');
export const MIGRATION = fs.readFileSync(MIGRATION_FILE, 'utf8');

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

/** The n-th of 2^20 distinct patterns: a B, then n in binary with A for 0 and B for 1, 20 letters in all. */
export const nthPattern = (n: number) => `B${n.toString(2).padStart(19, '0').replace(/0/g, 'A').replace(/1/g, 'B')}`;

export interface Db {
  db: PGlite;
  /** Runs `sql` in a transaction as `who` (authenticated, with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or moves stored times. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  addUser(id: string, email?: string, meta?: Record<string, unknown>, displayName?: string): Promise<void>;
  makeAdmin(id: string): Promise<void>;
  /** Saves patterns as the person through the "Data API": insert ... on conflict do nothing. Returns the rows added. */
  save(who: string, patterns: string[]): Promise<number>;
}

export async function startDb(): Promise<Db> {
  const db = new PGlite();
  await db.exec(STAND_IN);
  await db.exec(MIGRATION);
  const as = async <R = Record<string, unknown>>(who: string | null, sql: string, params: unknown[] = []) =>
    db.transaction(async (tx: Transaction) => {
      await tx.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [who ? JSON.stringify({ sub: who, role: 'authenticated' }) : '']);
      return (await tx.query<R>(sql, params)).rows;
    });
  const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows;
  const addUser: Db['addUser'] = async (id, email = `${id.slice(-4)}@example.com`, meta = {}, displayName) => {
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3) on conflict do nothing', [id, email, JSON.stringify(meta)]);
    if (displayName !== undefined) await db.query('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict do nothing', [id, email, displayName]);
  };
  const makeAdmin = async (id: string) => {
    await addUser(id);
    await db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  };
  const save: Db['save'] = async (who, patterns) =>
    db.transaction(async (tx: Transaction) => {
      await tx.exec('set local role authenticated');
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
      const r = await tx.query(`insert into ${S}.patterns (pattern) select unnest($1::text[]) on conflict do nothing`, [patterns]);
      return r.affectedRows ?? 0;
    });
  return { db, as, su, addUser, makeAdmin, save };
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

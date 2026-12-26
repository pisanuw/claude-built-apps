/**
 * The database tests' Postgres: a PGlite holding stand-ins for Supabase's own pieces (the roles `anon` and
 * `authenticated`, `auth.users`, `auth.uid()` reading `request.jwt.claims`, `platform.admins` and `platform.profiles`)
 * and migration 0001, applied as the database owner (the migration role on the live project). `as` runs SQL in a
 * transaction as `authenticated` with a person's claims, or as `anon`, so row level security, the grants and the
 * trigger decide as they do behind the Data API. share-a-deck's test/db.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export const S = 'app_will_it_stop';
export const MIGRATION_FILE = path.join('supabase', 'migrations', '0001_init.sql');
export const MIGRATION = fs.readFileSync(MIGRATION_FILE, 'utf8');

/** The stand-ins, written so they can run on a server where the roles already exist. */
export const STAND_IN = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $f$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$f$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create schema platform;
create table platform.admins (user_id uuid primary key references auth.users(id) on delete cascade, added_at timestamptz not null default now());
create table platform.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, display_name text);
`;

export const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface ResultRow {
  day: string;
  puzzle_id: number;
  mode: 'daily' | 'more';
  side: 'stops' | 'forever';
  stake: number;
  bonus: string | null;
  correct: boolean;
  bonus_correct: boolean | null;
  chips_delta: number;
}

export const row = (r: Partial<ResultRow> = {}): ResultRow => ({
  day: '2026-12-26',
  puzzle_id: 1,
  mode: 'daily',
  side: 'stops',
  stake: 10,
  bonus: null,
  correct: true,
  bonus_correct: null,
  chips_delta: 10,
  ...r,
});

export const INSERT_SQL = `insert into ${S}.results (day, puzzle_id, mode, side, stake, bonus, correct, bonus_correct, chips_delta)
  values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`;
export const rowParams = (r: ResultRow) => [r.day, r.puzzle_id, r.mode, r.side, r.stake, r.bonus, r.correct, r.bonus_correct, r.chips_delta];

export interface Db {
  db: PGlite;
  /** Runs `sql` in a transaction as `who` (authenticated, with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or moves stored times. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  addUser(id: string, email?: string, name?: string): Promise<void>;
  makeAdmin(id: string): Promise<void>;
  /** Inserts a results row as its owner through the "Data API". */
  insert(who: string, r?: Partial<ResultRow>, conflict?: string): Promise<Record<string, unknown>[]>;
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
  const addUser = async (id: string, email = `${id.slice(-4)}@example.com`, name?: string) => {
    await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, email]);
    if (name) await db.query('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict do nothing', [id, email, name]);
  };
  const makeAdmin = async (id: string) => {
    await addUser(id);
    await db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  };
  const insert = (who: string, r: Partial<ResultRow> = {}, conflict = '') => as(who, `${INSERT_SQL} ${conflict} returning *`, rowParams(row(r)));
  return { db, as, su, addUser, makeAdmin, insert };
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

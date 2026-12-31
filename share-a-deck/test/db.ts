/**
 * The Postgres tests' database: a PGlite holding stand-ins for Supabase's own pieces (the roles `anon` and
 * `authenticated`, `auth.users`, `auth.uid()` reading `request.jwt.claims`, `platform.admins` and `platform.profiles`)
 * and migration 0001, applied as the database owner (the migration role on the live project). `as` runs SQL in a
 * transaction as `authenticated` with a person's claims, or as `anon`, so row level security, the grants and the
 * trigger decide as they do behind the Data API. term-puzzle-season's test/db.ts is the pattern.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';

export const S = 'app_share_a_deck';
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
create table platform.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, display_name text);
`;

export const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface Db {
  db: PGlite;
  /** Runs `sql` in a transaction as `who` (authenticated, with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or moves stored times. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  /** Calls a function of the schema as `who` and returns its jsonb answer. */
  rpc<R = Record<string, unknown>>(who: string | null, fn: string, args?: unknown[]): Promise<R>;
  addUser(id: string, email?: string, name?: string): Promise<void>;
  /** A person who has used the app and confirmed they are an adult. */
  adult(id: string, email?: string): Promise<void>;
  /** Inserts a deck as its owner through the "Data API" and returns its id. */
  insertDeck(owner: string, deck?: Partial<DeckRow>): Promise<string>;
  makeAdmin(id: string): Promise<void>;
}

export interface DeckRow {
  title: string;
  topic: string | null;
  cards: { t: string; h?: string }[];
  source: string;
}

export const cards = (n: number, prefix = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${prefix} ${i + 1}` }));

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
  const rpc = async <R = Record<string, unknown>>(who: string | null, fn: string, args: unknown[] = []) =>
    (await as<{ r: R }>(who, `select ${S}.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args))[0].r;
  const addUser = async (id: string, email = `${id.slice(-4)}@example.com`, name?: string) => {
    await db.query('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, email]);
    if (name) await db.query('insert into platform.profiles (id, email, display_name) values ($1, $2, $3) on conflict do nothing', [id, email, name]);
  };
  const adult = async (id: string, email?: string) => {
    await addUser(id, email);
    await rpc(id, 'confirm_adult');
  };
  const insertDeck = async (owner: string, deck: Partial<DeckRow> = {}) => {
    const row = { title: 'Deck', topic: null, cards: cards(6), source: 'typed', ...deck };
    const r = await as<{ id: string }>(owner, `insert into ${S}.decks (title, topic, cards, source) values ($1, $2, $3, $4) returning id`, [row.title, row.topic, JSON.stringify(row.cards), row.source]);
    return r[0].id;
  };
  const makeAdmin = async (id: string) => {
    await addUser(id);
    await db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [id]);
  };
  return { db, as, su, rpc, addUser, adult, insertDeck, makeAdmin };
}

/** The error a promise ends with, as "<SQLSTATE> <message>" (and " | <detail>" when there is one), or 'no error'. */
export async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message?: string; detail?: string };
    return `${err.code ?? ''} ${err.message ?? ''}${err.detail ? ` | ${err.detail}` : ''}`;
  }
  return 'no error';
}

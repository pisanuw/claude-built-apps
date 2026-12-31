/**
 * Helpers for the Postgres tests (test/schema.test.ts and the others): a PGlite holding the stand-ins of
 * test/pglite-rest.ts and the app's migrations, and a way to run SQL as a role with a person's claims, so row level
 * security, the grants and the functions decide as the Data API would.
 */
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { answerHash } from '../src/core/answers';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from './pglite-rest';

export const S = SCHEMA;
export const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export interface Db {
  db: PGlite;
  rest: PgRest;
  /** Runs `sql` in a transaction as `who` (authenticated with their claims) or as anon (null). */
  as<R = Record<string, unknown>>(who: string | null, sql: string, params?: unknown[]): Promise<R[]>;
  /** As the database owner: reads what row level security hides, or moves stored times. */
  su<R = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<R[]>;
  /** Calls a function of the schema as `who` and returns its jsonb answer. */
  rpc<R = Record<string, unknown>>(who: string | null, fn: string, args?: unknown[]): Promise<R>;
  addUser(id: string, email?: string): Promise<void>;
}

export async function startDb(): Promise<Db> {
  const rest = await PgRest.start();
  const db = rest.db;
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
  return { db, rest, as, su, rpc, addUser: (id, email) => rest.addUser(id, email) };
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

export interface PoolFixture {
  idx: number;
  seed: number;
  salt: string;
  hash1: string;
  hash2: string;
  answers: string[];
  input: string;
}

/** Pool rows for a library puzzle, made as the page's preparePool makes them (fixed salts so a test can repeat them). */
export async function poolFixtures(key: string, seeds: number[], firstIdx = 0): Promise<PoolFixture[]> {
  const puzzle = puzzleByKey(key)!;
  return Promise.all(
    seeds.map(async (seed, i) => {
      const g = puzzle.generate(seed);
      const salt = (seed.toString(16) + 'a'.repeat(32)).slice(0, 32);
      return { idx: firstIdx + i, seed, salt, hash1: await answerHash(salt, 1, g.answers[0]), hash2: await answerHash(salt, 2, g.answers[1]), answers: g.answers, input: g.input };
    }),
  );
}

/** Inserts pool rows for a season puzzle as the database owner (the organiser's own inserts are tested in AC-4, AC-7). */
export async function insertPool(d: Db, spId: string, owner: string, rows: PoolFixture[]): Promise<void> {
  for (const r of rows) {
    await d.su(`insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1, hash2) values ($1, $2, $3, $4, $5, $6, $7)`, [spId, owner, r.idx, r.seed, r.salt, r.hash1, r.hash2]);
  }
}

/**
 * A throwaway database with the platform schema, for the tests that need real,
 * separate connections (PLATFORM_PG_URL; CI starts a Postgres 17 for it, see
 * the platform job). For example:
 *   PLATFORM_PG_URL=postgres://postgres:race@127.0.0.1:55438/postgres npx vitest run
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import pg from 'pg';
import { vi } from 'vitest';

export const PG_URL = process.env.PLATFORM_PG_URL;

const SHARED = new URL('../supabase/shared/', import.meta.url);

/** The parts of Supabase the shared SQL builds on. */
const STAND_IN = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;
-- Harsher than Supabase, so a missing revoke shows.
alter default privileges grant all on tables to anon, authenticated;
alter default privileges grant execute on functions to anon, authenticated;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
`;

/** The shared files the gateway's tables and functions come from. */
const FILES = /^00(01|06|07|08|09|13|18|19)_.*\.sql$/;

export interface TestDb {
  /** Superuser connections, for setting up and looking. */
  root: pg.Pool;
  /** Connections as service_role, as the gateway's. */
  service: pg.Pool;
  /** A shared file's text. */
  shared(name: string): string;
  /** Registers an app; every cap not given is far away. */
  app(caps?: object): Promise<string>;
  user(): Promise<string>;
  drop(): Promise<void>;
}

export async function createDb(): Promise<TestDb> {
  const name = `platform_${randomUUID().replace(/-/g, '')}`;
  const admin = new pg.Client({ connectionString: PG_URL });
  await admin.connect();
  await admin.query(`create database ${name}`);
  const url = new URL(PG_URL as string);
  url.pathname = `/${name}`;
  const root = new pg.Pool({ connectionString: url.href, max: 5 });
  const service = new pg.Pool({ connectionString: url.href, max: 25, options: '-c role=service_role' });
  const shared = (file: string): string => fs.readFileSync(new URL(file, SHARED), 'utf8');
  await root.query(STAND_IN);
  for (const f of fs.readdirSync(SHARED).filter((x) => FILES.test(x)).sort()) await root.query(shared(f));
  let n = 0;
  return {
    root,
    service,
    shared,
    async app(caps = {}) {
      const slug = `app-${(n += 1)}`;
      const row = { slug, cap_day_usd: 1000, cap_week_usd: 1000, cap_month_usd: 1000, cap_user_day_usd: 1000, ...caps };
      const cols = Object.keys(row);
      await root.query(`insert into platform.llm_apps (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
      return slug;
    },
    async user() {
      const id = randomUUID();
      await root.query('insert into auth.users (id, email) values ($1, $2)', [id, `${id}@example.org`]);
      return id;
    },
    async drop() {
      await Promise.all([root.end(), service.end()]);
      // end() resolves before the server has let go of the connections.
      await vi.waitFor(() => admin.query(`drop database ${name}`), { timeout: 20_000, interval: 20 });
      await admin.end();
    },
  };
}

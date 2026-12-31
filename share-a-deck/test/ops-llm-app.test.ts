/**
 * AC-51: the ops file `platform/supabase/ops/share-a-deck-llm-app.sql`, which PManager runs after milestone 4's
 * release (SPEC question 1). It writes only the `share-a-deck` row of `platform.llm_apps`, with one model in
 * `allowed_models` and the same one as `default_model`; the numbers are not pinned (the owner may change them). Read as
 * text, and run twice in PGlite against a stand-in of the table (its columns from platform/supabase/shared 0001, 0006,
 * 0007 and 0018) beside another app's row, which it leaves as it was.
 */
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { MAKER_MAX_TOKENS, MAKER_MODEL } from '../src/core/prompt';

const FILE = '../platform/supabase/ops/share-a-deck-llm-app.sql';
// R1.1-4: the ops file lives in the monorepo's platform/ folder, which the app's mirror does not have.
const MONOREPO = fs.existsSync(FILE);
const SQL = MONOREPO ? fs.readFileSync(FILE, 'utf8') : '';
const CODE = SQL.replace(/--[^\n]*/g, '');
const statements = CODE.split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

const TABLE = `
create schema platform;
create table platform.llm_apps (
  slug text primary key,
  enabled boolean not null default true,
  default_model text not null default 'claude-opus-5-5',
  allowed_models text[] not null default '{claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5}',
  cap_day_usd numeric not null default 2,
  cap_week_usd numeric not null default 10,
  cap_month_usd numeric not null default 20,
  cap_user_day_usd numeric not null default 0.25,
  max_tokens int not null default 4096,
  created_at timestamptz default now(),
  cap_app_user_day_usd numeric,
  cap_app_user_week_usd numeric,
  cap_app_user_day_calls integer,
  cap_app_user_week_calls integer,
  app_key_only boolean not null default false
);
insert into platform.llm_apps (slug, cap_day_usd, cap_app_user_day_calls) values ('photo2pgn', 1, 3);
`;

describe.runIf(MONOREPO)('AC-51 the gateway row is an ops file, not in 0001', () => {
  it('as text: one upsert of platform.llm_apps for share-a-deck and one select of that row, nothing else', () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^insert into platform\.llm_apps \(/i);
    expect(statements[0]).toMatch(/values \( ?'share-a-deck',/i);
    expect(statements[0]).toMatch(/on conflict \(slug\) do update set/i);
    expect(statements[1]).toMatch(/^select .* from platform\.llm_apps where slug = 'share-a-deck'$/i);
    expect(CODE).not.toMatch(/\b(delete|drop|alter|grant|revoke|truncate|create)\b/i);
    expect(CODE.match(/\bupdate\b/gi)).toHaveLength(1); // only "do update set"
    expect(fs.readFileSync('supabase/migrations/0001_init.sql', 'utf8')).not.toMatch(/llm_apps/);
  });

  it('run twice: the share-a-deck row only, switched on, one model allowed and the same as the default, and the other rows untouched', async () => {
    const db = new PGlite();
    await db.exec(TABLE);
    const before = (await db.query(`select * from platform.llm_apps where slug = 'photo2pgn'`)).rows;
    await db.exec(SQL);
    await db.exec(SQL);
    const rows = (await db.query<Record<string, unknown>>(`select * from platform.llm_apps order by slug`)).rows;
    expect(rows.map((r) => r.slug)).toEqual(['photo2pgn', 'share-a-deck']);
    expect((await db.query(`select * from platform.llm_apps where slug = 'photo2pgn'`)).rows).toEqual(before);
    const row = rows[1];
    expect(row.enabled).toBe(true);
    expect(row.allowed_models).toEqual([row.default_model]);
    // The app asks for the model the row allows, and no more tokens than the row's limit.
    expect(row.default_model).toBe(MAKER_MODEL);
    expect(Number(row.max_tokens)).toBeGreaterThanOrEqual(MAKER_MAX_TOKENS);
    expect(row.app_key_only).toBe(false);
    await db.close();
  });
});

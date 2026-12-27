/**
 * The Data API calls of src/lib/patterns-api.ts, made by the real supabase-js client against test/pglite-rest.ts: a
 * real Postgres with migration 0001, each request as the person its token names, so row level security, the grants
 * and the 500 trigger answer as on the live service (SPEC section 6, "The contract of 0001").
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountError, isPatternLimit, supabaseAccountApi, type AccountApi } from '../src/lib/patterns-api';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

let rest: PgRest;
const ANN = uid(1);
const BOB = uid(2);
const ADMIN = uid(3);

/** The page's API for `who` (null: no token, as anon), through supabase-js and the stand-in. */
function apiAs(who: string | null): AccountApi {
  const client = createClient('https://auth.hintwise.org', 'anon-key', {
    db: { schema: S },
    global: { fetch: rest.fetch() },
    accessToken: async () => (who ? tokenFor(who) : 'anon-key'),
  });
  return supabaseAccountApi(client);
}
const rows = async (who: string) => (await rest.db.query<{ pattern: string }>(`select pattern from ${S}.patterns where user_id = $1 order by pattern`, [who])).rows.map((r) => r.pattern);

beforeAll(async () => {
  rest = await PgRest.start();
});
beforeEach(async () => {
  await rest.db.exec(`delete from ${S}.patterns; delete from ${S}.visits; delete from platform.admins;`);
  rest.seen.length = 0;
});

describe('patterns: load, save, remove (AC-29)', () => {
  it('saves forms with repeats ignored, loads them oldest first, and removes one; each person sees only their own', async () => {
    const ann = apiAs(ANN);
    expect(await ann.save(['ABB', 'AABB'])).toBe('saved');
    expect(await ann.save(['ABB', 'A'])).toBe('saved');
    expect(await ann.save([])).toBe('saved');
    expect((await ann.load()).sort()).toEqual(['A', 'AABB', 'ABB']);
    const bob = apiAs(BOB);
    expect(await bob.load()).toEqual([]);
    await bob.save(['B']);
    // Bob's delete of Ann's pattern reaches no row (row level security); hers stays.
    await bob.remove('ABB');
    expect(await rows(ANN)).toEqual(['A', 'AABB', 'ABB']);
    await ann.remove('ABB');
    await ann.remove('ABB');
    expect(await rows(ANN)).toEqual(['A', 'AABB']);
    expect(await rows(BOB)).toEqual(['B']);
    expect(rest.seen).toContain('POST /rest/v1/patterns');
  });

  it("the 500th pattern saves, a 501st answers 'full' and saves nothing of its batch, and a repeat at 500 still answers 'saved'", async () => {
    const ann = apiAs(ANN);
    const forms = Array.from({ length: 500 }, (_, i) => `B${i.toString(2).padStart(12, '0').replace(/0/g, 'A').replace(/1/g, 'B')}`);
    expect(await ann.save(forms.slice(0, 499))).toBe('saved');
    expect(await ann.save(['AB', 'AAB'])).toBe('full');
    expect(await rows(ANN)).toHaveLength(499);
    expect(await ann.save([forms[499]])).toBe('saved');
    expect(await ann.save(['ABB'])).toBe('full');
    expect(await ann.save([forms[0]])).toBe('saved');
    expect(await rows(ANN)).toHaveLength(500);
    expect(await ann.load()).toHaveLength(500);
  });

  it('signed out (no token) every call is refused: nothing is granted to anon', async () => {
    const anon = apiAs(null);
    await expect(anon.load()).rejects.toBeInstanceOf(AccountError);
    await expect(anon.save(['ABB'])).rejects.toMatchObject({ code: '42501' });
    await expect(anon.touchVisit()).rejects.toBeInstanceOf(AccountError);
    await expect(anon.deleteMyData()).rejects.toBeInstanceOf(AccountError);
  });
});

describe('visits, my data and its deletion (AC-28, AC-33)', () => {
  it('touch_visit records the first visit; my data has the patterns with dates and the visit; delete_my_data counts and removes both', async () => {
    const ann = apiAs(ANN);
    expect(await ann.myData()).toEqual({ patterns: [], first_seen: null, last_seen: null });
    await ann.touchVisit();
    await ann.touchVisit();
    await ann.save(['ABB', 'A']);
    const mine = await ann.myData();
    expect(mine.patterns.map((p) => p.pattern).sort()).toEqual(['A', 'ABB']);
    for (const p of mine.patterns) expect(Number.isNaN(Date.parse(p.created_at))).toBe(false);
    expect(Date.parse(mine.first_seen!)).toBeGreaterThan(0);
    expect(Date.parse(mine.last_seen!)).toBeGreaterThan(0);
    // Bob's own data is his alone.
    await apiAs(BOB).save(['B']);
    expect((await apiAs(BOB).myData()).patterns.map((p) => p.pattern)).toEqual(['B']);
    expect(await ann.deleteMyData()).toBe(2);
    expect(await ann.myData()).toEqual({ patterns: [], first_seen: null, last_seen: null });
    expect(await ann.deleteMyData()).toBe(0);
    expect(await rows(BOB)).toEqual(['B']);
  });
});

describe('the admin (AC-34, AC-35)', () => {
  it('is_admin is false for a person and true for an admin; admin_users is refused to a person and lists people for an admin', async () => {
    await rest.addUser(ADMIN, 'admin@example.com');
    await rest.db.query('insert into platform.admins (user_id) values ($1)', [ADMIN]);
    await rest.addUser(ANN);
    await rest.db.query(`update auth.users set email = 'ann@example.com', raw_user_meta_data = '{"full_name": "Ann <b>Example</b>"}' where id = $1`, [ANN]);
    const ann = apiAs(ANN);
    await ann.touchVisit();
    await ann.save(['ABB', 'A']);
    expect(await ann.isAdmin()).toBe(false);
    await expect(ann.adminUsers()).rejects.toMatchObject({ code: '42501' });
    const admin = apiAs(ADMIN);
    expect(await admin.isAdmin()).toBe(true);
    const list = await admin.adminUsers();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: 'ann@example.com', name: 'Ann <b>Example</b>', patterns: 2 });
    expect(Date.parse(list[0].first_seen!)).toBeGreaterThan(0);
  });
});

describe('isPatternLimit and the answers a failing service gives', () => {
  it('knows the trigger by its SQLSTATE and message only', () => {
    expect(isPatternLimit({ code: 'P0001', message: 'pattern limit' })).toBe(true);
    expect(isPatternLimit({ code: 'P0001', message: 'other' })).toBe(false);
    expect(isPatternLimit({ code: '23505', message: 'pattern limit' })).toBe(false);
    expect(isPatternLimit(null)).toBe(false);
  });

  it('a network failure or an odd answer becomes an AccountError', async () => {
    const broken = createClient('https://auth.hintwise.org', 'anon-key', {
      db: { schema: S },
      global: { fetch: (async () => new Response('{"message":"down","code":"PGRST000"}', { status: 500, headers: { 'content-type': 'application/json' } })) as typeof fetch },
      accessToken: async () => tokenFor(ANN),
    });
    const api = supabaseAccountApi(broken);
    const calls = [() => api.load(), () => api.save(['ABB']), () => api.remove('ABB'), () => api.touchVisit(), () => api.myData(), () => api.deleteMyData(), () => api.isAdmin(), () => api.adminUsers()];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(AccountError);
    const odd = createClient('https://auth.hintwise.org', 'anon-key', {
      db: { schema: S },
      global: { fetch: (async () => new Response('"many"', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch },
      accessToken: async () => tokenFor(ANN),
    });
    await expect(supabaseAccountApi(odd).deleteMyData()).rejects.toThrow('unexpected answer');
    expect(await supabaseAccountApi(odd).isAdmin()).toBe(false);
  });
});

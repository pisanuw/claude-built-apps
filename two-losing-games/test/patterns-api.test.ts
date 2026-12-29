/**
 * The Data API calls of src/lib/patterns-api.ts, made by the real supabase-js client against test/pglite-rest.ts: a
 * real Postgres with migration 0001, each request as the person its token names, so row level security, the grants
 * and the 500 trigger answer as on the live service (SPEC section 6, "The contract of 0001").
 */
import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountError, isPatternLimit, NO_SESSION, supabaseAccountApi, type AccountApi, type AdminRow, type MyData } from '../src/lib/patterns-api';
import { sessionTokens } from '../src/lib/session-tokens';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

let rest: PgRest;
const ANN = uid(1);
const BOB = uid(2);
const ADMIN = uid(3);

/** The calls of one person, as the page makes them: every call names `user`. */
type Bound = {
  load(): Promise<string[]>;
  save(forms: readonly string[]): Promise<'saved' | 'full'>;
  remove(form: string): Promise<void>;
  touchVisit(): Promise<void>;
  myData(): Promise<MyData>;
  deleteMyData(): Promise<number>;
  isAdmin(): Promise<boolean>;
  adminUsers(): Promise<AdminRow[]>;
};
const bind = (api: AccountApi, user: string): Bound => ({
  load: () => api.load(user),
  save: (forms) => api.save(user, forms),
  remove: (form) => api.remove(user, form),
  touchVisit: () => api.touchVisit(user),
  myData: () => api.myData(user),
  deleteMyData: () => api.deleteMyData(user),
  isAdmin: () => api.isAdmin(user),
  adminUsers: () => api.adminUsers(user),
});
/** A client of the stand-in with no session of its own: each request carries the token the API sets. */
const bareClient = (fetchFn: typeof fetch = rest.fetch()) =>
  createClient('https://auth.hintwise.org', 'anon-key', { db: { schema: S }, global: { fetch: fetchFn }, auth: { persistSession: false, autoRefreshToken: false } });
/**
 * The page's calls for `who`, sent with the token of `token` (by default who's own; 'anon': the anon key, as a request
 * with no session; null: no token, so nothing is sent).
 */
function apiAs(who: string | null, token: string | null = who): Bound {
  return bind(supabaseAccountApi(bareClient(), async () => (token === 'anon' ? 'anon-key' : token ? tokenFor(token) : null)), who ?? ANN);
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

  it("R5.1-4: rows that name their person: Ann's token saves rows naming Ann; rows naming Ann sent with Bob's token are refused, and nobody gets them", async () => {
    // The nearest case: the owner is the session's person, and repeats are still ignored.
    expect(await apiAs(ANN).save(['ABB', 'AAB'])).toBe('saved');
    expect(await apiAs(ANN).save(['ABB'])).toBe('saved');
    expect(await rows(ANN)).toEqual(['AAB', 'ABB']);
    // The named case: the session has become Bob's, the rows still name Ann (the person the page asked).
    const refused = await apiAs(ANN, BOB).save(['AABB', 'ABABB']).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(AccountError);
    expect((refused as AccountError).code).toBe('42501');
    expect(await rows(BOB)).toEqual([]);
    expect(await rows(ANN)).toEqual(['AAB', 'ABB']);
    // Another form: the anon key with rows naming Ann is refused too.
    await expect(apiAs(ANN, 'anon').save(['A'])).rejects.toBeInstanceOf(AccountError);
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

  it('signed out (the anon key) every call is refused: nothing is granted to anon', async () => {
    const anon = apiAs(ANN, 'anon');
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

describe('R4.1-8 reading in pages under the Data API row cap', () => {
  afterEach(() => {
    rest.maxRows = null;
  });

  it('the named case: with a cap of 3 rows, the admin list of 8 people comes whole, in the function\'s order, page after page', async () => {
    await rest.addUser(ADMIN, 'admin@example.com');
    await rest.db.query('insert into platform.admins (user_id) values ($1)', [ADMIN]);
    const people = Array.from({ length: 8 }, (_, i) => uid(100 + i));
    for (const [i, id] of people.entries()) {
      await rest.addUser(id, `p${i}@example.com`);
      await rest.db.query(`insert into ${S}.visits (user_id, first_seen, last_seen) values ($1, $2, $2)`, [id, new Date(Date.UTC(2026, 11, 1 + i)).toISOString()]);
    }
    const whole = await apiAs(ADMIN).adminUsers();
    rest.maxRows = 3;
    rest.seen.length = 0;
    const paged = await apiAs(ADMIN).adminUsers();
    expect(paged).toEqual(whole);
    expect(paged.map((r) => r.email)).toEqual(people.map((_, i) => `p${7 - i}@example.com`));
    // 3 + 3 + 2, then an empty page ends it.
    expect(rest.seen.filter((x) => x === 'POST /rest/v1/rpc/admin_users')).toHaveLength(4);
  });

  it('the nearest case: with no cap, one page and an empty one; another form: 500 patterns under a cap of 7 load whole, and so does my data', async () => {
    await rest.addUser(ADMIN, 'admin@example.com');
    await rest.db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [ADMIN]);
    await apiAs(ANN).touchVisit();
    rest.seen.length = 0;
    expect(await apiAs(ADMIN).adminUsers()).toHaveLength(1);
    expect(rest.seen.filter((x) => x === 'POST /rest/v1/rpc/admin_users')).toHaveLength(2);
    const forms = Array.from({ length: 500 }, (_, i) => `B${i.toString(2).padStart(12, '0').replace(/0/g, 'A').replace(/1/g, 'B')}`);
    await apiAs(ANN).save(forms);
    rest.maxRows = 7;
    expect((await apiAs(ANN).load()).sort()).toEqual([...forms].sort());
    expect((await apiAs(ANN).myData()).patterns).toHaveLength(500);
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
    });
    const api = bind(supabaseAccountApi(broken, async () => tokenFor(ANN)), ANN);
    const calls = [() => api.load(), () => api.save(['ABB']), () => api.remove('ABB'), () => api.touchVisit(), () => api.myData(), () => api.deleteMyData(), () => api.isAdmin(), () => api.adminUsers()];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(AccountError);
    const odd = createClient('https://auth.hintwise.org', 'anon-key', {
      db: { schema: S },
      global: { fetch: (async () => new Response('"many"', { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch },
    });
    const oddApi = bind(supabaseAccountApi(odd, async () => tokenFor(ANN)), ANN);
    await expect(oddApi.deleteMyData()).rejects.toThrow('unexpected answer');
    expect(await oddApi.isAdmin()).toBe(false);
  });
});

describe('RTR-1 and RTR-2: one shared client whose stored session lags the sign-in event, in both orders (D-81)', () => {
  /** Who each request went as, from its bearer token: a person's id, or "anon". */
  let sent: string[] = [];
  const subOf = (auth: string | null) => {
    const part = auth?.replace(/^Bearer /, '').split('.')[1];
    try {
      return (JSON.parse(Buffer.from(part ?? '', 'base64url').toString('utf8')) as { sub?: string }).sub ?? 'anon';
    } catch {
      return 'anon';
    }
  };
  /** The page's one client: its session lives in `storage`, as supabase-js keeps it in `localStorage`. */
  const storage = new Map<string, string>();
  const KEY = 'sb-test-auth-token';
  const session = (who: string) => ({
    access_token: tokenFor(who),
    refresh_token: `refresh-${who}`,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: who, aud: 'authenticated', role: 'authenticated', email: `${who.slice(-4)}@example.com`, app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' },
  });
  /** Another tab's sign-in (or sign-out) written into the shared storage, with no event in this tab. */
  const store = (who: string | null) => (who ? storage.set(KEY, JSON.stringify(session(who))) : storage.delete(KEY));
  let tokens: ReturnType<typeof sessionTokens>;
  let api: AccountApi;
  beforeEach(async () => {
    storage.clear();
    sent = [];
    const client = createClient('https://auth.hintwise.org', 'anon-key', {
      db: { schema: S },
      global: {
        fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
          sent.push(`${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/rest/v1/', '')} as ${subOf(new Headers(init?.headers).get('Authorization'))}`);
          return rest.fetch()(input, init);
        }) as typeof fetch,
      },
      auth: {
        storageKey: KEY,
        storage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) },
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    tokens = sessionTokens(async () => (await client.auth.getSession()).data.session);
    api = supabaseAccountApi(client, tokens.tokenFor);
    // Ann (an admin) has AAB and ABB and a visit; Bob has B and a visit.
    await rest.addUser(ANN, 'ann@example.com');
    await rest.addUser(BOB, 'bob@example.com');
    await rest.db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [ANN]);
    await apiAs(ANN).save(['AAB', 'ABB']);
    await apiAs(ANN).touchVisit();
    await apiAs(BOB).save(['B']);
    await apiAs(BOB).touchVisit();
  });
  const as = () => sent.map((x) => x.replace(ANN, 'ann').replace(BOB, 'bob'));

  it("the named case, the event first (T-B, T-D, T-E): storage still holds Ann's session, the event carried Bob's: the load, My data, the admin check, remove and delete go as Bob and touch Bob's rows only", async () => {
    store(ANN);
    tokens.carry(session(BOB));
    expect(await api.load(BOB)).toEqual(['B']);
    const mine = await api.myData(BOB);
    expect(mine.patterns.map((p) => p.pattern)).toEqual(['B']);
    expect(await api.isAdmin(BOB)).toBe(false);
    await expect(api.adminUsers(BOB)).rejects.toMatchObject({ code: '42501' });
    await api.remove(BOB, 'AAB');
    expect(await rows(ANN)).toEqual(['AAB', 'ABB']);
    expect(await api.deleteMyData(BOB)).toBe(1);
    expect(await rows(ANN)).toEqual(['AAB', 'ABB']);
    expect(await rows(BOB)).toEqual([]);
    expect(as().every((x) => x.endsWith(' as bob'))).toBe(true);
    expect(as()).toContain('GET patterns as bob');
    expect(as()).toContain('GET visits as bob');
    expect(as()).toContain('POST rpc/is_admin as bob');
    expect(as()).toContain('DELETE patterns as bob');
    expect(as()).toContain('POST rpc/delete_my_data as bob');
  });

  it('another form, the event first from signed out (T-A): storage is empty, the event carried Ann: her visit and her list go as Ann, not refused', async () => {
    tokens.carry(session(ANN));
    await api.touchVisit(ANN);
    expect(await api.load(ANN)).toEqual(['AAB', 'ABB']);
    expect(await api.isAdmin(ANN)).toBe(true);
    expect(await api.adminUsers(ANN)).toHaveLength(2);
    expect(as().every((x) => x.endsWith(' as ann'))).toBe(true);
  });

  it("the other order, storage first (RTR-2, T-C): storage already holds Bob's, the page still works for Ann, whose event carried hers: remove, Download's read and delete act for Ann", async () => {
    tokens.carry(session(ANN));
    store(BOB);
    await api.remove(ANN, 'AAB');
    expect(await rows(ANN)).toEqual(['ABB']);
    expect(await rows(BOB)).toEqual(['B']);
    const file = await api.myData(ANN);
    expect(file.patterns.map((p) => p.pattern)).toEqual(['ABB']);
    expect(await api.load(ANN)).toEqual(['ABB']);
    expect(await api.isAdmin(ANN)).toBe(true);
    expect(await api.adminUsers(ANN)).toHaveLength(2);
    expect(await api.deleteMyData(ANN)).toBe(1);
    expect(await rows(BOB)).toEqual(['B']);
    expect(as().every((x) => x.endsWith(' as ann'))).toBe(true);
  });

  it('the nearest case: storage and the event both hold Ann: every call goes as Ann; the stored session wins when it is the person\'s (a refreshed token)', async () => {
    store(ANN);
    tokens.carry({ ...session(ANN), access_token: 'stale-token' });
    expect(await api.load(ANN)).toEqual(['AAB', 'ABB']);
    expect(await api.save(ANN, ['AABB'])).toBe('saved');
    expect(as()).toEqual(['GET patterns as ann', 'GET patterns as ann', 'POST patterns as ann']);
  });

  it('neither holds the person: each call fails as a failed call, with nothing sent, never as empty or done', async () => {
    store(BOB);
    tokens.carry(session(BOB));
    const calls = [() => api.load(ANN), () => api.save(ANN, ['A']), () => api.remove(ANN, 'AAB'), () => api.touchVisit(ANN), () => api.myData(ANN), () => api.deleteMyData(ANN), () => api.isAdmin(ANN), () => api.adminUsers(ANN)];
    for (const call of calls) await expect(call()).rejects.toThrow(NO_SESSION);
    expect(sent).toEqual([]);
    expect(await rows(ANN)).toEqual(['AAB', 'ABB']);
    // Signed out everywhere, likewise.
    store(null);
    tokens.carry(null);
    await expect(api.load(BOB)).rejects.toBeInstanceOf(AccountError);
    expect(sent).toEqual([]);
  });

  it('sessionTokens: the event\'s session as it stood when the request was made, and a storage that cannot be read leaves the carried one', async () => {
    let answer: (s: null) => void = () => undefined;
    const slow = sessionTokens(() => new Promise((r) => (answer = r)));
    slow.carry(session(ANN));
    const asked = slow.tokenFor(ANN);
    slow.carry(session(BOB));
    answer(null);
    expect(await asked).toBe(tokenFor(ANN));
    const broken = sessionTokens(async () => {
      throw new Error('storage blocked');
    });
    broken.carry(session(BOB));
    expect(await broken.tokenFor(BOB)).toBe(tokenFor(BOB));
    expect(await broken.tokenFor(ANN)).toBeNull();
  });
});

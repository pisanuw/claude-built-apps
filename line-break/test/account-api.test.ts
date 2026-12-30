// @vitest-environment node
/**
 * The signed-in person's calls (src/lib/account-api.ts) through the real supabase-js against PGlite holding 0001
 * (test/pglite-data.ts), so row level security, the grants, the triggers and the functions decide: AC-27's functions
 * as the page calls them, the progress upsert with `updated_at` (R1a.T-2) and the rows' `user_id` (AC-50).
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { AccountError, fresh, supabaseAccount, type AccountApi, type AdminUser, type DataClient, type Query } from '../src/lib/account-api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { levelById, solutionOf } from '../src/levels';
import { DataApi, tokenFor } from './pglite-data';
import { uid } from './db';

const A = uid(0xa1);
const B = uid(0xb1);
const ADMIN = uid(0xad);
const C = uid(0xc1);
const L1 = levelById('w1-01')!;
const L2 = levelById('w1-02')!;

let rest: DataApi;
const clientFor = (who: string | null) =>
  createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: rest.fetch(), headers: who ? { Authorization: `Bearer ${tokenFor(who)}` } : {} },
  });
const accountFor = (who: string | null, now?: () => Date, token?: () => string | null): AccountApi => supabaseAccount(clientFor(who) as unknown as DataClient, now, token);
/** A fake request: a promise that takes a header and ignores it. */
const q = <T,>(p: Promise<T>): Query => Object.assign(p, { setHeader: function (this: Query) { return this; } }) as unknown as Query;
const row = (level = L1, answer = solutionOf(level).optimum.answer, moves: number | null = 7) => ({ level_id: level.id, level_key: level.key, answer: [...answer], moves });

beforeAll(async () => {
  rest = await DataApi.start();
  await rest.d.addUser(A, 'ann@example.com', 'Ann Example');
  await rest.d.addUser(B, 'bob@example.com');
  await rest.d.makeAdmin(ADMIN);
  await rest.d.addUser(C, 'cat@example.com');
});

describe('touch_person (AC-48)', () => {
  it('adds the person once, and refuses a visitor who is not signed in', async () => {
    await accountFor(A).touch();
    await accountFor(A).touch();
    expect(await rest.d.su('select user_id from app_line_break.people where user_id = $1', [A])).toHaveLength(1);
    await expect(accountFor(null).touch()).rejects.toBeInstanceOf(AccountError);
  });
});

describe('progress rows (AC-49, AC-50, R1a.T-2)', () => {
  it('upserts with updated_at, moves it on a later write, and reads back only the person’s own rows', async () => {
    const t1 = new Date('2026-12-28T10:00:00Z');
    const t2 = new Date('2026-12-28T11:30:00Z');
    await accountFor(A, () => t1).saveProgress(A, [row(L1), row(L2, solutionOf(L2).greedyAnswer, null)]);
    await accountFor(B, () => t1).saveProgress(B, [row(L1, solutionOf(L1).greedyAnswer, 3)]);
    const stamp = async (who: string, level: string) =>
      new Date(((await rest.d.su<{ updated_at: Date }>('select updated_at from app_line_break.progress where user_id = $1 and level_id = $2', [who, level]))[0]).updated_at).toISOString();
    expect(await stamp(A, 'w1-01')).toBe(t1.toISOString());
    await accountFor(A, () => t2).saveProgress(A, [row(L2)]);
    expect(await stamp(A, 'w1-02')).toBe(t2.toISOString());
    expect(await stamp(A, 'w1-01')).toBe(t1.toISOString());
    const mine = await accountFor(A).loadProgress(A);
    expect(mine.map((r) => r.level_id).sort()).toEqual(['w1-01', 'w1-02']);
    expect(mine.find((r) => r.level_id === 'w1-02')?.answer).toEqual(solutionOf(L2).optimum.answer);
    expect(mine.find((r) => r.level_id === 'w1-01')?.moves).toBe(7);
    // B's row is not A's, even when A asks for B's id.
    expect(await accountFor(A).loadProgress(B)).toEqual([]);
    expect((await accountFor(B).loadProgress(B)).map((r) => r.answer)).toEqual([solutionOf(L1).greedyAnswer]);
  });
  it('refuses rows naming another person (a write that went out with the wrong token lands nowhere)', async () => {
    await expect(accountFor(A).saveProgress(B, [row(L2)])).rejects.toBeInstanceOf(AccountError);
    expect(await rest.d.su('select 1 from app_line_break.progress where user_id = $1 and level_id = $2', [B, 'w1-02'])).toHaveLength(0);
  });
  it('writes nothing for no rows', async () => {
    const before = rest.seen.length;
    await accountFor(A).saveProgress(A, []);
    expect(rest.seen.length).toBe(before);
  });
  it('saves the rule with updated_at (milestone 5 uses it)', async () => {
    await accountFor(A, () => new Date('2026-12-28T12:00:00Z')).saveRule(A, 'return greedy(p)');
    await accountFor(A, () => new Date('2026-12-28T13:00:00Z')).saveRule(A, 'return best(p)');
    const r = await rest.d.su<{ source: string; updated_at: Date }>('select source, updated_at from app_line_break.rules where user_id = $1', [A]);
    expect(r[0].source).toBe('return best(p)');
    expect(new Date(r[0].updated_at).toISOString()).toBe('2026-12-28T13:00:00.000Z');
  });
});

describe('the session’s own token (R3.1-14)', () => {
  it('sends the token onAuth delivered, not the stored one: a request for the new person reads the new person’s rows', async () => {
    // The client still holds A's token (another tab's sign-in arrived before the stored session changed).
    expect(await accountFor(A, undefined, () => tokenFor(B)).loadProgress(B)).toHaveLength(1);
    expect(await accountFor(A).loadProgress(B)).toEqual([]);
    // And a write for B goes to B, not refused as A's.
    await accountFor(A, undefined, () => tokenFor(B)).saveRule(B, 'mine');
    expect((await rest.d.su<{ source: string }>('select source from app_line_break.rules where user_id = $1', [B]))[0].source).toBe('mine');
  });
});

describe('an expired onAuth token is not sent (R3.2-2)', () => {
  const tokenAt = (sub: string, exp: number) => {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`;
  };
  it('leaves the request to the client’s own (refreshed) token once onAuth’s has under a minute left', async () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const at = Math.floor(now.getTime() / 1000);
    // The client holds A's fresh token; onAuth's token names B so the test can see which was sent.
    expect(await accountFor(A, () => now, () => tokenAt(B, at + 3600)).loadProgress(B)).toHaveLength(1);
    expect(await accountFor(A, () => now, () => tokenAt(B, at + 30)).loadProgress(B)).toEqual([]);
    expect(await accountFor(A, () => now, () => tokenAt(B, at - 3600)).loadProgress(B)).toEqual([]);
    expect(await accountFor(A, () => now, () => 'not-a-jwt').loadProgress(B)).toEqual([]);
    expect(fresh(tokenAt(B, at + 61), now)).toBe(true);
    expect(fresh(tokenAt(B, at + 60), now)).toBe(false);
    expect(fresh('a.e30.c', now)).toBe(false);
  });
});

describe('"Delete my data" and "Download my data" carry onAuth’s token whatever its age (R3.F1-1)', () => {
  const tokenAt = (sub: string, exp: number) => {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp })}.c2ln`;
  };
  const subOf = (auth: string | null) => (auth ? (JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString()) as { sub: string }).sub : null);
  /** A client whose stored session is `stored`'s, recording the bearer token each request carries. */
  const recording = (stored: string, sent: (string | null)[]) =>
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (url: RequestInfo | URL, init?: RequestInit) => {
          sent.push(subOf(new Headers(init?.headers).get('Authorization')));
          return rest.fetch()(url, init);
        },
        headers: { Authorization: `Bearer ${tokenFor(stored)}` },
      },
    }) as unknown as DataClient;
  for (const call of ['deleteData', 'exportData'] as const) {
    it(`${call}: Bob's session stored, Ann's onAuth token with 30 s left and then expired is sent; with none nothing is sent`, async () => {
      const now = new Date('2026-12-29T12:00:00Z');
      const at = Math.floor(now.getTime() / 1000);
      const bobsRows = (await rest.d.su('select 1 from app_line_break.progress where user_id = $1', [B])).length;
      for (const exp of [at + 30, at - 3600]) {
        const sent: (string | null)[] = [];
        // C stands for Ann here, so the file's own delete test keeps A's rows.
        await supabaseAccount(recording(B, sent), () => now, () => tokenAt(C, exp))[call]();
        expect(sent).toEqual([C]);
      }
      const sent: (string | null)[] = [];
      const before = rest.seen.length;
      await expect(supabaseAccount(recording(B, sent), () => now, () => null)[call]()).rejects.toBeInstanceOf(AccountError);
      expect(sent).toEqual([]);
      expect(rest.seen.length).toBe(before);
      expect((await rest.d.su('select 1 from app_line_break.progress where user_id = $1', [B])).length).toBe(bobsRows);
    });
  }
  it('saves and reads keep D-90: in the token’s last minute they leave the header to the client', async () => {
    const now = new Date('2026-12-29T12:00:00Z');
    const sent: (string | null)[] = [];
    await supabaseAccount(recording(B, sent), () => now, () => tokenAt(C, Math.floor(now.getTime() / 1000) + 30)).loadProgress(C);
    expect(sent).toEqual([B]);
  });
});

describe('export, delete and the admin functions (AC-27, AC-53, AC-54)', () => {
  it('exports the person’s own data in the contract’s format', async () => {
    const data = await accountFor(A, undefined, () => tokenFor(A)).exportData();
    expect(data.format).toBe('line-break-export-1');
    expect((data.progress as unknown[]).length).toBe(2);
    expect((data.rule as { source: string }).source).toBe('return best(p)');
  });
  it('deletes the person’s progress and rule and says how many, leaving others’ rows', async () => {
    expect(await accountFor(A, undefined, () => tokenFor(A)).deleteData()).toEqual({ progress: 2, rules: 1, classes: 0 });
    expect(await accountFor(A).loadProgress(A)).toEqual([]);
    expect(await accountFor(B).loadProgress(B)).toHaveLength(1);
  });
  it('answers not_admin to anyone else, and the lists to an admin', async () => {
    expect(await accountFor(A).adminUsers()).toBe('not_admin');
    expect(await accountFor(A).adminStats()).toBe('not_admin');
    await accountFor(B).touch();
    const users = await accountFor(ADMIN).adminUsers();
    expect(users).not.toBe('not_admin');
    expect((users as readonly AdminUser[]).map((u) => u.email)).toEqual(['bob@example.com', 'ann@example.com']);
    expect((users as readonly AdminUser[])[1].display_name).toBe('Ann Example');
    const stats = await accountFor(ADMIN).adminStats();
    expect(stats).toMatchObject({ keys: [], other_keys: 0, total_rows: 0, today_rows: 0, classes: 0, members: 0 });
  });
});

describe('failures are AccountErrors', () => {
  // supabase-js tries a GET three more times (1, 2 and 4 seconds apart) before it gives up.
  it('when the database cannot be reached', { timeout: 20_000 }, async () => {
    rest.failing = /./;
    try {
      await expect(accountFor(A).loadProgress(A)).rejects.toBeInstanceOf(AccountError);
      await expect(accountFor(A).saveProgress(A, [row()])).rejects.toBeInstanceOf(AccountError);
      await expect(accountFor(A).exportData()).rejects.toBeInstanceOf(AccountError);
    } finally {
      rest.failing = null;
    }
  });
  it('when an answer is not the contract', async () => {
    const answers: Record<string, unknown> = {
      touch_person: { ok: false, error: 'x' },
      export_my_data: { ok: true, format: 'other' },
      delete_my_data: { ok: true, progress: 'x' },
      admin_users: { ok: true, users: 'x' },
      admin_stats: { ok: true, keys: [] },
    };
    const fake: DataClient = {
      rpc: (fn) => q(Promise.resolve({ data: answers[fn], error: null })),
      from: () => ({
        select: () => ({ eq: () => q(Promise.resolve({ data: { not: 'rows' }, error: null })) }),
        upsert: () => q(Promise.reject(new Error('down'))),
      }),
    };
    const api = supabaseAccount(fake);
    for (const call of [api.touch(), api.exportData(), api.deleteData(), api.adminUsers(), api.adminStats(), api.loadProgress(A), api.saveRule(A, 'x')])
      await expect(call).rejects.toBeInstanceOf(AccountError);
    const odd = supabaseAccount({ ...fake, rpc: () => q(Promise.resolve({ data: { ok: true, users: [{}], keys: [{}], other_keys: 0, other_rows: 0, total_rows: 0, class_rows: 0, today_rows: 0, classes: 0, members: 0 }, error: null })) });
    expect(await odd.adminUsers()).toEqual([{ user_id: '', email: null, display_name: null, first_seen: '', last_seen: '' }]);
    expect((await odd.adminStats()) as unknown).toMatchObject({ keys: [{ level_key: '', rows: 0, players: 0 }] });
    await expect(supabaseAccount({ ...fake, rpc: () => q(Promise.resolve({ data: { ok: false, error: 'not_admin' }, error: null })) }).exportData()).rejects.toBeInstanceOf(AccountError);
  });
});

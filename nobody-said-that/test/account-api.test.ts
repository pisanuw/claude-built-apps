/**
 * src/lib/account-api.ts against the Data API stand-in (test/pglite-rest.ts: a real Postgres with migration 0001, each
 * request as the person its token names), through the real supabase-js client: what the page sends and reads for
 * AC-32 (touch_person, record_solve and its 22023), AC-33 (a failed save is reported), AC-36 (the export's rows, the
 * deletion of one's own rows) and AC-37 (admin_users). Each call names its person and carries that person's token as its
 * own header, whoever the client's storage names (R5.3-1, D-100).
 */
import { createClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it } from 'vitest';
import { PAGE, supabaseAccountApi, toAdminAnswer, toSolveRow, type AccountApi, type TokenFor } from '../src/lib/account-api';
import { sessionTokens } from '../src/signin';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

let rest: PgRest;
const A = uid(0xa1);
const B = uid(0xb2);

/**
 * The page's client with `who`'s session in its storage, every request answered by the stand-in through `fetch`. The
 * page holds a token for `who` alone, unless `tokens` says otherwise.
 */
function apiFor(who: string, fetchImpl?: typeof fetch, tokens: TokenFor = async (user) => (user === who ? tokenFor(who) : null)): AccountApi {
  const client = createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    global: { fetch: fetchImpl ?? rest.fetch() },
    accessToken: async () => tokenFor(who),
  }) as unknown as AppClient;
  return supabaseAccountApi(client, tokens);
}

const refused: typeof fetch = async () => {
  throw new TypeError('Failed to fetch');
};

beforeEach(async () => {
  rest = await PgRest.start();
  await rest.addUser(A, 'a@example.com');
  await rest.addUser(B, 'b@example.com');
});

describe('touch_person (AC-32)', () => {
  it('creates the caller\'s people row; a failed call throws nothing', async () => {
    await apiFor(A).touch(A);
    expect(await rest.su(`select user_id from ${S}.people`)).toEqual([{ user_id: A }]);
    await expect(apiFor(A, refused).touch(A)).resolves.toBeUndefined();
    const broken: typeof fetch = async () => new Response('{"code":"XX000","message":"down"}', { status: 500 });
    await expect(apiFor(A, broken).touch(A)).resolves.toBeUndefined();
  });
});

describe('record_solve (AC-32, AC-33)', () => {
  it('returns the kept row, and the better of two records', async () => {
    const api = apiFor(A);
    const first = await api.record(A, '07', { lines: 3, tries: 5 });
    expect(first).toMatchObject({ ok: true, row: { case_id: '07', lines: 3, tries: 5 } });
    const worse = await api.record(A, '07', { lines: 4, tries: 1 });
    expect(worse).toMatchObject({ ok: true, row: { case_id: '07', lines: 3, tries: 5 } });
    expect(await rest.su(`select user_id, case_id, lines, tries from ${S}.solves`)).toEqual([{ user_id: A, case_id: '07', lines: 3, tries: 5 }]);
  });

  it('a refusal with SQLSTATE 22023 is "invalid"; any other failure is not', async () => {
    expect(await apiFor(A).record(A, '07', { lines: 0, tries: 1 })).toEqual({ ok: false, invalid: true });
    expect(await apiFor(A, refused).record(A, '07', { lines: 1, tries: 1 })).toEqual({ ok: false, invalid: false });
    const unavailable: typeof fetch = async () => new Response('{"code":"PGRST000","message":"down"}', { status: 503 });
    expect(await apiFor(A, unavailable).record(A, '07', { lines: 1, tries: 1 })).toEqual({ ok: false, invalid: false });
    const odd: typeof fetch = async () => new Response('{"case_id":"07"}', { status: 200, headers: { 'content-type': 'application/json' } });
    expect(await apiFor(A, odd).record(A, '07', { lines: 1, tries: 1 })).toEqual({ ok: false, invalid: false });
  });
});

describe('reading the account (AC-33, AC-36)', () => {
  it('reads every own row, a page after another until an empty one, even when the server caps a page below PAGE', async () => {
    for (const id of ['01', '02', '03', '04', '05']) await apiFor(A).record(A, id, { lines: 1, tries: 1 });
    await apiFor(B).record(B, '09', { lines: 2, tries: 2 });
    const all = await apiFor(A).solves(A);
    expect(all.map((r) => r.case_id)).toEqual(['01', '02', '03', '04', '05']);
    // A cap of 2 rows a page: the reads go on from where each page ended.
    const seen: string[] = [];
    const capped: typeof fetch = async (input, init) => {
      const res = await rest.fetch()(input, init);
      const url = String(input);
      seen.push(new URL(url).search);
      if (!url.includes('/rest/v1/solves')) return res;
      const rows = (await res.json()) as unknown[];
      return new Response(JSON.stringify(rows.slice(0, 2)), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    expect((await apiFor(A, capped).solves(A)).map((r) => r.case_id)).toEqual(['01', '02', '03', '04', '05']);
    expect(seen.map((q) => new URLSearchParams(q).get('offset') ?? '0')).toEqual(['0', '2', '4', '5']);
    expect(PAGE).toBe(1000);
  });

  it('the person\'s own people row, or null; a failed read throws', async () => {
    expect(await apiFor(A).person(A)).toBeNull();
    await apiFor(A).touch(A);
    await apiFor(B).touch(B);
    expect(await apiFor(A).person(A)).toMatchObject({ user_id: A });
    // A read that fails at once (a 400: supabase-js retries only a lost request, a 503 or a 520).
    const bad: typeof fetch = async () => new Response('{"code":"X","message":"no"}', { status: 400 });
    await expect(apiFor(A, bad).person(A)).rejects.toThrow();
    await expect(apiFor(A, bad).solves(A)).rejects.toThrow();
  });

  it('deletes the person\'s own rows and nobody else\'s; a failure throws', async () => {
    await apiFor(A).record(A, '01', { lines: 1, tries: 1 });
    await apiFor(B).record(B, '01', { lines: 1, tries: 1 });
    await apiFor(A).deleteSolves(A);
    expect(await rest.su(`select user_id from ${S}.solves`)).toEqual([{ user_id: B }]);
    // Asking to delete B's rows with A's token deletes nothing: row level security.
    await apiFor(A, undefined, async () => tokenFor(A)).deleteSolves(B);
    expect(await rest.su(`select user_id from ${S}.solves`)).toEqual([{ user_id: B }]);
    await expect(apiFor(A, refused).deleteSolves(A)).rejects.toThrow();
  });
});

describe('admin_users (AC-37)', () => {
  it('not_admin for a person who is not an admin; the list for an admin', async () => {
    await apiFor(B).touch(B);
    expect(await apiFor(A).adminUsers(A)).toEqual({ ok: false });
    await rest.su('insert into platform.admins (user_id) values ($1)', [A]);
    const answer = await apiFor(A).adminUsers(A);
    expect(answer).toMatchObject({ ok: true, users: [{ user_id: B, email: 'b@example.com', name: null, solved: 0 }] });
    await expect(apiFor(A, refused).adminUsers(A)).rejects.toThrow();
  });

  it('anything but the function\'s object is a failure', () => {
    expect(() => toAdminAnswer({ ok: true })).toThrow();
    expect(() => toAdminAnswer({ ok: true, users: [{ user_id: 'x' }] })).toThrow();
    expect(() => toAdminAnswer(null)).toThrow();
    expect(toAdminAnswer({ ok: true, users: [] })).toEqual({ ok: true, users: [] });
    expect(toSolveRow({ case_id: '1', lines: 1, tries: 1, solved_at: 'x' })).toBeNull();
    expect(toSolveRow('row')).toBeNull();
  });
});

describe('the token of the person each call is for (R5.3-1)', () => {
  /** Each request's path and the person its Authorization header names. */
  function seen(log: string[]): typeof fetch {
    return async (input, init) => {
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      const payload = auth.split('.')[1];
      const sub = payload ? (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub: string }).sub : 'none';
      log.push(`${new URL(String(input)).pathname} ${sub === A ? 'A' : sub === B ? 'B' : sub}`);
      return rest.fetch()(input, init);
    };
  }

  it('storage names B, the page was told of A: every call for A goes as A, and writes and reads A\'s rows', async () => {
    await rest.su('insert into platform.admins (user_id) values ($1)', [A]);
    await apiFor(B).record(B, '09', { lines: 2, tries: 2 });
    const tokens = sessionTokens(async () => ({ access_token: tokenFor(B), user: { id: B } }));
    tokens.carry({ access_token: tokenFor(A), user: { id: A } });
    const log: string[] = [];
    const api = apiFor(B, seen(log), tokens.tokenFor);
    await api.touch(A);
    expect(await api.record(A, '07', { lines: 3, tries: 5 })).toMatchObject({ ok: true, row: { case_id: '07' } });
    expect((await api.solves(A)).map((r) => r.case_id)).toEqual(['07']);
    expect(await api.person(A)).toMatchObject({ user_id: A });
    expect(await api.adminUsers(A)).toMatchObject({ ok: true });
    await api.deleteSolves(A);
    expect(log).toEqual([
      '/rest/v1/rpc/touch_person A',
      '/rest/v1/rpc/record_solve A',
      '/rest/v1/solves A',
      '/rest/v1/solves A',
      '/rest/v1/people A',
      '/rest/v1/rpc/admin_users A',
      '/rest/v1/solves A',
    ]);
    expect(await rest.su(`select user_id, case_id from ${S}.solves order by user_id`)).toEqual([{ user_id: B, case_id: '09' }]);
    expect(await rest.su(`select user_id from ${S}.people`)).toEqual([{ user_id: A }]);
  });

  it('the nearest case: storage and event both name A, and A\'s calls go as A', async () => {
    const log: string[] = [];
    const api = apiFor(A, seen(log));
    await api.touch(A);
    await api.record(A, '01', { lines: 1, tries: 1 });
    expect(log).toEqual(['/rest/v1/rpc/touch_person A', '/rest/v1/rpc/record_solve A']);
  });

  it('no token for the person: nothing is sent, and each call fails as a failed request does', async () => {
    const log: string[] = [];
    const api = apiFor(B, seen(log), async () => null);
    await expect(api.touch(A)).resolves.toBeUndefined();
    expect(await api.record(A, '07', { lines: 1, tries: 1 })).toEqual({ ok: false, invalid: false });
    await expect(api.solves(A)).rejects.toThrow();
    await expect(api.person(A)).rejects.toThrow();
    await expect(api.deleteSolves(A)).rejects.toThrow();
    await expect(api.adminUsers(A)).rejects.toThrow();
    expect(log).toEqual([]);
  });
});

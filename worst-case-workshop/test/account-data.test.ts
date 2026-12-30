/**
 * The account's data calls (src/lib/account-data.ts; AC-30 to AC-34 on the account side), run through supabase-js
 * itself against the Data API stand-in over migration 0001 in PGlite (test/pglite-rest.ts), and the same cases on the
 * memory fake the page tests use (test/fakes.ts), so the fake keeps the database's rules (knowledge, Builder,
 * 2026-12-24, Share-a-Deck's pattern).
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { refusalOf, SaveError, SessionMoved, SupabaseAccountData, waitForSession, type AccountData } from '../src/lib/account-data';
import { pinnedClient, type SessionNow } from '../src/lib/person-client';
import { uid } from './db';
import { World } from './fakes';
import { PgRest, SCHEMA, subjectOf, tokenFor } from './pglite-rest';

/** n different arrangements: sorted cards with one pair of places swapped, a different pair each. */
const many = (n: number) => {
  const out: number[][] = [];
  for (let i = 0; i < 20 && out.length < n; i++)
    for (let j = i + 1; j < 20 && out.length < n; j++) {
      const c = sortedCards();
      [c[i], c[j]] = [c[j], c[i]];
      out.push(c);
    }
  return out;
};

interface Backend {
  data(person: string): AccountData;
  makeAdmin(person: string): Promise<void>;
  close(): Promise<void>;
}

const backends: [string, () => Promise<Backend>][] = [
  [
    'supabase-js over PGlite',
    async () => {
      const rest = await PgRest.start();
      return {
        data: (person) =>
          new SupabaseAccountData(
            createClient('https://auth.hintwise.org', 'anon-key', {
              db: { schema: SCHEMA },
              global: { fetch: rest.fetch() },
              accessToken: async () => tokenFor(person),
            }) as never,
            person,
          ),
        makeAdmin: async (person) => {
          await rest.addUser(person);
          await rest.db.query('insert into platform.admins (user_id) values ($1)', [person]);
        },
        close: () => rest.db.close(),
      };
    },
  ],
  [
    'the memory fake',
    async () => {
      const world = new World();
      return { data: (person) => world.data(person), makeAdmin: async (person) => void world.admins.add(person), close: async () => undefined };
    },
  ],
];

describe.each(backends)('the account data, %s', (_, make) => {
  let b: Backend;
  const A = uid(0xa1);
  const B = uid(0xb1);
  beforeAll(async () => {
    b = await make();
  }, 30_000);
  afterAll(async () => b.close());

  it('lists nothing at first; a save comes back newest first, with its id and date', async () => {
    const a = b.data(A);
    expect(await a.list()).toEqual([]);
    const first = await a.add(reversedCards());
    const second = await a.add(organPipe(20));
    expect(first.cards).toEqual(reversedCards());
    expect(typeof first.id).toBe('string');
    expect(Date.parse(first.created_at)).not.toBeNaN();
    const list = await a.list();
    expect(list.map((r) => r.id)).toEqual([second.id, first.id]);
  });

  it('refuses a repeat as "duplicate"', async () => {
    const e = await b
      .data(A)
      .add(reversedCards())
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SaveError);
    expect((e as SaveError).kind).toBe('duplicate');
  });

  it('keeps the date given for a copy (AC-32)', async () => {
    const row = await b.data(A).add(sortedCards(), '2026-01-02T03:04:05.000Z');
    expect(Date.parse(row.created_at)).toBe(Date.parse('2026-01-02T03:04:05.000Z'));
    // The oldest date sorts last.
    expect((await b.data(A).list()).at(-1)!.id).toBe(row.id);
  });

  it('another person sees and deletes nothing of A\'s', async () => {
    const other = b.data(B);
    expect(await other.list()).toEqual([]);
    const rowOfA = (await b.data(A).list())[0];
    await other.remove(rowOfA.id);
    expect((await b.data(A).list()).map((r) => r.id)).toContain(rowOfA.id);
    expect((await other.exportData()).arrangements).toEqual([]);
  });

  it('removes one of A\'s own', async () => {
    const a = b.data(A);
    const [top] = await a.list();
    await a.remove(top.id);
    expect((await a.list()).map((r) => r.id)).not.toContain(top.id);
  });

  it('the visit: touch_visit() writes it, the download holds it with the arrangements', async () => {
    const a = b.data(A);
    expect((await a.exportData()).visit).toBeNull();
    await a.touchVisit();
    const data = await a.exportData();
    expect(data.visit).not.toBeNull();
    expect(Date.parse(data.visit!.first_seen)).not.toBeNaN();
    expect(data.arrangements.map((r) => r.cards)).toEqual((await a.list()).map((r) => r.cards));
    expect(Object.keys(data.arrangements[0]).sort()).toEqual(['cards', 'created_at']);
  });

  it('a 51st different arrangement is refused as "limit", and a repeat at 50 still as "duplicate"', async () => {
    const C = uid(0xc1);
    const c = b.data(C);
    const fifty = many(50);
    expect(new Set(fifty.map((x) => x.join())).size).toBe(50);
    for (const cards of fifty) await c.add(cards);
    expect(await c.list()).toHaveLength(50);
    const limit = await c.add(reversedCards()).catch((x: unknown) => x);
    expect((limit as SaveError).kind).toBe('limit');
    const repeat = await c.add(fifty[7]).catch((x: unknown) => x);
    expect((repeat as SaveError).kind).toBe('duplicate');
  }, 30_000);

  it('deleteAll removes the arrangements and the visit, and nobody else\'s', async () => {
    const a = b.data(A);
    await b.data(B).add(reversedCards());
    await a.deleteAll();
    expect(await a.list()).toEqual([]);
    expect(await a.exportData()).toEqual({ arrangements: [], visit: null });
    expect(await b.data(B).list()).toHaveLength(1);
  });

  it('is_admin() and admin_users(): an admin gets the list, anyone else is refused', async () => {
    const D = uid(0xd1);
    expect(await b.data(B).isAdmin()).toBe(false);
    await expect(b.data(B).adminUsers()).rejects.toBeTruthy();
    await b.makeAdmin(D);
    expect(await b.data(D).isAdmin()).toBe(true);
    await b.data(B).touchVisit();
    const users = await b.data(D).adminUsers();
    const bob = users.find((u) => u.email.endsWith('00b1@example.com'))!;
    expect(bob.first_seen).not.toBeNull();
    expect(bob.cards).toEqual([reversedCards()]);
  });
});

describe('what a save can answer (section 5)', () => {
  it('23505 is a repeat, P0001 arrangement_limit the 51st, anything else a failure', () => {
    expect(refusalOf({ code: '23505', message: 'duplicate key' })).toBe('duplicate');
    expect(refusalOf({ code: 'P0001', message: 'arrangement_limit' })).toBe('limit');
    expect(refusalOf({ code: 'P0001', message: 'not_admin' })).toBe('failed');
    expect(refusalOf({ code: '42501' })).toBe('failed');
    expect(refusalOf(null)).toBe('failed');
  });

  it('a request that throws (no connection) is a failure', async () => {
    const client = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: () => Promise.reject(new TypeError('Failed to fetch')),
          }),
        }),
      }),
    };
    const e = await new SupabaseAccountData(client as never, uid(1)).add(sortedCards()).catch((x: unknown) => x);
    expect((e as SaveError).kind).toBe('failed');
  });
});

describe('waitForSession', () => {
  it('waits until the client holds the person\'s session before a call', async () => {
    const seen: string[] = [];
    let holder: string | null = uid(1);
    const data = { list: async () => (seen.push(`list as ${holder}`), []) };
    const pauses: number[] = [];
    const wrapped = waitForSession(data, uid(2), async () => holder, async (ms) => {
      pauses.push(ms);
      holder = uid(2);
    });
    await wrapped.list();
    expect(seen).toEqual([`list as ${uid(2)}`]);
    expect(pauses).toEqual([50]);
  });

  it('after its tries it throws SessionMoved and makes no call; it leaves non-functions alone', async () => {
    let called = 0;
    const data = { list: async () => (called++, 'called'), name: 'x' };
    const pauses: number[] = [];
    const wrapped = waitForSession(data, uid(2), async () => uid(1), async (ms) => void pauses.push(ms), 3);
    await expect(wrapped.list()).rejects.toBeInstanceOf(SessionMoved);
    expect(called).toBe(0);
    expect(pauses).toEqual([50, 50, 50]);
    expect(wrapped.name).toBe('x');
    // A session that cannot be read counts as nobody's.
    const failing = waitForSession(data, uid(2), () => Promise.reject(new Error('no')), async () => undefined, 2);
    await expect(failing.list()).rejects.toBeInstanceOf(SessionMoved);
    expect(called).toBe(0);
  });

  it('R5.1-1: checks before every call, not once per person: a call after the session moved to someone else is not made', async () => {
    const seen: string[] = [];
    let holder: string | null = uid(2);
    const data = { add: async (c: string) => void seen.push(`${c} as ${holder}`) };
    const wrapped = waitForSession(data, uid(2), async () => holder, async () => undefined, 3);
    await wrapped.add('first');
    holder = null;
    holder = uid(3);
    await expect(wrapped.add('second')).rejects.toBeInstanceOf(SessionMoved);
    expect(seen).toEqual([`first as ${uid(2)}`]);
  });
});

describe('R5.1-1 pinnedClient: each request carries the person\'s own token, or is not sent', () => {
  let rest: PgRest;
  beforeAll(async () => {
    rest = await PgRest.start();
  }, 30_000);
  afterAll(async () => rest.db.close());

  it('sends the session\'s token while the session is the person\'s; once it is another\'s, nothing is sent and the call fails', async () => {
    const A = uid(0xa7);
    const B = uid(0xb7);
    let now: SessionNow | null = { userId: A, token: tokenFor(A) };
    const sent: string[] = [];
    const base = rest.fetch();
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push(`${init?.method ?? 'GET'} ${subjectOf(new Headers(init?.headers).get('authorization') ?? undefined)}`);
      return base(input, init);
    }) as typeof fetch;
    const a = new SupabaseAccountData(pinnedClient('https://auth.hintwise.org', 'anon-key', A, async () => now, spy), A);
    await a.add(organPipe(20));
    await a.touchVisit();
    expect(sent).toEqual([`POST ${A}`, `POST ${A}`]);
    // B signs in on the page's one client: A's data object sends nothing more, with B's token or any other.
    now = { userId: B, token: tokenFor(B) };
    const e = await a.add(reversedCards()).catch((x: unknown) => x);
    expect((e as SaveError).kind).toBe('failed');
    await expect(a.touchVisit()).rejects.toBeTruthy();
    await expect(a.deleteAll()).rejects.toBeTruthy();
    now = null;
    await expect(a.remove(uid(1))).rejects.toBeTruthy();
    expect(sent).toEqual([`POST ${A}`, `POST ${A}`]);
    const bRows = await rest.db.query(`select cards from ${SCHEMA}.arrangements where user_id = $1`, [B]);
    expect(bRows.rows).toEqual([]);
    const aRows = await rest.db.query(`select cards from ${SCHEMA}.arrangements where user_id = $1`, [A]);
    expect(aRows.rows).toHaveLength(1);
    // Back to A: A's calls go again, with A's token.
    now = { userId: A, token: tokenFor(A) };
    expect((await a.list()).map((r) => r.cards)).toEqual([organPipe(20)]);
    expect(sent.at(-1)).toBe(`GET ${A}`);
  });

  it('R5.1-3: deleteAll throws when the arrangements\' delete fails, and leaves the visit and the rows', async () => {
    const A = uid(0xa9);
    const base = rest.fetch();
    const sent: string[] = [];
    const failRows = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (init?.method === 'DELETE') sent.push(url.includes('/rest/v1/visits') ? 'visits' : 'arrangements');
      if (init?.method === 'DELETE' && url.includes('/rest/v1/arrangements')) return new Response(JSON.stringify({ code: 'PGRST000', message: 'down' }), { status: 500, headers: { 'content-type': 'application/json' } });
      return base(input, init);
    }) as typeof fetch;
    const a = new SupabaseAccountData(pinnedClient('https://auth.hintwise.org', 'anon-key', A, async () => ({ userId: A, token: tokenFor(A) }), failRows), A);
    await a.add(organPipe(20));
    await a.touchVisit();
    await expect(a.deleteAll()).rejects.toBeTruthy();
    // The visit's delete is never sent after the first failed, and both are still there.
    expect(sent).toEqual(['arrangements']);
    expect((await a.list()).map((r) => r.cards)).toEqual([organPipe(20)]);
    expect((await a.exportData()).visit).not.toBeNull();
  });

  it('R5.1-3: deleteAll throws when the visit\'s delete fails, after the arrangements went', async () => {
    const A = uid(0xa8);
    const base = rest.fetch();
    const failVisits = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (init?.method === 'DELETE' && url.includes('/rest/v1/visits')) return new Response(JSON.stringify({ code: 'PGRST000', message: 'down' }), { status: 500, headers: { 'content-type': 'application/json' } });
      return base(input, init);
    }) as typeof fetch;
    const a = new SupabaseAccountData(pinnedClient('https://auth.hintwise.org', 'anon-key', A, async () => ({ userId: A, token: tokenFor(A) }), failVisits), A);
    await a.add(organPipe(20));
    await a.touchVisit();
    await expect(a.deleteAll()).rejects.toBeTruthy();
    expect(await a.list()).toEqual([]);
    expect((await a.exportData()).visit).not.toBeNull();
  });
});

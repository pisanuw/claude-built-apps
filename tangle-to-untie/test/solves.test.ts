/**
 * src/lib/solves.ts through supabase-js itself, answered by the stand-in over migration 0001 (test/hub.ts), so row
 * level security, the grants, the cap and the unique key decide, as on the live service (knowledge, 2026-12-24).
 */
import { createClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { DataError, exportJson, KEPT, NotAdmin, PersonChanged, solvesApi, type SolveInput, type SolvesApi } from '../src/lib/solves';
import { ADA, ANN, ANON_KEY, BOB, Hub, sessionFor, URL_, type Person } from './hub';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

let hub: Hub;
let client: AppClient;
let api: SolvesApi;

const signInAs = async (p: Person) => {
  const { error } = await client.auth.setSession(sessionFor(p));
  expect(error).toBeNull();
};
const solve = (replay = 'tr.2-sq', more: Partial<SolveInput> = {}): SolveInput => ({ puzzle: 'goeritz', replay, moves: 18, peak: 12, hints: 0, ...more });

beforeEach(async () => {
  hub = await Hub.start();
  client = createClient(URL_, ANON_KEY, {
    ...CLIENT_OPTIONS,
    global: { fetch: hub.fetch() },
    auth: { ...CLIENT_OPTIONS.auth, storage: memory(), autoRefreshToken: false, detectSessionInUrl: false },
  }) as unknown as AppClient;
  api = solvesApi(client);
}, 60_000);

describe('the data layer (section 5.6)', () => {
  it('saves a solve with its five columns only, lists newest first, and counts a repeat as saved', async () => {
    await signInAs(ANN);
    expect(await api.save(ANN.id, solve('a'))).toBe('saved');
    expect(await api.save(ANN.id, solve('b', { hints: 3 }))).toBe('saved');
    expect(await api.save(ANN.id, solve('a', { hints: 5 }))).toBe('already');
    const list = await api.list(ANN.id);
    expect(list.map((s) => s.replay)).toEqual(['b', 'a']);
    expect(list[0]).toMatchObject({ puzzle: 'goeritz', moves: 18, peak: 12, hints: 3 });
    const inserts = hub.rest.log.filter((e) => e.method === 'POST' && e.path === '/rest/v1/solves');
    expect(inserts).toHaveLength(3);
    for (const e of inserts) {
      expect(e.who).toBe(ANN.id);
      // Manager's condition: never the kept game's value, its key or the drawing's turn
      expect(Object.keys(JSON.parse(e.body as string)).sort()).toEqual(['hints', 'moves', 'peak', 'puzzle', 'replay']);
      expect(e.body).not.toMatch(/turn|tangle\./);
    }
  });

  it('a call for one person is not sent once the session is another person\'s, or nobody\'s', async () => {
    await signInAs(BOB);
    const before = hub.rest.log.length;
    await expect(api.save(ANN.id, solve())).rejects.toBeInstanceOf(PersonChanged);
    await expect(api.list(ANN.id)).rejects.toBeInstanceOf(PersonChanged);
    await expect(api.recordVisit(ANN.id)).rejects.toBeInstanceOf(PersonChanged);
    await expect(api.deleteAll(ANN.id)).rejects.toBeInstanceOf(PersonChanged);
    await client.auth.signOut({ scope: 'local' });
    await expect(api.save(BOB.id, solve())).rejects.toBeInstanceOf(PersonChanged);
    expect(hub.rest.log.length).toBe(before);
    expect(await hub.rest.rows('solves')).toEqual([]);
  });

  it('R4.1-2: when the session cannot be renewed (offline, the token past its hour) a call fails with DataError, not PersonChanged, and sends nothing', async () => {
    const store = memory();
    let offline = false;
    const tried: string[] = [];
    const base = hub.fetch();
    client = createClient(URL_, ANON_KEY, {
      ...CLIENT_OPTIONS,
      global: {
        fetch: async (input, init) => {
          if (!offline) return base(input, init);
          tried.push(new URL(String(input)).pathname);
          throw new TypeError('Failed to fetch');
        },
      },
      auth: { ...CLIENT_OPTIONS.auth, storage: store, autoRefreshToken: false, detectSessionInUrl: false },
    }) as unknown as AppClient;
    api = solvesApi(client);
    await signInAs(ANN);
    const key = 'sb-auth-auth-token';
    const s = JSON.parse(store.getItem(key) as string) as { expires_at: number };
    store.setItem(key, JSON.stringify({ ...s, expires_at: Math.floor(Date.now() / 1000) - 60 }));
    offline = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const saved = api.save(ANN.id, solve()).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(31_000); // the library's backoff
      const e = await saved;
      expect(e).toBeInstanceOf(DataError);
      expect(e).not.toBeInstanceOf(PersonChanged);
      // within the library's cool-down every other call fails at once, the same way
      for (const call of [() => api.list(ANN.id), () => api.deleteAll(ANN.id), () => api.visit(ANN.id), () => api.adminPeople(ANN.id)]) {
        await expect(call()).rejects.toBeInstanceOf(DataError);
      }
    } finally {
      vi.useRealTimers();
    }
    expect(store.getItem(key)).not.toBeNull(); // the library kept the session
    expect(tried.length).toBeGreaterThan(0); // the library's attempts to renew
    expect(tried.filter((p) => p.startsWith('/rest/'))).toEqual([]); // no call was even tried
  });

  it('B sees and deletes none of A\'s solves; delete all removes only one\'s own and says how many', async () => {
    await signInAs(ANN);
    await api.save(ANN.id, solve('a'));
    await api.save(ANN.id, solve('w', { puzzle: 'warmup', moves: 5, peak: 6 }));
    await signInAs(BOB);
    await api.save(BOB.id, solve('b'));
    expect((await api.list(BOB.id)).map((s) => s.replay)).toEqual(['b']);
    expect(await api.deleteAll(BOB.id)).toBe(1);
    expect((await hub.rest.rows<{ user_id: string }>('solves')).map((r) => r.user_id)).toEqual([ANN.id, ANN.id]);
    await signInAs(ANN);
    expect(await api.deleteAll(ANN.id)).toBe(2);
    expect(await api.list(ANN.id)).toEqual([]);
    expect(await api.deleteAll(ANN.id)).toBe(0);
  });

  it('keeps the newest 100 and reads at most 100', async () => {
    await signInAs(ANN);
    for (let i = 0; i < KEPT + 3; i++) await api.save(ANN.id, solve(`t${i}`));
    const list = await api.list(ANN.id);
    expect(list).toHaveLength(KEPT);
    expect(list[0].replay).toBe(`t${KEPT + 2}`);
    expect(list.some((s) => s.replay === 't0')).toBe(false);
  }, 60_000);

  it('record_visit() makes the visit row the export reads', async () => {
    await signInAs(ANN);
    expect(await api.visit(ANN.id)).toBeNull();
    await api.recordVisit(ANN.id);
    const v = await api.visit(ANN.id);
    expect(v?.first_seen).toBeTruthy();
    expect(v?.last_seen).toBe(v?.first_seen);
    expect(hub.visits(ANN)).toBe(1);
  });

  it('admin_people() for an admin; NotAdmin for anyone else', async () => {
    await hub.rest.makeAdmin(ADA.id);
    await signInAs(ANN);
    await api.recordVisit(ANN.id);
    await api.save(ANN.id, solve('a', { moves: 20 }));
    await api.save(ANN.id, solve('b', { moves: 18 }));
    await expect(api.adminPeople(ANN.id)).rejects.toBeInstanceOf(NotAdmin);
    await signInAs(ADA);
    const people = await api.adminPeople(ADA.id);
    expect(people).toEqual([expect.objectContaining({ email: ANN.email, name: ANN.name, solves: 2, fewest: 18 })]);
  });

  it('a failed call is a DataError with the service\'s words', async () => {
    await signInAs(ANN);
    hub.rest.down = /solves|record_visit|visits|admin_people/;
    await expect(api.save(ANN.id, solve())).rejects.toBeInstanceOf(DataError);
    await expect(api.list(ANN.id)).rejects.toThrow('The server failed');
    await expect(api.visit(ANN.id)).rejects.toBeInstanceOf(DataError);
    await expect(api.deleteAll(ANN.id)).rejects.toBeInstanceOf(DataError);
    await expect(api.recordVisit(ANN.id)).rejects.toBeInstanceOf(DataError);
    await expect(api.adminPeople(ANN.id)).rejects.toBeInstanceOf(DataError);
  });
});

describe('the export (AC-41)', () => {
  it('holds the solves and the first and last visit, and nothing about the account', () => {
    const text = exportJson(
      [{ id: 'x', created_at: '2026-12-28T10:00:00Z', puzzle: 'goeritz', replay: 'tr.2', moves: 18, peak: 12, hints: 1 }],
      { first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-28T10:00:00Z' },
      new Date('2026-12-28T11:00:00Z'),
    );
    const v = JSON.parse(text);
    expect(v).toEqual({
      app: 'Tangle to Untie',
      exported_at: '2026-12-28T11:00:00.000Z',
      first_seen: '2026-12-01T00:00:00Z',
      last_seen: '2026-12-28T10:00:00Z',
      solves: [{ created_at: '2026-12-28T10:00:00Z', puzzle: 'goeritz', moves: 18, peak: 12, hints: 1, replay: 'tr.2' }],
    });
    expect(JSON.parse(exportJson([], null)).first_seen).toBeNull();
  });
});

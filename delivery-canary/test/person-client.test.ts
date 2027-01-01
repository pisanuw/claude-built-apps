/**
 * src/lib/person-client.ts: a call made for one person is sent with that person's token or not at all. The page's own
 * presses are in test/session-moved.test.ts and the two test/session-heard files; here are the two layers by themselves,
 * over a fake of the shared client's `getSession()`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { guard, isMoved, isTheirs, personStores, pinnedClient, SESSION_MOVED, SessionMoved, tokenFor, tokenSubject, type SessionNow } from '../src/lib/person-client';
import type { AppClient } from '../src/lib/supabase';
import type { Stores } from '../src/store/stores';
import { ANN, BOB, FakeHost, jwtFor, shopId } from './fake-host';

const ENV = { url: 'https://auth.example.test', anonKey: 'anon-key' };
const own = (id: string): SessionNow => ({ userId: id, token: jwtFor(id) });

/** The page's sign-in client: `now` is the stored session; `during` runs inside `getSession()`, before it answers. */
let now: SessionNow | null;
let during: ((call: number) => void) | null;
let reads: number;
let host: FakeHost;
const shared = {
  auth: {
    getSession: async () => {
      reads += 1;
      during?.(reads);
      await Promise.resolve();
      return { data: { session: now && { user: { id: now.userId }, access_token: now.token } }, error: null };
    },
  },
} as unknown as AppClient;

beforeEach(async () => {
  host = new FakeHost();
  await host.person(ANN);
  await host.person(BOB);
  now = own(ANN);
  during = null;
  reads = 0;
});
const storesFor = (id: string) => personStores(() => shared, ENV, host.fetch)(id);

describe('whose a session is', () => {
  it("reads a token's subject, and null from what is not a token", () => {
    // The payload holds base64url's own two characters.
    expect(jwtFor(ANN)).toMatch(/[-_]/);
    expect(tokenSubject(jwtFor(ANN))).toBe(ANN);
    const none = Buffer.from('{"role":"anon"}').toString('base64url');
    for (const bad of ['', 'token', 'a.b.c', 'h.!!.s', `h.${none}.s`, `h.${Buffer.from('null').toString('base64url')}.s`]) expect(tokenSubject(bad), bad).toBeNull();
  });

  it("is a person's only when both its user and its token's subject are theirs", () => {
    expect(isTheirs(own(ANN), ANN)).toBe(true);
    expect(isTheirs(own(BOB), ANN)).toBe(false);
    expect(isTheirs({ userId: ANN, token: jwtFor(BOB) }, ANN)).toBe(false);
    expect(isTheirs({ userId: BOB, token: jwtFor(ANN) }, ANN)).toBe(false);
    expect(isTheirs({ userId: ANN, token: 'unreadable' }, ANN)).toBe(false);
    expect(isTheirs(null, ANN)).toBe(false);
  });
});

describe('tokenFor', () => {
  it('waits for a session that is late, answers with the token it checked, and refuses after its tries', async () => {
    const pauses: number[] = [];
    const wait = { pause: async (ms: number) => void pauses.push(ms), tries: 4, pauseMs: 7 };
    const answers: (SessionNow | null | Error)[] = [];
    const session = async () => {
      const x = answers.shift() ?? null;
      if (x instanceof Error) throw x;
      return x;
    };
    answers.push(own(ANN), own(BOB));
    expect(await tokenFor(ANN, session, wait)).toBe(jwtFor(ANN));
    expect(pauses).toEqual([]);
    expect(answers).toHaveLength(1);
    answers.splice(0, 9, null, new Error('no storage'), { userId: ANN, token: jwtFor(BOB) }, own(ANN));
    expect(await tokenFor(ANN, session, wait)).toBe(jwtFor(ANN));
    expect(pauses).toEqual([7, 7, 7]);
    answers.push(own(BOB), own(BOB), own(BOB), own(BOB), own(ANN));
    await expect(tokenFor(ANN, session, wait)).rejects.toBeInstanceOf(SessionMoved);
    expect(answers).toHaveLength(1);
  });

  it('asks for about a second by default', async () => {
    const from = Date.now();
    await expect(tokenFor(ANN, async () => null)).rejects.toThrow(SESSION_MOVED);
    expect(Date.now() - from).toBeGreaterThan(900);
    expect(Date.now() - from).toBeLessThan(6000);
  });
});

describe('guard', () => {
  it('asks before every call, leaves other fields and other errors alone, and tells a refusal as SessionMoved', async () => {
    let asked = 0;
    let fails: Error | null = null;
    const store = {
      kind: 'x',
      n: 2,
      async twice(this: { n: number }, by: number) {
        if (fails) throw fails;
        return this.n * by;
      },
    };
    const g = guard(store, async () => void (asked += 1));
    expect(g.kind).toBe('x');
    expect(await g.twice(4)).toBe(8);
    expect(asked).toBe(1);
    fails = new Error('shops: denied');
    await expect(g.twice(1)).rejects.toBe(fails);
    fails = new Error(`shops: AbortError: ${SESSION_MOVED}`);
    const e = await g.twice(1).catch((x: unknown) => x);
    expect(isMoved(e)).toBe(true);
    expect((e as Error).message).toBe(SESSION_MOVED);
    expect((e as Error).name).toBe('SessionMoved');
    const refusing = guard(store, async () => Promise.reject(new SessionMoved()));
    fails = null;
    await expect(refusing.twice(1)).rejects.toThrow(SESSION_MOVED);
  });
});

describe('pinnedClient: as each request is sent', () => {
  it('sends the token as it is then, and nothing, asked once, while the session is not theirs', async () => {
    let s: () => Promise<SessionNow | null> = async () => own(ANN);
    let asked = 0;
    const c = pinnedClient(ENV, ANN, () => ((asked += 1), s()), host.fetch);
    expect((await c.from('shops').select('id')).data).toEqual([expect.objectContaining({ id: shopId(ANN) })]);
    for (const other of [async () => own(BOB), async () => null, async () => ({ userId: ANN, token: jwtFor(BOB) }), () => Promise.reject(new Error('no storage'))]) {
      s = other;
      for (const call of [() => c.from('shops').select('id'), () => c.from('shops').upsert({ name: 'n' }), () => c.from('shops').delete().eq('id', 'x')]) {
        asked = 0;
        const r = await call();
        // Asked once: supabase-js tries other failed reads again, for seconds.
        expect(asked).toBe(1);
        expect(r.data).toBeNull();
        expect(r.error?.message).toContain(SESSION_MOVED);
      }
    }
    expect(host.sent).toEqual(['GET shops as Ann']);
  });
});

/** Every call of a person's stores, with arguments that reach the network. */
const callsOf = (s: Stores) =>
  (['shops', 'checks', 'scans', 'seeds', 'connections', 'canaries', 'schedules'] as const).flatMap((k) => {
    const store = s[k] as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const names = { shops: ['list', 'get', 'put', 'remove'], checks: ['summaries', 'get', 'put', 'remove'], scans: ['list', 'get', 'byFile', 'latest', 'put', 'remove'], seeds: ['get', 'remove'], connections: ['get', 'remove'], canaries: ['list', 'update'], schedules: ['get', 'remove'] }[k];
    return names.map((m) => ({ name: `${k}.${m}`, run: () => store[m](...(m === 'put' ? [{ id: '99999999-9999-4999-8999-999999999999', shop_id: 's', file_sha256: 'f' }] : m === 'update' ? ['x', { error: 'e' }] : [shopId(ANN), 'f'])) }));
  });

describe('personStores', () => {
  it("sends every call with the person's own token, and a store kept from before works again when they are back", async () => {
    const a = storesFor(ANN);
    expect(a.saved).toBe(true);
    for (const c of callsOf(a)) await c.run();
    expect(host.sent).toHaveLength(22);
    expect(host.sent.every((s) => s.endsWith(' as Ann'))).toBe(true);
    now = own(BOB);
    expect((await storesFor(BOB).shops.list()).map((s) => s.name)).toEqual(['Bob shop']);
    now = own(ANN);
    await a.checks.summaries(shopId(ANN));
    expect(host.sent.slice(22)).toEqual(['GET shops as Bob', 'GET checks as Ann']);
  });

  it("refuses every call and the token, and sends nothing, while the session is another person's", async () => {
    now = own(BOB);
    const a = storesFor(ANN);
    const got = await Promise.all([...callsOf(a), { name: 'token', run: () => a.token!() }].map((c) => c.run().then(() => 'went', (e: unknown) => isMoved(e))));
    expect(got).toEqual(Array(23).fill(true));
    expect(host.sent).toEqual([]);
  });

  it("getSession() itself brings the other person (a refresh in the token's last 90 seconds): what it answers is what is checked", async () => {
    // At the check before the call, and for the token of a call to our functions.
    during = () => void (now = own(BOB));
    await expect(storesFor(ANN).shops.list()).rejects.toThrow(SESSION_MOVED);
    now = own(ANN);
    await expect(storesFor(ANN).token!()).rejects.toThrow(SESSION_MOVED);
    // At the send: the check before it has seen Ann.
    now = own(ANN);
    reads = 0;
    during = (call) => void (call > 1 && (now = own(BOB)));
    await expect(storesFor(ANN).shops.remove(shopId(ANN))).rejects.toThrow(SESSION_MOVED);
    expect(host.sent).toEqual([]);
  });

  it('checks and sends one and the same answer: a session that changes at every read never gives a token of the other', async () => {
    const answers = [own(ANN), own(BOB)];
    during = (call) => void (now = answers[(call - 1) % 2]);
    expect(await storesFor(ANN).token!()).toBe(jwtFor(ANN));
    reads = 0;
    const c = pinnedClient(ENV, ANN, async () => ((reads += 1), answers[(reads - 1) % 2]), host.fetch);
    reads = 0;
    await c.from('shops').select('id');
    await c.from('shops').select('id');
    expect(host.sent.filter((s) => s.endsWith('as Bob'))).toEqual([]);
  });
});

describe('the words', () => {
  it('never send the person to do it again on a page that may be another person\'s', () => {
    expect(SESSION_MOVED).toBe('This browser could not confirm the sign-in for this account, so the request was not sent. Someone else may have signed in here, and this page may still show the earlier account. Copy anything you typed first, then open Delivery Canary in a new tab to see which account is signed in before you go on.');
    expect(SESSION_MOVED).not.toMatch(/reload|refresh|try again|once more/i);
  });
});

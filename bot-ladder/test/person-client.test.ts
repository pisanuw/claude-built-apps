/**
 * src/lib/person-client.ts: a call made for one person is sent with that person's token or not at all. The page's own
 * presses are in test/session-moved.test.ts; here are the two layers by themselves, `waitForSession` before each call
 * and `pinnedClient` as each request is sent, over a fake of the shared client's `getSession()`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { isTheirs, personStores, pinnedClient, tokenSubject, waitForSession, type SessionNow } from '../src/lib/person-client.ts';
import { emptyBotLeft, messageFor, SESSION_MOVED } from '../src/lib/store.ts';
import type { AppClient } from '../src/lib/supabase.ts';
import { subjectOf, tokenFor } from './pglite-rest.ts';

const A = '00000000-0000-4000-8000-0000000000aa';
const B = '00000000-0000-4000-8000-0000000000bb';
const URL_ = 'https://auth.example.test';
const REFUSED = { ok: false, message: SESSION_MOVED };
const own = (id: string): SessionNow => ({ userId: id, token: tokenFor(id) });

/** Every request, as "METHOD table as aa", and the row each insert is answered with. */
let sent: string[];
let onSend: (() => void) | null;
const answer = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const who = subjectOf(new Headers(init?.headers).get('authorization') ?? undefined);
  sent.push(`${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/rest/v1/', '')} as ${who?.slice(-2) ?? 'nobody'}`);
  onSend?.();
  return new Response(JSON.stringify([{ id: 'x', name: 'n' }]), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

/** The page's sign-in client: `now` is the stored session; `during` runs inside `getSession()`, before it answers. */
let now: SessionNow | null;
let during: ((call: number) => void) | null;
let reads: number;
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
const stores = () => personStores(() => shared, { url: URL_, anonKey: 'anon-key' }, answer);

beforeEach(() => {
  sent = [];
  onSend = null;
  now = own(A);
  during = null;
  reads = 0;
});

describe('whose a session is', () => {
  it('reads a token\'s subject, and null from what is not a token', () => {
    expect(tokenSubject(tokenFor(A))).toBe(A);
    // Base64url's own two characters, and text beyond ASCII, in the payload.
    const payload = Buffer.from(JSON.stringify({ sub: A, name: 'Ünï ÿÿÿ >>>???' })).toString('base64url');
    expect(payload).toMatch(/[-_]/);
    expect(tokenSubject(`h.${payload}.s`)).toBe(A);
    const none = Buffer.from('{"role":"anon"}').toString('base64url');
    for (const bad of ['', 'token', 'a.b.c', 'h.!!.s', `h.${none}.s`, `h.${Buffer.from('null').toString('base64url')}.s`]) expect(tokenSubject(bad), bad).toBeNull();
  });

  it('is a person\'s only when both its user and its token\'s subject are theirs', () => {
    expect(isTheirs(own(A), A)).toBe(true);
    expect(isTheirs(own(B), A)).toBe(false);
    expect(isTheirs({ userId: A, token: tokenFor(B) }, A)).toBe(false);
    expect(isTheirs({ userId: B, token: tokenFor(A) }, A)).toBe(false);
    expect(isTheirs({ userId: A, token: 'unreadable' }, A)).toBe(false);
    expect(isTheirs(null, A)).toBe(false);
  });
});

describe('waitForSession: before each call', () => {
  const store = { userId: A, calls: 0, async save(this: { calls: number }, n: number) { this.calls += 1; return { ok: true, value: n }; } };

  it('asks before every call, waits for a session that is late, and refuses in words after its tries', async () => {
    store.calls = 0;
    const pauses: number[] = [];
    const answers: (SessionNow | null | Error)[] = [];
    const s = waitForSession(store, A, async () => {
      const x = answers.shift() ?? null;
      if (x instanceof Error) throw x;
      return x;
    }, async (ms) => void pauses.push(ms), 4, 7);
    expect(s.userId).toBe(A);
    answers.push(own(A));
    expect(await s.save(1)).toEqual({ ok: true, value: 1 });
    expect(pauses).toEqual([]);
    answers.push(null, new Error('no storage'), { userId: A, token: tokenFor(B) }, own(A));
    expect(await s.save(2)).toEqual({ ok: true, value: 2 });
    expect(pauses).toEqual([7, 7, 7]);
    answers.push(own(B), own(B), own(B), own(B), own(A));
    expect(await s.save(3)).toEqual(REFUSED);
    expect(answers).toHaveLength(1);
    expect(store.calls).toBe(2);
  });
});

describe('pinnedClient: as each request is sent', () => {
  it('sends the token as it is then, and nothing, asked once, while the session is not theirs', async () => {
    let s: (() => Promise<SessionNow | null>) = async () => own(A);
    let asked = 0;
    const c = pinnedClient(URL_, 'anon-key', A, () => ((asked += 1), s()), answer);
    expect((await c.from('bots').select('id')).error).toBeNull();
    for (const other of [async () => own(B), async () => null, async () => ({ userId: A, token: tokenFor(B) }), () => Promise.reject(new Error('no storage'))]) {
      s = other;
      for (const call of [() => c.from('bots').select('id'), () => c.from('bots').insert({ name: 'n' }), () => c.from('bots').delete().eq('id', 'x'), () => c.rpc('delete_my_data')]) {
        asked = 0;
        const r = await call();
        // Asked once: supabase-js tries other failed reads again, for seconds.
        expect(asked).toBe(1);
        expect(r.data).toBeNull();
        expect(messageFor(r.error)).toBe(SESSION_MOVED);
      }
    }
    expect(sent).toEqual(['GET bots as aa']);
    s = async () => own(A);
    expect((await c.rpc('touch_visit')).error).toBeNull();
    expect(sent).toEqual(['GET bots as aa', 'POST rpc/touch_visit as aa']);
  });
});

describe('personStores', () => {
  it('sends each person\'s calls with their own token, and a store kept from before works again when they are back', async () => {
    const { storeFor } = stores();
    const a = storeFor(A);
    expect(a.userId).toBe(A);
    expect((await a.deleteMyData()).ok).toBe(true);
    now = own(B);
    expect((await storeFor(B).deleteMyData()).ok).toBe(true);
    expect(await a.deleteMyData()).toEqual(REFUSED);
    now = own(A);
    expect((await a.deleteMyData()).ok).toBe(true);
    expect(sent).toEqual(['POST rpc/delete_my_data as aa', 'POST rpc/delete_my_data as bb', 'POST rpc/delete_my_data as aa']);
  });

  it('every call of both stores is refused, and none is sent, while the session is another person\'s', async () => {
    now = own(B);
    const { storeFor, ladderFor } = stores();
    const args: Record<string, unknown[]> = {
      setDisplayName: ['Ann'],
      saveNewBot: ['n', 's'],
      saveVersion: ['b', 's'],
      renameBot: ['b', 'n'],
      saveReplay: ['l', {}],
      standings: [{ kind: 'public', track: 'human' }],
    };
    let calls = 0;
    for (const s of [storeFor(A), ladderFor(A)] as unknown as Record<string, unknown>[]) {
      const names = Object.keys(s).filter((k) => typeof s[k] === 'function');
      calls += names.length;
      const got = await Promise.all(names.map((k) => (s[k] as (...x: unknown[]) => Promise<unknown>)(...(args[k] ?? ['x', 'y', 'z']))));
      names.forEach((k, i) => expect(got[i], k).toEqual(REFUSED));
    }
    expect(calls).toBeGreaterThan(35);
    expect(sent).toEqual([]);
  }, 20_000);

  it('getSession() itself brings the other person (a refresh in the token\'s last 90 seconds): what it answers is what is checked', async () => {
    // At the check before the call.
    during = () => void (now = own(B));
    expect(await stores().storeFor(A).deleteMyData()).toEqual(REFUSED);
    // At the send: the check before it has seen A.
    now = own(A);
    reads = 0;
    during = (call) => void (call > 1 && (now = own(B)));
    expect(await stores().storeFor(A).deleteMyData()).toEqual(REFUSED);
    expect(sent).toEqual([]);
  }, 10_000);

  it('the session changes between a save\'s two requests: the second is not sent, nor the one that would tidy up', async () => {
    onSend = () => void (now = own(B));
    expect(await stores().storeFor(A).saveNewBot('n', 'function onTick() {}')).toEqual({ ok: false, message: `${SESSION_MOVED} ${emptyBotLeft('n')}` });
    expect(sent).toEqual(['POST bots as aa']);
  });

  it('the person is back in time to tidy up: the empty bot goes, and nothing says that one is left', async () => {
    const { storeFor } = stores();
    // The client is made first, so its own reading of a token (supabase-js, once) is not counted here.
    await storeFor(A).touchVisit();
    sent = [];
    onSend = () => {
      onSend = null;
      now = own(B);
      // The version's own read of the session finds B; the next one, the removal's, finds A again.
      const at = reads + 1;
      during = (call) => void (call > at && (now = own(A)));
    };
    expect(await storeFor(A).saveNewBot('n', 'function onTick() {}')).toEqual(REFUSED);
    expect(sent).toEqual(['POST bots as aa', 'DELETE bots as aa']);
  });
});

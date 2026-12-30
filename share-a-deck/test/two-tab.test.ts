/**
 * RTT-1, RTT-2 and RTT-3 (the top-tier two-tab probe of c73de73; D-169): another tab's sign-in reaches a tab as a change
 * of the stored session and as the library's broadcast, in either order. The live wiring (src/lib/live-account.ts)
 * runs here with supabase-js itself, its requests answered by test/pglite-rest.ts (migration 0001, row level security),
 * a data client that takes its token from "storage" as the page's client does, and an auth client whose stored session
 * and events the test moves apart. Each request is logged with the person its token names.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveAccount } from '../src/lib/live-account';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { DeckRefusal, type DeckInput } from '../src/lib/repository';
import { NotThisPerson, sessionTokens, withToken, tokenOrRefuse, type SessionLike } from '../src/lib/tokens';
import type { AuthClient } from '../src/lib/auth';
import type { Person } from '../src/ui/app';
import { PgRest, subjectOf, tokenFor } from './pglite-rest';

const ANN = '00000000-0000-4000-8000-0000000a0001';
const BOB = '00000000-0000-4000-8000-0000000b0002';
const ann: Person = { id: ANN, email: 'ann@example.com' };
const bob: Person = { id: BOB, email: 'bob@example.com' };
const session = (id: string): SessionLike & { user: { id: string; email: string } } => ({ access_token: tokenFor(id), user: { id, email: `${id.slice(-4)}@example.com` } });
const deck = (title: string): DeckInput => ({ title, topic: '', cards: Array.from({ length: 6 }, (_, i) => ({ t: `${title} ${i + 1}` })), source: 'typed' });

let rest: PgRest;
/** Every request: "METHOD path as <person the token names>". */
let log: string[];
/** The session in this tab's storage (what supabase-js reads when a request leaves). */
let stored: string | null;
let emit: ((event: string, s: unknown) => void) | null;
/** D-171: what the storage shows at the request's next look (another tab's sign-in reaching it), and the looks made. */
let catchUp: string | null;
let looks: number;

function page() {
  const raw = rest.fetch();
  const data = createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    global: {
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const h = new Headers(init?.headers);
        const who = subjectOf(h.get('authorization') ?? undefined);
        log.push(`${init?.method ?? 'GET'} ${new URL(String(input)).pathname.replace('/rest/v1/', '')} as ${who === ANN ? 'ann' : who === BOB ? 'bob' : 'nobody'}`);
        return raw(input, init);
      }) as typeof fetch,
    },
    // The page's client takes the stored session's token when a request leaves.
    accessToken: async () => (stored ? tokenFor(stored) : null),
  });
  const auth = {
    auth: {
      getSession: async () => ({ data: { session: stored ? session(stored) : null }, error: null }),
      onAuthStateChange: (cb: (event: string, s: unknown) => void) => {
        emit = cb;
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    },
  } as unknown as AuthClient;
  const acct = liveAccount(data, auth, {
    wait: async () => {
      looks++;
      if (catchUp) stored = catchUp;
    },
  });
  const told: (Person | null)[] = [];
  acct.onPerson((p) => told.push(p));
  return { acct, told, tell: (id: string | null) => emit!(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? session(id) : null) };
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeAll(async () => {
  rest = await PgRest.start();
  for (const id of [ANN, BOB]) {
    await rest.addUser(id);
    await rest.su('insert into app_share_a_deck.people (user_id, adult_confirmed_at) values ($1, now()) on conflict do nothing', [id]);
  }
  await rest.su(`insert into app_share_a_deck.decks (user_id, title, topic, cards, source) values ($1, 'Ann deck 1', '', $2::jsonb, 'typed')`, [ANN, JSON.stringify(deck('Ann deck 1').cards)]);
  await rest.su('insert into platform.admins (user_id) values ($1) on conflict do nothing', [ANN]);
}, 60_000);
beforeEach(() => {
  log = [];
  stored = null;
  emit = null;
  catchUp = null;
  looks = 0;
});

describe('RTT-1: the broadcast first (the page is told of Bob while its storage still holds Ann, or nothing)', () => {
  for (const before of ['ann', 'nobody'] as const) {
    it(`storage holds ${before}: My decks, a saved deck, Duplicate, the visit and the admin check all go as Bob`, async () => {
      stored = before === 'ann' ? ANN : null;
      // D-171: with nothing stored, the request waits for the storage to show Bob, as another tab's sign-in writes it.
      if (before === 'nobody') catchUp = BOB;
      const p = page();
      await flush();
      p.tell(BOB);
      expect(p.told.at(-1)?.id).toBe(BOB);
      const decks = p.acct.decksFor(bob);
      expect(await decks.list()).toEqual([]);
      const annDeck = (await rest.su<{ id: string }>(`select id from app_share_a_deck.decks where user_id = $1`, [ANN]))[0].id;
      expect(await decks.get(annDeck)).toBeUndefined();
      await p.acct.storeFor(bob).touchPerson();
      const admin = p.acct.adminFor(bob);
      await expect(admin.stats()).rejects.toMatchObject({ code: 'not_admin' });
      expect(log.length).toBeGreaterThanOrEqual(4);
      for (const line of log) expect(line).toMatch(/ as bob$/);
    });
  }
});

describe('R6.F4-1 (D-171): a session that "Sign out" removed is not used again', () => {
  it('X4: signed out, then another tab’s stale "Ann signed in" with nothing stored: no request goes, each call fails', async () => {
    stored = ANN;
    const p = page();
    await flush();
    p.tell(ANN);
    const decks = p.acct.decksFor(ann);
    // "Sign out" in this tab empties the storage, then a tab that was loading tells of Ann again, with her session.
    stored = null;
    p.tell(null);
    p.tell(ANN);
    expect(p.told.at(-1)?.id).toBe(ANN);
    log = [];
    await expect(decks.list()).rejects.toBeInstanceOf(NotThisPerson);
    await expect(decks.exportData()).rejects.toBeInstanceOf(NotThisPerson);
    await expect(p.acct.storeFor(ann).touchPerson()).rejects.toBeInstanceOf(NotThisPerson);
    expect(await p.acct.tokenFor(ann)).toBeNull();
    expect(log).toEqual([]);
    // It looked again for the whole 3 s (120 looks a call), and the storage never showed Ann.
    expect(looks).toBe(4 * 120);
  });

  it('the nearest case: Ann signs in again (the storage shows her) and the calls go as Ann', async () => {
    stored = null;
    const p = page();
    await flush();
    catchUp = ANN;
    p.tell(ANN);
    expect(await p.acct.decksFor(ann).list()).not.toEqual([]);
    for (const line of log) expect(line).toMatch(/ as ann$/);
  });
});

describe('RTT-2: storage first (Bob is stored while the page still shows Ann)', () => {
  it('Save new, Duplicate, Download and Delete all for Ann go as Ann, to Ann’s account', async () => {
    stored = ANN;
    const p = page();
    await flush();
    p.tell(ANN);
    const decks = p.acct.decksFor(ann);
    stored = BOB;
    const made = await decks.create(deck('Ann new'));
    const owner = await rest.su<{ user_id: string }>('select user_id from app_share_a_deck.decks where id = $1', [made.id]);
    expect(owner[0].user_id).toBe(ANN);
    const data = await decks.exportData();
    expect(JSON.stringify(data)).toContain('Ann new');
    expect(JSON.stringify(data)).not.toContain('Bob');
    for (const line of log) expect(line).toMatch(/ as ann$/);
    // Delete all deletes Ann's, never Bob's.
    await rest.su(`insert into app_share_a_deck.decks (user_id, title, topic, cards, source) values ($1, 'Bob deck', '', $2::jsonb, 'typed')`, [BOB, JSON.stringify(deck('Bob deck').cards)]);
    await decks.deleteAll();
    expect((await rest.su('select 1 from app_share_a_deck.decks where user_id = $1', [BOB])).length).toBe(1);
    expect((await rest.su('select 1 from app_share_a_deck.decks where user_id = $1', [ANN])).length).toBe(0);
  });

  it('a request for Ann once the page has been told of Bob is not sent, and fails (never "empty" or "done")', async () => {
    stored = ANN;
    const p = page();
    await flush();
    p.tell(ANN);
    const annDecks = p.acct.decksFor(ann);
    p.tell(BOB);
    log = [];
    await expect(annDecks.list()).rejects.toBeInstanceOf(NotThisPerson);
    await expect(annDecks.remove('00000000-0000-4000-8000-000000000000')).rejects.toBeInstanceOf(NotThisPerson);
    await expect(p.acct.adminFor(ann).stats()).rejects.toBeInstanceOf(NotThisPerson);
    expect(log).toEqual([]);
  });

  it('the gateway’s token is the shown person’s, and none when signed out', async () => {
    stored = BOB;
    const p = page();
    await flush();
    p.tell(ANN);
    expect(await p.acct.tokenFor(ann)).toBe(tokenFor(ANN));
    expect(await p.acct.tokenFor(bob)).toBeNull();
    p.tell(null);
    expect(await p.acct.tokenFor(ann)).toBeNull();
  });
});

describe('RTT-3: Delete deck of a deck that is not this person’s', () => {
  it('says no_such_deck, and the deck is still there', async () => {
    stored = BOB;
    const p = page();
    await flush();
    p.tell(BOB);
    const annDeck = (await rest.su<{ id: string }>(`select id from app_share_a_deck.decks where user_id = $1 limit 1`, [ANN]))[0]?.id;
    const id = annDeck ?? (await rest.su<{ id: string }>(`insert into app_share_a_deck.decks (user_id, title, topic, cards, source) values ($1, 'Ann again', '', $2::jsonb, 'typed') returning id`, [ANN, JSON.stringify(deck('Ann again').cards)]))[0].id;
    const e = await p.acct.decksFor(bob).remove(id).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DeckRefusal);
    expect((e as DeckRefusal).code).toBe('no_such_deck');
    expect((await rest.su('select 1 from app_share_a_deck.decks where id = $1', [id])).length).toBe(1);
  });
});

describe('sessionTokens and its helpers', () => {
  it('the stored session when it is the person’s (refreshed), else the carried one when another is stored, else none; a storage that throws', async () => {
    let now: SessionLike | null = null;
    let throws = false;
    const t = sessionTokens(
      async () => {
        if (throws) throw new Error('storage');
        return now;
      },
      { wait: async () => undefined },
    );
    expect(await t.tokenFor(ANN)).toBeNull();
    t.remember({ access_token: 'carried-ann', user: { id: ANN } });
    // D-171: nothing stored, and it never shows Ann: none.
    expect(await t.tokenFor(ANN)).toBeNull();
    now = { access_token: 'refreshed-ann', user: { id: ANN } };
    expect(await t.tokenFor(ANN)).toBe('refreshed-ann');
    now = { access_token: 'bob', user: { id: BOB } };
    expect(await t.tokenFor(ANN)).toBe('carried-ann');
    expect(await t.tokenFor(BOB)).toBeNull();
    throws = true;
    expect(await t.tokenFor(ANN)).toBe('carried-ann');
    t.remember(null);
    expect(await t.tokenFor(ANN)).toBeNull();
    t.remember({ access_token: undefined as unknown as string, user: { id: ANN } });
    expect(await t.tokenFor(ANN)).toBeNull();
  });

  it('D-171: the three ways out of the wait on an empty storage, and a storage unreadable meanwhile', async () => {
    const steps: (SessionLike | null | 'throw')[] = [];
    let now: SessionLike | null = null;
    let waits = 0;
    let onWait: () => void = () => undefined;
    const t = sessionTokens(
      async () => {
        const s = steps.shift();
        if (s === 'throw') throw new Error('storage');
        return s === undefined ? now : s;
      },
      {
        wait: async (ms) => {
          expect(ms).toBe(25);
          waits++;
          onWait();
        },
      },
    );
    const ann1 = { access_token: 'carried-ann', user: { id: ANN } };
    t.remember(ann1);
    // 1. The storage shows Ann at a later look (after an unreadable one): her stored token.
    steps.push(null, null, 'throw', { access_token: 'stored-ann', user: { id: ANN } });
    expect(await t.tokenFor(ANN)).toBe('stored-ann');
    expect(waits).toBe(3);
    // 2. The storage shows another person: none, at once.
    waits = 0;
    steps.push(null, { access_token: 'bob', user: { id: BOB } });
    expect(await t.tokenFor(ANN)).toBeNull();
    expect(waits).toBe(1);
    // 3. Told of a sign-out meanwhile: none, without looking again.
    waits = 0;
    steps.length = 0;
    now = null;
    onWait = () => t.remember(null);
    expect(await t.tokenFor(ANN)).toBeNull();
    expect(waits).toBe(1);
    // Told of Ann again with a new session meanwhile is another event: none for this request.
    t.remember(ann1);
    waits = 0;
    onWait = () => t.remember({ access_token: 'carried-ann-2', user: { id: ANN } });
    expect(await t.tokenFor(ANN)).toBeNull();
    // The time is up: 120 looks of 25 ms, or as many as a shorter limit allows.
    onWait = () => undefined;
    t.remember(ann1);
    waits = 0;
    expect(await t.tokenFor(ANN)).toBeNull();
    expect(waits).toBe(120);
    const short = sessionTokens(async () => null, { wait: async () => void waits++, catchUpMs: 75 });
    short.remember(ann1);
    waits = 0;
    expect(await short.tokenFor(ANN)).toBeNull();
    expect(waits).toBe(3);
    // The default wait is a real timer.
    const real = sessionTokens(async () => null, { catchUpMs: 25 });
    real.remember(ann1);
    expect(await real.tokenFor(ANN)).toBeNull();
  });

  it('tokenOrRefuse: no chooser sends the client’s own session; null refuses; withToken sets the header only with a token', async () => {
    expect(await tokenOrRefuse(undefined)).toBeUndefined();
    await expect(tokenOrRefuse(async () => null)).rejects.toBeInstanceOf(NotThisPerson);
    expect(await tokenOrRefuse(async () => 'x')).toBe('x');
    const set: string[] = [];
    const b = { setHeader: (n: string, v: string) => void set.push(`${n}: ${v}`) };
    expect(withToken(b, undefined)).toBe(b);
    expect(set).toEqual([]);
    withToken(b, 'tok');
    expect(set).toEqual(['Authorization: Bearer tok']);
  });
});

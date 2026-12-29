/**
 * The Reviewer's tests for review-m6-fix4.md (R6.F4-3), written on e698fae and added as they were, with D-171's catch-up
 * of an empty storage injected (the first test's storage shows Bob at the request's first look). What test/two-tab.test.ts leaves open: the event's
 * session kept before the page hears of the person (mutant M4), and the storage-first order for an edit, the adult
 * check and a Delete deck (mutants M12, M13, M18). The harness is test/two-tab.test.ts's, copied: supabase-js itself,
 * its requests answered by test/pglite-rest.ts, a data client that takes its token from "storage" as the page's client
 * does, and an auth client whose stored session and events the test moves apart.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveAccount } from '../src/lib/live-account';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import type { DeckInput } from '../src/lib/repository';
import type { SessionLike } from '../src/lib/tokens';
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
/** D-171: what the storage shows at the request's next look (another tab's sign-in reaching it). */
let catchUp: string | null;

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
});


describe('R6.F4-3: what test/two-tab.test.ts leaves open', () => {
  it('the event\'s session is kept before the page hears of the person: a request made inside the callback goes as Bob', async () => {
    stored = null;
    catchUp = BOB;
    const raw = page();
    // A second listener, as the page's own: it asks at once, in the callback, as a screen drawn in that turn does.
    const results: string[] = [];
    raw.acct.onPerson((p) => {
      if (p?.id === BOB) void raw.acct.decksFor(bob).list().then(() => results.push('listed'), (e: unknown) => results.push(String((e as Error).name ?? e)));
    });
    await flush();
    raw.tell(BOB);
    await flush();
    await flush();
    expect(results).toEqual(['listed']);
    for (const line of log) expect(line).toMatch(/ as bob$/);
  });

  it('storage first: an edit, the adult check and a Delete deck for Ann go as Ann', async () => {
    stored = ANN;
    const p = page();
    await flush();
    p.tell(ANN);
    const decks = p.acct.decksFor(ann);
    const made = await decks.create(deck('Ann edit me'));
    const gone = await decks.create(deck('Ann delete me'));
    stored = BOB;
    log = [];
    const edited = await decks.update(made.id, deck('Ann edited'));
    expect(edited.title).toBe('Ann edited');
    expect(await decks.adultConfirmed()).toBe(true);
    await decks.remove(gone.id);
    expect((await rest.su('select 1 from app_share_a_deck.decks where id = $1', [gone.id])).length).toBe(0);
    expect(log.length).toBeGreaterThanOrEqual(3);
    for (const line of log) expect(line).toMatch(/ as ann$/);
  });
});

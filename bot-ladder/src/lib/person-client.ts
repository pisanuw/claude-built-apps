/**
 * One person's stores. The page has one sign-in client, whose session follows whoever is signed in now, in this tab
 * or another, so a call made for one person can go out with another's token, and the database would then do it as
 * that other person. Two layers hold every call to its person: `waitForSession` asks whose session it is before each
 * call, and the person's own Data API client (`pinnedClient`) asks again as each request is sent. A call for which
 * the session is not theirs is not sent, and answers SESSION_MOVED.
 */
import { createClient } from '@supabase/supabase-js';
import { supabaseLadder, type LadderStore } from './ladder.ts';
import { SESSION_MOVED, supabaseStore, type BotStore, type Outcome, type StoreClient } from './store.ts';
import { APP_SCHEMA, type AppClient, type SupabaseEnv } from './supabase.ts';

/** The session this tab holds now: whose it is, and its token. */
export interface SessionNow {
  readonly userId: string;
  readonly token: string;
}

/**
 * Whom a token is for: the `sub` of its payload, or null when it cannot be read. The signature is not checked (the
 * database checks it); this only tells whom the database would take the request to be from.
 */
export function tokenSubject(token: string): string | null {
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown } | null;
    return typeof claims?.sub === 'string' ? claims.sub : null;
  } catch {
    return null;
  }
}

/** Whether `s` is this person's: the session names them, and its token is theirs too. */
export const isTheirs = (s: SessionNow | null, personId: string): s is SessionNow => s?.userId === personId && tokenSubject(s.token) === personId;

/** A Data API client that sends a request only with this person's token. `fetchImpl` is for tests. */
export function pinnedClient(url: string, anonKey: string, personId: string, session: () => Promise<SessionNow | null>, fetchImpl?: typeof fetch): StoreClient {
  return createClient(url, anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => {
      const s = await session().catch(() => null);
      // An AbortError, because supabase-js tries a read again for seconds after any other error.
      if (!isTheirs(s, personId)) throw new DOMException(SESSION_MOVED, 'AbortError');
      return s.token;
    },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  }) as unknown as StoreClient;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Before every call of `store`, checks that this tab's session is this person's. A tab can hear of a sign-in before
 * its client has the token, so it asks up to `tries` times, `pauseMs` apart; if the session is still not theirs, the
 * call is not made and answers SESSION_MOVED.
 */
export function waitForSession<T extends object>(store: T, personId: string, session: () => Promise<SessionNow | null>, pause: (ms: number) => Promise<void> = sleep, tries = 20, pauseMs = 50): T {
  const theirs = async (): Promise<boolean> => {
    for (let i = 0; i < tries; i += 1) {
      if (i > 0) await pause(pauseMs);
      if (isTheirs(await session().catch(() => null), personId)) return true;
    }
    return false;
  };
  const refused: Outcome<never> = { ok: false, message: SESSION_MOVED };
  return new Proxy(store, {
    get(target, k) {
      const f = (target as Record<string | symbol, unknown>)[k];
      if (typeof f !== 'function') return f;
      return async (...a: unknown[]) => ((await theirs()) ? (f as (...x: unknown[]) => unknown).apply(target, a) : refused);
    },
  });
}

/**
 * Each person's bots (src/lib/store.ts) and ladders (src/lib/ladder.ts), over `shared`, the page's one sign-in client,
 * which is asked only for its session: `getSession()` may first refresh a token that is about to run out, and another
 * tab may sign someone in meanwhile, so what is checked is the session it answers with, whose token is then sent.
 */
export function personStores(shared: () => AppClient, env: SupabaseEnv, fetchImpl?: typeof fetch): { storeFor(id: string): BotStore; ladderFor(id: string): LadderStore } {
  const session = async (): Promise<SessionNow | null> => {
    const s = (await shared().auth.getSession()).data.session;
    return s ? { userId: s.user.id, token: s.access_token } : null;
  };
  const clients = new Map<string, StoreClient>();
  /** Made at the person's first request, which `waitForSession` has let through: supabase-js asks for a token as soon as a client is made. */
  const clientFor = (id: string): StoreClient => {
    let c = clients.get(id);
    if (!c) {
      c = pinnedClient(env.url, env.anonKey, id, session, fetchImpl);
      clients.set(id, c);
    }
    return c;
  };
  const lazy = (id: string): StoreClient => ({
    from: (table) => clientFor(id).from(table),
    rpc: (fn, args) => clientFor(id).rpc(fn, args),
  });
  return {
    storeFor: (id) => waitForSession(supabaseStore(lazy(id), id), id, session),
    ladderFor: (id) => waitForSession(supabaseLadder(lazy(id)), id, session),
  };
}

/**
 * One person's stores and token. The page has one sign-in client, whose session follows whoever is signed in now, in
 * this tab or another, so a call made for one person could go out with another's token, and the database or our server
 * would then do it as that other person. Two layers hold each Data API call to its person: `guard` asks whose session
 * it is before the call, and the person's own client (`pinnedClient`) asks again as each request is sent. For the
 * calls to our own functions, `Stores.token` answers with the person's own token or refuses. A call for which the
 * session is not theirs is not sent, and throws SessionMoved.
 */
import { createClient } from '@supabase/supabase-js';
import { supabaseStores, type Stores } from '../store/stores';
import { APP_SCHEMA, type AppClient, type SupabaseEnv } from './supabase';

/**
 * Why a call was not sent. True of the one request it is about: the page adds what was done before it. It does not say
 * to reload or to try once more (the page would then act for the other person), and it says that this page may still
 * name the earlier account, because it may not have heard of the change. A new tab can make it hear, which clears what
 * was typed: hence the copy first.
 */
export const SESSION_MOVED =
  'This browser could not confirm the sign-in for this account, so the request was not sent. Someone else may have signed in here, and this page may still show the earlier account. Copy anything you typed first, then open Delivery Canary in a new tab to see which account is signed in before you go on.';

/** A call was not sent because the session is no longer this person's, or the page has moved on to someone else. */
export class SessionMoved extends Error {
  constructor() {
    super(SESSION_MOVED);
    this.name = 'SessionMoved';
  }
}

export const isMoved = (e: unknown): e is SessionMoved => e instanceof SessionMoved;

/** Said after SESSION_MOVED when the same press had already made the shop. */
export const shopMade = (shop: { name: string }) => ` Before that, a shop named "${shop.name}" was saved to your account.`;

/** The session this browser holds now: whose it is, and its token. */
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
export function pinnedClient(env: SupabaseEnv, personId: string, session: () => Promise<SessionNow | null>, fetchImpl?: typeof fetch): AppClient {
  return createClient(env.url, env.anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => {
      const s = await session().catch(() => null);
      // An AbortError, because supabase-js tries a read again for seconds after any other error.
      if (!isTheirs(s, personId)) throw new DOMException(SESSION_MOVED, 'AbortError');
      return s.token;
    },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  }) as unknown as AppClient;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Wait {
  pause: (ms: number) => Promise<void>;
  tries: number;
  pauseMs: number;
}
const ABOUT_A_SECOND: Wait = { pause: sleep, tries: 20, pauseMs: 50 };

/**
 * This person's token, from the session that was checked. A tab can hear of a sign-in before its client has the
 * session, so it asks up to `tries` times, `pauseMs` apart, and then refuses.
 */
export async function tokenFor(personId: string, session: () => Promise<SessionNow | null>, wait: Wait = ABOUT_A_SECOND): Promise<string> {
  for (let i = 0; i < wait.tries; i += 1) {
    if (i > 0) await wait.pause(wait.pauseMs);
    const s = await session().catch(() => null);
    if (isTheirs(s, personId)) return s.token;
  }
  throw new SessionMoved();
}

/** `store`, with `check` run before each of its calls, and a request refused by the pinned client told as SessionMoved. */
export function guard<T extends object>(store: T, check: () => Promise<unknown>): T {
  return new Proxy(store, {
    get(target, k) {
      const f = (target as Record<string | symbol, unknown>)[k];
      if (typeof f !== 'function') return f;
      return async (...a: unknown[]) => {
        await check();
        try {
          return await (f as (...x: unknown[]) => unknown).apply(target, a);
        } catch (e) {
          throw (e as Error).message.includes(SESSION_MOVED) ? new SessionMoved() : e;
        }
      };
    },
  });
}

/**
 * Makes each person's stores over `shared`, the page's one sign-in client, which is asked only for its session:
 * `getSession()` may first refresh a token that is about to run out, and another tab may sign someone in meanwhile, so
 * what is checked is the session it answers with, whose token is then sent.
 */
export function personStores(shared: () => AppClient, env: SupabaseEnv, fetchImpl?: typeof fetch): (personId: string) => Stores {
  const session = async (): Promise<SessionNow | null> => {
    const s = (await shared().auth.getSession()).data.session;
    return s ? { userId: s.user.id, token: s.access_token } : null;
  };
  return (personId) => {
    let client: AppClient | null = null;
    /** Made at the first request, which `guard` has let through: supabase-js asks for a token as soon as a client is made. */
    const lazy = { from: (table: string) => (client ??= pinnedClient(env, personId, session, fetchImpl)).from(table) } as unknown as AppClient;
    const token = () => tokenFor(personId, session);
    const s = supabaseStores(lazy);
    return {
      shops: guard(s.shops, token),
      checks: guard(s.checks, token),
      scans: guard(s.scans, token),
      seeds: guard(s.seeds, token),
      connections: guard(s.connections, token),
      canaries: guard(s.canaries, token),
      schedules: guard(s.schedules, token),
      saved: s.saved,
      token,
    };
  };
}

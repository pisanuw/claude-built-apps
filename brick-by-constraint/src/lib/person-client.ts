/**
 * One person's Data API client. The page has one sign-in client, whose session follows whoever is signed in now, in
 * this tab or another, so a call made for one person can go out with another's token, and the database would then do
 * it as that other person. The client made here reads the page's session as each request is sent and uses its token
 * only while the session is still this person's; otherwise the request is not sent and fails.
 */
import { createClient } from '@supabase/supabase-js';
import { SESSION_MOVED, SupabaseAdmin, SupabaseModels, waitForSession, type AdminRepository, type ModelRepository, type ModelsClient } from './models';
import { APP_SCHEMA, type AppClient, type SupabaseEnv } from './supabase';

/** The session this tab holds now: whose it is, and its token. */
export interface SessionNow {
  readonly userId: string;
  readonly token: string;
}

/** `fetchImpl` is for tests. */
export function pinnedClient(url: string, anonKey: string, personId: string, session: () => Promise<SessionNow | null>, fetchImpl?: typeof fetch): ModelsClient {
  return createClient(url, anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => {
      const s = await session().catch(() => null);
      // An AbortError, because supabase-js tries a read again for seconds after any other error.
      if (s?.userId !== personId) throw new DOMException(SESSION_MOVED, 'AbortError');
      return s.token;
    },
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  }) as unknown as ModelsClient;
}

/**
 * Each person's repositories, over `shared`, the page's one sign-in client: every call waits for that person's session
 * (`waitForSession`), and every request goes through that person's own client, made at their first call and kept.
 */
export function personRepos(shared: () => AppClient, env: SupabaseEnv, fetchImpl?: typeof fetch): { repoFor(id: string): ModelRepository; adminFor(id: string): AdminRepository } {
  const session = async (): Promise<SessionNow | null> => {
    const s = (await shared().auth.getSession()).data.session;
    return s ? { userId: s.user.id, token: s.access_token } : null;
  };
  const sessionUser = async (): Promise<string | null> => (await session())?.userId ?? null;
  const clients = new Map<string, ModelsClient>();
  /** Made at the first request, which `waitForSession` lets through only with the person's session: supabase-js asks for a token as soon as a client is made. */
  const clientFor = (id: string): ModelsClient => {
    let c = clients.get(id);
    if (!c) {
      c = pinnedClient(env.url, env.anonKey, id, session, fetchImpl);
      clients.set(id, c);
    }
    return c;
  };
  const lazy = (id: string): ModelsClient =>
    ({
      from: (relation: string) => clientFor(id).from(relation),
      rpc: (fn: string, args?: Record<string, unknown>) => clientFor(id).rpc(fn, args),
    }) as unknown as ModelsClient;
  return {
    repoFor: (id) => waitForSession(new SupabaseModels(lazy(id)), id, sessionUser),
    adminFor: (id) => waitForSession(new SupabaseAdmin(lazy(id)), id, sessionUser),
  };
}

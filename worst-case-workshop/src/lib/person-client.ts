/**
 * One person's Data API client (R5.1-1). The page has one sign-in client, whose session follows whoever is signed in
 * now, in this tab or another. A call made for A that is sent after B signed in would carry B's token, and the
 * database would write it as B (`user_id default auth.uid()`). This client takes its token from the page's session at
 * the moment each request is sent, and only while that session is still this person's: otherwise the request is not
 * sent, and the call fails with SessionMoved. Row level security then keeps every request made for a person to that
 * person's rows, whatever the page's code around it does.
 *
 * Only src/account-boot.ts imports this, so the sign-in library stays out of the page's first script.
 */
import { createClient } from '@supabase/supabase-js';
import { SessionMoved, type DataClient } from './account-data';
import { APP_SCHEMA } from './supabase';

/** The session this tab holds now: whose it is, and its token. */
export interface SessionNow {
  userId: string;
  token: string;
}

export function pinnedClient(url: string, anonKey: string, personId: string, session: () => Promise<SessionNow | null>, fetchImpl?: typeof fetch): DataClient {
  let made: DataClient | null = null;
  // Made at the first call, which waitForSession lets through only with this person's session.
  const client = (): DataClient =>
    (made ??= createClient(url, anonKey, {
      db: { schema: APP_SCHEMA },
      accessToken: async () => {
        const s = await session();
        if (s?.userId !== personId) throw new SessionMoved();
        return s.token;
      },
      ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
    }) as unknown as DataClient);
  return {
    from: (relation: string) => client().from(relation),
    rpc: (fn: string, args?: Record<string, unknown>) => client().rpc(fn, args),
  } as unknown as DataClient;
}

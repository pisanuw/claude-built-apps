/**
 * One person's Data API client (AC-40, "Whose records"). The page has one sign-in client, and its session follows
 * whoever is signed in now, in this tab or in another one (supabase-js keeps it in shared storage). A call made for A
 * that goes out after B signed in would carry B's token: the database would then read B's rows for A's page, or
 * write A's bet as B's. This client takes its token from the sign-in session at the moment each request is sent, and
 * only while that session is still this person's. Otherwise the request is not sent: it is answered at once with
 * 401 `session_moved`, so a save stays queued and a read fails. This guard, and the account named in every insert
 * and read (lib/cloud.ts), follow Worst Case Workshop's review (R5.1-1), where another tab's sign-in let a write
 * meant for A land in B's account.
 *
 * Only signin-boot.ts imports this, so supabase-js stays out of the page's first script.
 */
import { createClient } from '@supabase/supabase-js';
import type { DbClient } from './cloud';
import { APP_SCHEMA } from './supabase';

/** The session this tab holds now: whose it is, and its token. */
export interface SessionNow {
  userId: string;
  token: string;
}

/** What a request made under another person's session gets back, without being sent. */
export const SESSION_MOVED = 'session_moved';
/** The token such a request carries until the wrapper below stops it. */
const MOVED = 'wis-session-moved';

export function personClient(url: string, anonKey: string, personId: string, session: () => Promise<SessionNow | null>, fetchImpl?: typeof fetch): DbClient {
  let made: DbClient | null = null;
  const send = fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  // Stopped here with an answer rather than a thrown error: supabase-js sends a GET again after an error, for seconds.
  const guarded: typeof fetch = async (input, init) =>
    new Headers(init?.headers).get('Authorization') === `Bearer ${MOVED}`
      ? new Response(JSON.stringify({ code: SESSION_MOVED, message: 'The sign-in changed: not sent.' }), { status: 401, headers: { 'content-type': 'application/json' } })
      : send(input, init);
  const client = (): DbClient =>
    (made ??= createClient(url, anonKey, {
      db: { schema: APP_SCHEMA },
      accessToken: async () => {
        const s = await session();
        return s?.userId === personId ? s.token : MOVED;
      },
      global: { fetch: guarded },
    }) as unknown as DbClient);
  return {
    from: (table) => client().from(table),
    rpc: (fn) => client().rpc(fn),
  };
}

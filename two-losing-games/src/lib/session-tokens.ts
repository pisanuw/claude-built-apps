/**
 * The token for each account request (RTR-1, D-81), kept apart from src/signin.ts so the Data API's tests can use it
 * with a real client and no page.
 */
import type { TokenFor } from './patterns-api';

/** What the token choice needs of a session. */
export interface TokenSession {
  access_token: string;
  user: { id: string };
}

/**
 * The token for each account request (RTR-1, D-81, as Nobody Said That's D-100). Another tab's sign-in reaches this
 * tab as a change of the stored session and as the sign-in library's broadcast, in either order, so the session in
 * storage is not always the person the page was last told about. For a request of `user`'s:
 * - the stored session, when it is `user`'s (the library may have refreshed it since the event);
 * - else the session the last sign-in event carried, when it is `user`'s (the broadcast came first, or another tab has
 *   already stored the next person while this page still works for this one);
 * - else none, and the request is not sent: the call fails, as any failed request does.
 */
export function sessionTokens(stored: () => Promise<TokenSession | null>): { carry(session: TokenSession | null): void; tokenFor: TokenFor } {
  let carried: TokenSession | null = null;
  return {
    carry(session) {
      carried = session;
    },
    async tokenFor(user) {
      // The event's session as it stood when the request was made, not when the storage answers.
      const told = carried;
      let now: TokenSession | null = null;
      try {
        now = await stored();
      } catch {
        /* a storage that cannot be read: the carried session decides */
      }
      if (now?.user.id === user) return now.access_token;
      return told?.user.id === user ? told.access_token : null;
    },
  };
}

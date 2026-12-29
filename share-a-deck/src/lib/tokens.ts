/**
 * Whose token an account request carries (RTT-1, D-169; Nobody Said That's D-100 on the same template).
 *
 * supabase-js takes each request's token from `localStorage` when the request leaves. Another tab's sign-in reaches a
 * tab twice, as a change of the stored session and as the library's broadcast, in either order, so a page drawn for
 * the person the broadcast named could ask with the stored session of the person before, or with none. Each account
 * request therefore names its person, and carries that person's token:
 * - a request for anybody but the person the page was last told of is dropped (no token: it fails as a failed request
 *   does, never as "empty" or "done");
 * - else the stored session's token when the stored session is that person's (the library may have refreshed it);
 * - else the token of the session the last sign-in event carried, as it stood when the request was made.
 */

/** The part of a Supabase session the choice reads. */
export interface SessionLike {
  access_token: string;
  user: { id: string };
}

export interface SessionTokens {
  /** Called with each sign-in event's session (null when signed out), before the page is told of the person. */
  remember(session: SessionLike | null): void;
  /** The token for this person's request, or null when it must not be sent. */
  tokenFor(personId: string): Promise<string | null>;
}

export function sessionTokens(stored: () => Promise<SessionLike | null>): SessionTokens {
  let carried: SessionLike | null = null;
  return {
    remember(session) {
      carried = session && typeof session.access_token === 'string' && session.user?.id ? session : null;
    },
    async tokenFor(personId) {
      const told = carried;
      if (!told || told.user.id !== personId) return null;
      let now: SessionLike | null = null;
      try {
        now = await stored();
      } catch {
        now = null;
      }
      if (now && now.user?.id === personId && typeof now.access_token === 'string') return now.access_token;
      return told.access_token;
    },
  };
}

/** No session for this person here: the request is not sent, and fails as a failed request does. */
export class NotThisPerson extends Error {
  constructor() {
    super('The request was for somebody who is not signed in on this page.');
  }
}

/** The request builders of supabase-js keep an `Authorization` header set here (`fetchWithAuth` does not replace it). */
export function withToken<B>(builder: B, token: string | undefined): B {
  if (token !== undefined) (builder as unknown as { setHeader(name: string, value: string): unknown }).setHeader('Authorization', `Bearer ${token}`);
  return builder;
}

/**
 * The token for one request: `undefined` when the store was made without a chooser (tests, a build without the
 * database), so the client's own session goes; the person's token when there is one; else the request is refused.
 */
export async function tokenOrRefuse(choose: (() => Promise<string | null>) | undefined): Promise<string | undefined> {
  if (!choose) return undefined;
  const t = await choose();
  if (t === null) throw new NotThisPerson();
  return t;
}

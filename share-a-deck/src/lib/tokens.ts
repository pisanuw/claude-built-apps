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
 * - else, with another person's session stored (this tab's storage ahead of its page), the token of the session the
 *   last sign-in event carried, as it stood when the request was made;
 * - else (no session stored) the storage is looked at again until it shows the person's session, for up to 3 s; a
 *   session that a "Sign out" removed is never used again (D-171).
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

/** How long a request waits for an empty storage to show the person's session, and how often it looks (D-171). */
export const STORAGE_CATCH_UP_MS = 3000;
export const LOOK_EVERY_MS = 25;

export interface TokenOptions {
  /** Waits between two looks at the storage; a timer by default (the tests inject it). */
  wait?: (ms: number) => Promise<void>;
  /** How long to look again, in ms. */
  catchUpMs?: number;
}

const UNREADABLE = Symbol('unreadable');

export function sessionTokens(stored: () => Promise<SessionLike | null>, opts: TokenOptions = {}): SessionTokens {
  let carried: SessionLike | null = null;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const looks = Math.ceil((opts.catchUpMs ?? STORAGE_CATCH_UP_MS) / LOOK_EVERY_MS);
  const read = async (): Promise<SessionLike | null | typeof UNREADABLE> => {
    try {
      return await stored();
    } catch {
      return UNREADABLE;
    }
  };
  const tokenOf = (s: SessionLike | null | typeof UNREADABLE, personId: string) =>
    s && s !== UNREADABLE && s.user?.id === personId && typeof s.access_token === 'string' ? s.access_token : null;
  return {
    remember(session) {
      carried = session && typeof session.access_token === 'string' && session.user?.id ? session : null;
    },
    async tokenFor(personId) {
      const told = carried;
      if (!told || told.user.id !== personId) return null;
      const now = await read();
      const mine = tokenOf(now, personId);
      if (mine) return mine;
      // Another person's session in storage: this tab's storage is ahead of its page (storage first, D-169), so the
      // session the event carried goes. A storage that cannot be read leaves the carried session to decide.
      if (now === UNREADABLE || now !== null) return told.access_token;
      // R6.F4-1 (D-171, Nobody Said That's D-102): no session in storage. Either it is behind another tab's sign-in
      // (it shows the person within milliseconds) or a "Sign out" emptied it (it never will): look again, and send only
      // with the stored session once it is this person's. Stop when told of a sign-out or another person meanwhile.
      for (let i = 0; i < looks; i++) {
        await wait(LOOK_EVERY_MS);
        if (carried !== told) return null;
        const later = await read();
        const token = tokenOf(later, personId);
        if (token) return token;
        if (later !== null && later !== UNREADABLE) return null;
      }
      return null;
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

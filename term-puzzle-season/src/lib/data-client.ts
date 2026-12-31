/**
 * The page's Data API client for one signed-in person (review R1.F1-1).
 *
 * The template's client reads its token from its own storage at the moment of each request. When someone signs in in
 * another tab, this tab hears of it through the library's broadcast before its storage holds the new session, and
 * the first reads went out with the anon key and no user token (403 on every read). So the page's reads and writes use
 * a client of their own, whose token is the one the auth callback last handed over for this person (`SessionBox`),
 * kept current on every callback (a refreshed token included). A client made for one person never sends another
 * person's token: after a change of person its requests carry the anon key, which this schema refuses.
 */
import { createClient } from '@supabase/supabase-js';
import { APP_SCHEMA, type SupabaseEnv } from './supabase';

/** The latest session the auth callback handed over: whose it is, its access token, and when this page got it. */
export class SessionBox {
  private userId: string | null = null;
  private token: string | null = null;
  private received = 0;

  set(userId: string | null, token: string | null, receivedAt: number = Date.now()): void {
    // The same token handed over again (the library repeats SIGNED_IN when the tab becomes visible) keeps the time the
    // page first got it, so its age is not restarted (review R2.3-2).
    if (userId !== null && userId === this.userId && token !== null && token === this.token) return;
    this.userId = userId;
    this.token = userId ? token : null;
    this.received = receivedAt;
  }

  /** The token, only while it belongs to `userId`. */
  tokenFor(userId: string): string | null {
    return this.userId === userId ? this.token : null;
  }

  /** When the page got the token, on the device's own clock. */
  receivedAt(): number {
    return this.received;
  }
}

/** A JWT's claims, or null when they cannot be read. */
function claims(token: string): { exp?: unknown; iat?: unknown } | null {
  try {
    const part = token.split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))) as { exp?: unknown; iat?: unknown };
  } catch {
    return null;
  }
}

/** The `exp` of a JWT in milliseconds, or null when it cannot be read. */
export function expiresAt(token: string): number | null {
  const exp = claims(token)?.exp;
  return typeof exp === 'number' ? exp * 1000 : null;
}

/** How long a JWT lives (`exp - iat`) in milliseconds, or null when it cannot be read. */
export function lifetime(token: string): number | null {
  const c = claims(token);
  return c && typeof c.exp === 'number' && typeof c.iat === 'number' ? (c.exp - c.iat) * 1000 : null;
}

/** The part of the template's auth client freshToken uses: its session, refreshed by the library when it has expired. */
export interface SessionSource {
  auth: {
    getSession(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }>;
    refreshSession?(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }>;
  };
}

/**
 * A refreshed token for `userId`, asked of the library after the Data API answered that the token sent had expired
 * (review R2.3-2): no clock is read, so a token the page got already aged (a session restored at load) is replaced
 * once, at the first refusal. The new token is compared with the one the refused request carried (`refused`), or with
 * the box's token read before the refresh is asked: the library tells its subscribers `TOKEN_REFRESHED` before
 * `refreshSession()` resolves, so the box may already hold the new token by then (review R2.3-2, reopened in round 2).
 * Returned and kept only while the box still holds this person.
 */
export async function refreshedToken(box: SessionBox, userId: string, source: SessionSource, refused?: string | null, now: () => number = () => Date.now()): Promise<string | null> {
  const before = box.tokenFor(userId);
  if (!before) return null;
  const old = refused ?? before;
  try {
    const { data } = await (source.auth.refreshSession ? source.auth.refreshSession() : source.auth.getSession());
    const token = data.session?.access_token;
    if (data.session && data.session.user.id === userId && box.tokenFor(userId) !== null && token && token !== old) {
      box.set(userId, token, now());
      return token;
    }
  } catch {
    /* no new token: the refusal stands */
  }
  return null;
}

/** The token a request carried in its Authorization header, or null. */
function bearer(input: RequestInfo | URL, init?: RequestInit): string | null {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const m = /^Bearer (.+)$/.exec(headers.get('Authorization') ?? '');
  return m ? m[1] : null;
}

/** True for the Data API's answer to an expired token: 401 with PostgREST's "JWT expired" (PGRST303). */
async function expired(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  try {
    const body = (await res.clone().json()) as { code?: unknown; message?: unknown };
    return body.code === 'PGRST303' || (typeof body.message === 'string' && /jwt expired/i.test(body.message));
  } catch {
    return false;
  }
}

/** A fetch that, when a request is refused for an expired token, asks once for a new one and sends the request again. */
export function retryOnExpired(base: typeof fetch, renew: (refused: string | null) => Promise<string | null>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    if (!(await expired(res))) return res;
    const token = await renew(bearer(input, init));
    if (!token) return res;
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('Authorization', `Bearer ${token}`);
    return base(input, { ...init, headers });
  }) as typeof fetch;
}

/**
 * The token for `userId` (review R1.F1-1, reopened; R2.2-3, R2.2-4):
 * - nothing when the box holds someone else: a client made for the last person never sends a token, and never puts
 *   that person back in the box;
 * - the box's token while it is not within a minute of the end of its life, measured as its age on the device's clock
 *   since the page got it, against its lifetime (`exp - iat`), so a device clock that is wrong by any amount changes
 *   nothing (the server judges the token by its own clock);
 * - otherwise the template client's session, which the library refreshes, when it is still this person's and the box
 *   still holds this person.
 */
export async function freshToken(box: SessionBox, userId: string, source: SessionSource, now: () => number = () => Date.now()): Promise<string | null> {
  const token = box.tokenFor(userId);
  if (!token) return null;
  const life = lifetime(token);
  if (life === null || now() - box.receivedAt() < life - 60_000) return token;
  try {
    const { data } = await source.auth.getSession();
    if (data.session && data.session.user.id === userId && box.tokenFor(userId) !== null) {
      box.set(userId, data.session.access_token, now());
      return data.session.access_token;
    }
  } catch {
    /* the box's token, as it is */
  }
  return box.tokenFor(userId);
}

export function dataClient(env: SupabaseEnv, token: () => string | null | Promise<string | null>, fetchImpl?: typeof fetch, renew?: (refused: string | null) => Promise<string | null>) {
  const base = fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const f = renew ? retryOnExpired(base, renew) : fetchImpl;
  return createClient(env.url, env.anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => token(),
    ...(f ? { global: { fetch: f } } : {}),
  });
}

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
  auth: { getSession(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }> };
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

export function dataClient(env: SupabaseEnv, token: () => string | null | Promise<string | null>, fetchImpl?: typeof fetch) {
  return createClient(env.url, env.anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => token(),
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
}

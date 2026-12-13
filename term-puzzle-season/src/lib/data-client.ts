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

/** The latest session the auth callback handed over: whose it is, and its access token. */
export class SessionBox {
  private userId: string | null = null;
  private token: string | null = null;

  set(userId: string | null, token: string | null): void {
    this.userId = userId;
    this.token = userId ? token : null;
  }

  /** The token, only while it belongs to `userId`. */
  tokenFor(userId: string): string | null {
    return this.userId === userId ? this.token : null;
  }
}

/** The `exp` of a JWT in milliseconds, or null when it cannot be read. */
export function expiresAt(token: string): number | null {
  try {
    const part = token.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** The part of the template's auth client freshToken uses: its session, refreshed by the library when it has expired. */
export interface SessionSource {
  auth: { getSession(): Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }> };
}

/**
 * The token for `userId` (review R1.F1-1, reopened): the box's while it has more than a minute left; otherwise the
 * template client's session, which the library refreshes first, when it is this person's. So an expired token is not
 * sent after a laptop wakes, and a sign-in heard from another tab still uses the callback's token.
 */
export async function freshToken(box: SessionBox, userId: string, source: SessionSource, now: () => number = () => Date.now()): Promise<string | null> {
  const token = box.tokenFor(userId);
  const exp = token ? expiresAt(token) : null;
  if (token && (exp === null || exp - now() > 60_000)) return token;
  try {
    const { data } = await source.auth.getSession();
    if (data.session && data.session.user.id === userId) {
      box.set(userId, data.session.access_token);
      return data.session.access_token;
    }
  } catch {
    /* the box's token, as it is */
  }
  return token;
}

export function dataClient(env: SupabaseEnv, token: () => string | null | Promise<string | null>, fetchImpl?: typeof fetch) {
  return createClient(env.url, env.anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => token(),
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
}

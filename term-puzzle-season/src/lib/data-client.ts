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

export function dataClient(env: SupabaseEnv, token: () => string | null, fetchImpl?: typeof fetch) {
  return createClient(env.url, env.anonKey, {
    db: { schema: APP_SCHEMA },
    accessToken: async () => token(),
    ...(fetchImpl ? { global: { fetch: fetchImpl } } : {}),
  });
}

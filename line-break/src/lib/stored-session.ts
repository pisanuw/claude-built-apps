/**
 * The sign-in session the auth library keeps in this browser (`sb-<project>-auth-token`), read without the library.
 *
 * auth-js keeps the stored session when a refresh fails for want of a connection, and removes it at a sign-out or when
 * the refresh token is refused. So while the page shows nobody signed in, a stored session means that person's
 * sign-in could not be checked at this load (R6.2-1's state), not that they left (R6.3-1, M3-D2). Only the user id is
 * read; nothing here sends or changes the session.
 */
import { supabaseEnv } from './supabase';

/** The key supabase-js gives the session for a project URL (`sb-` + the host's first label + `-auth-token`). */
export function sessionKey(url: string): string {
  return `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
}

/** The user id of the session stored under `key`, or null (none, unreadable, another shape, storage blocked). */
export function storedUserId(storage: () => Storage | null, key: string | null): string | null {
  if (!key) return null;
  try {
    const raw = storage()?.getItem(key) ?? null;
    if (!raw || raw.length > 100_000) return null;
    const s = JSON.parse(raw) as { user?: { id?: unknown }; refresh_token?: unknown } | null;
    const id = s?.user?.id;
    return typeof id === 'string' && id.length > 0 && typeof s?.refresh_token === 'string' ? id : null;
  } catch {
    return null;
  }
}

/** This build's reader: none in the preview build (no Supabase values, so nobody can sign in). */
export function storedSignIn(storage: () => Storage | null, env: ReturnType<typeof supabaseEnv> = supabaseEnv()): () => string | null {
  const key = env ? sessionKey(env.url) : null;
  return () => storedUserId(storage, key);
}

/**
 * The public Supabase values, read without loading supabase-js, so the entry can decide whether to load sign-in
 * (signin-boot.ts, a separate chunk) and the first paint does not wait for the client library.
 */
export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

/** The public client values, or null when the build has none. */
export function supabaseEnv(env: Record<string, unknown> = import.meta.env): SupabaseEnv | null {
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  return typeof url === 'string' && url && typeof anonKey === 'string' && anonKey ? { url, anonKey } : null;
}

/**
 * Where supabase-js keeps the sign-in for this address (its default key, `sb-<first label of the host>-auth-token`;
 * the template sets no other), so the entry can tell, without loading supabase-js, that a sign-in is stored (R5.1-4).
 */
export const signInKeyOf = (url: string): string => `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;

/** Whether a sign-in is stored for this build's address (false when storage is blocked or the value is missing). */
export function signInStored(env: SupabaseEnv | null, storage: () => Pick<Storage, 'getItem'> = () => window.localStorage): boolean {
  if (!env) return false;
  try {
    return Boolean(storage().getItem(signInKeyOf(env.url)));
  } catch {
    return false;
  }
}

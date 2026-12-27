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

/**
 * The Supabase client for this app (docs/platform.md, section 1).
 *
 * Copied from the app template (where SLUG was replaced by this app's slug): APP_SLUG is the app folder name
 * (also the row in platform.llm_apps when the gateway is used); APP_SCHEMA is
 * `app_` plus the slug with dashes turned into underscores, created by
 * supabase/migrations/0001_init.sql.
 *
 * The public URL and anon key come from import.meta.env (VITE_SUPABASE_URL,
 * VITE_SUPABASE_ANON_KEY; see .env.example and deploy/target.yml). Without
 * them the app runs in preview mode with the in-memory repository, so tests,
 * `vite preview` and the Playwright walkthrough never touch the network.
 */
import { createClient } from '@supabase/supabase-js';

export const APP_SLUG = 'will-it-stop';
export const APP_SCHEMA = 'app_will_it_stop';

import { supabaseEnv } from './supabase-env';

export { supabaseEnv, type SupabaseEnv } from './supabase-env';

export function hasSupabase(): boolean {
  return supabaseEnv() !== null;
}

/**
 * PKCE: sign-in returns ?code= in the query instead of tokens in the #hash
 * (safer, and it leaves hash routes alone). A magic link must then be opened
 * in the browser that asked for it.
 */
export const CLIENT_OPTIONS = { db: { schema: APP_SCHEMA }, auth: { flowType: 'pkce' as const } };

function makeClient(url: string, anonKey: string) {
  return createClient(url, anonKey, CLIENT_OPTIONS);
}

/** The app's client type: a SupabaseClient bound to APP_SCHEMA. */
export type AppClient = ReturnType<typeof makeClient>;

let client: AppClient | null = null;

/** One client per page, scoped to the app's schema. Throws when the env is missing. */
export function getSupabase(): AppClient {
  if (client) return client;
  const env = supabaseEnv();
  if (!env) {
    throw new Error('Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (values in platform/supabase.json).');
  }
  client = makeClient(env.url, env.anonKey);
  return client;
}

/** Tests only: forget the cached client. */
export function resetSupabase(): void {
  client = null;
}

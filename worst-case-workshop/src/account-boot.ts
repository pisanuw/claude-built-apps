/**
 * The account, for a build with the Supabase values (deploy/target.yml; milestone 5): the template's sign-in in the
 * top bar (AC-10), the person from `onAuth`, and their data through a Data API client held to their own token (R5.1-1).
 * main.ts loads this module on its own, after the page is drawn, so the sign-in library is not in the page's first
 * script (`vite preview` and the Playwright walkthrough run without the values and never load it).
 */
import { mountSignIn, onAuth } from './lib/auth';
import { SupabaseAccountData, waitForSession } from './lib/account-data';
import { pinnedClient, type SessionNow } from './lib/person-client';
import { getSupabase, supabaseEnv, type AppClient, type SupabaseEnv } from './lib/supabase';
import type { AccountHooks, App } from './ui/app';

/**
 * `client` is the page's one sign-in client; `env` its public values; `fetchImpl` and `pause` are for tests (the Data
 * API stand-in, and the wait between two checks of the session, which a test makes without the wall clock: R5.2-2).
 */
export function accountHooks(
  client: AppClient = getSupabase(),
  env: SupabaseEnv | null = supabaseEnv(),
  fetchImpl?: typeof fetch,
  pause?: (ms: number) => Promise<void>,
): AccountHooks {
  if (!env) throw new Error('Supabase is not configured.');
  const { url, anonKey } = env;
  /** The session this tab's client holds now: another tab's sign-in can be heard first (brick-by-constraint M5a-O1). */
  const session = async (): Promise<SessionNow | null> => {
    const s = (await client.auth.getSession()).data.session;
    return s ? { userId: s.user.id, token: s.access_token } : null;
  };
  const sessionUser = async (): Promise<string | null> => (await session())?.userId ?? null;
  return {
    onPerson: (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? '' } : null), client),
    // Row level security keeps every call to the person's rows: each request carries that person's token or is not sent.
    dataFor: (id) => waitForSession(new SupabaseAccountData(pinnedClient(url, anonKey, id, session, fetchImpl), id), id, sessionUser, pause),
    mountSignIn: (el) => void mountSignIn(el, { client }),
  };
}

export function boot(app: App): void {
  app.connect(accountHooks());
}

/**
 * The account, for a build with the Supabase values (deploy/target.yml; milestone 5): the template's sign-in in the
 * top bar (AC-10), the person from `onAuth`, and their data through the app's client with their own token. main.ts
 * loads this module on its own, after the page is drawn, so the sign-in library is not in the page's first script
 * (`vite preview` and the Playwright walkthrough run without the values and never load it).
 */
import { mountSignIn, onAuth } from './lib/auth';
import { SupabaseAccountData, waitForSession, type DataClient } from './lib/account-data';
import { getSupabase } from './lib/supabase';
import type { AccountHooks, App } from './ui/app';

export function accountHooks(): AccountHooks {
  const client = getSupabase();
  /** The person whose session this tab's client holds now: another tab's sign-in can be heard first (brick-by-constraint M5a-O1). */
  const sessionUser = async (): Promise<string | null> => (await client.auth.getSession()).data.session?.user.id ?? null;
  return {
    onPerson: (cb) => void onAuth((u) => cb(u ? { id: u.id, email: u.email ?? '' } : null), client),
    // Row level security keeps every call to the signed-in person's rows: the client carries their token.
    dataFor: (id) => waitForSession(new SupabaseAccountData(client as unknown as DataClient, id), id, sessionUser),
    mountSignIn: (el) => void mountSignIn(el, { client }),
  };
}

export function boot(app: App): void {
  app.connect(accountHooks());
}

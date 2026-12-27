/**
 * Sign-in for a build with the Supabase values (AC-25), loaded by main.ts only then, so a build without them carries
 * no sign-in at all and the game never waits for it. It mounts the template's panel at the right of the top bar
 * ("Sign in with Google", "Email code", and signed in the person, "Sign out" and "Delete my account"), hands the
 * person and the Data API to the page, and keeps the run shown when a sign-in takes the tab away (AC-32, S2-3).
 */
import { deleteAccountControl } from './lib/account';
import { mountSignIn, onAuth } from './lib/auth';
import { keepLast, type LastRun } from './lib/last-run';
import { supabaseAccountApi } from './lib/patterns-api';
import { getSupabase } from './lib/supabase';
import type { AccountLink, Person } from './ui/app';

export interface SignInPage {
  /** The top bar's slot for the panel. */
  slot: HTMLElement;
  /** The run on screen now. */
  shown(): LastRun | null;
  /** Where the run waits for the sign-in to come back (`sessionStorage`). */
  session(): Storage | null;
}

/** Mounts the panel and answers the page's link to the account. */
export function startSignIn(page: SignInPage): AccountLink {
  const client = getSupabase();
  mountSignIn(page.slot, { client });
  let person: Person | null = null;
  /** An email with a code went from this page, and nobody signed in since: its link may be opened in this tab. */
  let codeAsked = false;

  // Google's round trip leaves the tab and comes back to the page without its route.
  page.slot.addEventListener(
    'click',
    (e) => {
      if (!person && (e.target as Element | null)?.closest?.('.hw-signin-google')) keepLast(page.session(), page.shown());
    },
    true,
  );
  page.slot.addEventListener(
    'submit',
    (e) => {
      if ((e.target as Element | null)?.querySelector?.('input[type="email"]')) codeAsked = true;
    },
    true,
  );
  // The emailed link opened in this tab: the page goes while a code is waiting.
  window.addEventListener('pagehide', () => {
    if (codeAsked && !person) keepLast(page.session(), page.shown());
  });

  return {
    api: supabaseAccountApi(client),
    subscribe: (cb) =>
      onAuth((user) => {
        person = user ? { id: user.id, email: user.email ?? null } : null;
        if (person) codeAsked = false;
        cb(person);
      }, client),
    deleteAccount: (onDone) => deleteAccountControl({ client, onDone }),
  };
}

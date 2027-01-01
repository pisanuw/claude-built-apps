/**
 * Sign-in for a build with the Supabase values (AC-25), loaded by main.ts only then, so a build without them carries
 * no sign-in at all and the game never waits for it. It mounts the template's panel at the right of the top bar
 * ("Sign in with Google", "Email code", and signed in the person, "Sign out" and "Delete my account"), hands the
 * person and the Data API to the page, and keeps the run shown when a sign-in takes the tab away (AC-32, S2-3).
 * Each account request carries the token of the person it is for: the stored session's when it is that person's, else
 * the session the sign-in event about them carried (`sessionTokens`, RTR-1, D-81).
 */
import { deleteAccountControl } from './lib/account';
import { mountSignIn, onAuth } from './lib/auth';
import { keepLast, type LastRun } from './lib/last-run';
import { supabaseAccountApi } from './lib/patterns-api';
import { sessionTokens } from './lib/session-tokens';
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
  const tokens = sessionTokens(async () => (await client.auth.getSession()).data.session);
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
    api: supabaseAccountApi(client, tokens.tokenFor),
    subscribe: (cb) =>
      onAuth((user, session) => {
        // Kept before the page hears of the person, so every request it then makes for them has their token.
        tokens.carry(user ? session : null);
        person = user ? { id: user.id, email: user.email ?? null } : null;
        if (person) codeAsked = false;
        cb(person);
      }, client),
    deleteAccount: (onDone, personId) => deleteAccountControl({ client, expectedUserId: personId, onDone }),
  };
}


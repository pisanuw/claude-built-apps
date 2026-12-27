/**
 * Sign-in (AC-32), loaded by main.ts after the page is drawn, so the game never waits for the sign-in library. It
 * mounts the template's panel at the right of the top bar ("Sign in with Google" and "Email code"; signed in, the
 * person, with "Delete my account" in their panel, and "Sign out") and hands the page the person and the account's
 * data. A build without Supabase env draws the same buttons over a client that signs nobody in (src/lib/preview.ts).
 */
import { deleteAccountControl, SIGN_IN_AGAIN } from './lib/account';
import { supabaseAccountApi } from './lib/account-api';
import { mountSignIn, onAuth, type AuthClient } from './lib/auth';
import { previewAuthClient, previewSendLink } from './lib/preview';
import { getSupabase, hasSupabase } from './lib/supabase';
import type { AuthLink } from './ui/account';

export function startSignIn(slot: HTMLElement): AuthLink {
  if (!hasSupabase()) {
    const client: AuthClient = previewAuthClient();
    mountSignIn(slot, { client, sendLink: previewSendLink, profileClient: false, completeFromUrl: false });
    return {
      subscribe: (callback) => {
        callback(null);
        return () => undefined;
      },
      api: null,
      deleteControl: (onDeleted) => deleteControl(client, onDeleted),
    };
  }
  const client = getSupabase();
  mountSignIn(slot, { client });
  return {
    subscribe: (callback) => onAuth((user) => callback(user ? { id: user.id, email: user.email ?? null } : null), client),
    api: supabaseAccountApi(client),
    deleteControl: (onDeleted) => deleteControl(client, onDeleted),
  };
}

/** The template's control calls back for a deletion and for "Sign in again", which deletes nothing: only the first goes on. */
export const onlyDeletions = (onDeleted: (message: string) => void) => (message: string) => {
  if (message !== SIGN_IN_AGAIN) onDeleted(message);
};

export function deleteControl(client: AuthClient, onDeleted: (message: string) => void): HTMLElement {
  return deleteAccountControl({ client, onDone: onlyDeletions(onDeleted) });
}

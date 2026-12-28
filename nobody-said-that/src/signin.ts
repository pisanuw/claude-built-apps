/**
 * Sign-in (AC-32), loaded by main.ts after the page is drawn, so the game never waits for the sign-in library. It
 * mounts the template's panel at the right of the top bar ("Sign in with Google" and "Email code"; signed in, the
 * person, with "Delete my account" in their panel, and "Sign out") and hands the page the person and the account's
 * data. A build without Supabase env draws the same buttons over a client that signs nobody in (src/lib/preview.ts).
 */
import { DELETE_NOTICE } from './core/messages';
import { deleteAccountControl, SIGN_IN_AGAIN } from './lib/account';
import { supabaseAccountApi } from './lib/account-api';
import { mountSignIn, onAuth, type AuthClient } from './lib/auth';
import { previewAuthClient, previewSendLink } from './lib/preview';
import { getSupabase, hasSupabase } from './lib/supabase';
import type { AuthLink } from './ui/account';
import { el } from './ui/dom';

/**
 * Whether the platform's `delete-account` function has been deployed again since this app joined the platform's app
 * list (SPEC question 6; AC-55). Until it has, the live function refuses this app's origin, and the template's control
 * would tell the person to check their connection; so both "Delete my account" places show DELETE_NOTICE instead, and
 * no control that sends the request. The release that follows the redeploy sets this to true (D-78).
 */
export const DELETE_ACCOUNT_WORKS = false;

/** AC-55's notice, in place of the control: "Delete my account", and what to do meanwhile. Nothing in it sends a request. */
export function deleteNotice(doc: Document = document): HTMLElement {
  const [before, after] = DELETE_NOTICE.text.split(DELETE_NOTICE.email);
  const notice = el(
    'div',
    { class: 'delete-notice', 'data-testid': 'delete-notice' },
    el('p', { class: 'delete-notice-title' }, DELETE_NOTICE.title),
    el('p', {}, before, el('a', { href: `mailto:${DELETE_NOTICE.email}` }, DELETE_NOTICE.email), after),
  );
  return doc.adoptNode(notice);
}

/**
 * Keeps the panel's own "Delete my account" control out of the page while the function does not work for this app:
 * the template's panel draws it at every render, so each one is swapped for the notice as soon as it is added (a
 * mutation observer runs before the browser paints).
 */
export function replaceDeleteControls(slot: HTMLElement): () => void {
  const swap = () => {
    for (const control of slot.querySelectorAll('.hw-account-delete')) control.replaceWith(deleteNotice(slot.ownerDocument));
  };
  swap();
  const view = slot.ownerDocument.defaultView;
  if (!view) return () => undefined;
  const observer = new view.MutationObserver(swap);
  observer.observe(slot, { childList: true, subtree: true });
  return () => observer.disconnect();
}

export function startSignIn(slot: HTMLElement, deleteWorks: boolean = DELETE_ACCOUNT_WORKS): AuthLink {
  if (!deleteWorks) replaceDeleteControls(slot);
  const deleteControl = (client: AuthClient, onDeleted: (message: string) => void) => (deleteWorks ? deleteControlFor(client, onDeleted) : deleteNotice(slot.ownerDocument));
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

export function deleteControlFor(client: AuthClient, onDeleted: (message: string) => void): HTMLElement {
  return deleteAccountControl({ client, onDone: onlyDeletions(onDeleted) });
}

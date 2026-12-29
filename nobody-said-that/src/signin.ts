/**
 * Sign-in (AC-32), loaded by main.ts after the page is drawn, so the game never waits for the sign-in library. It
 * mounts the template's panel at the right of the top bar ("Sign in with Google" and "Email code"; signed in, the
 * person, with "Delete my account" in their panel, and "Sign out") and hands the page the person and the account's
 * data. A build without Supabase env draws the same buttons over a client that signs nobody in (src/lib/preview.ts).
 *
 * Each account request carries the token of the person it is for (R5.3-1, D-100): the session in storage when it is
 * that person's, else the session the sign-in event about them carried (`sessionTokens`).
 */
import { DELETE_NOTICE } from './core/messages';
import { deleteAccountControl, SIGN_IN_AGAIN } from './lib/account';
import { supabaseAccountApi, type TokenFor } from './lib/account-api';
import { mountSignIn, onAuth, type AuthClient } from './lib/auth';
import { previewAuthClient, previewSendLink } from './lib/preview';
import { getSupabase, hasSupabase } from './lib/supabase';
import { DELETE_ACCOUNT_WORKS } from './release';
import type { AuthLink } from './ui/account';
import { el } from './ui/dom';

/** The switch of D-77, in src/release.ts. */
export { DELETE_ACCOUNT_WORKS };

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
  const tokens = sessionTokens(async () => (await client.auth.getSession()).data.session);
  return {
    subscribe: (callback) =>
      onAuth((user, session) => {
        // Kept before the page hears of the person, so every request it then makes for them has their token.
        tokens.carry(user ? session : null);
        callback(user ? { id: user.id, email: user.email ?? null } : null);
      }, client),
    api: supabaseAccountApi(client, tokens.tokenFor),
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

/** What the token choice needs of a session. */
export interface TokenSession {
  access_token: string;
  user: { id: string };
}

/**
 * The token for each account request (R5.3-1, D-100). Another tab's sign-in reaches this tab as a change of the
 * stored session and as the sign-in library's broadcast, in either order, so the session in storage is not always
 * the person the page was last told about. For a request of `user`'s:
 * - the stored session, when it is `user`'s (the library may have refreshed it since the event);
 * - else the session the last sign-in event carried, when it is `user`'s (the broadcast came first, or another tab
 *   has already stored the next person while this page still works for this one);
 * - else none, and the request is not sent.
 */
export function sessionTokens(stored: () => Promise<TokenSession | null>): { carry(session: TokenSession | null): void; tokenFor: TokenFor } {
  let carried: TokenSession | null = null;
  return {
    carry(session) {
      carried = session;
    },
    async tokenFor(user) {
      // The event's session as it stood when the request was made, not when the storage answers.
      const told = carried;
      let now: TokenSession | null = null;
      try {
        now = await stored();
      } catch {
        /* a storage that cannot be read: the carried session decides */
      }
      if (now?.user.id === user) return now.access_token;
      return told?.user.id === user ? told.access_token : null;
    },
  };
}

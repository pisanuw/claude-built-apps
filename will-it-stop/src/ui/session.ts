/**
 * Who is playing (SPEC AC-39, AC-40, AC-43): the sign-in controls at the right of the top bar, and one page for the
 * person signed in, or for the guest. A change of person (another account id, or between an account and the guest; a
 * repeated notice for the same person is not one) ends the page that was showing (its locked side settled for its
 * owner as "Just run it") and starts a fresh one for the new person, so nothing of the one before stays on screen.
 * At a sign-in with guest results not yet asked about, it asks once whether to add them to the record. When "Delete
 * my account" answers that the account is gone, this browser drops that account's records before the sign-out.
 */
import { guestOfferWords, MSG } from '../core/messages';
import type { Cloud } from '../lib/cloud';
import type { KV } from '../lib/day-store';
import { markAsked, moveGuestToAccount, unaskedGuestRows } from '../lib/history';
import { mountApp, type App, type AppOptions, type Person } from './app';
import { el } from './dom';

/** Sign-in, attached once its code has loaded (main.ts loads it after the page is up). */
export interface SignIn {
  /** Calls back with the signed-in person (or null) now and on each change; returns the unsubscribe function. */
  onAuth: (cb: (person: Person | null) => void) => () => void;
  /** Mounts the template's sign-in controls in `host`, giving "Delete my account" the `fetch` to send through. */
  mountSignIn?: (host: HTMLElement, deleteFetch: typeof fetch) => () => void;
  /** The signed-in person's history in the database. */
  cloudFor?: (person: Person) => Cloud;
}

export interface SessionOptions {
  /** The page's root (`#app`, holding the header and `main`). */
  root: HTMLElement;
  store: KV;
  /** The rest of the page's options (crowd, clocks and the like). */
  app?: Omit<AppOptions, 'person' | 'cloud' | 'store'>;
  fetch?: typeof fetch;
}

export interface Session {
  /** Starts following sign-in: the controls in the bar, and the person signed in. */
  attach(signIn: SignIn): void;
  /** The page showing now (tests). */
  app(): App;
  stop(): void;
}

export function startSession(o: SessionOptions): Session {
  let person: Person | null = null;
  let app = mountApp(o.root, { ...o.app, store: o.store, person: null });
  let offer: HTMLElement | null = null;

  let signIn: SignIn | null = null;

  function remount(next: Person | null) {
    app.leave();
    app.stop();
    person = next;
    app = mountApp(o.root, { ...o.app, store: o.store, person, cloud: person && signIn?.cloudFor ? signIn.cloudFor(person) : null });
  }

  function closeOffer() {
    offer?.remove();
    offer = null;
  }

  /** "Add the N bets played in this browser before you signed in to your record?" (AC-40). */
  function askAboutGuest(account: Person) {
    const rows = unaskedGuestRows(o.store);
    if (rows.length === 0) return;
    const yes = () => {
      closeOffer();
      if (person?.id !== account.id) return;
      moveGuestToAccount(o.store, account.id);
      remount(account);
    };
    const no = () => {
      closeOffer();
      markAsked(o.store, rows);
    };
    offer = el(
      'section',
      { class: 'guest-offer', role: 'region', 'aria-labelledby': 'guest-offer-question' },
      el('p', { id: 'guest-offer-question' }, guestOfferWords(rows.length)),
      el('button', { type: 'button', class: 'guest-yes', onclick: yes }, MSG.yes),
      el('button', { type: 'button', class: 'guest-no', onclick: no }, MSG.no),
    );
    const main = o.root.querySelector('#main');
    if (main) main.before(offer);
    else o.root.prepend(offer);
  }

  const changed = (next: Person | null) => {
    if ((next?.id ?? null) === (person?.id ?? null)) return;
    closeOffer();
    remount(next);
    if (next) askAboutGuest(next);
  };
  let unsubscribe = () => undefined as void;

  /** "Delete my account" sends through this: an answer that the account is gone drops its records here first (AC-43). */
  const deleteFetch: typeof fetch = async (input, init) => {
    const res = await (o.fetch ?? fetch)(input, init);
    const data = (await res
      .clone()
      .json()
      .catch(() => null)) as { status?: unknown } | null;
    if (person && (data?.status === 'deleted' || data?.status === 'data-deleted')) app.forget();
    return res;
  };
  let unmountSignIn = () => undefined as void;

  return {
    attach(s) {
      if (signIn) return;
      signIn = s;
      const host = o.root.querySelector<HTMLElement>('#signin');
      if (host && s.mountSignIn) unmountSignIn = s.mountSignIn(host, deleteFetch);
      unsubscribe = s.onAuth(changed);
    },
    app: () => app,
    stop: () => {
      unsubscribe();
      unmountSignIn();
      closeOffer();
      app.stop();
    },
  };
}

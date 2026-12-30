/**
 * The page: the workshop's state (kept in this browser, AC-9) and the routes after `#` (SPEC section 4, "Screens"):
 * the workshop (`#/`), a link to an arrangement (`#/c/<numbers>`, AC-22), the adversary (`#/adversary`, AC-24 to
 * AC-27), the size page (`#/scale`, AC-28, AC-29) and About (`#/about`); any other address shows the workshop.
 *
 * The best belongs to the device, not the tab (R1.1-1): each change first takes a higher best another tab stored, and
 * a `storage` event for the best brings it into this tab's state and its "Your best" line at once.
 *
 * A link is a load that is not kept until the visitor changes the cards (AC-22): the cards on screen are the link's,
 * the stored cards and the best stay as they were, and Undo goes back to the stored cards. The first change (a swap,
 * a button or Undo) keeps the cards as usual and turns the address into `#/`.
 *
 * "Use these cards" on the adversary's page is a load that is kept (AC-27), as About's button is: the best stays,
 * Undo puts back what it replaced, and a line says whose cards they are until the first change.
 *
 * Milestone 5 (AC-10, AC-30 to AC-34): "Saved arrangements" in this browser for everyone; with the account hooks
 * (src/account-boot.ts, only in a build with the Supabase values) the sign-in controls in the top bar, the account's
 * list, the visit and the admin page (`#/admin`). The person comes from the hooks; each change of person is a new era,
 * and an answer for an earlier era is dropped. The cards, the best and Undo belong to the browser and stay (section
 * 5, "Sign-out").
 */
import { maxComparisons, organPipe, type Random } from '../core/arrangements';
import { cardsFromLink, LINK_PREFIX } from '../core/link';
import { change, type WorkshopState } from '../core/workshop';
import type { AccountData } from '../lib/account-data';
import { mountAbout } from './about-view';
import { mountAdmin, type AdminAccess, type AdminView } from './admin-view';
import { el } from './dom';
import { mountAdversary, type AdversaryView } from './adversary-view';
import { cryptoRandom } from './random';
import { mountScale } from './scale-view';
import { createSaved } from './saved-view';
import { SAVED_KEY } from './saved-store';
import { ADMIN, ADVERSARY, BAD_LINK, LOADED_SAVED, linkOpened } from './states';
import { browserStore, KEYS, loadWorkshop, saveWorkshop, withStoredBest, type Store } from './storage';
import { layoutColumns, mountWorkshop, type Clipboard, type WorkshopView } from './workshop-view';

export interface AppOptions {
  store?: Store | null;
  random?: Random;
  columns?: () => number;
  /** Where "Copy link" writes; the browser's clipboard by default (null: none, as when it is refused). */
  clipboard?: Clipboard | null;
  /** The account (milestone 5); src/account-boot.ts passes it through `connect` in a build with the Supabase values. */
  account?: AccountHooks | null;
  /**
   * An account is on its way: main.ts loads it after the first draw in a build with the Supabase values. Until it
   * connects (or fails to load), the admin page waits instead of saying "Not found" (R5.2-1).
   */
  accountPending?: boolean;
  /** Loads the page again ("Try again" when the account's module could not be loaded); `location.reload` by default. */
  reload?: () => void;
  /** Counts an event with no property (AC-40); `window.hintwise.track`, which the deploy's analytics script adds. */
  track?: (name: TrackEvent) => void;
  /** The top bar's controls, where the sign-in and the admin link go; `.top-actions` by default. */
  header?: HTMLElement | null;
  now?: () => Date;
  confirm?: (message: string) => boolean;
  download?: (name: string, text: string) => void;
}

/** The signed-in person, as the page needs them. */
export interface Person {
  id: string;
  email: string;
}

/** What the page needs from the account (src/account-boot.ts gives the real ones; tests give fakes). */
export interface AccountHooks {
  /** Calls back with the person now, and again on every change (a repeated SIGNED_IN of the same person included). */
  onPerson(callback: (person: Person | null) => void): void;
  /** The person's data, through their own token. */
  dataFor(personId: string): AccountData;
  /** Draws the template's sign-in controls (AC-10). */
  mountSignIn(el: HTMLElement): void;
}

/** Par, the adversary's count at 20 cards, and the most possible (SPEC section 4; AC-19, AC-40). */
const PAR = 118;
const MAX_20 = maxComparisons(20);

export type Route = 'workshop' | 'link' | 'about' | 'adversary' | 'scale' | 'admin';

/** AC-40's events, each sent with no property. */
export type TrackEvent = 'par_reached' | 'max_reached' | 'adversary_watched' | 'link_copied' | 'spoiler_opened';

/** `window.hintwise.track` when the deploy's analytics script has defined it; nothing otherwise, and never an error. */
export function siteTrack(name: TrackEvent): void {
  try {
    (window as unknown as { hintwise?: { track?: (n: string) => void } }).hintwise?.track?.(name);
  } catch {
    /* analytics never breaks the page */
  }
}

export function routeOf(hash: string): Route {
  if (hash === '#/about') return 'about';
  if (hash === '#/adversary') return 'adversary';
  if (hash === '#/scale') return 'scale';
  if (hash === '#/admin') return 'admin';
  if (hash.startsWith(LINK_PREFIX)) return 'link';
  return 'workshop';
}

export interface App {
  state(): WorkshopState;
  route(): Route;
  /** Draws the route of the address now; the page calls it on every `hashchange`. */
  draw(): void;
  /** Connects the account (once): the sign-in controls, the person, their list, the visit and the admin page. */
  connect(account: AccountHooks): void;
  /** The account's module could not be loaded: the admin page says it could not load the list (AC-35). */
  accountFailed(): void;
  destroy(): void;
}

/** Hands the visitor a file, as a download from the page itself (no request leaves it). */
function browserDownload(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function browserClipboard(): Clipboard | null {
  return typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
}

export function mountApp(main: HTMLElement, options: AppOptions = {}): App {
  const store = options.store === undefined ? browserStore() : options.store;
  const random = options.random ?? cryptoRandom;
  const columns = options.columns ?? layoutColumns;
  const clipboard = options.clipboard === undefined ? browserClipboard() : options.clipboard;
  const track = options.track ?? siteTrack;
  /** The spoiler is counted the first time it is opened in a page load (AC-40). */
  let spoilerCounted = false;
  let state = loadWorkshop(store);
  let current: Route | null = null;
  let view: WorkshopView | null = null;
  let adversary: AdversaryView | null = null;
  let admin: AdminView | null = null;
  let account: AccountHooks | null = null;
  let accountPending = options.accountPending ?? false;
  /** The person, once the account has said who it is (until then the admin page waits). */
  let person: Person | null = null;
  let personKnown = false;
  let era = 0;
  let data: AccountData | null = null;
  let adminAccess: AdminAccess = { kind: 'no' };
  const header = options.header === undefined ? document.querySelector<HTMLElement>('.top-actions') : options.header;
  const adminLink = el('a', { href: '#/admin', id: 'admin-link', class: 'admin-link', hidden: true }, ADMIN.link);
  header?.prepend(adminLink);
  const saved = createSaved({
    store,
    now: options.now ?? (() => new Date()),
    confirm: options.confirm ?? ((m) => window.confirm(m)),
    download: options.download ?? browserDownload,
    load: (cards) => view?.load(cards, LOADED_SAVED),
  });
  /** While a link's cards are on screen and unchanged: the state that is stored, which Undo goes back to. */
  let linkBase: WorkshopState | null = null;
  /** The line a link or the adversary's cards leave under the count until the first change. */
  let note = '';
  /** The address is a link (good or bad), to be turned into `#/` at the first change. */
  let linkInAddress = false;

  const host = {
    get: () => state,
    set: (next: WorkshopState) => {
      // The best this device had before the change (another tab's included), so a first par or 127 is counted once.
      const was = withStoredBest(store, state).best.count;
      state = withStoredBest(store, next);
      if (was < PAR && state.best.count >= PAR) track('par_reached');
      if (was < MAX_20 && state.best.count >= MAX_20) track('max_reached');
      saveWorkshop(store, state);
      linkBase = null;
      note = '';
      if (linkInAddress) {
        linkInAddress = false;
        history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
      }
    },
    /** The state with any higher best another tab stored, for an action that reads the best ("Show it"). */
    refresh: () => (state = withStoredBest(store, state)),
    note: () => note,
    random,
    columns,
    clipboard,
    linkCopied: () => track('link_copied'),
    save: (cards: number[]) => void saved.save(cards),
    mountSaved: (slot: HTMLElement) => saved.mount(slot),
    unmountSaved: () => saved.unmount(),
  };

  /**
   * The state a link is opened over: the stored state (`linkBase` while a link is on screen), with the highest best
   * this tab has seen since or the store holds now, so a second link or a bad one never shows an older best (R2.1-1).
   */
  const raised = (base: WorkshopState): WorkshopState =>
    withStoredBest(store, state.best.count > base.best.count ? { ...base, best: state.best } : base);

  function openLink(text: string): void {
    const cards = cardsFromLink(text);
    linkInAddress = true;
    if (!cards) {
      // The cards as they were stored: a link opened before this one is dropped.
      state = raised(linkBase ?? state);
      linkBase = null;
      note = BAD_LINK;
      return;
    }
    const base = raised(linkBase ?? state);
    linkBase = base;
    state = change(base, cards, 'load');
    note = linkOpened(state.count);
  }

  /** About's "Show an arrangement that does it": a load, kept, then the workshop. */
  function showMax(): void {
    host.set(change(state, organPipe(20), 'load'));
    location.hash = '#/';
  }

  /** The adversary's "Use these cards": a load, kept, with its line, then the workshop (AC-27). */
  function useAdversary(cards: number[]): void {
    host.set(change(state, cards, 'load'));
    note = ADVERSARY.note;
    location.hash = '#/';
  }

  function draw(): void {
    const route = routeOf(location.hash);
    // A redraw of the same screen (the admin page's answers) must not drop the focus to the top of the page.
    const hadFocus = current === route && main.contains(document.activeElement) && document.activeElement !== main;
    view?.destroy();
    view = null;
    adversary?.destroy();
    adversary = null;
    admin?.destroy();
    admin = null;
    // Only an address that is a link now is turned into `#/` at the first change; a link left for another screen is not.
    if (route === 'link') openLink(location.hash.slice(LINK_PREFIX.length));
    else linkInAddress = false;
    if (route === 'about')
      mountAbout(main, {
        showMax,
        spoilerOpened: () => {
          if (spoilerCounted) return;
          spoilerCounted = true;
          track('spoiler_opened');
        },
      });
    else if (route === 'adversary') adversary = mountAdversary(main, { use: useAdversary, watched: () => track('adversary_watched') });
    else if (route === 'scale') mountScale(main);
    else if (route === 'admin') admin = mountAdmin(main, personKnown || !(account || accountPending) ? adminAccess : { kind: 'checking' });
    else view = mountWorkshop(main, host);
    // A move between screens starts at the top of the new one; the first draw leaves the focus where it is.
    if (current !== null && current !== route) {
      window.scrollTo?.(0, 0);
      main.focus({ preventScroll: true });
    } else if (hadFocus && !main.contains(document.activeElement)) (main.querySelector<HTMLElement>('h2[tabindex]') ?? main).focus({ preventScroll: true });
    current = route;
  }

  /**
   * A change of person (AC-31): sign-in, sign-out or another person. The account's list leaves the page at once; the
   * visit is touched once for each new person, never for a repeated SIGNED_IN of the same one, never signed out, and
   * a failure is silent; the "Admin" link shows only when `is_admin()` says yes for this person.
   */
  function setPerson(next: Person | null): void {
    const same = personKnown && (person?.id ?? null) === (next?.id ?? null);
    personKnown = true;
    if (same) return;
    person = next;
    era += 1;
    const mine = era;
    data = next && account ? account.dataFor(next.id) : null;
    saved.setPerson(next && data ? { id: next.id, data } : null);
    adminLink.hidden = true;
    adminAccess = data ? { kind: 'checking' } : { kind: 'no' };
    if (data) {
      const d = data;
      d.touchVisit().catch(() => undefined);
      const ask = (): void => {
        d.isAdmin().then(
          (yes) => {
            if (mine !== era) return;
            adminAccess = yes ? { kind: 'yes', data: d } : { kind: 'no' };
            adminLink.hidden = !yes;
            if (current === 'admin') draw();
          },
          () => {
            if (mine !== era) return;
            // Not known, so neither the list nor "Not found": the admin page's error, with "Try again" (AC-35).
            adminAccess = { kind: 'error', retry: again };
            if (current === 'admin') draw();
          },
        );
      };
      const again = (): void => {
        if (mine !== era) return;
        adminAccess = { kind: 'checking' };
        if (current === 'admin') draw();
        ask();
      };
      ask();
    }
    if (current === 'admin') draw();
  }

  function connect(hooks: AccountHooks): void {
    if (account) return;
    account = hooks;
    accountPending = false;
    if (header) {
      const signin = el('div', { id: 'signin', class: 'signin' });
      header.append(signin);
      hooks.mountSignIn(signin);
    }
    hooks.onPerson((p) => setPerson(p));
  }

  const onHash = () => draw();
  // Another tab wrote the best: take it when it counts more. A cleared store (key null) lowers nothing.
  const onStorage = (e: StorageEvent) => {
    // Another tab saved or deleted in this browser's list.
    if (e.key === SAVED_KEY || e.key === null) saved.redraw();
    if (e.key !== KEYS.best) return;
    const next = withStoredBest(store, state);
    if (next === state) return;
    state = next;
    view?.redraw();
  };
  window.addEventListener('hashchange', onHash);
  window.addEventListener('storage', onStorage);
  draw();
  if (options.account) connect(options.account);

  return {
    state: () => state,
    route: () => current ?? 'workshop',
    draw,
    connect,
    accountFailed: () => {
      if (account) return;
      accountPending = false;
      adminAccess = { kind: 'error', retry: options.reload ?? (() => location.reload()) };
      if (current === 'admin') draw();
    },
    destroy: () => {
      era += 1;
      adminLink.remove();
      admin?.destroy();
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('storage', onStorage);
      view?.destroy();
      adversary?.destroy();
    },
  };
}

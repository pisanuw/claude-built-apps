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
 */
import { organPipe, type Random } from '../core/arrangements';
import { cardsFromLink, LINK_PREFIX } from '../core/link';
import { change, type WorkshopState } from '../core/workshop';
import { mountAbout } from './about-view';
import { mountAdversary, type AdversaryView } from './adversary-view';
import { cryptoRandom } from './random';
import { mountScale } from './scale-view';
import { ADVERSARY, BAD_LINK, linkOpened } from './states';
import { browserStore, KEYS, loadWorkshop, saveWorkshop, withStoredBest, type Store } from './storage';
import { layoutColumns, mountWorkshop, type Clipboard, type WorkshopView } from './workshop-view';

export interface AppOptions {
  store?: Store | null;
  random?: Random;
  columns?: () => number;
  /** Where "Copy link" writes; the browser's clipboard by default (null: none, as when it is refused). */
  clipboard?: Clipboard | null;
}

export type Route = 'workshop' | 'link' | 'about' | 'adversary' | 'scale';

export function routeOf(hash: string): Route {
  if (hash === '#/about') return 'about';
  if (hash === '#/adversary') return 'adversary';
  if (hash === '#/scale') return 'scale';
  if (hash.startsWith(LINK_PREFIX)) return 'link';
  return 'workshop';
}

export interface App {
  state(): WorkshopState;
  route(): Route;
  /** Draws the route of the address now; the page calls it on every `hashchange`. */
  draw(): void;
  destroy(): void;
}

function browserClipboard(): Clipboard | null {
  return typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
}

export function mountApp(main: HTMLElement, options: AppOptions = {}): App {
  const store = options.store === undefined ? browserStore() : options.store;
  const random = options.random ?? cryptoRandom;
  const columns = options.columns ?? layoutColumns;
  const clipboard = options.clipboard === undefined ? browserClipboard() : options.clipboard;
  let state = loadWorkshop(store);
  let current: Route | null = null;
  let view: WorkshopView | null = null;
  let adversary: AdversaryView | null = null;
  /** While a link's cards are on screen and unchanged: the state that is stored, which Undo goes back to. */
  let linkBase: WorkshopState | null = null;
  /** The line a link or the adversary's cards leave under the count until the first change. */
  let note = '';
  /** The address is a link (good or bad), to be turned into `#/` at the first change. */
  let linkInAddress = false;

  const host = {
    get: () => state,
    set: (next: WorkshopState) => {
      state = withStoredBest(store, next);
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
    view?.destroy();
    view = null;
    adversary?.destroy();
    adversary = null;
    // Only an address that is a link now is turned into `#/` at the first change; a link left for another screen is not.
    if (route === 'link') openLink(location.hash.slice(LINK_PREFIX.length));
    else linkInAddress = false;
    if (route === 'about') mountAbout(main, { showMax });
    else if (route === 'adversary') adversary = mountAdversary(main, { use: useAdversary });
    else if (route === 'scale') mountScale(main);
    else view = mountWorkshop(main, host);
    // A move between screens starts at the top of the new one; the first draw leaves the focus where it is.
    if (current !== null && current !== route) {
      window.scrollTo?.(0, 0);
      main.focus({ preventScroll: true });
    }
    current = route;
  }

  const onHash = () => draw();
  // Another tab wrote the best: take it when it counts more. A cleared store (key null) lowers nothing.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEYS.best) return;
    const next = withStoredBest(store, state);
    if (next === state) return;
    state = next;
    view?.redraw();
  };
  window.addEventListener('hashchange', onHash);
  window.addEventListener('storage', onStorage);
  draw();

  return {
    state: () => state,
    route: () => current ?? 'workshop',
    draw,
    destroy: () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('storage', onStorage);
      view?.destroy();
      adversary?.destroy();
    },
  };
}

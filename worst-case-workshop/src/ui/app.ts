/**
 * The page: the workshop's state (kept in this browser, AC-9) and the routes after `#` (SPEC section 4, "Screens").
 * Milestone 1 has the workshop (`#/`) and About (`#/about`); any other address shows the workshop.
 *
 * The best belongs to the device, not the tab (R1.1-1): each change first takes a higher best another tab stored, and
 * a `storage` event for the best brings it into this tab's state and its "Your best" line at once.
 */
import type { Random } from '../core/arrangements';
import type { WorkshopState } from '../core/workshop';
import { mountAbout } from './about-view';
import { cryptoRandom } from './random';
import { browserStore, KEYS, loadWorkshop, saveWorkshop, withStoredBest, type Store } from './storage';
import { layoutColumns, mountWorkshop, type WorkshopView } from './workshop-view';

export interface AppOptions {
  store?: Store | null;
  random?: Random;
  columns?: () => number;
}

export type Route = 'workshop' | 'about';

export const routeOf = (hash: string): Route => (hash === '#/about' ? 'about' : 'workshop');

export interface App {
  state(): WorkshopState;
  route(): Route;
  /** Draws the route of the address now; the page calls it on every `hashchange`. */
  draw(): void;
  destroy(): void;
}

export function mountApp(main: HTMLElement, options: AppOptions = {}): App {
  const store = options.store === undefined ? browserStore() : options.store;
  const random = options.random ?? cryptoRandom;
  const columns = options.columns ?? layoutColumns;
  let state = loadWorkshop(store);
  let current: Route | null = null;
  let view: WorkshopView | null = null;

  const host = {
    get: () => state,
    set: (next: WorkshopState) => {
      state = withStoredBest(store, next);
      saveWorkshop(store, state);
    },
    random,
    columns,
  };

  function draw(): void {
    const route = routeOf(location.hash);
    view?.destroy();
    view = null;
    if (route === 'about') mountAbout(main);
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
    },
  };
}

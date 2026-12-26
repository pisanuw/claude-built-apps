/**
 * The page: hash routes (SPEC section 4), drawn into `<main id="app">`. The top bar is static in index.html, so it
 * is on every route from the first paint. Milestone 1 has the home page, a case and the not-found page.
 */
import { CASES, caseById } from '../core/cases';
import { NOT_FOUND } from '../core/messages';
import { renderCase } from './case-view';
import { el } from './dom';

export type Route = { name: 'home' } | { name: 'case'; id: string } | { name: 'not-found' };

/** Reads a location hash. A case id must be two digits and a case that exists. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '' || path === '/') return { name: 'home' };
  const m = /^\/case\/(\d{2})$/.exec(path);
  if (m && caseById(m[1])) return { name: 'case', id: m[1] };
  return { name: 'not-found' };
}

function renderNotFound(main: HTMLElement): HTMLElement {
  const heading = el('h1', { tabindex: '-1' }, NOT_FOUND.heading);
  main.replaceChildren(heading, el('p', {}, el('a', { class: 'button-link', href: `#/case/${CASES[0].id}` }, NOT_FOUND.playCaseOne)));
  return heading;
}

/** Draws the route in `main` and returns its heading. */
export function draw(main: HTMLElement, route: Route): HTMLElement {
  switch (route.name) {
    case 'home':
      // Milestone 3 opens the first unsolved case; until progress is kept, that is case 01.
      return renderCase(main, CASES[0]).heading;
    case 'case':
      return renderCase(main, caseById(route.id) as (typeof CASES)[number]).heading;
    default:
      return renderNotFound(main);
  }
}

/**
 * Draws the current route, and each new one. A route opened after the first opens at the top of the page, with the
 * top bar and the "Case N" label in view, and takes the focus to its heading (D-13; AC-47).
 */
export function startApp(main: HTMLElement, win: Window = window): () => void {
  // Back and Forward would otherwise put back the old scroll position after the route is drawn (R2.1-1).
  win.history.scrollRestoration = 'manual';
  draw(main, parseRoute(win.location.hash));
  const onHash = () => {
    const heading = draw(main, parseRoute(win.location.hash));
    win.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  };
  win.addEventListener('hashchange', onHash);
  return () => win.removeEventListener('hashchange', onHash);
}

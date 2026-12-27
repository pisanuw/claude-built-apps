/**
 * The page: hash routes (SPEC section 4), drawn into `<main id="app">`. The top bar is static in index.html, so it
 * is on every route from the first paint. Milestone 3 has the home page (the first unsolved case), a case, the case
 * list, the page for a case number that does not exist and the not-found page.
 */
import { CASES, caseById, type Case } from '../core/cases';
import { decodeNotebook } from '../core/link';
import { allSolved, FRIEND_TEXT, MAKE_TEXT, NO_CASE, NOT_FOUND } from '../core/messages';
import { firstUnsolved } from '../core/progress';
import { renderCaseList } from './case-list';
import { renderCase } from './case-view';
import { el } from './dom';
import { renderMake } from './make-view';
import { browserStore, type ProgressStore } from './progress-store';

export type Route =
  | { name: 'home' }
  | { name: 'case'; id: string }
  | { name: 'cases' }
  | { name: 'no-case' }
  | { name: 'make' }
  | { name: 'friend'; code: string }
  | { name: 'not-found' };

/** Reads a location hash. A case id must be two digits and a case that exists; any other `#/case/...` has no case. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '' || path === '/') return { name: 'home' };
  if (path === '/cases') return { name: 'cases' };
  if (path === '/make') return { name: 'make' };
  // A friend's link: everything after #/p/ is the code, read only by decodeNotebook (AC-29).
  if (path.startsWith('/p/')) return { name: 'friend', code: path.slice(3) };
  const m = /^\/case\/([^/]*)$/.exec(path);
  if (m) return /^\d{2}$/.test(m[1]) && caseById(m[1]) ? { name: 'case', id: m[1] } : { name: 'no-case' };
  return { name: 'not-found' };
}

function renderNotFound(main: HTMLElement): HTMLElement {
  const heading = el('h1', { tabindex: '-1' }, NOT_FOUND.heading);
  main.replaceChildren(heading, el('p', {}, el('a', { class: 'button-link', href: `#/case/${CASES[0].id}` }, NOT_FOUND.playCaseOne)));
  return heading;
}

/** AC-21: "There is no case with that number." with a link to the list. */
function renderNoCase(main: HTMLElement): HTMLElement {
  const heading = el('h1', { tabindex: '-1' }, NO_CASE.heading);
  main.replaceChildren(heading, el('p', {}, el('a', { class: 'button-link', href: '#/cases' }, NO_CASE.toList)));
  return heading;
}

/** AC-29: "This link is broken. Ask for a new one." with "Play case 1" and "Make your own". */
function renderBroken(main: HTMLElement): HTMLElement {
  const heading = el('h1', { tabindex: '-1' }, FRIEND_TEXT.broken);
  main.replaceChildren(
    heading,
    el(
      'p',
      { class: 'result-actions' },
      el('a', { class: 'button-link', href: `#/case/${CASES[0].id}` }, NOT_FOUND.playCaseOne),
      el('a', { class: 'button-link secondary-link', href: '#/make' }, MAKE_TEXT.heading),
    ),
  );
  return heading;
}

export interface Drawn {
  heading: HTMLElement;
  /** Stops what the route listens to (the case list listens to other tabs). */
  stop: () => void;
}

const nothing = () => {};

/** Draws the route in `main` and returns its heading. */
export function draw(main: HTMLElement, route: Route, store: ProgressStore = browserStore(window)): Drawn {
  const play = (c: Case, note?: string): Drawn => ({
    heading: renderCase(main, c, { note, onSolved: (solve) => store.record(c.id, solve) }).heading,
    stop: nothing,
  });
  switch (route.name) {
    case 'home': {
      // AC-22: the first unsolved case; case 01 again, with "You have solved all 24.", when none is left.
      const open = firstUnsolved(CASES, store.read());
      return open ? play(open) : play(CASES[0], allSolved(CASES.length));
    }
    case 'case':
      return play(caseById(route.id) as Case);
    case 'cases':
      return renderCaseList(main, store);
    case 'no-case':
      return { heading: renderNoCase(main), stop: nothing };
    case 'make':
      return { heading: renderMake(main).heading, stop: nothing };
    case 'friend': {
      // A friend's notebook plays like a case; nothing of it is kept (section 5).
      const made = decodeNotebook(route.code);
      return { heading: made ? renderCase(main, made).heading : renderBroken(main), stop: nothing };
    }
    default:
      return { heading: renderNotFound(main), stop: nothing };
  }
}

/** Marks the top bar's link to the route on screen as the current page. */
function markCurrent(doc: Document, route: Route): void {
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('header.top-bar .top-links a')) {
    if (a.getAttribute('href') === `#/${route.name}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

/**
 * Draws the current route, and each new one. A route opened after the first opens at the top of the page, with the
 * top bar and the "Case N" label in view, and takes the focus to its heading (D-13; AC-47).
 */
export function startApp(main: HTMLElement, win: Window = window, store: ProgressStore = browserStore(win)): () => void {
  // Back and Forward would otherwise put back the old scroll position after the route is drawn (R2.1-1).
  win.history.scrollRestoration = 'manual';
  const show = () => {
    const route = parseRoute(win.location.hash);
    current.stop();
    current = draw(main, route, store);
    markCurrent(main.ownerDocument, route);
    return current.heading;
  };
  let current: Drawn = { heading: main, stop: nothing };
  show();
  const onHash = () => {
    const heading = show();
    win.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
  };
  win.addEventListener('hashchange', onHash);
  return () => {
    win.removeEventListener('hashchange', onHash);
    current.stop();
  };
}

/**
 * The page: hash routes (SPEC section 4), drawn into `<main id="app">`. The top bar is static in index.html, so it
 * is on every route from the first paint; the sign-in panel is mounted at its right once its module has loaded
 * (src/signin.ts). Milestone 5 adds `#/data` and `#/admin`, the account's progress for a signed-in person, and the
 * question before guest records join an account.
 */
import { CASES, caseById, type Case } from '../core/cases';
import { decodeNotebook } from '../core/link';
import { ACCOUNT_TEXT, allSolved, FRIEND_TEXT, MAKE_TEXT, NO_CASE, NOT_FOUND, UNSAVED_TEXT } from '../core/messages';
import { firstUnsolved } from '../core/progress';
import { Account } from './account';
import { renderAdmin } from './admin-view';
import { loadFailedText, renderCaseList } from './case-list';
import { renderCase } from './case-view';
import { renderData } from './data-view';
import { el } from './dom';
import { renderHow } from './how-view';
import { renderMake } from './make-view';
import { localKey } from './progress-store';

export type Route =
  | { name: 'home' }
  | { name: 'case'; id: string }
  | { name: 'cases' }
  | { name: 'no-case' }
  | { name: 'make' }
  | { name: 'friend'; code: string }
  | { name: 'data' }
  | { name: 'admin' }
  | { name: 'how' }
  | { name: 'not-found' };

/** Reads a location hash. A case id must be two digits and a case that exists; any other `#/case/...` has no case. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  if (path === '' || path === '/') return { name: 'home' };
  if (path === '/cases') return { name: 'cases' };
  if (path === '/make') return { name: 'make' };
  if (path === '/data') return { name: 'data' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/how') return { name: 'how' };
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
  /** Stops what the route listens to (the case list listens to other tabs and to the account). */
  stop: () => void;
  /**
   * Another person signed in or out. True when the route dealt with it in place; otherwise it is drawn again, so
   * nothing of the last person stays on the page (AC-34). `first`: the library's first answer on a page that did not
   * know the person yet, so nothing of anyone was on it.
   */
  onPerson?: (draftCleared: boolean, first: boolean) => boolean;
}

/** A case drawn by the app: its first answer is always dealt with in place, and the home page may take its note away. */
type Played = Drawn & { onPerson: NonNullable<Drawn['onPerson']>; clearNote: () => void; solved: () => boolean };

const nothing = () => {};
const kept = () => true;

/**
 * The home page (AC-22, AC-33): the first unsolved case. While the account's records load, "Loading your cases..." in
 * the case's reserved height; when they fail, case 01 with "Could not load your progress." and "Try again".
 */
function home(main: HTMLElement, account: Account, play: (c: Case, note?: string, action?: { label: string; run: () => void }) => Played): Drawn {
  let shown: Played | null = null;
  /** True while `shown` is case 01 under "Could not load your progress.". */
  let failed = false;
  let off: () => void = nothing;
  /** Set while a "Try again" on the error state's solved case waits for the account's read (R6.2-1). */
  let reading: (() => void) | null = null;
  const stopReading = () => {
    reading?.();
    reading = null;
  };
  const placeholder = el('p', { class: 'account-state', tabindex: '-1', 'data-testid': 'account-state' }, ACCOUNT_TEXT.loading);
  // One box for the whole wait: the account may say "still loading" several times, and the page must not move.
  const loading = el('div', { class: 'case-loading' }, placeholder);
  const holder: Drawn = {
    heading: placeholder,
    stop: () => (off(), stopReading(), shown?.stop()),
    onPerson: (draftCleared, first) => {
      if (!first) return false;
      // The library's first answer while the box is up: the box stays, and `render` draws what follows (R5.1-9).
      if (loading.parentNode === main) return true;
      // On the error state's case 01, only a solve brings the module (its save loads it again): the case keeps its
      // result and its waiting save, as on the case's own route, and the error line goes (R5.2-2).
      if (!failed || !shown) return false;
      shown.clearNote();
      failed = false;
      return shown.onPerson(draftCleared, first);
    },
  };
  const render = () => {
    const state = account.state();
    if (state === 'loading') {
      if (loading.parentNode !== main) main.replaceChildren(loading);
      return;
    }
    off();
    const hadFocus = main.contains(main.ownerDocument.activeElement);
    failed = state === 'error';
    if (state === 'error') {
      shown = play(CASES[0], loadFailedText(account), {
        label: ACCOUNT_TEXT.tryAgain,
        run: () => {
          // A case played on the error state keeps its result and its waiting save: the module is loaded again, and its
          // first answer reaches the case as `holder.onPerson` says (R5.2-2, reopened in m5 r3).
          if (shown?.solved()) {
            // With the person known, it was the read that failed: no change of person follows, so the line goes when
            // the read works, and stays, its button working, when it fails again (R6.2-1).
            if (account.signedIn() === true && !reading) {
              const view = shown;
              reading = account.subscribe(() => {
                const now = account.state();
                if (now === 'loading') return;
                stopReading();
                if (now === 'ready' && failed && shown === view) {
                  failed = false;
                  view.clearNote();
                }
              });
            }
            return account.retry();
          }
          account.retry();
          off = account.subscribe(render);
          render();
          placeholder.focus({ preventScroll: true });
        },
      });
    } else {
      // AC-22: the first unsolved case; case 01 again, with "You have solved all 24.", when none is left.
      const open = firstUnsolved(CASES, account.read());
      shown = open ? play(open) : play(CASES[0], allSolved(CASES.length));
    }
    holder.heading = shown.heading;
    if (hadFocus) shown.heading.focus({ preventScroll: true });
  };
  if (account.state() === 'loading') off = account.subscribe(render);
  render();
  return holder;
}

/** Draws the route in `main` and returns its heading. */
export function draw(main: HTMLElement, route: Route, account: Account = new Account(window, localKey(window))): Drawn {
  const play = (c: Case, note?: string, noteAction?: { label: string; run: () => void }): Played => {
    const view = renderCase(main, c, {
      note,
      noteAction,
      onSolved: (solve) => account.record(c.id, solve),
      notSavedHint: () => (account.reloadAdvised() ? ACCOUNT_TEXT.reload : null),
    });
    return {
      heading: view.heading,
      stop: nothing,
      clearNote: () => view.clearNote(),
      solved: () => view.solved(),
      // The library's first answer is not a change of person: a solve that waited for it is saved for whoever it
      // names, and its failure is still said (R5.1-7).
      onPerson: (_draftCleared, first) => {
        if (!first) view.personChanged();
        return true;
      },
    };
  };
  switch (route.name) {
    case 'home':
      return home(main, account, play);
    case 'case':
      return play(caseById(route.id) as Case);
    case 'cases':
      return renderCaseList(main, account);
    case 'no-case':
      return { heading: renderNoCase(main), stop: nothing, onPerson: kept };
    case 'make':
      // The notebook stays on screen unless the change of person cleared it (AC-34).
      return { heading: renderMake(main).heading, stop: nothing, onPerson: (draftCleared) => !draftCleared };
    case 'friend': {
      // A friend's notebook plays like a case; nothing of it is kept (section 5).
      const made = decodeNotebook(route.code);
      return { heading: made ? renderCase(main, made, { fromLink: true }).heading : renderBroken(main), stop: nothing, onPerson: kept };
    }
    case 'data':
      return renderData(main, account);
    case 'admin':
      return renderAdmin(main, account);
    case 'how':
      return { heading: renderHow(main).heading, stop: nothing, onPerson: kept };
    default:
      return { heading: renderNotFound(main), stop: nothing, onPerson: kept };
  }
}

/**
 * S3-2's question, in the region between the top bar and the page: "Add the N cases solved in this browser before you
 * signed in to your account?" with "Yes" and "No". The region is on the page from the start and polite, so the
 * question is read when it appears.
 */
export function mountQuestion(slot: HTMLElement, account: Account): () => void {
  // AC-57's message: its elements live as long as the region, so a redraw (a send starts or ends) keeps the focus on
  // "Try again", which is marked unavailable with `aria-disabled` while it sends, never `disabled` (CR-12).
  const unsavedText = el('span', {});
  const retry = el('button', { type: 'button', class: 'secondary small', 'data-testid': 'unsaved-retry' }, ACCOUNT_TEXT.tryAgain);
  retry.addEventListener('click', () => {
    if (retry.getAttribute('aria-disabled') !== 'true') account.resend();
  });
  const unsaved = el(
    'div',
    { class: 'question unsaved', 'data-testid': 'unsaved' },
    el('p', {}, unsavedText, ' ', UNSAVED_TEXT.warning),
    el('p', { class: 'result-actions' }, retry),
  );
  /** The question on screen, kept while it asks the same person about the same count (R6.1-2 b). */
  let asked: { user: string; count: number; box: HTMLElement; yes: HTMLElement } | null = null;
  /**
   * Where the focus went when the region emptied under it, for that person: "Yes" empties the region while the first
   * send runs (D-81), and if the message then comes, the focus follows it to "Try again" as long as it is still there.
   */
  let parked: { at: HTMLElement; gen: number } | null = null;
  const show = () => {
    const q = account.pendingQuestion();
    const n = account.unsavedCount();
    const doc = slot.ownerDocument;
    const hadFocus = slot.contains(doc.activeElement);
    const wasParked = parked !== null && parked.gen === account.generation() && doc.activeElement === parked.at;
    if (q || n > 0) parked = null;
    if (!q && n > 0) {
      asked = null;
      unsavedText.textContent = UNSAVED_TEXT.count(n);
      if (account.resending()) retry.setAttribute('aria-disabled', 'true');
      else retry.removeAttribute('aria-disabled');
      if (unsaved.parentNode !== slot) {
        slot.replaceChildren(unsaved);
        // The message takes the question's place: a focus that was on "Yes" goes to "Try again" (R6.1-2 b), also when
        // the region was empty for the send in between and the focus has not moved since (observation 1, m6).
        if (hadFocus || wasParked) retry.focus({ preventScroll: true });
      }
      return;
    }
    if (!q) {
      asked = null;
      slot.replaceChildren();
      const heading = hadFocus ? doc.getElementById('app')?.querySelector<HTMLElement>('h1, [tabindex="-1"]') : null;
      if (heading) {
        heading.focus({ preventScroll: true });
        parked = { at: heading, gen: account.generation() };
      }
      return;
    }
    if (!asked || asked.user !== q.user || asked.count !== q.count || asked.box.parentNode !== slot) {
      const yes = el('button', { type: 'button', class: 'primary small' }, ACCOUNT_TEXT.yes);
      const no = el('button', { type: 'button', class: 'secondary small' }, ACCOUNT_TEXT.no);
      // While "Delete my progress" runs, `answer` refuses a "Yes" (R6.1-3 a).
      yes.addEventListener('click', () => account.answer(true));
      no.addEventListener('click', () => account.answer(false));
      const box = el('div', { class: 'question', 'data-testid': 'merge-question' }, el('p', {}, ACCOUNT_TEXT.ask(q.count)), el('p', { class: 'result-actions' }, yes, no));
      asked = { user: q.user, count: q.count, box, yes };
      slot.replaceChildren(box);
      if (hadFocus) yes.focus({ preventScroll: true });
    }
    // "Yes" waits while "Delete my progress" runs (R6.1-3 a).
    if (account.deletingProgress()) asked.yes.setAttribute('aria-disabled', 'true');
    else asked.yes.removeAttribute('aria-disabled');
  };
  show();
  return account.onQuestion(show);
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
export function startApp(main: HTMLElement, win: Window = window, account: Account = new Account(win, localKey(win))): () => void {
  // Back and Forward would otherwise put back the old scroll position after the route is drawn (R2.1-1).
  win.history.scrollRestoration = 'manual';
  const doc = main.ownerDocument;
  const show = () => {
    const route = parseRoute(win.location.hash);
    current.stop();
    current = draw(main, route, account);
    markCurrent(doc, route);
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
  // A change of person: the route deals with it in place, or is drawn again where it is (no scroll), keeping the focus
  // in the page if it was there (AC-34).
  const offPerson = account.onPerson((draftCleared, first) => {
    if (current.onPerson?.(draftCleared, first)) return;
    const hadFocus = main.contains(doc.activeElement);
    const heading = show();
    if (hadFocus) heading.focus({ preventScroll: true });
  });
  const slot = doc.getElementById('account-note');
  const offQuestion = slot ? mountQuestion(slot, account) : nothing;
  return () => {
    win.removeEventListener('hashchange', onHash);
    offPerson();
    offQuestion();
    current.stop();
  };
}

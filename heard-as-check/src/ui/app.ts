/**
 * The page (SPEC section 4): Home with the promise, the "Simulated" line,
 * "See an example" (three recorded results, AC-27) and sign-in; for a
 * signed-in person the upload screen, which shows the upload box only when
 * the capture mount's payload version is this page's (AC-13), and the Check
 * screen's stages in a polite live region (AC-36); then the result screen
 * (src/ui/result.ts). A visitor's page asks the capture service nothing.
 */
import type { User } from '@supabase/supabase-js';
import { mountSignIn as defaultMountSignIn, onAuth as defaultOnAuth, type AuthCallback, type AuthClient } from '../lib/auth';
import { APP_NAME, checkDone, EXAMPLE_FAILED, PROMISE, SIMULATED_LABEL } from '../core/text';
import { checkPayload, parsePayload, UNREADABLE_RESULT } from '../core/payload';
import { checkApi, type CheckApi } from '../lib/check';
import { loadSample as defaultLoadSample, SAMPLES, type Sample } from '../samples';
import { uploadScreen } from './check';
import { documentsCard, saveForm } from './history';
import { resultView, type ResultDeps, type ResultInput } from './result';
import type { HistoryStore } from '../lib/history';
import type { KeysStore } from '../lib/keys';
import { sessionNotes, type DataStore, type StoppedNotes } from '../lib/data';
import { dataCard, keysCard, whatWeKeepCard } from './account';
import { checkDoneProps, pageTrack, type Track } from '../lib/analytics';
import { ABOUT, INTRO } from '../about';
import { isAboutHash, renderAbout, renderIntro } from '../aboutPage';

export interface AppDeps {
  /** The sign-in client, or null in preview mode (a build without Supabase values). */
  client: AuthClient | null;
  mountSignIn?: (el: HTMLElement, opts: { client: AuthClient }) => () => void;
  onAuth?: (callback: AuthCallback, client: AuthClient) => () => void;
  /** The capture mount's address (VITE_CHECK_URL); none: the checker is not available. */
  checkUrl?: string | null;
  /** The mount's API (tests); built from checkUrl when absent. */
  api?: CheckApi | null;
  loadSample?: (name: string) => Promise<Sample>;
  result?: ResultDeps;
  /** The signed-in person's documents and runs (AC-57 to AC-60); none in preview mode. Made anew for each person. */
  history?: (user: User) => HistoryStore | null;
  /** The person's API keys (AC-65) and their export and delete (AC-62); made anew for each person, like history. */
  keys?: (user: User) => KeysStore | null;
  data?: (user: User) => DataStore | null;
  /** Where a stopped "Delete all my data" leaves its note for the person's return (R6.2-2); sessionStorage by default. */
  notes?: StoppedNotes;
  /** The page's app events (AC-76): `window.hintwise.track` from the deploy's hw-events.js by default. */
  track?: Track;
  sleep?: (ms: number) => Promise<void>;
}

export const PREVIEW_NOTE = 'Sign-in appears once VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set.';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The signed-out card: what a visitor can do. */
export function signedOutCard(doc: Document): HTMLElement {
  const card = el(doc, 'section', { class: 'card', 'aria-labelledby': 'check-heading' });
  card.append(
    el(doc, 'h2', { id: 'check-heading' }, 'Check a tagged PDF'),
    el(doc, 'p', {}, 'Sign in to check a PDF: use "Sign in with Google" or "Email code" at the top right.'),
    el(doc, 'p', { class: 'muted' }, 'Free, with a daily limit. Nothing is saved unless you choose to save it.'),
  );
  return card;
}

/** "See an example": the three recorded results. */
export function examplesCard(doc: Document, open: (name: string) => void): HTMLElement {
  const card = el(doc, 'section', { class: 'card', 'aria-labelledby': 'examples-heading' });
  card.append(
    el(doc, 'h2', { id: 'examples-heading' }, 'See an example'),
    el(doc, 'p', { class: 'muted' }, 'Results recorded from three test files. Opening one sends nothing to the checker.'),
  );
  const list = el(doc, 'ul', { class: 'examples' });
  for (const s of SAMPLES) {
    const b = el(doc, 'button', { type: 'button', class: 'secondary', 'data-sample': s.name }, s.title);
    b.addEventListener('click', () => open(s.name));
    const li = el(doc, 'li', {});
    li.append(b);
    list.append(li);
  }
  card.append(list);
  return card;
}

/** The static shell of index.html in `root`, when its words are this page's: its header and main, to draw into. */
export function shellOf(root: HTMLElement): { header: HTMLElement; main: HTMLElement } | null {
  const header = root.querySelector<HTMLElement>(':scope > header.top-bar');
  const main = root.querySelector<HTMLElement>(':scope > main');
  const ok =
    header?.querySelector(':scope > h1')?.textContent === APP_NAME &&
    header.childElementCount === 1 &&
    main?.querySelector(':scope > p.promise')?.textContent === PROMISE &&
    main.querySelector(':scope > p.label')?.textContent === SIMULATED_LABEL &&
    main.querySelectorAll(':scope > :not(p.promise, p.label, noscript)').length === 0;
  return ok && header && main ? { header, main } : null;
}

/** Draws the page into `root` and keeps the check area in step with sign-in. Returns the clean-up. */
export function mount(root: HTMLElement, deps: AppDeps): () => void {
  const doc = root.ownerDocument;
  // The shell index.html paints before the script (the name, the promise and the Simulated line, AC-71) is
  // kept as it is, so its words are not drawn twice; without it (tests, another host page) all is drawn here.
  const shell = shellOf(root);
  if (!shell) root.textContent = '';
  const header = shell?.header ?? el(doc, 'header', { class: 'top-bar' });
  const signin = el(doc, 'div', { id: 'signin', role: 'region', 'aria-label': 'Account' });
  if (!shell) header.append(el(doc, 'h1', {}, APP_NAME));
  header.append(el(doc, 'hw-theme-toggle'), signin);
  const main = shell?.main ?? el(doc, 'main');
  const area = el(doc, 'div', { id: 'check-area' });
  // The Check screen's words (AC-36): one polite live region, present from the start so each change is read.
  const live = el(doc, 'p', { id: 'check-status', class: 'live', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const resultArea = el(doc, 'div', { id: 'result-area' });
  const announce = (words: string) => {
    live.textContent = words;
  };
  const api = deps.api !== undefined ? deps.api : deps.checkUrl ? checkApi(deps.checkUrl) : null;
  const loadSample = deps.loadSample ?? defaultLoadSample;
  const notes = deps.notes ?? sessionNotes();
  const track = deps.track ?? pageTrack;

  // What the result area shows is replaced only through here: the old view's download addresses are freed (R3.1-10).
  let dispose: () => void = () => {};
  // Set by the page's clean-up: from then on nothing is drawn, opened or sent (R3.F-3, D-110).
  let ended = false;
  const replaceResult = (...nodes: Node[]) => {
    dispose();
    dispose = () => {};
    resultArea.replaceChildren(...nodes);
  };
  // The signed-in person's history: their store, the person it belongs to, and the documents card's refresh.
  let store: HistoryStore | null = null;
  let storeOf: string | null = null;
  let refreshDocuments: () => void = () => {};
  const showResult = (input: ResultInput, own = false) => {
    if (ended) return null;
    const person = storeOf;
    const mine = store;
    const saveDeps: ResultDeps = own && mine
      ? { ...deps.result, saveForm: (result) => saveForm(doc, result, { store: mine, current: () => storeOf === person && store === mine, onSaved: () => refreshDocuments() }) }
      : { ...deps.result, saveForm: undefined };
    const view = resultView(doc, input, saveDeps);
    replaceResult(view.el);
    dispose = view.dispose;
    (view.el.querySelector('#result-heading') as HTMLElement | null)?.focus();
    return view.result;
  };
  const showError = (words: string) => {
    if (ended) return;
    replaceResult(el(doc, 'p', { class: 'notice error', role: 'alert' }, words));
  };

  // The last thing asked for owns the result area: an example opened earlier, or one overtaken by a check's result, is not drawn (R3.1-9).
  let ticket = 0;
  const openSample = (name: string) => {
    if (ended) return;
    const mine = ++ticket;
    loadSample(name)
      .then((s) => {
        if (mine !== ticket) return;
        const title = SAMPLES.find((x) => x.name === name)?.title ?? name;
        showResult({ payload: checkPayload(s.payload), fileName: s.fileName, recordedAt: s.recordedAt, title: `Example: ${title}` });
      })
      .catch(() => {
        if (mine === ticket) showError(EXAMPLE_FAILED);
      });
  };

  const onResult = (text: string, fileName: string) => {
    // After the clean-up nothing is drawn or said (R7.1-3 d).
    if (ended) return;
    ticket++;
    try {
      const result = showResult({ payload: parsePayload(text), fileName }, true);
      if (!result) return;
      announce(checkDone(result.verdict));
      // The verdict and two counts only: never the file's name or its text (AC-76).
      track('check_done', checkDoneProps(result));
    } catch {
      // A result that is too large, not JSON or not payloadVersion 1's shape (PayloadError).
      showError(UNREADABLE_RESULT);
      announce(UNREADABLE_RESULT);
    }
  };

  if (!shell) main.append(el(doc, 'p', { class: 'promise' }, PROMISE), el(doc, 'p', { class: 'label' }, SIMULATED_LABEL));
  // The introduction: who it is for, what a visitor can do without signing in, and the About link.
  main.append(renderIntro(doc, INTRO), area, live, examplesCard(doc, openSample), resultArea, whatWeKeepCard(doc));
  // The About link at the foot of every screen (the deploy's site footer follows #app).
  const foot = el(doc, 'footer', { class: 'app-foot' });
  const aboutLink = el(doc, 'a', { href: '#about' }, `About ${APP_NAME}`);
  foot.append(aboutLink);
  if (!shell) root.append(header, main);
  root.append(foot);

  // The About page at #about: the home screen's parts are hidden, not taken down, so a check, a result or the
  // person's cards are as they were on the way back. On it, its own heading is the page's h1 and the name a link home.
  const win = doc.defaultView;
  const siteH1 = header.querySelector<HTMLElement>(':scope > h1');
  const homeTitle = el(doc, 'p', { class: 'site-title' });
  homeTitle.append(el(doc, 'a', { href: '#' }, APP_NAME));
  const pageTitle = doc.title;
  let about: HTMLElement | null = null;
  const route = (focus: boolean) => {
    if (ended) return;
    const on = isAboutHash(win?.location.hash ?? '');
    main.classList.toggle('on-about', on);
    if (on) {
      about ??= renderAbout(doc, ABOUT);
      if (!about.isConnected) main.append(about);
      if (siteH1?.isConnected) siteH1.replaceWith(homeTitle);
      aboutLink.setAttribute('aria-current', 'page');
      doc.title = ABOUT.title;
      if (focus) about.querySelector<HTMLElement>('h1')?.focus();
    } else if (about?.isConnected) {
      about.remove();
      if (siteH1 && homeTitle.isConnected) homeTitle.replaceWith(siteH1);
      aboutLink.removeAttribute('aria-current');
      doc.title = pageTitle;
    }
  };
  const onHash = () => route(true);
  route(false);
  win?.addEventListener('hashchange', onHash);

  const token = async (): Promise<string | null> => {
    if (!deps.client) return null;
    const { data } = await deps.client.auth.getSession();
    return data.session?.access_token ?? null;
  };

  let shown: string | null | undefined;
  let screen = new AbortController();
  const show = (user: User | null) => {
    const id = user?.id ?? null;
    // The sign-in library repeats SIGNED_IN when the tab is shown again: redraw only on a change of person.
    if (id === shown) return;
    shown = id;
    // A check still running for the last person stops and draws nothing (R3.1-4); its job is deleted.
    screen.abort();
    screen = new AbortController();
    // A result fetched for one person is not left on the page for the next (an example stays), nor the words of their check.
    if (resultArea.querySelector('.result:not(.example), [role="alert"]')) replaceResult();
    announce('');
    // A new person gets a store of their own; nothing of the last person's documents is kept (AC-63's rule, ROLE gate).
    store = user && deps.history ? deps.history(user) : null;
    storeOf = id;
    refreshDocuments = () => {};
    if (!user) {
      area.replaceChildren(signedOutCard(doc));
      return;
    }
    area.replaceChildren(uploadScreen(doc, { api, token, announce, onResult, sleep: deps.sleep, signal: screen.signal }));
    // Everything below belongs to this person: made for them, and silent once they have left (AC-63).
    const still = () => storeOf === id && shown === id;
    let resetDocuments: () => void = () => {};
    if (store) {
      const mine = store;
      // Read at sign-in, so the list is drawn before the card opens (AC-71, D-155).
      const card = documentsCard(doc, mine, () => store === mine && still(), { preload: true });
      refreshDocuments = card.refresh;
      resetDocuments = card.reset;
      area.append(card.el);
    }
    const keys = deps.keys?.(user) ?? null;
    const keysView = keys ? keysCard(doc, keys, still, () => track('ci_key_created')) : null;
    if (keysView) area.append(keysView.el);
    const data = deps.data?.(user) ?? null;
    if (data) {
      area.append(
        dataCard(doc, data, {
          current: still,
          onDeleted: () => {
            resetDocuments();
            keysView?.reset();
          },
          stopped: notes.take(id as string),
          onStopped: (done) => notes.keep(id as string, done),
        }),
      );
    }
  };

  // The page's clean-up stops a running check and frees the shown result's download addresses (R3.2-5).
  // After it, nothing more is drawn: an example still loading is dropped, and the upload box goes (R3.3-3, D-110).
  const end = () => {
    win?.removeEventListener('hashchange', onHash);
    ticket++;
    screen.abort();
    // The shown result goes with its download addresses, and the examples open nothing more (R3.F-3).
    replaceResult();
    ended = true;
    area.replaceChildren();
    store = null;
    storeOf = null;
  };
  if (!deps.client) {
    signin.textContent = PREVIEW_NOTE;
    show(null);
    return end;
  }
  show(null);
  const unmountSignIn = (deps.mountSignIn ?? defaultMountSignIn)(signin, { client: deps.client });
  const unsubscribe = (deps.onAuth ?? defaultOnAuth)((user) => show(user), deps.client);
  return () => {
    unsubscribe();
    unmountSignIn();
    end();
  };
}

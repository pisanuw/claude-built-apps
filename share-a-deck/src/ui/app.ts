/**
 * The page: the top bar (the name, the theme switch, sign-in at the right) and the screen for the current hash route.
 * Everything from outside (sign-in, the person's data, the clock, the random source) comes in through `AppDeps`, so
 * the tests run the page with fakes.
 */
import { MESSAGES } from '../core/messages';
import type { PersonStore } from '../lib/repository';
import { browserRng, type Rng } from '../core/random';
import { playDeckOf, type PlayDeck } from '../core/deck';
import { LIMITS } from '../core/limits';
import { builtRoute, parseRoute, routeHash, type DeckRef, type Route } from '../core/router';
import { starterById } from '../core/starters';
import { pageTrack, type Track } from '../lib/analytics';
import { browserFullscreen, classroomScreen, type Fullscreen } from './classroom';
import { deckScreen, notFoundScreen, tooFewScreen } from './deck';
import type { Screen } from './dom';
import type { Overflows } from './fit';
import { homeScreen } from './home';
import { editorScreen, type DeckActions } from './editor';
import { makeScreen } from './make';
import { DraftStore, type DraftStorage } from '../lib/draft-store';
import { memoryStorage } from '../lib/llm';
import { llmCalls, type MakerCalls } from '../lib/maker';
import { imposterScreen } from './imposter';
import { printScreen } from './print';
import { roundScreen } from './round';
import type { StorageLike } from '../core/settings';
import type { NavigatorLike } from '../lib/device';
import { browserAudioContext, type AudioContextCtor } from '../lib/sound';
import type { OrientationCtor } from '../lib/tilt-source';

export interface Person {
  id: string;
  email: string | null;
}


export interface AppDeps {
  /** Draws the sign-in controls into the top bar's slot, or null to leave it empty. */
  mountSignIn: ((el: HTMLElement) => void) | null;
  /** Calls back with the signed-in person now and on every change. */
  onPerson: (cb: (p: Person | null) => void) => void;
  /** The signed-in person's store; null in a build without the database. */
  storeFor: (p: Person) => PersonStore | null;
  now?: () => number;
  rng?: () => Rng;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
  /** The settings' storage (localStorage); reading it may throw. */
  storage?: () => StorageLike | null;
  audio?: () => AudioContextCtor | undefined;
  nav?: NavigatorLike;
  /** `DeviceOrientationEvent`, or undefined. */
  orientation?: () => OrientationCtor | undefined;
  screenAngle?: () => number;
  win?: Window;
  /**
   * The deck of the `#/draft` routes, for the tests of the modes; by default the editor's draft (`drafts`), with what
   * the kid-safe check marks left out (AC-47, AC-48).
   */
  draft?: () => PlayDeck | null;
  /** The tab's draft storage (sessionStorage, AC-57); it may throw, and then the draft lives in page memory. */
  draftStorage?: () => DraftStorage | null;
  /** The deck maker's two calls (AC-51 to AC-55); by default src/lib/llm.ts's `ask` and `checkAllowance`. */
  maker?: MakerCalls;
  /** Where the person's own key is kept (AC-53): localStorage, or page memory where it throws. */
  keyStorage?: () => Storage;
  /** Save and Share in the editor: milestone 5's; drawn only when given. */
  deckActions?: DeckActions;
  /** The local time for the allowance and its resets (AC-51, AC-52). */
  date?: () => Date;
  /** The app events (AC-45, AC-75): `window.hintwise.track` from the deploy's hw-events.js by default. */
  track?: Track;
  /** `window.print` (AC-45). */
  print?: () => void;
  /** The browser's language, for the print sheet's paper. */
  locale?: () => string | undefined;
  /** The Fullscreen API, or null where there is none (AC-41). */
  fullscreen?: () => Fullscreen | null;
  /** How a fitted text's overflow is measured (the print sheet, the classroom screen); the browser's by default. */
  overflows?: Overflows;
}

/**
 * A refused sign-in comes back with the error in the fragment and the query (`#error=access_denied&error_code=...`):
 * the page opens home, says so, and cleans the address (TR-sad-5). Any other `key=value` fragment also opens home
 * (the router reads it so), and is left for the sign-in library, which reads and clears its own.
 */
export const AUTH_ERROR_FRAGMENT = /^#?(?:[A-Za-z_]+=[^&]*&)*error=/;

export interface App {
  /** The route drawn now. */
  route(): Route;
  dispose(): void;
}

export function mountApp(root: HTMLElement, deps: AppDeps): App {
  const win = deps.win ?? window;
  const doc = root.ownerDocument;
  const main = root.querySelector<HTMLElement>('main') ?? root.appendChild(doc.createElement('main'));
  const slot = root.querySelector<HTMLElement>('#signin');
  if (slot && deps.mountSignIn) deps.mountSignIn(slot);

  // touch_person once per page load for each person who is signed in: at load with a session, or when a sign-in
  // completes. The library repeats SIGNED_IN when the tab is shown again; the same person is not counted again. A
  // failure is ignored, so nothing on the page changes (AC-7).
  let touched: string | null = null;
  let person: Person | null = null;
  const personListeners = new Set<() => void>();
  deps.onPerson((p) => {
    const changed = (p?.id ?? null) !== (person?.id ?? null);
    person = p;
    if (changed) for (const fn of [...personListeners]) fn();
    if (!p || p.id === touched) return;
    touched = p.id;
    const store = deps.storeFor(p);
    if (store) void store.touchPerson().catch(() => undefined);
  });

  const drafts = new DraftStore(deps.draftStorage ?? (() => win.sessionStorage));
  let keys: Storage | null = null;
  const keyStore = () => {
    if (!keys) {
      try {
        keys = deps.keyStorage ? deps.keyStorage() : win.localStorage;
        keys.getItem('hintwise.anthropicKey');
      } catch {
        keys = memoryStorage();
      }
    }
    return keys;
  };
  const maker: MakerCalls = deps.maker ?? llmCalls({ storage: keyStore() });
  /** A note for the editor's next draw (what the paste left out, what the maker wrote). */
  let editorNote: string | null = null;

  let screen: Screen | null = null;
  let current: Route = { name: 'home' };
  const go = (hash: string) => {
    win.location.hash = hash;
  };

  /** The deck a route names: a starter deck, or the tab's draft where the build has one. */
  function deckOf(ref: DeckRef): PlayDeck | null {
    if (ref.kind === 'starter') return starterById(ref.id);
    if (ref.kind === 'draft') {
      if (deps.draft) return deps.draft();
      const d = drafts.get();
      return d ? playDeckOf(d) : null;
    }
    return null;
  }

  function modeScreen(ref: DeckRef, mode: 'phone' | 'screen' | 'imposter' | 'print', deck: PlayDeck): Screen {
    const backHash = routeHash({ name: 'deck', deck: ref });
    const timers = {
      now: deps.now ?? (() => win.performance.now()),
      rng: deps.rng ?? (() => browserRng()),
      setInterval: deps.setInterval ?? ((fn: () => void, ms: number) => win.setInterval(fn, ms)),
      clearInterval: deps.clearInterval ?? ((h: unknown) => win.clearInterval(h as number)),
      setTimeout: deps.setTimeout ?? ((fn: () => void, ms: number) => win.setTimeout(fn, ms)),
      clearTimeout: deps.clearTimeout ?? ((h: unknown) => win.clearTimeout(h as number)),
    };
    const storage = deps.storage ?? (() => win.localStorage);
    const audio = deps.audio ?? (() => browserAudioContext(win));
    // Section 4: every mode needs at least 5 cards.
    if ((mode !== 'phone' || ref.kind === 'draft') && deck.cards.length < LIMITS.minCardsToPlay) return { node: tooFewScreen(deck.title, ref.kind === 'draft'), dispose: () => undefined };
    if (mode === 'print') {
      return printScreen(deck, {
        doc,
        print: deps.print ?? (() => win.print()),
        track: deps.track ?? pageTrack(win),
        locale: deps.locale ?? (() => win.navigator.languages?.[0] ?? win.navigator.language),
        backHash,
        overflows: deps.overflows,
      });
    }
    if (mode === 'screen') {
      return classroomScreen(deck, { ...timers, doc, storage, audio, fullscreen: deps.fullscreen ? deps.fullscreen() : browserFullscreen(doc), backHash, overflows: deps.overflows });
    }
    if (mode === 'imposter') return imposterScreen(deck, { ...timers, doc, storage, audio, nav: deps.nav ?? (win.navigator as unknown as NavigatorLike), backHash });
    return roundScreen(
      deck.title,
      deck.cards.map((c) => c.t),
      () => go('#/'),
      {
        now: timers.now,
        rng: timers.rng,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
        doc,
        storage,
        audio,
        nav: deps.nav ?? (win.navigator as unknown as NavigatorLike),
        tilt: {
          win,
          orientation: deps.orientation ?? (() => (win as unknown as { DeviceOrientationEvent?: OrientationCtor }).DeviceOrientationEvent),
          setTimeout: timers.setTimeout,
          clearTimeout: timers.clearTimeout,
          doc,
        },
        screenAngle: deps.screenAngle ?? (() => screenAngleOf(win)),
      },
    );
  }

  function draw(): void {
    screen?.dispose();
    screen = null;
    let signInFailed = false;
    if (AUTH_ERROR_FRAGMENT.test(win.location.hash)) {
      signInFailed = true;
      const url = new URL(win.location.href);
      for (const k of ['error', 'error_code', 'error_description']) url.searchParams.delete(k);
      url.hash = '#/';
      win.history.replaceState(win.history.state, '', url.toString());
    }
    current = builtRoute(parseRoute(win.location.hash));
    let node: HTMLElement;
    if (current.name === 'home') node = homeScreen(go, signInFailed);
    else if (current.name === 'make') {
      screen = makeScreen({
        doc,
        go,
        drafts,
        calls: maker,
        keys: keyStore(),
        signedIn: () => person !== null,
        onPersonChange: (fn) => {
          personListeners.add(fn);
          return () => personListeners.delete(fn);
        },
        signIn: () => root.querySelector<HTMLElement>('#signin button')?.focus(),
        note: (text) => (editorNote = text),
        setTimeout: deps.setTimeout ?? ((fn: () => void, ms: number) => win.setTimeout(fn, ms)),
        clearTimeout: deps.clearTimeout ?? ((h: unknown) => win.clearTimeout(h as number)),
        now: deps.date,
      });
      node = screen.node;
    } else if (current.name === 'edit') {
      screen = editorScreen({ doc, go, drafts, note: editorNote, actions: deps.deckActions });
      editorNote = null;
      node = screen.node;
    }
    else if (current.name === 'deck' || current.name === 'mode') {
      const deck = deckOf(current.deck);
      if (!deck) {
        current = { name: 'notFound' };
        node = notFoundScreen();
      } else if (current.name === 'deck') node = deckScreen(current.deck, deck, go);
      else {
        screen = modeScreen(current.deck, current.mode, deck);
        node = screen.node;
      }
    } else node = notFoundScreen();
    main.replaceChildren(node);
    screen?.mounted?.();
    // The new screen's heading takes the focus, so a screen reader starts there; the first load keeps it on the page.
    if (drawn) (main.querySelector<HTMLElement>('[data-autofocus]') ?? main.querySelector<HTMLElement>('h1'))?.focus();
    drawn = true;
    doc.title = MESSAGES.appName;
  }

  let drawn = false;
  win.addEventListener('hashchange', draw);
  draw();
  return {
    route: () => current,
    dispose() {
      screen?.dispose();
      win.removeEventListener('hashchange', draw);
    },
  };
}

/** `screen.orientation.angle`, or the older `window.orientation`, or 0. */
export function screenAngleOf(win: Window): number {
  const a = (win.screen as unknown as { orientation?: { angle?: number } } | undefined)?.orientation?.angle;
  if (typeof a === 'number') return a;
  const old = (win as unknown as { orientation?: number }).orientation;
  return typeof old === 'number' ? ((old % 360) + 360) % 360 : 0;
}

/**
 * The page: the top bar (the name, the theme switch, sign-in at the right) and the screen for the current hash route.
 * Everything from outside (sign-in, the person's data, the clock, the random source) comes in through `AppDeps`, so
 * the tests run the page with fakes.
 */
import { MESSAGES } from '../core/messages';
import { DeckRefusal, type DeckRepository, type PersonStore, type SavedDeck } from '../lib/repository';
import { browserRng, type Rng } from '../core/random';
import { playDeckOf, type Draft, type PlayDeck } from '../core/deck';
import { LIMITS } from '../core/limits';
import { builtRoute, parseRoute, routeHash, type DeckRef, type Route } from '../core/router';
import { starterById } from '../core/starters';
import { pageTrack, type Track } from '../lib/analytics';
import type { Fullscreen } from './classroom';
import { loadedMode, loadMode, type ModeImports, type ModeName, type Modes } from './lazy';
import { deckScreen, loadingScreen, notFoundScreen, tooFewScreen } from './deck';
import { dataScreen, libraryScreen } from './library';
import { makeSaver, type ClipboardLike, type Outcome } from './saving';
import { button, el, type RoundEvents, type Screen } from './dom';
import type { Overflows } from './fit';
import { homeScreen } from './home';
import { privacyScreen } from './privacy';
import { editorScreen, type DeckActions } from './editor';
import { makeScreen } from './make';
import { DraftStore, PendingCopy, type DraftStorage } from '../lib/draft-store';
import { ReporterId, type ReporterStorage } from '../lib/reporter';
import type { AdminApi, PublicDecks } from '../lib/sharing';
import { sharedGoneScreen, sharedScreen, type CopyOutcome } from './shared';
import { memoryStorage } from '../lib/llm';
import { llmCalls, type MakerCalls } from '../lib/maker';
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
  /** Save and Share in the editor; by default the signed-in person's, through `decksFor` (milestone 5). */
  deckActions?: DeckActions;
  /** The signed-in person's decks (milestone 5); null in a build without the database. */
  decksFor?: (p: Person) => DeckRepository | null;
  /**
   * "Delete my account" for the My data page (AC-70); the sign-in panel's control on the live site. `onDone` gets the
   * farewell, which My data shows after the sign-out has drawn it again (R5a.1-5). `personId` is the person the page was
   * drawn for: nobody else is deleted, whoever is signed in by then.
   */
  accountControl?: ((onDone: (message: string) => void, personId: string) => HTMLElement | null) | null;
  /** Saves a file (My data's download, AC-70). */
  download?: (name: string, text: string) => void;
  /** The clipboard for "Copy link". */
  clipboard?: () => ClipboardLike | null;
  /** "24 Dec 2026, 10:05" for My decks' last change. */
  when?: (iso: string) => string;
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
  /** What anyone with a link may do (`shared_deck`, `report_deck`, `count_play`), on a client that carries no person. */
  publicDecks?: PublicDecks | null;
  /** The signed-in person's admin calls (milestone 5b); the database decides who is an admin. */
  adminFor?: (p: Person) => AdminApi | null;
  /** The token of this person's requests (RTT-1, D-169), for the gateway's calls; the client's session by default. */
  tokenFor?: (p: Person) => Promise<string | null>;
  /** Where the device's reporter id is kept (AC-66): localStorage by default. */
  reporterStorage?: () => ReporterStorage | null;
  /** How the mode chunks are fetched (tests of a failed chunk); the dynamic imports by default. */
  modeImports?: ModeImports;
  /** Loads the page again (a mode's chunk gone after a deploy): `location.reload` by default. */
  reload?: () => void;
  /** Whether the browser has a connection: `navigator.onLine` by default. */
  online?: () => boolean;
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
  let decks: DeckRepository | null = null;
  /** The first screen has been drawn (a person reported before it changes nothing on the page yet). */
  let drawn = false;
  /** The sign-in library has said who is signed in (or nobody) at least once (R5a.1-6). */
  let personKnown = false;
  const personListeners = new Set<() => void>();
  /**
   * What one screen hands to the next (R5a.2-1): the editor's note ("Saved", what the paste left out), a refused or
   * lost Share of a deck just saved (R5a.1-1), My data's farewell (R5a.1-5). It is for one route and one person only:
   * a draw of any other route drops it, and so does a change to any other person. A deck's share link is not handed
   * over: its editor reads it with the deck.
   */
  let handOver: HandOver | null = null;
  /** The hand-over for `hash` and the person signed in now, used up; null if there is none for them. */
  const take = (hash: string): HandOver | null => {
    const h = handOver;
    if (!h || h.hash !== hash || h.person !== (person?.id ?? null)) return null;
    handOver = null;
    return h;
  };
  // "Sign out" in the sign-in panel: the only sign-out that drops the draft (AC-62). A session the library loses (a
  // refresh that fails at load) also reports nobody, and keeps it.
  let signOutPressed = false;
  root.addEventListener('click', (e) => {
    if ((e.target as Element | null)?.closest?.('.hw-signin-signout')) signOutPressed = true;
  }, true);
  const drafts = new DraftStore(deps.draftStorage ?? (() => win.sessionStorage), () => person?.id ?? null);
  // AC-68: "Make my own copy" pressed while signed out waits in the tab for the sign-in, as a Save does (AC-61).
  const pendingCopy = new PendingCopy(deps.draftStorage ?? (() => win.sessionStorage));
  const reporter = new ReporterId(deps.reporterStorage ?? (() => win.localStorage));
  /** The shared decks reported from this page: a second report from it sends nothing (AC-66). */
  const reported = new Set<string>();

  deps.onPerson((p) => {
    const first = !personKnown;
    personKnown = true;
    const was = person?.id ?? null;
    const now = p?.id ?? null;
    person = p;
    decks = p ? (deps.decksFor?.(p) ?? null) : null;
    if (now !== was) {
      // AC-62: the draft (with its pending Save) goes when "Sign out" is pressed, or when somebody other than its maker
      // signs in; a draft made while signed out becomes the next person's (AC-61).
      const by = drafts.owner();
      const dropped = (now === null && signOutPressed) || (now !== null && by !== null && by !== now);
      if (dropped) drafts.clear();
      else if (now !== null && by === null && drafts.get()) drafts.setOwner(now);
      // A copy asked for before signing in goes with "Sign out" (AC-62); it is anybody's who signs in next (AC-68).
      if (now === null && signOutPressed) pendingCopy.set(null);
      if (now === null) signOutPressed = false;
      // R5a.2-1: what was handed over for somebody else is not shown to this person.
      if (handOver && handOver.person !== now) handOver = null;
      for (const fn of [...personListeners]) fn();
      personChanged(was, dropped);
    } else if (first && drawn && personOnly(current)) draw(false);
    if (!p || p.id === touched) return;
    touched = p.id;
    const store = deps.storeFor(p);
    if (store) void store.touchPerson().catch(() => undefined);
  });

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
  // D-169: the gateway's check and make carry the shown person's token, and none for nobody.
  const tokenFor = deps.tokenFor;
  const maker: MakerCalls = deps.maker ?? llmCalls({ storage: keyStore(), getToken: tokenFor ? async () => (person ? tokenFor(person) : null) : undefined });
  const track = deps.track ?? pageTrack(win);
  const saver = makeSaver({ person: () => person?.id ?? null, repo: () => decks, track });
  const focusSignIn = () => root.querySelector<HTMLElement>('#signin button')?.focus();

  /**
   * The editor's Save and Share (AC-58, AC-59, AC-61): signed out, the action waits in the tab for the sign-in;
   * signed in, the saver asks the adult question once and saves. A new deck, once saved, opens in its own editor.
   */
  function editorActions(savedId: string | null): DeckActions {
    const run = async (which: 'save' | 'share', d: Draft, at: { host: HTMLElement; opener?: HTMLElement | null }): Promise<Outcome> => {
      if (!person) {
        if (!savedId) drafts.setPending(which);
        focusSignIn();
        return { kind: 'signIn' };
      }
      const o = which === 'save' ? await saver.save(d, savedId, at) : await saver.share(d, savedId, at);
      if (o.kind === 'stale') return o;
      if (!savedId) drafts.setPending(null);
      // A new deck that is now saved opens in its own editor, also when the Share after its save was refused or lost
      // (R5a.1-1): the refusal is shown there, and the next press updates that deck instead of saving another.
      const kept = o.kind === 'saved' || o.kind === 'shared' ? o.deck : o.kind === 'refused' || o.kind === 'failed' ? o.deck : undefined;
      if (!savedId && kept) {
        drafts.clear();
        handOver = {
          hash: `#/edit/${kept.id}`,
          person: person?.id ?? null,
          note: o.kind === 'shared' ? null : MESSAGES.saved,
          outcome: o.kind === 'refused' || o.kind === 'failed' ? o : null,
        };
        go(`#/edit/${kept.id}`);
      }
      return o;
    };
    return {
      save: (d, at) => run('save', d, at),
      share: (d, at) => run('share', d, at),
      unshare: savedId ? () => saver.unshare(savedId) : undefined,
      resumeDone: () => drafts.setPending(null),
    };
  }

  /**
   * "Make my own copy" (AC-68): signed out, the copy waits in the tab for the sign-in and the page comes back to the
   * deck; signed in, the adult question once, then `copy_shared_deck`, and the copy opens in the editor. An answer that
   * comes after a change of person is dropped (AC-62).
   */
  /** A copy asked for before signing in that was not made because a Save waited too: the editors say so (D-135). */
  let copyNotice: { person: string; code: string } | null = null;
  const noticeHere = () =>
    copyNotice && copyNotice.person === (person?.id ?? null) ? { text: MESSAGES.copyNotMade, href: `#/d/${copyNotice.code}`, label: MESSAGES.openSharedDeck } : null;
  /**
   * The draw whose copy is under way (signed in): a change of person draws that deck page again, so "Making your
   * copy..." goes. It is for the screen that started it only (R5b.2-2): an adult question left open by leaving the page
   * never settles, and a later screen is not mistaken for it.
   */
  let copyingDraw: number | null = null;
  /** Counts the draws: each screen is told apart by the number of the draw that made it. */
  let draws = 0;
  async function copyShared(code: string, at: { host: HTMLElement; opener?: HTMLElement | null }): Promise<CopyOutcome> {
    const who = person?.id ?? null;
    const repo = decks;
    if (!who) {
      pendingCopy.set(code);
      focusSignIn();
      return { kind: 'signIn' };
    }
    pendingCopy.set(null);
    if (!repo) return { kind: 'failed' };
    const mine = draws;
    copyingDraw = mine;
    try {
      const ok = await saver.adult(at);
      if (ok === 'stale') return { kind: 'stale' };
      if (!ok) return { kind: 'cancelled' };
      const id = await repo.copyShared(code);
      if ((person?.id ?? null) !== who) return { kind: 'stale' };
      handOver = { hash: `#/edit/${id}`, person: who, note: MESSAGES.copyMade };
      go(`#/edit/${id}`);
      return { kind: 'done' };
    } catch (e) {
      if ((person?.id ?? null) !== who) return { kind: 'stale' };
      return e instanceof DeckRefusal ? { kind: 'refused', refusal: e } : { kind: 'failed' };
    } finally {
      if (copyingDraw === mine) copyingDraw = null;
    }
  }

  /** A round's start and end in a mode (AC-69, AC-75): the event, and for a shared deck one play counted. */
  const roundEvents = (ref: DeckRef, mode: 'phone' | 'screen' | 'imposter'): RoundEvents => ({
    started() {
      track('deck_started', { mode });
      if (ref.kind === 'd' && deps.publicDecks) void deps.publicDecks.countPlay(ref.id).catch(() => undefined);
    },
    finished() {
      track('round_finished');
    },
  });

  let screen: Screen | null = null;
  let current: Route = { name: 'home' };
  const go = (hash: string) => {
    win.location.hash = hash;
  };

  /** A shared deck's view, as the modes play it. */
  const playShared = (v: { title: string; topic: string; cards: PlayDeck['cards'] }): PlayDeck => ({ title: v.title, topic: v.topic, cards: v.cards });

  /** A saved deck of the signed-in person, as the modes play it. */
  const playOf = (d: SavedDeck): PlayDeck => ({ title: d.title, topic: d.topic, cards: d.cards });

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
    const editHash = ref.kind === 'draft' ? '#/edit/new' : ref.kind === 'mine' ? `#/edit/${ref.id}` : null;
    if ((mode !== 'phone' || ref.kind !== 'starter') && deck.cards.length < LIMITS.minCardsToPlay) return { node: tooFewScreen(deck.title, editHash), dispose: () => undefined };
    if (mode === 'print') {
      return lazy('print', (m) => m.printScreen(deck, {
        doc,
        print: deps.print ?? (() => win.print()),
        track,
        locale: deps.locale ?? (() => win.navigator.languages?.[0] ?? win.navigator.language),
        backHash,
        overflows: deps.overflows,
      }));
    }
    if (mode === 'screen') {
      return lazy('classroom', (m) => m.classroomScreen(deck, { ...timers, doc, storage, audio, fullscreen: deps.fullscreen ? deps.fullscreen() : m.browserFullscreen(doc), backHash, overflows: deps.overflows, events: roundEvents(ref, 'screen') }));
    }
    if (mode === 'imposter') return lazy('imposter', (m) => m.imposterScreen(deck, { ...timers, doc, storage, audio, nav: deps.nav ?? (win.navigator as unknown as NavigatorLike), backHash, events: roundEvents(ref, 'imposter') }));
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
        events: roundEvents(ref, 'phone'),
      },
    );
  }

  /**
   * A screen whose code is a chunk of its own (AC-79): drawn at once when the chunk is loaded, else after "Opening..."
   * while it loads, with "Try again" if it cannot be loaded (AC-78).
   */
  function lazy<K extends ModeName>(name: K, build: (m: Modes[K]) => Screen): Screen {
    const m = loadedMode(name);
    if (m) return build(m);
    const at = draws;
    const retried = retrying?.name === name && retrying.draw === at;
    const load = () =>
      loadMode(name, deps.modeImports).then(build, (e: unknown) => {
        // Observation 2 of m6's acceptance: a chunk that fails again at "Try again" with the browser online is gone (a tab
        // opened before a later deploy asks for an old name), so the page loads again and gets the new names. Offline,
        // the sentence stays. R6.F1-1: only while this screen is still the one drawn; a person who moved on keeps theirs.
        if (retried && draws === at && (deps.online ?? (() => win.navigator.onLine !== false))()) (deps.reload ?? (() => win.location.reload()))();
        throw e;
      });
    // "Try again" draws the screen again ("Opening the deck..." while it waits; a late answer is dropped when the person
    // has moved on, as for the first try), marked as a retry for that one draw.
    return loadingScreen(name === 'admin' ? MESSAGES.adminLoading : MESSAGES.openingDeck, load, () => {
      retrying = { name, draw: draws + 1 };
      draw();
    }, focusAfterLoad);
  }
  /** The mode whose "Try again" was pressed, and the draw it makes (observation 2 of m6's acceptance, R6.F1-1). */
  let retrying: { name: ModeName; draw: number } | null = null;
  /** The screen being drawn takes the focus (not the first load, not a redraw at a change of person). */
  let focusAfterLoad = false;

  /**
   * The screens that show a signed-in person's decks, and the admin page: until the library has answered, they say they
   * are checking, so a signed-in reload never flashes the signed-out sentence (R5a.1-6) or calls nothing for an admin.
   */
  function personOnly(r: Route): boolean {
    return r.name === 'mine' || r.name === 'data' || r.name === 'admin' || (r.name === 'edit' && r.id !== 'new') || ((r.name === 'deck' || r.name === 'mode') && r.deck.kind === 'mine');
  }

  /**
   * A change of person draws the screen again from nothing, so nothing of the last person stays in it (AC-62). A first
   * sign-in that dropped nothing leaves the screens that hold nothing of a person as they are (R5a.2-4): `#/make`
   * updates itself, and a draft deck's round goes on.
   */
  function personChanged(was: string | null, dropped: boolean): void {
    if (!drawn) return;
    const copyOf = person ? pendingCopy.get() : null;
    const kind = current.name === 'deck' || current.name === 'mode' ? current.deck.kind : null;
    // R5b.2-4 (D-144): a Save waiting for this sign-in takes a deck's page to the editor too (AC-61). The rounds (mode
    // routes) of starter and shared decks go on, and so does a shared deck's page whose report form is open (R5b.F1-1):
    // the Save then waits there, as on a round, until the editor is opened.
    const saveWaits = !!person && !!drafts.pending() && current.name === 'deck' && !screen?.busy?.();
    if (kind === 'starter' && !copyOf && !saveWaits) return;
    // R5b.1-3: a shared deck holds nothing of a person, so its page and its rounds go on as a starter deck's do. Its page
    // is drawn again only for the copy waiting for it (pressed again below) or a copy under way (its answer is dropped).
    // Manager's note on D-157: a Save kept waiting by a busy page is said on that page, with the way to finish it.
    // Manager's T0 note on D-163: the words follow the action waiting, a Save or a Share.
    const waitingAction = person ? drafts.pending() : null;
    if (waitingAction && current.name === 'deck' && screen?.busy?.()) screen.saveWaiting?.(waitingAction);
    if (kind === 'd' && !copyOf && !saveWaits && !(current.name === 'deck' && copyingDraw === draws)) return;
    if (person && drafts.pending()) {
      // A Save asked for before signing in: back to the editor, which presses it again (AC-61); nothing else takes over.
      // R5b.1-1 (D-135): a copy asked for too is not made; the editors say so, with a link back to its deck.
      if (copyOf) {
        pendingCopy.set(null);
        copyNotice = { person: person.id, code: copyOf };
      }
      if (win.location.hash !== '#/edit/new') return go('#/edit/new');
    } else if (copyOf && win.location.hash !== `#/d/${copyOf}`) {
      // A copy asked for before signing in: back to the shared deck, which presses it again (AC-68).
      return go(`#/d/${copyOf}`);
    }
    if (was === null && !dropped && (current.name === 'make' || ((current.name === 'deck' || current.name === 'mode') && current.deck.kind === 'draft'))) return;
    draw(false);
  }

  function draw(focus = true): void {
    screen?.dispose();
    screen = null;
    draws++;
    let signInFailed = false;
    if (AUTH_ERROR_FRAGMENT.test(win.location.hash)) {
      signInFailed = true;
      const url = new URL(win.location.href);
      for (const k of ['error', 'error_code', 'error_description']) url.searchParams.delete(k);
      url.hash = '#/';
      win.history.replaceState(win.history.state, '', url.toString());
    }
    current = builtRoute(parseRoute(win.location.hash));
    focusAfterLoad = drawn && focus;
    const here = win.location.hash;
    // R5a.2-1: a hand-over is for its own route only; any other screen drops it.
    if (handOver && handOver.hash !== here) handOver = null;
    // D-135: the "copy not made" sentence is for the editors the sign-in leads to; any other screen ends it.
    if (current.name !== 'edit') copyNotice = null;
    // M5b-D1 (R5b.1-2): a copy waits for one sign-in. Signed in, it is kept only on its own deck's page (where "Try again"
    // after a failed read can still make it); any other screen ends it, so nothing is copied later without a press.
    const waiting = person ? pendingCopy.get() : null;
    if (waiting && !(current.name === 'deck' && current.deck.kind === 'd' && current.deck.id === waiting)) pendingCopy.set(null);
    let node: HTMLElement;
    const loaded = (text: string, load: () => Promise<Screen | HTMLElement>) => {
      screen = loadingScreen(text, load, () => draw());
      return screen.node;
    };
    /** The signed-in person's deck `id`, or a refusal that the screen words as "not in your decks". */
    const mine = async (id: string): Promise<SavedDeck> => {
      const d = decks ? await decks.get(id) : undefined;
      if (!d) throw new DeckRefusal('no_such_deck');
      return d;
    };
    // Manager's observation 3: a saved deck's routes, signed out, offer the same Sign in button as My decks.
    const signedOutMine = () => el('section', {}, el('h1', { tabindex: '-1' }, MESSAGES.myDecks), el('p', { class: 'notice' }, MESSAGES.mineSignedOut), el('div', { class: 'actions' }, button(MESSAGES.signIn, focusSignIn, { class: 'primary' })), el('p', { class: 'muted small' }, MESSAGES.adultsOnly));
    const notMine = (e: unknown) => {
      if (e instanceof DeckRefusal) return el('section', {}, el('h1', { tabindex: '-1' }, MESSAGES.deckNotYours), el('p', { class: 'link-row' }, el('a', { href: '#/mine', class: 'button' }, MESSAGES.backToMine)));
      throw e;
    };
    const clipboard = () => deps.clipboard?.() ?? win.navigator.clipboard ?? null;
    const r = current;
    if (!personKnown && personOnly(r)) node = el('section', {}, el('h1', { tabindex: '-1' }, r.name === 'data' ? MESSAGES.dataHeading : r.name === 'admin' ? MESSAGES.adminHeading : MESSAGES.myDecks), el('p', { role: 'status' }, MESSAGES.checkingSignIn));
    else if (r.name === 'home') node = homeScreen(go, signInFailed);
    else if (r.name === 'make') {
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
        signIn: focusSignIn,
        note: (text) => void (handOver = text ? { hash: '#/edit/new', person: person?.id ?? null, note: text } : null),
        setTimeout: deps.setTimeout ?? ((fn: () => void, ms: number) => win.setTimeout(fn, ms)),
        clearTimeout: deps.clearTimeout ?? ((h: unknown) => win.clearTimeout(h as number)),
        now: deps.date,
        track,
      });
      node = screen.node;
    } else if (r.name === 'mine') {
      screen = libraryScreen({ doc, go, repo: decks, saver, signIn: focusSignIn, when: deps.when, clipboard: clipboard() });
      node = screen.node;
    } else if (r.name === 'data') {
      const control = deps.accountControl;
      const shown = person;
      // The farewell is for the signed-out page (R5a.1-5). "Sign in again" says it before its sign-out, so it waits for
      // the sign-out's draw (R5a.2-3); after a deletion the sign-out has come first, so it is drawn at once.
      const onDone = (message: string) => {
        if (current.name !== 'data') return;
        handOver = { hash: here, person: null, note: message };
        if (!person) draw(false);
      };
      screen = dataScreen({ doc, repo: decks, signIn: focusSignIn, download: deps.download ?? ((name, text) => downloadText(win, name, text)), accountControl: control && shown ? () => control(onDone, shown.id) : null, note: take(here)?.note ?? null });
      node = screen.node;
    } else if (r.name === 'edit' && r.id === 'new') {
      screen = editorScreen({ doc, go, drafts, note: take(here)?.note ?? null, notice: noticeHere(), actions: deps.deckActions ?? editorActions(null), resume: person ? drafts.pending() : null, clipboard: clipboard() });
      node = screen.node;
    } else if (r.name === 'edit') {
      const id = r.id;
      node = !decks
        ? signedOutMine()
        : loaded(MESSAGES.loadingDeck, () =>
            mine(id).then((d) => {
              // A saved deck's edits live in this page until it is saved again; the tab's draft is the unsaved deck's.
              const page = pageStorage();
              const store = new DraftStore(() => page);
              store.set({ title: d.title, topic: d.topic, cards: d.cards, source: d.source });
              // Used up only by a load that worked, so "Try again" after a lost read still shows it (R5a.2-1).
              const h = take(here);
              return editorScreen({ doc, go, drafts: store, note: h?.note ?? null, notice: noticeHere(), actions: deps.deckActions ?? editorActions(id), saved: d, firstOutcome: h?.outcome ?? null, clipboard: clipboard() });
            }, notMine),
          );
    } else if ((r.name === 'deck' || r.name === 'mode') && r.deck.kind === 'mine') {
      const ref = r.deck;
      node = !decks ? signedOutMine() : loaded(MESSAGES.openingDeck, () => mine(ref.id).then((d) => (r.name === 'deck' ? deckScreen(ref, playOf(d), go) : modeScreen(ref, r.mode, playOf(d))), notMine));
    } else if ((r.name === 'deck' || r.name === 'mode') && r.deck.kind === 'd') {
      const ref = r.deck;
      const pub = deps.publicDecks ?? null;
      // AC-64: one `shared_deck` call opens the page; AC-67: a hidden deck and a missing one each say so.
      if (!pub) current = { name: 'notFound' };
      node = !pub
        ? notFoundScreen()
        : loaded(MESSAGES.openingDeck, () =>
            pub.shared(ref.id).then((v) => {
              // R5b.1-2: a copy waiting for a deck that is now hidden or gone ends at its read, signed in or not; after a
              // failed read it waits on,
              // so "Try again" can still make it.
              if (v.status !== 'ok' && pendingCopy.get() === ref.id) pendingCopy.set(null);
              if (v.status !== 'ok') return sharedGoneScreen(v.status);
              if (r.name === 'mode') return modeScreen(ref, r.mode, playShared(v));
              const resumeCopy = !!person && pendingCopy.get() === ref.id;
              return sharedScreen(v, {
                code: ref.id,
                go,
                copy: (at) => copyShared(ref.id, at),
                report: async (reason, note) => {
                  const answer = await pub.report(ref.id, reporter.get(), reason, note);
                  if (answer === 'sent') track('report_sent');
                  return answer;
                },
                reported,
                resumeCopy,
                // R5b.2-3: the copy's answer was for the person who pressed it; a change of person clears it.
                onPersonChange: (fn) => {
                  personListeners.add(fn);
                  return () => personListeners.delete(fn);
                },
              });
            }),
          );
    } else if (r.name === 'privacy') node = privacyScreen();
    else if (r.name === 'admin') {
      // AC-71: signed out, nothing is called; signed in, the panel's first call decides.
      const api = person ? (deps.adminFor?.(person) ?? null) : null;
      screen = lazy('admin', (m) => m.adminScreen({ api, when: deps.when }));
      node = screen.node;
    } else if (r.name === 'deck' || r.name === 'mode') {
      const deck = deckOf(r.deck);
      if (!deck) {
        current = { name: 'notFound' };
        node = notFoundScreen();
      } else if (r.name === 'deck') node = deckScreen(r.deck, deck, go);
      else {
        screen = modeScreen(r.deck, r.mode, deck);
        node = screen.node;
      }
    } else node = notFoundScreen();
    main.replaceChildren(node);
    screen?.mounted?.();
    // The new screen's heading takes the focus, so a screen reader starts there; the first load keeps it on the page.
    if (drawn && focus) (main.querySelector<HTMLElement>('[data-autofocus]') ?? main.querySelector<HTMLElement>('h1'))?.focus();
    drawn = true;
    doc.title = MESSAGES.appName;
  }

  // Back from Google's sign-in (`/?code=...`, without the route) with a Save waiting: the editor (AC-61).
  if (drafts.pending() && new URLSearchParams(win.location.search).has('code') && builtRoute(parseRoute(win.location.hash)).name === 'home') {
    win.history.replaceState(win.history.state, '', '#/edit/new');
  } else if (pendingCopy.get() && new URLSearchParams(win.location.search).has('code') && builtRoute(parseRoute(win.location.hash)).name === 'home') {
    // Back from Google's sign-in with a copy waiting: the shared deck, which makes it (AC-68).
    win.history.replaceState(win.history.state, '', `#/d/${pendingCopy.get()}`);
  }
  const onHash = () => draw();
  win.addEventListener('hashchange', onHash);
  draw();
  return {
    route: () => current,
    dispose() {
      screen?.dispose();
      win.removeEventListener('hashchange', onHash);
    },
  };
}

/** What one screen hands to the next draw of one route, for one person (R5a.2-1). */
interface HandOver {
  hash: string;
  person: string | null;
  note?: string | null;
  outcome?: Outcome | null;
}

/** A storage that lives in this page only (a saved deck's edits in its editor). */
function pageStorage(): DraftStorage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** Saves `text` as a file named `name` (My data's download). */
export function downloadText(win: Window, name: string, text: string): void {
  const url = (win as unknown as typeof globalThis).URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = win.document.createElement('a');
  a.href = url;
  a.download = name;
  a.hidden = true;
  win.document.body.append(a);
  a.click();
  a.remove();
  win.setTimeout(() => (win as unknown as typeof globalThis).URL.revokeObjectURL(url), 1000);
}

/** `screen.orientation.angle`, or the older `window.orientation`, or 0. */
export function screenAngleOf(win: Window): number {
  const a = (win.screen as unknown as { orientation?: { angle?: number } } | undefined)?.orientation?.angle;
  if (typeof a === 'number') return a;
  const old = (win as unknown as { orientation?: number }).orientation;
  return typeof old === 'number' ? ((old % 360) + 360) % 360 : 0;
}

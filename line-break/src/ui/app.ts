/**
 * The app shell: the router (hash routes, SPEC section 4) and the screens. The header with the name, the theme switch
 * and the sign-in slot is written statically in index.html (AC-32); this draws `main#main` for each route, and the
 * line about a save that did not reach the account (AC-52) just before it.
 *
 * Whose progress is shown comes from `ctx.cloud` (src/lib/cloud.ts). When the person changes, the screen is drawn
 * again from the new person's copy, so an open level loses the undo steps and the reveal of the person before
 * (AC-50); the focus stays where it was.
 */
import { parseRoute, type Route } from '../core/router';
import { levelById, WORLDS } from '../levels';
import { markTracked, standingOf, type Progress } from '../core/progress';
import { pageEvents, type PageEvents } from '../lib/analytics';
import { localStore, personKey, STORAGE_KEY, type Store } from '../lib/store';
import { httpAnswersApi, type AnswersApi } from '../lib/answers-api';
import { localDevice, type Device } from '../lib/device';
import type { AccountApi } from '../lib/account-api';
import { deleteAccountControl } from '../lib/account';
import { Cloud, localPending, type PendingStore } from '../lib/cloud';
import { RuleKeeper } from '../lib/rule-store';
import type { RuleApi } from '../lib/rule-api';
import { ClassKeeper } from '../lib/class-store';
import { httpClassApi, type ClassApi } from '../lib/class-api';
import type { TeachApi } from '../lib/teach-api';
import { Sound } from '../lib/sound';
import { storedSignIn } from '../lib/stored-session';
import { screenDrawn } from '../lib/first-paint';
import { mountClass, mountClassBar } from './class';
import { h } from './dom';
import { renderHome } from './home';
import { mountLevel } from './level';
import { renderAbout } from './about';
import { mountMe, tryAgainButton } from './me';
import { mountAdmin } from './admin';

export interface Ctx {
  /** The progress stored now, read again on every call, so a change from another tab is never missed (R1a.1-1). */
  readonly progress: () => Progress;
  /** Applies one change to the progress stored now and writes it back (null: no change). */
  readonly update: (change: (p: Progress) => Progress | null) => Progress;
  /** Whether stored progress could not be read at load (Home says so once). */
  readonly unreadable: boolean;
  /** Sends an event once per device (AC-36), once the deploy's tracker is there to take it (D-194). */
  readonly trackOnce: (event: string, name: 'level_start' | 'level_solved' | 'world_done', props: Record<string, string | number | boolean>) => void;
  /** After a level is solved: world_done when it was the world's last unsolved level. */
  readonly afterSolve: (levelId: string) => void;
  /** `/api/answers` (AC-15, AC-17). */
  readonly api: AnswersApi;
  /** The device id and the player hash made from it (AC-15). */
  readonly device: Device;
  /** Who is signed in, whose copy is shown, and the account's copy (AC-48 to AC-53). */
  readonly cloud: Cloud;
  /** "Delete my account" (the template's account.ts) for `#/me`; `onDone` gets the message to show after it. */
  readonly accountControl: (onDone: (message: string) => void) => HTMLElement;
  /** World 4's rule on the device and in the account (AC-65), and the device's recorded best (AC-67). */
  readonly rules: RuleKeeper;
  /** The class this browser joined (AC-69, AC-70). */
  readonly classes: ClassKeeper;
  /** A class member's calls, with the public key only (AC-69). */
  readonly classApi: ClassApi;
  /** The instructor's calls (AC-68, AC-71); null (the preview build) when nobody can sign in. */
  readonly teach: TeachApi | null;
  /** Optional sound (AC-74). */
  readonly sound: Sound;
  /** Random numbers for the offered nicknames. */
  readonly random: () => number;
  /**
   * The user id of a sign-in session this browser keeps, read from storage, or null. While the page shows nobody, a
   * kept session means that person's sign-in could not be checked at this load (M3-D2, R6.3-1).
   */
  readonly storedSignIn: () => string | null;
}

export interface CtxDeps {
  api?: AnswersApi;
  device?: Device;
  /** The signed-in person's calls; null (the preview build) when nobody can sign in. */
  account?: AccountApi | null;
  /** Where the person copies and the waiting saves are kept (default localStorage). */
  storage?: () => Storage | null;
  storeFor?: (userId: string) => Store;
  pending?: PendingStore;
  accountControl?: (onDone: (message: string) => void) => HTMLElement;
  /** The signed-in person's saved rule; null (the preview build) when nobody can sign in. */
  rules?: RuleApi | null;
  classApi?: ClassApi;
  teach?: TeachApi | null;
  sound?: Sound;
  random?: () => number;
  storedSignIn?: () => string | null;
  /** The page's one queue of events waiting for the deploy's tracker (D-194). */
  events?: PageEvents;
}

/** `store` is the signed-out copy; each signed-in person's copy is `storeFor(userId)`. */
export function makeCtx(store: Store, deps: CtxDeps = {}): Ctx {
  const loaded = store.load();
  const storage = deps.storage ?? (() => window.localStorage);
  const device = deps.device ?? localDevice(storage);
  const cloud = new Cloud({
    anon: store,
    storeFor: deps.storeFor ?? ((id) => localStore(storage, personKey(id))),
    pending: deps.pending ?? localPending(storage),
    account: deps.account ?? null,
    device,
  });
  // Made before the app listens to the cloud, so a change of person reaches the rule's copies before any screen draws.
  const rules = new RuleKeeper(storage, cloud, deps.rules ?? null);
  const signedInHere = deps.storedSignIn ?? storedSignIn(storage);
  const classes = new ClassKeeper(storage, cloud, () => void device.renew());
  const events = deps.events ?? pageEvents();
  // Each change of the person shown (a sign-in, a sign-out, another person), counted so that an event which waited for
  // the tracker is sent only while the person it was asked for is still the one shown (D-194, D-195).
  let changes = 0;
  cloud.on((e) => {
    if (e === 'person') changes += 1;
  });
  const ctx: Ctx = {
    storedSignIn: signedInHere,
    rules,
    classes,
    classApi: deps.classApi ?? httpClassApi(),
    teach: deps.teach ?? null,
    sound: deps.sound ?? new Sound(storage),
    random: deps.random ?? (() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32),
    api: deps.api ?? httpAnswersApi(),
    device,
    cloud,
    accountControl: deps.accountControl ?? ((onDone) => deleteAccountControl({ onDone })),
    progress: () => cloud.progress(),
    update: (change) => cloud.store().update(change),
    unreadable: loaded.unreadable,
    trackOnce: (event, name, props) => {
      // Marked as tracked only when a tracker is there to take it (D-194), in the copy of the person shown when it was
      // asked for. If the person shown changed while it waited (a sign-in, a sign-out, another person, also the same
      // person signing in again), it is sent for nobody and marked in no copy (D-195). The tracked list is checked as
      // stored at sending time, so another tab's send of the same event counts.
      const copy = cloud.store();
      const asked = changes;
      events.send(event, name, props, () => {
        if (changes !== asked) return false;
        let fresh = false;
        copy.update((p) => {
          const next = markTracked(p, event);
          fresh = next !== null;
          return next;
        });
        return fresh;
      });
    },
    afterSolve: (levelId) => {
      const level = levelById(levelId);
      const world = level && WORLDS.find((w) => w.number === level.world);
      if (!world) return;
      const progress = ctx.progress();
      if (world.levels.every((l) => standingOf(l, progress.levels[l.id]).kind === 'solved'))
        ctx.trackOnce(`world_done:${world.number}`, 'world_done', { world: world.number });
    },
  };
  const afterSolve = ctx.afterSolve;
  // A signed-in solve goes to the account (AC-52).
  (ctx as { afterSolve: Ctx['afterSolve'] }).afterSolve = (levelId) => {
    afterSolve(levelId);
    if (cloud.person()) void cloud.sync();
  };
  return ctx;
}

/**
 * `#/rules` (AC-65): World 4's screen and its ten paragraphs are loaded only when it opens, so the other screens do not
 * carry them. Until they arrive it says "Loading World 4"; if they do not, it says so with "Try again".
 */
export function mountLazyRules(main: HTMLElement, ctx: Ctx, win: Window = window, load: () => Promise<typeof import('./rules')> = () => import('./rules')): Screen {
  let inner: Screen | null = null;
  let gone = false;
  const section = h('section', { class: 'screen loading', 'aria-labelledby': 'rules-title' }, h('h1', { id: 'rules-title', tabindex: '-1' }, 'World 4: Write the rule'));
  const status = h('p', { role: 'status' }, 'Loading World 4.');
  section.append(status);
  main.replaceChildren(section);
  const attempt = () => {
    status.textContent = 'Loading World 4.';
    load().then(
      (m) => {
        if (gone) return;
        const hadFocus = section.contains(win.document.activeElement);
        inner = m.mountRules(main, ctx);
        if (hadFocus) (main.querySelector('h1') as HTMLElement | null)?.focus();
      },
      () => {
        if (gone) return;
        const again = h('button', { type: 'button', class: 'button' }, 'Try again');
        again.addEventListener('click', () => {
          again.remove();
          attempt();
        });
        status.textContent = 'World 4 did not load. Check your connection and try again.';
        section.append(again);
      },
    );
  };
  attempt();
  return {
    sync: () => inner?.sync(),
    destroy: () => {
      gone = true;
      inner?.destroy();
    },
  };
}

/**
 * `#/teach` (AC-68, AC-71): the instructor's screen, with World 4's paragraphs for its table, is loaded only when it
 * opens. Until it arrives it says "Loading"; if it does not, it says so with "Try again".
 */
export function mountLazyTeach(main: HTMLElement, ctx: Ctx, classId: string | undefined, win: Window = window, load: () => Promise<typeof import('./teach')> = () => import('./teach')): Screen {
  let inner: Screen | null = null;
  let gone = false;
  const section = h('section', { class: 'screen loading', 'aria-labelledby': 'teach-title' }, h('h1', { id: 'teach-title', tabindex: '-1' }, 'Loading'));
  const status = h('p', { role: 'status' }, 'Loading');
  section.append(status);
  main.replaceChildren(section);
  const attempt = () => {
    status.textContent = 'Loading';
    load().then(
      (m) => {
        if (gone) return;
        const hadFocus = section.contains(win.document.activeElement);
        inner = m.mountTeach(main, ctx, classId, win);
        if (hadFocus) (main.querySelector('h1') as HTMLElement | null)?.focus();
      },
      () => {
        if (gone) return;
        const again = h('button', { type: 'button', class: 'button' }, 'Try again');
        again.addEventListener('click', () => {
          again.remove();
          attempt();
        });
        status.textContent = 'This page did not load. Check your connection and try again.';
        section.append(again);
      },
    );
  };
  attempt();
  return {
    sync: () => inner?.sync(),
    destroy: () => {
      gone = true;
      inner?.destroy();
    },
  };
}

export function renderNotFound(): HTMLElement {
  return h('section', { class: 'screen notfound', 'aria-labelledby': 'nf-title' },
    h('h1', { id: 'nf-title', tabindex: '-1' }, 'That page is not here'),
    h('p', {}, 'The address may be mistyped, or the level may have moved.'),
    h('p', {}, h('a', { href: '#/', class: 'button primary' }, 'Back to the levels')),
  );
}

export interface App {
  readonly route: () => Route;
  readonly destroy: () => void;
}

/** An open screen that keeps state: `sync` takes the progress as stored now, `destroy` ends it. */
export interface Screen {
  readonly sync: () => void;
  readonly destroy: () => void;
}

const TITLES: Record<Route['name'], string> = {
  home: 'Line Break',
  level: 'Level · Line Break',
  about: 'About · Line Break',
  me: 'Your progress · Line Break',
  // "Admin" only once the admin lists have arrived (src/ui/admin.ts): for anyone else it is the not-found screen (R3.1-8).
  admin: 'Not here · Line Break',
  rules: 'World 4: Write the rule · Line Break',
  teach: 'Teach · Line Break',
  class: 'Class · Line Break',
  notfound: 'Not here · Line Break',
};

/**
 * Until the sign-in state is known every screen but the static home says "Loading" (R3.1-2). That normally takes a
 * moment; with a kept session whose refresh cannot reach the server (offline, the auth host down) the library retries
 * for up to about half a minute (M3-D2). After LOADING_SLOW_MS, or at once when the browser says it is offline, the
 * screen says why and offers "Try again" (AC-77).
 */
export const LOADING_SLOW_MS = 8_000;
export const LOADING_SLOW =
  'Still checking your sign-in. The connection may be down: the game opens as soon as the check ends, and your progress in this browser is kept.';

export const NOT_SAVED = 'Not saved to your account yet.';
export const SAVING = 'Saving to your account.';

/** Draws the current route into `main` and follows the hash from then on. */
export function mountApp(main: HTMLElement, ctx: Ctx, win: Window = window): App {
  let current: Route = { name: 'home' };
  let screen: Screen | null = null;
  let first = true;
  const cloud = ctx.cloud;

  // The line for a save that did not reach the account (AC-52), one live region for the page's life.
  const note = h('div', { class: 'sync-note', role: 'status' });
  main.before(note);
  // The class this browser is in, on every screen (AC-69).
  const classBar = h('div', { class: 'class-bar', role: 'region', 'aria-label': 'Class' });
  main.before(classBar);
  const offClassBar = mountClassBar(classBar, ctx);
  // The line and its button stay the same elements while a retry runs, so the keyboard focus stays on "Try again"
  // (R3.1-7); when the save lands and the line goes, the focus moves to the screen's heading.
  const words = win.document.createTextNode(NOT_SAVED);
  const again = h('button', { type: 'button', class: 'button small', 'aria-disabled': 'false' }, 'Try again');
  let retrying = false;
  again.addEventListener('click', () => {
    if (again.getAttribute('aria-disabled') === 'true') return;
    retrying = true;
    void cloud.sync();
  });
  const line = h('p', {}, words, ' ', again);
  const drawNote = () => {
    const status = cloud.status();
    if (status !== 'syncing') retrying = false;
    const show = !!cloud.person() && (status === 'failed' || (status === 'syncing' && retrying));
    if (!show) {
      const hadFocus = note.contains(win.document.activeElement);
      note.replaceChildren();
      note.hidden = true;
      if (hadFocus) (main.querySelector('h1') as HTMLElement | null)?.focus();
      return;
    }
    words.data = status === 'failed' ? NOT_SAVED : SAVING;
    again.setAttribute('aria-disabled', String(status !== 'failed'));
    note.hidden = false;
    if (line.parentNode !== note) note.replaceChildren(line);
  };

  let drawn = false;
  /** Whose copy the screen shows: undefined until the sign-in state is known, null for nobody. */
  let shown: string | null | undefined;
  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  const stopSlow = () => {
    if (slowTimer !== null) clearTimeout(slowTimer);
    slowTimer = null;
  };
  /** The loading screen's second sentence and its way on (M3-D2, AC-77). */
  const showSlow = () => {
    slowTimer = null;
    if (cloud.isKnown() || main.querySelector('.loading-slow')) return;
    const again = tryAgainButton();
    const box = h('div', { class: 'note loading-slow', role: 'status' }, h('p', {}, LOADING_SLOW), again);
    (main.querySelector('section') ?? main).append(box);
  };
  const draw = (focus = true) => {
    current = parseRoute(win.location.hash);
    screen?.destroy();
    screen = null;
    stopSlow();
    // Until the sign-in state is known, nothing is drawn from a copy, written or tracked (R3.1-2, D-82): a signed-in
    // player's first draw would otherwise come from the signed-out copy. The static first screen stays on the home
    // route; any other route says "Loading".
    if (!cloud.isKnown()) {
      win.document.title = current.name === 'level' ? `${levelById(current.id)?.title ?? 'Level'} · Line Break` : TITLES[current.name];
      if (current.name !== 'home' || !main.querySelector('h1'))
        main.replaceChildren(h('section', { class: 'screen loading', 'aria-labelledby': 'loading-title' }, h('h1', { id: 'loading-title', tabindex: '-1' }, 'Loading'), h('p', { role: 'status' }, 'Loading')));
      if (win.navigator?.onLine === false) showSlow();
      else slowTimer = setTimeout(showSlow, LOADING_SLOW_MS);
      return;
    }
    drawn = true;
    shown = cloud.person()?.id ?? null;
    main.replaceChildren();
    if (current.name === 'home') main.append(renderHome(ctx));
    else if (current.name === 'about') main.append(renderAbout());
    else if (current.name === 'me') screen = mountMe(main, ctx);
    else if (current.name === 'admin') screen = mountAdmin(main, ctx);
    else if (current.name === 'rules') screen = mountLazyRules(main, ctx, win);
    else if (current.name === 'teach') screen = mountLazyTeach(main, ctx, current.classId, win);
    else if (current.name === 'class') screen = mountClass(main, current.code, ctx);
    else if (current.name === 'level') {
      const level = levelById(current.id);
      if (level) screen = mountLevel(main, level, ctx);
    } else main.append(renderNotFound());
    win.document.title = current.name === 'level' ? `${levelById(current.id)?.title ?? 'Level'} · Line Break` : TITLES[current.name];
    // After the first screen, a new screen takes the focus at its heading, so a keyboard or screen reader user starts there.
    if (!first && focus) (main.querySelector('h1') as HTMLElement | null)?.focus();
    if (focus) win.scrollTo?.(0, 0);
    first = false;
    // The account's data requests may start once this screen is painted (src/lib/first-paint.ts).
    screenDrawn(win);
  };
  // The progress changed (another tab, or the account): the home list is drawn again, keeping the focus on the same
  // link, and an open screen takes the stored state.
  const follow = () => {
    // Before the sign-in state is known nothing is drawn from a copy, also not on another tab's change (R3.2-6).
    if (!cloud.isKnown()) return;
    if (screen) {
      screen.sync();
      return;
    }
    if (current.name !== 'home') return;
    const focused = win.document.activeElement;
    const href = focused instanceof HTMLAnchorElement && main.contains(focused) ? focused.getAttribute('href') : null;
    const sameHref = () => [...main.querySelectorAll<HTMLElement>(`a[href="${href}"]`)];
    const nth = href ? sameHref().indexOf(focused as HTMLElement) : -1;
    main.replaceChildren(renderHome(ctx));
    if (href) {
      const links = sameHref();
      (links[nth] ?? links[0])?.focus();
    }
  };
  // The browser sends this event to every other tab (R1a.1-1): the signed-out copy, or the signed-in person's.
  const onStorage = (e: StorageEvent) => {
    // Another tab joined or left a class.
    if (ctx.classes.isKey(e.key)) ctx.classes.changed();
    const person = cloud.person();
    if (e.key !== null && e.key !== (person ? personKey(person.id) : STORAGE_KEY)) return;
    follow();
  };
  const off = cloud.on((e) => {
    if (e === 'person') {
      const into = cloud.person()?.id ?? null;
      // From nobody to a person, the open level or home takes the merged copy in place (a reveal stays: it is this
      // person's own now, R3.1-10); any other change draws the screen again, so nothing of the person before stays.
      if (drawn && shown === null && into && (current.name === 'level' || current.name === 'home')) {
        shown = into;
        follow();
      } else draw(false);
      drawNote();
    } else if (e === 'known') {
      if (!drawn || current.name === 'me' || current.name === 'admin' || current.name === 'teach') draw(false);
    } else if (e === 'progress') follow();
    else {
      drawNote();
      screen?.sync();
    }
  });
  const onHash = () => draw();
  win.addEventListener('hashchange', onHash);
  win.addEventListener('storage', onStorage);
  draw();
  drawNote();
  return {
    route: () => current,
    destroy: () => {
      off();
      stopSlow();
      win.removeEventListener('hashchange', onHash);
      win.removeEventListener('storage', onStorage);
      screen?.destroy();
      note.remove();
      offClassBar();
      classBar.remove();
    },
  };
}

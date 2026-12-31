/**
 * The app shell: the router (hash routes, SPEC section 4) and the screens. The header with the name and the theme
 * switch is written statically in index.html (AC-32); this draws `main#main` for each route.
 */
import { parseRoute, type Route } from '../core/router';
import { levelById, WORLDS } from '../levels';
import { markTracked, standingOf, type Progress } from '../core/progress';
import { pageEvents, type PageEvents } from '../lib/analytics';
import { STORAGE_KEY, type Store } from '../lib/store';
import { httpAnswersApi, type AnswersApi } from '../lib/answers-api';
import { localDevice, type Device } from '../lib/device';
import { h } from './dom';
import { renderHome } from './home';
import { mountLevel, type LevelScreen } from './level';
import { renderAbout } from './about';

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
}

export function makeCtx(store: Store, deps: { api?: AnswersApi; device?: Device; events?: PageEvents } = {}): Ctx {
  const loaded = store.load();
  const events = deps.events ?? pageEvents();
  const ctx: Ctx = {
    api: deps.api ?? httpAnswersApi(),
    device: deps.device ?? localDevice(),
    progress: () => store.load().progress,
    update: (change) => store.update(change),
    unreadable: loaded.unreadable,
    trackOnce: (event, name, props) => {
      // Marked as tracked only when a tracker is there to take it (D-194). The tracked list is checked as stored
      // then, so another tab's send of the same event counts.
      events.send(event, name, props, () => {
        let fresh = false;
        store.update((p) => {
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
  return ctx;
}

function renderNotFound(): HTMLElement {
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

/** Draws the current route into `main` and follows the hash from then on. */
export function mountApp(main: HTMLElement, ctx: Ctx, win: Window = window): App {
  let current: Route = { name: 'home' };
  let screen: LevelScreen | null = null;
  let first = true;

  const draw = () => {
    current = parseRoute(win.location.hash);
    screen?.destroy();
    screen = null;
    main.replaceChildren();
    if (current.name === 'home') main.append(renderHome(ctx));
    else if (current.name === 'about') main.append(renderAbout());
    else if (current.name === 'level') {
      const level = levelById(current.id);
      if (level) screen = mountLevel(main, level, ctx);
    } else main.append(renderNotFound());
    const title = current.name === 'level' ? `${levelById(current.id)?.title ?? 'Level'} · Line Break` : current.name === 'about' ? 'About · Line Break' : current.name === 'notfound' ? 'Not here · Line Break' : 'Line Break';
    win.document.title = title;
    // After the first screen, a new screen takes the focus at its heading, so a keyboard or screen reader user starts there.
    if (!first) (main.querySelector('h1') as HTMLElement | null)?.focus();
    first = false;
    win.scrollTo?.(0, 0);
  };
  // Another tab changed the progress (R1a.1-1): the home list is drawn again, keeping the focus on the same link, and
  // an open level takes the stored state of its own level. The browser sends this event to every other tab.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== STORAGE_KEY) return;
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
  win.addEventListener('hashchange', draw);
  win.addEventListener('storage', onStorage);
  draw();
  return {
    route: () => current,
    destroy: () => {
      win.removeEventListener('hashchange', draw);
      win.removeEventListener('storage', onStorage);
      screen?.destroy();
    },
  };
}

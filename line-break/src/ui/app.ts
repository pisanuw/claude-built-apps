/**
 * The app shell: the router (hash routes, SPEC section 4) and the screens. The header with the name and the theme
 * switch is written statically in index.html (AC-32); this draws `main#main` for each route.
 */
import { parseRoute, type Route } from '../core/router';
import { levelById, WORLDS } from '../levels';
import { markTracked, standingOf, type Progress } from '../core/progress';
import { track } from '../lib/analytics';
import type { Store } from '../lib/store';
import { h } from './dom';
import { renderHome } from './home';
import { mountLevel } from './level';
import { renderAbout } from './about';

export interface Ctx {
  readonly progress: () => Progress;
  readonly save: (p: Progress) => void;
  /** Whether stored progress could not be read at load (Home says so once). */
  readonly unreadable: boolean;
  /** Sends an event once per device (AC-36). */
  readonly trackOnce: (event: string, name: 'level_start' | 'level_solved' | 'world_done', props: Record<string, string | number | boolean>) => void;
  /** After a level is solved: world_done when it was the world's last unsolved level. */
  readonly afterSolve: (levelId: string) => void;
}

export function makeCtx(store: Store): Ctx {
  const loaded = store.load();
  let progress = loaded.progress;
  const ctx: Ctx = {
    progress: () => progress,
    save: (p) => {
      progress = p;
      store.save(p);
    },
    unreadable: loaded.unreadable,
    trackOnce: (event, name, props) => {
      const next = markTracked(progress, event);
      if (!next) return;
      ctx.save(next);
      track(name, props);
    },
    afterSolve: (levelId) => {
      const level = levelById(levelId);
      const world = level && WORLDS.find((w) => w.number === level.world);
      if (!world) return;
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
  let cleanup: (() => void) | null = null;
  let first = true;

  const draw = () => {
    current = parseRoute(win.location.hash);
    cleanup?.();
    cleanup = null;
    main.replaceChildren();
    if (current.name === 'home') main.append(renderHome(ctx));
    else if (current.name === 'about') main.append(renderAbout());
    else if (current.name === 'level') {
      const level = levelById(current.id);
      if (level) cleanup = mountLevel(main, level, ctx);
    } else main.append(renderNotFound());
    const title = current.name === 'level' ? `${levelById(current.id)?.title ?? 'Level'} · Line Break` : current.name === 'about' ? 'About · Line Break' : current.name === 'notfound' ? 'Not here · Line Break' : 'Line Break';
    win.document.title = title;
    // After the first screen, a new screen takes the focus at its heading, so a keyboard or screen reader user starts there.
    if (!first) (main.querySelector('h1') as HTMLElement | null)?.focus();
    first = false;
    win.scrollTo?.(0, 0);
  };
  win.addEventListener('hashchange', draw);
  draw();
  return {
    route: () => current,
    destroy: () => {
      win.removeEventListener('hashchange', draw);
      cleanup?.();
    },
  };
}

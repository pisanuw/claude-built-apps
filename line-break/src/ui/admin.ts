/**
 * `#/admin` (AC-54): for a HintWise admin, the people who signed in, newest first (email, name, first and last seen);
 * the answers and players of each level key `admin_stats` lists, then one line for the other keys; and the totals
 * (answers in all, today's, class answers, classes and members). Loading, empty ("Nobody has signed in yet.") and
 * error states are in words. For anyone else, signed in or not, it is the "That page is not here" screen, and no
 * page links to it.
 */
import type { AdminStats, AdminUser } from '../lib/account-api';
import { renderNotFound, type Ctx, type Screen } from './app';
import { h } from './dom';
import { numText } from './level';

export const NOBODY = 'Nobody has signed in yet.';
export const ADMIN_FAILED = 'The admin figures could not be loaded. Try again.';
/** A read that has not answered by then is said as failed, with "Try again" (Manager m7, Observation 4). */
export const ADMIN_TIMEOUT_MS = 15_000;

/** A time from the database as "2026-12-28 14:05 UTC" (or the text as it came when it is not a time). */
export function utcText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function peopleTable(users: readonly AdminUser[]): HTMLElement {
  if (users.length === 0) return h('p', {}, NOBODY);
  const head = h('tr', {}, ...['Email', 'Name', 'First seen', 'Last seen'].map((t) => h('th', { scope: 'col' }, t)));
  const rows = users.map((u) => h('tr', {}, h('td', {}, u.email ?? '—'), h('td', {}, u.display_name ?? '—'), h('td', {}, utcText(u.first_seen)), h('td', {}, utcText(u.last_seen))));
  return h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'People, scrolls sideways' }, h('table', { class: 'admin-table' }, h('caption', { class: 'sr-only' }, 'People, newest first'), h('thead', {}, head), h('tbody', {}, ...rows)));
}

function statsPart(s: AdminStats): HTMLElement[] {
  const keys =
    s.keys.length === 0
      ? h('p', {}, 'No answers yet.')
      : h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Answers by level key, scrolls sideways' },
          h('table', { class: 'admin-table' },
            h('caption', { class: 'sr-only' }, 'Answers by level key, most first'),
            h('thead', {}, h('tr', {}, ...['Level key', 'Answers', 'Players'].map((t) => h('th', { scope: 'col' }, t)))),
            h('tbody', {}, ...s.keys.map((k) => h('tr', {}, h('td', {}, h('code', {}, k.level_key)), h('td', { class: 'num' }, numText(k.rows)), h('td', { class: 'num' }, numText(k.players))))),
          ),
        );
  return [
    h('h2', {}, 'Answers by level'),
    keys,
    h('p', {}, `Other keys: ${numText(s.other_keys)} keys with ${numText(s.other_rows)} answers.`),
    h('h2', {}, 'Totals'),
    h('ul', { class: 'totals' },
      h('li', {}, `Answers in all: ${numText(s.total_rows)}`),
      h('li', {}, `Answers and class answers today (UTC): ${numText(s.today_rows)}`),
      h('li', {}, `Class answers in all: ${numText(s.class_rows)}`),
      h('li', {}, `Classes: ${numText(s.classes)}`),
      h('li', {}, `Class members: ${numText(s.members)}`),
    ),
  ];
}

export function mountAdmin(main: HTMLElement, ctx: Ctx): Screen {
  const cloud = ctx.cloud;
  let closed = false;
  const loading = () => main.replaceChildren(h('section', { class: 'screen admin', 'aria-labelledby': 'admin-title' }, h('h1', { id: 'admin-title', tabindex: '-1' }, 'Loading'), h('p', { role: 'status' }, 'Loading')));
  const person = cloud.person();
  const account = cloud.account;
  if (cloud.isKnown() && (!person || !account)) {
    main.replaceChildren(renderNotFound());
    return { sync: () => undefined, destroy: () => undefined };
  }
  // The heading that had the focus (the route was opened from a link) hands it on to the heading that replaces it.
  const headingFocused = () => document.activeElement === main.querySelector('h1');
  loading();
  if (!person || !account) return { sync: () => undefined, destroy: () => undefined };

  const load = async (again: boolean) => {
    loading();
    if (again) (main.querySelector('h1') as HTMLElement).focus();
    let users: Awaited<ReturnType<typeof account.adminUsers>>;
    let stats: Awaited<ReturnType<typeof account.adminStats>>;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), ADMIN_TIMEOUT_MS);
      });
      [users, stats] = await Promise.race([Promise.all([account.adminUsers(), account.adminStats()]), late]);
    } catch {
      if (closed) return;
      const focus = headingFocused();
      const retry = h('button', { type: 'button', class: 'button' }, 'Try again');
      retry.addEventListener('click', () => void load(true));
      main.replaceChildren(h('section', { class: 'screen admin', 'aria-labelledby': 'admin-title' }, h('h1', { id: 'admin-title', tabindex: '-1' }, 'Could not load this page'), h('p', {}, ADMIN_FAILED), h('p', {}, retry)));
      if (focus) (main.querySelector('h1') as HTMLElement).focus();
      return;
    } finally {
      clearTimeout(timer);
    }
    if (closed) return;
    const focus = headingFocused();
    if (users === 'not_admin' || stats === 'not_admin') {
      main.replaceChildren(renderNotFound());
      if (focus) (main.querySelector('h1') as HTMLElement).focus();
      return;
    }
    // A way on from every state, the empty one included (AC-77): the figures read again.
    const refresh = h('button', { type: 'button', class: 'button' }, 'Refresh');
    refresh.addEventListener('click', () => void load(true));
    main.replaceChildren(
      h('section', { class: 'screen admin', 'aria-labelledby': 'admin-title' },
        h('h1', { id: 'admin-title', tabindex: '-1' }, 'Admin'),
        h('p', {}, refresh),
        h('h2', {}, `People (${numText(users.length)})`),
        peopleTable(users),
        ...statsPart(stats),
      ),
    );
    main.ownerDocument.title = 'Admin · Line Break';
    if (focus) (main.querySelector('h1') as HTMLElement).focus();
  };
  void load(false);
  return {
    sync: () => undefined,
    destroy: () => {
      closed = true;
    },
  };
}

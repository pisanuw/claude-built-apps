/**
 * The admin page (`#/admin`; SPEC section 4, screen 5; AC-34, milestone 5): for a HintWise admin (`is_admin()`), the
 * people who signed in, from `admin_users()`: email, display name, first and last seen, how many arrangements they
 * saved, and the highest count among them, which the page computes from the cards. Anyone else sees "Not found", and
 * the page asks the database for no list. Every name and email goes in as text.
 */
import type { AccountData, AdminUser } from '../lib/account-data';
import { countComparisons } from '../core/sort';
import { el } from './dom';
import { ADMIN, BACK_TO_WORKSHOP, dateTimeText, NAV_MORE } from './states';

/**
 * Whether the person on the page is an admin: not known yet, no, yes (with their data), or not known because the
 * question could not be asked (`is_admin()` or the account itself could not be reached; AC-35), with a way to ask again.
 */
export type AdminAccess = { kind: 'checking' } | { kind: 'no' } | { kind: 'yes'; data: AccountData } | { kind: 'error'; retry: () => void };

export interface AdminView {
  destroy(): void;
}

const back = () => el('nav', { class: 'more', 'aria-label': NAV_MORE }, el('a', { href: '#/' }, BACK_TO_WORKSHOP));

/** The highest count among a person's arrangements, or '' when they saved none. */
export const highestCount = (cards: number[][]): string => (cards.length ? String(Math.max(...cards.map((c) => countComparisons(c)))) : '');

export function mountAdmin(main: HTMLElement, access: AdminAccess): AdminView {
  let live = true;
  // The heading takes the focus when a press's button goes away (a "Try again"), so it never falls to the page's top.
  const heading = (text: string) => el('h2', { id: 'admin-title', tabindex: '-1' }, text);
  if (access.kind !== 'yes') {
    if (access.kind === 'checking') main.replaceChildren(heading(ADMIN.title), el('p', { role: 'status', id: 'admin-status' }, ADMIN.loading));
    else if (access.kind === 'error') {
      const retry = el('button', { type: 'button' }, ADMIN.tryAgain);
      retry.addEventListener('click', () => access.retry());
      main.replaceChildren(heading(ADMIN.title), el('p', { role: 'status', id: 'admin-status' }, ADMIN.error), el('div', { class: 'admin-list' }, retry), back());
    } else main.replaceChildren(heading(ADMIN.notFound), el('p', {}, ADMIN.notFoundText), back());
    return { destroy: () => undefined };
  }
  const title = heading(ADMIN.title);
  const status = el('p', { role: 'status', id: 'admin-status' });
  const box = el('div', { class: 'admin-list' });
  main.replaceChildren(title, status, box, back());

  function table(users: AdminUser[]): HTMLTableElement {
    return el(
      'table',
      { class: 'admin-table' },
      el('caption', { class: 'visually-hidden' }, ADMIN.tableName),
      el('thead', {}, el('tr', {}, ...ADMIN.columns.map((c) => el('th', { scope: 'col' }, c)))),
      el(
        'tbody',
        {},
        ...users.map((u) =>
          el(
            'tr',
            {},
            el('td', { class: 'email' }, u.email),
            el('td', {}, u.display_name ?? ''),
            el('td', {}, u.first_seen ? dateTimeText(u.first_seen) : ''),
            el('td', {}, u.last_seen ? dateTimeText(u.last_seen) : ''),
            el('td', { class: 'num' }, String(u.cards.length)),
            el('td', { class: 'num' }, highestCount(u.cards)),
          ),
        ),
      ),
    );
  }

  function load(data: AccountData): void {
    const hadFocus = box.contains(document.activeElement);
    status.textContent = ADMIN.loading;
    box.replaceChildren();
    if (hadFocus) title.focus();
    data.adminUsers().then(
      (users) => {
        if (!live) return;
        status.textContent = users.length ? '' : ADMIN.empty;
        box.replaceChildren(...(users.length ? [table(users)] : []));
        // The table may be wider than a phone: its box scrolls, and is a named region the keyboard can reach.
        if (users.length) Object.entries({ role: 'region', 'aria-label': ADMIN.tableName, tabindex: '0' }).forEach(([k, v]) => box.setAttribute(k, v));
      },
      () => {
        if (!live) return;
        status.textContent = ADMIN.error;
        const retry = el('button', { type: 'button' }, ADMIN.tryAgain);
        retry.addEventListener('click', () => load(data));
        box.replaceChildren(retry);
      },
    );
  }

  load(access.data);
  return {
    destroy: () => {
      live = false;
    },
  };
}

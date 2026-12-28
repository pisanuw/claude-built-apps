/**
 * Admin, `#/admin` (AC-37): for a HintWise admin, the people who signed in to the app (email, name, first seen, last
 * seen, cases solved), newest first by first seen, at most 2,000, as `admin_users()` returns them. Anyone else reads
 * "This page is for HintWise admins" and nothing of anyone; signed out, no call is made. Linked from nowhere.
 */
import { CASES } from '../core/cases';
import { ACCOUNT_TEXT, ADMIN_TEXT } from '../core/messages';
import type { AdminAnswer } from '../lib/account-api';
import type { Account } from './account';
import { el } from './dom';

/** A time from the database as the list shows it: "2026-12-27 15:01 UTC". */
export const shownTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
};

/**
 * "Cases solved" counts only the cases in the book (R1.T-2). `admin_users()` counts every `solves` row, and migration
 * 0001's check lets a direct write keep an id such as "00" or "25"; the admin cannot read other people's rows, and the
 * function is frozen, so a count above the book's size is shown as the book's size: at most 24, never more cases than
 * there are.
 */
export const solvedInBook = (solved: number) => Math.max(0, Math.min(solved, CASES.length));

export function renderAdmin(main: HTMLElement, account: Account): { heading: HTMLElement; stop: () => void } {
  const heading = el('h1', { tabindex: '-1' }, ADMIN_TEXT.heading);
  const body = el('div', { class: 'admin', 'data-testid': 'admin' });
  let alive = true;

  const say = (text: string, ...more: HTMLElement[]) => body.replaceChildren(el('p', { 'data-testid': 'admin-state' }, text, ...more));

  const show = (answer: AdminAnswer) => {
    if (!answer.ok) return say(ADMIN_TEXT.notAdmin);
    if (answer.users.length === 0) return say(ADMIN_TEXT.empty);
    const head = el('tr', {}, ...ADMIN_TEXT.columns.map((c) => el('th', { scope: 'col' }, c)));
    const rows = answer.users.map((u) =>
      el('tr', {}, el('td', {}, u.email ?? ''), el('td', {}, u.name ?? ''), el('td', {}, shownTime(u.first_seen)), el('td', {}, shownTime(u.last_seen)), el('td', { class: 'number' }, String(solvedInBook(u.solved)))),
    );
    body.replaceChildren(
      el('p', { 'data-testid': 'admin-count' }, ADMIN_TEXT.count(answer.users.length)),
      // The box scrolls sideways on a phone, so it takes the focus and has a name: a keyboard can scroll it (AC-40).
      el('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': ADMIN_TEXT.caption }, el('table', { class: 'people', 'data-testid': 'people' }, el('caption', {}, ADMIN_TEXT.caption), el('thead', {}, head), el('tbody', {}, ...rows))),
    );
  };

  const tryAgain = (run: () => void) => {
    const again = el('button', { type: 'button', class: 'secondary small' }, ACCOUNT_TEXT.tryAgain);
    again.addEventListener('click', () => {
      run();
      heading.focus({ preventScroll: true });
    });
    return again;
  };

  const load = () => {
    const signed = account.signedIn();
    // Not known yet: the person's view is drawn once the sign-in library answers (the app redraws this route). If the
    // library could not be loaded, "Try again" loads it again (R5.1-1).
    if (signed === null) {
      if (account.state() !== 'error') return say(ADMIN_TEXT.loading);
      const failed = account.reloadAdvised() ? `${ADMIN_TEXT.failed} ${ACCOUNT_TEXT.reload}` : ADMIN_TEXT.failed;
      return say(failed, el('span', {}, ' '), tryAgain(() => account.retry()));
    }
    // Signed out: no admin call at all.
    if (!signed) return say(ADMIN_TEXT.notAdmin);
    const gen = account.generation();
    say(ADMIN_TEXT.loading);
    account.adminUsers().then(
      (answer) => {
        if (alive && gen === account.generation()) show(answer);
      },
      () => {
        if (!alive || gen !== account.generation()) return;
        say(ADMIN_TEXT.failed, el('span', {}, ' '), tryAgain(load));
      },
    );
  };
  load();
  main.replaceChildren(heading, body);
  // Until the person is known, the page follows the account: loading, or the sign-in module failing to load.
  const off = account.subscribe(() => {
    if (account.signedIn() === null) load();
  });
  return {
    heading,
    stop: () => {
      alive = false;
      off();
    },
  };
}

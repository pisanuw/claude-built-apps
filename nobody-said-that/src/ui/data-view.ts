/**
 * My data, `#/data` (AC-36). Signed in: the cases solved in the account, "Download my progress" (a JSON file of the
 * person's `people` row and `solves` rows), "Delete my progress" after a confirmation in the page, and the template's
 * "Delete my account". Signed out: "Solved on this device: N", "Clear progress on this device" after a confirmation in
 * the page, and "Sign in to keep your progress on any device.". Both: "What is kept", SPEC section 5's P-1 to P-7.
 */
import { CASES } from '../core/cases';
import { DATA_TEXT, PRIVACY } from '../core/messages';
import type { Account } from './account';
import { accountState } from './case-list';
import { el } from './dom';

/**
 * The message "Delete my account" gave. The deletion signs out before it calls back, so the signed-out page is usually
 * on screen already and says it at once (`shownStatus`). If the sign-out has not reached the page yet, it waits here
 * for the draw that the sign-out causes, and goes with it (R5.1-6; mountSignIn's `farewellFor`).
 */
let farewell = '';
/** The status line of the `#/data` page on screen, if any. */
let shownStatus: HTMLElement | null = null;

const IDS = new Set(CASES.map((c) => c.id));
const countOf = (progress: Readonly<Record<string, unknown>>) => Object.keys(progress).filter((id) => IDS.has(id)).length;

export function renderData(main: HTMLElement, account: Account): { heading: HTMLElement; stop: () => void } {
  const doc = main.ownerDocument;
  const win = doc.defaultView ?? window;
  const heading = el('h1', { tabindex: '-1' }, DATA_TEXT.heading);
  const body = el('div', { class: 'my-data' });
  /** The parts a draw replaces; "Delete my account" stays put below them, so a box being typed in keeps its focus (R5.3-5). */
  const top = el('div', { class: 'my-data-parts' });
  const status = el('p', { class: 'data-status', role: 'status', 'data-testid': 'data-status' }, account.signedIn() === false ? farewell : '');
  farewell = '';
  shownStatus = status;
  const kept = el(
    'section',
    { class: 'kept', 'aria-labelledby': 'kept-heading', 'data-testid': 'kept' },
    el('h2', { id: 'kept-heading' }, DATA_TEXT.keptHeading),
    ...PRIVACY.map((text) => el('p', {}, text)),
  );
  /** The confirmation on screen, if any. */
  let asking: 'delete' | 'clear' | null = null;
  let busy = false;
  const person = account.currentPerson();
  // One control for the view's life: it keeps its own state (the typed word, its message).
  const deleteAccount = person
    ? account.deleteControl((message) => {
        account.accountDeleted(person.id);
        if (account.signedIn() === false) {
          if (shownStatus?.isConnected) shownStatus.textContent = message;
          return;
        }
        // The sign-out has not reached the page yet: the page it draws says it, if it is this one; that change of
        // person drops it either way (it runs after the app's own listener, which draws the page).
        farewell = message;
        const off = account.onPerson(() => {
          farewell = '';
          off();
        });
      }, person.id)
    : null;

  // While a deletion runs, the buttons do nothing (they stay focusable, so the focus is not lost).
  const button = (label: string, key: string, run: () => void, kind = 'secondary') => {
    const b = el('button', { type: 'button', class: kind, 'data-key': key, 'aria-disabled': busy ? 'true' : undefined }, label);
    b.addEventListener('click', () => {
      if (!busy) run();
    });
    return b;
  };

  const confirm = (question: string, yes: string, run: () => Promise<void> | void) =>
    el(
      'div',
      { class: 'confirm', role: 'group', 'aria-label': question, 'data-testid': 'confirm' },
      el('p', {}, question),
      el(
        'p',
        { class: 'result-actions' },
        button(DATA_TEXT.cancel, 'cancel', () => {
          asking = null;
          draw('ask');
        }),
        button(yes, 'yes', () => {
          busy = true;
          draw('yes');
          void Promise.resolve(run()).finally(() => {
            busy = false;
            draw(asking ? 'yes' : 'ask');
          });
        }, 'primary'),
      ),
    );

  const signedOut = (): HTMLElement[] => [
    el('p', { 'data-testid': 'device-solved' }, DATA_TEXT.deviceSolved(countOf(account.deviceProgress()))),
    asking === 'clear'
      ? confirm(DATA_TEXT.clearAsk, DATA_TEXT.clearYes, () => {
          account.clearDevice();
          asking = null;
          status.textContent = DATA_TEXT.cleared;
        })
      : el('p', {}, button(DATA_TEXT.clearDevice, 'ask', () => {
          asking = 'clear';
          status.textContent = '';
          draw('cancel');
        })),
    el('p', {}, DATA_TEXT.signInToKeep),
  ];

  const signedIn = (): HTMLElement[] => {
    const gen = account.generation();
    const parts: HTMLElement[] =
      account.state() === 'ready' ? [el('p', { 'data-testid': 'account-solved' }, DATA_TEXT.accountSolved(countOf(account.read())))] : accountState(account);
    parts.push(
      el('p', {}, button(DATA_TEXT.download, 'download', () => {
        status.textContent = '';
        void account.exportFile().then(
          (text) => {
            if (gen !== account.generation()) return;
            const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
            const a = el('a', { href: url, download: DATA_TEXT.file, hidden: true });
            doc.body.append(a);
            a.click();
            a.remove();
            win.setTimeout(() => URL.revokeObjectURL(url), 0);
          },
          () => {
            if (gen === account.generation()) status.textContent = DATA_TEXT.downloadFailed;
          },
        );
      })),
      asking === 'delete'
        ? confirm(DATA_TEXT.deleteAsk, DATA_TEXT.deleteYes, () =>
            account.deleteProgress().then(
              () => {
                if (gen !== account.generation()) return;
                asking = null;
                status.textContent = DATA_TEXT.deleted;
              },
              () => {
                if (gen === account.generation()) status.textContent = DATA_TEXT.deleteFailed;
              },
            ),
          )
        : el('p', {}, button(DATA_TEXT.deleteProgress, 'ask', () => {
            asking = 'delete';
            status.textContent = '';
            draw('cancel');
          })),
    );
    return parts;
  };

  /**
   * Draws the page's part for the person, and puts the focus on the control named by `focusKey` when it had it. The
   * pages' "Try again" (`data-retry`) gives it to the new "Try again", or to the heading once the records are there, as
   * the case list does (R5.3-5).
   */
  const draw = (focusKey?: string) => {
    const active = doc.activeElement;
    const had = active && top.contains(active) ? (active.getAttribute('data-key') ?? (active.hasAttribute('data-retry') ? 'retry' : 'other')) : null;
    const signed = account.signedIn();
    top.replaceChildren(...(signed === null ? accountState(account) : signed ? signedIn() : signedOut()));
    const key = focusKey && had ? focusKey : had;
    if (key === 'retry') (top.querySelector<HTMLElement>('[data-retry]') ?? heading).focus({ preventScroll: true });
    else if (key && key !== 'other') (top.querySelector<HTMLElement>(`[data-key="${key}"]`) ?? top.querySelector<HTMLElement>('[data-key="ask"]'))?.focus({ preventScroll: true });
  };
  body.append(top, ...(deleteAccount ? [deleteAccount] : []), status, kept);
  draw();
  main.replaceChildren(heading, body);
  const off = account.subscribe(() => draw());
  return {
    heading,
    stop: () => {
      off();
      if (shownStatus === status) shownStatus = null;
    },
  };
}

/**
 * `#/me` (AC-53): the solved levels with their scores and marks; signed in, "Download my data" (the file of AC-27),
 * "Delete my data" (one confirmation that says what goes, then what was deleted, with this browser's copy cleared too)
 * and "Delete my account" (the template's account.ts); signed out, "Your progress is kept in this browser." with
 * "Clear it". The list follows the progress as it changes; the buttons and their messages stay put while it does.
 */
import { MARK_TEXT } from '../core/model';
import { standingOf } from '../core/progress';
import { WORLDS } from '../levels';
import type { DeleteCounts } from '../lib/account-api';
import type { Ctx, Screen } from './app';
import { h } from './dom';
import { numText } from './level';

export const ME_TEXT = {
  signedOut: 'Your progress is kept in this browser.',
  signInToKeep: 'Sign in at the top of the page to keep it in your account and see it on your other devices.',
  clearWhat: 'This removes every level’s breaks, moves and best setting, and your World 4 rule, from this browser, and gives it a new device id. It cannot be undone.',
  cleared: 'This browser’s progress is cleared.',
  deleteWhat:
    'This deletes your progress on every level, your saved rule and your classes (with their members and their answers) from your account, and this browser’s copy. Your sign-in record (your email address, name, and when you first and last came) stays until you delete your account. It cannot be undone.',
  // No cause is named: an expired sign-in (D-99) is refused by a server that did answer (R3.F2-1).
  deleteFailed: 'Your data could not be deleted. Nothing was deleted. Try again.',
  downloadFailed: 'Your data could not be downloaded. Try again.',
  /** Signed out on the page, but this browser still keeps a sign-in session it could not check (M3-D2). */
  unchecked:
    'Your sign-in could not be checked just now (the connection may be down), so this page shows what this browser keeps for nobody signed in. Your account and its progress are safe. Try again once you are back online.',
  loading: 'Loading your progress from your account.',
  nothing: 'Nothing solved yet.',
} as const;

/**
 * What "Clear it" and "Delete my data" leave (R6.1-1, D-155): the class this browser joined is kept, with the member's
 * first settings there, because only "Leave class" (or the instructor) removes a member (section 5). Said only when
 * there is a class.
 */
export const classKeptAsk = (name: string): string =>
  `Your class ${name} is kept on this browser, with your nickname and your first settings there; to remove them, use “Leave class” at the top of the page.`;
export const classKeptDone = (name: string): string => `Your class ${name} is kept on this browser; “Leave class” at the top of the page removes it.`;
/** "Delete my data" deletes the person's own classes: the class joined here goes too when it is one of them (M6-O2, D-164). */
export const classKeptAskDelete = (name: string): string =>
  `Your class ${name} is kept on this browser, with your nickname and your first settings there, unless it is one of your own classes, which are deleted; to leave it, use “Leave class” at the top of the page.`;
export const classDeletedDone = (name: string): string => `Your class ${name} was one of yours, so it was deleted, and this browser has forgotten it.`;
/** The check could not be made (offline, the database down): what may have happened, and the way to clear it (R6.3-2). */
export const classUnknownDone = (name: string): string => `If ${name} was one of your own classes, it was deleted; “Leave class” at the top of the page clears it from this browser.`;

const plural = (n: number, one: string, many: string, none: string) => (n === 0 ? none : n === 1 ? `1 ${one}` : `${numText(n)} ${many}`);

/** What "Delete my data" says it deleted. */
export function deletedText(c: DeleteCounts): string {
  return `Deleted from your account: ${plural(c.progress, 'level of progress', 'levels of progress', 'no progress')}, ${plural(c.rules, 'saved rule', 'saved rules', 'no saved rule')} and ${plural(c.classes, 'class', 'classes', 'no classes')}. This browser’s copy is cleared too.`;
}

/** Saves a file in the browser; tests replace it. */
export const io = {
  download(name: string, text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  /** "Try again" when the sign-in could not be checked: the page loads again and asks once more. */
  reload(): void {
    window.location.reload();
  },
};

/** Said under "Try again" when it is pressed while the browser is offline (R7.1-3). */
export const OFFLINE_RETRY = 'You are offline: the page tries again by itself when the connection is back.';

/**
 * "Try again" for a sign-in that could not be checked (the slow check, `#/me`, a class link). The check is asked again
 * by loading the page once more; offline, that would leave the game for the browser's error page (R7.1-3). So offline
 * the button stays on the page, says so, and the page loads again when the browser is back online, if the button is
 * still shown then.
 */
export function tryAgainButton(): HTMLElement {
  const again = h('button', { type: 'button', class: 'button' }, 'Try again');
  let waiting = false;
  again.addEventListener('click', () => {
    const win = again.ownerDocument.defaultView;
    if (!win || win.navigator.onLine !== false) {
      io.reload();
      return;
    }
    if (waiting) return;
    waiting = true;
    again.after(h('p', { class: 'small retry-offline' }, OFFLINE_RETRY));
    win.addEventListener('online', () => {
      waiting = false;
      if (again.isConnected) io.reload();
    }, { once: true });
  });
  return again;
}

export const EXPORT_FILE = 'line-break-my-data.json';

/**
 * The message after "Delete my account" (R3.1-4, D-84). The template signs out before it calls back on a deletion, so
 * the signed-out screen may be on the page already: the message is written there. Otherwise ("Sign in again" calls
 * back first) it is kept for the next signed-out screen, which shows it once.
 */
let farewell = '';
let showHere: ((text: string) => void) | null = null;

/** The file "Download my data" saves (AC-53, CR-8): `export_my_data`'s answer, and beside it the sign-in's email and name. */
export function exportFile(data: Record<string, unknown>, person: { email: string | null; name?: string | null }): string {
  return `${JSON.stringify({ email: person.email ?? 'none', name: person.name ?? 'none', export_my_data: data }, null, 2)}\n`;
}

function solvedList(ctx: Ctx): HTMLElement {
  const progress = ctx.progress();
  const items: HTMLElement[] = [];
  for (const w of WORLDS)
    for (const l of w.levels) {
      const st = standingOf(l, progress.levels[l.id]);
      if (st.kind === 'none') continue;
      const what = st.kind === 'solved' ? `${MARK_TEXT[st.mark]} · best ${numText(st.total)}` : 'This level has changed';
      items.push(h('li', {}, h('a', { href: `#/level/${l.id}` }, `World ${w.number}, level ${l.number}: ${l.title}`), ` — ${what}`));
    }
  if (items.length === 0) return h('div', { class: 'solved' }, h('p', {}, ME_TEXT.nothing, ' ', h('a', { href: '#/level/w1-01' }, 'Play level 1')));
  return h('div', { class: 'solved' }, h('ul', { class: 'solved-list', 'aria-label': 'Solved levels' }, ...items));
}

export function mountMe(main: HTMLElement, ctx: Ctx): Screen {
  const cloud = ctx.cloud;
  const person = cloud.person();
  const listSlot = h('div', {});
  const statusLine = h('p', { class: 'small', role: 'status' });
  const message = h('p', { class: 'me-message', role: 'status' });
  const section = h('section', { class: 'screen me', 'aria-labelledby': 'me-title' }, h('h1', { id: 'me-title', tabindex: '-1' }, 'Your progress'));
  main.append(section);

  if (!cloud.isKnown()) {
    section.append(h('p', { role: 'status' }, 'Loading'));
    return { sync: () => undefined, destroy: () => undefined };
  }

  const drawList = () => {
    const syncing = !!person && cloud.status() === 'syncing';
    const list = solvedList(ctx);
    // While the account's progress is on its way, an empty list is not yet "Nothing solved" (Manager m7, Observation 5).
    if (syncing && !list.querySelector('.solved-list')) listSlot.replaceChildren();
    else listSlot.replaceChildren(list);
    statusLine.textContent = syncing ? ME_TEXT.loading : '';
  };
  drawList();

  /** A button that opens one confirmation in place: what goes, then "Yes, …" and "Keep it". */
  const confirmable = (label: string, what: () => string, yes: string, act: (done: () => void, busy: (on: boolean) => void) => void) => {
    const open = h('button', { type: 'button', class: 'button' }, label);
    const box = h('div', { class: 'confirm', hidden: '' });
    const go = h('button', { type: 'button', class: 'button primary' }, yes);
    const keep = h('button', { type: 'button', class: 'button' }, 'Keep it');
    const said = h('p', {});
    box.append(said, h('div', { class: 'buttons' }, go, keep));
    const close = () => {
      box.hidden = true;
      open.hidden = false;
    };
    open.addEventListener('click', () => {
      message.textContent = '';
      // Written when opened: the class may have been joined or left in another tab since the screen was drawn.
      said.textContent = what();
      box.hidden = false;
      open.hidden = true;
      go.focus();
    });
    let busy = false;
    keep.addEventListener('click', () => {
      if (busy) return;
      close();
      open.focus();
    });
    go.addEventListener('click', () =>
      !busy && act(
        () => {
          close();
          open.focus();
        },
        (on) => {
          // aria-disabled, not disabled: a focused button that disables itself would drop the focus (R3.1-7).
          busy = on;
          for (const b of [go, keep]) b.setAttribute('aria-disabled', String(on));
        },
      ),
    );
    return h('div', { class: 'me-action' }, open, box);
  };

  /** A text, and after it what is kept of the class this browser joined, when there is one (R6.1-1). */
  const withClass = (text: string, kept: (name: string) => string): string => {
    const note = ctx.classes.current();
    return note ? `${text} ${kept(note.name)}` : text;
  };

  if (!person) {
    message.textContent = farewell;
    farewell = '';
    const here = (text: string) => {
      message.textContent = text;
    };
    showHere = here;
    if (ctx.storedSignIn()) {
      const again = tryAgainButton();
      section.append(h('div', { class: 'note unchecked', role: 'status' }, h('p', {}, ME_TEXT.unchecked), again));
    }
    section.append(
      h('p', {}, ME_TEXT.signedOut, ' ', ME_TEXT.signInToKeep),
      listSlot,
      confirmable('Clear it', () => withClass(ME_TEXT.clearWhat, classKeptAsk), 'Yes, clear it', (done) => {
        cloud.clearDevice();
        ctx.rules.clearDevice();
        done();
        message.textContent = withClass(ME_TEXT.cleared, classKeptDone);
      }),
      message,
    );
    return {
      sync: drawList,
      destroy: () => {
        if (showHere === here) showHere = null;
      },
    };
  }

  const account = cloud.account;
  const download = h('button', { type: 'button', class: 'button' }, 'Download my data');
  let preparing = false;
  download.addEventListener('click', async () => {
    if (!account || preparing) return;
    preparing = true;
    download.setAttribute('aria-disabled', 'true');
    message.textContent = 'Preparing your file.';
    try {
      const data = await account.exportData();
      io.download(EXPORT_FILE, exportFile(data, person));
      message.textContent = `Your data is saved as ${EXPORT_FILE}.`;
    } catch {
      message.textContent = ME_TEXT.downloadFailed;
    } finally {
      preparing = false;
      download.setAttribute('aria-disabled', 'false');
    }
  });
  let destroyed = false;
  section.append(
    h('p', {}, `Signed in as ${person.email ?? 'you'}. Your best setting of each level is kept in your account, so it shows on every device you sign in on.`),
    statusLine,
    listSlot,
    h('h2', {}, 'Your data'),
    h('p', {}, 'The file holds your progress, your saved rule, your classes, when you first and last came, and your sign-in’s email address and name, as JSON.'),
    h('div', { class: 'me-action' }, download),
    confirmable('Delete my data', () => withClass(ME_TEXT.deleteWhat, classKeptAskDelete), 'Yes, delete my data', (done, busy) => {
      busy(true);
      message.textContent = 'Deleting.';
      // The rule's keeper waits for a save already out and starts none until the delete is answered (R5.1-7). The
      // screen's person goes with it: a change of person during that wait sends no delete (D-95).
      ctx.rules.whileDeleting(() => cloud.deleteData(person)).then(
        async (counts) => {
          // This browser's copy of the rule goes with the account's (AC-65), whatever screen is open now.
          if (cloud.person()?.id === person.id) ctx.rules.clearDevice();
          // When classes were deleted, the class joined here may have been one of them: asked, and forgotten if gone
          // (M6-O2). Not reached (offline, preview): kept, and the next class answer's `not_member` forgets it.
          const note = ctx.classes.current();
          // 'kept': the class answered; 'gone': it is not there; 'unknown': no answer (offline, the database down).
          let fate: 'kept' | 'gone' | 'unknown' = 'kept';
          if (note && counts.classes > 0) {
            const r = await ctx.classApi.info(note.code);
            fate = r.kind === 'ok' ? 'kept' : r.kind === 'error' && r.code === 'not_found' ? 'gone' : r.kind === 'error' ? 'kept' : 'unknown';
            if (fate === 'gone') ctx.classes.forget(note.code);
          }
          if (destroyed) return;
          busy(false);
          done();
          message.textContent =
            note && fate === 'gone'
              ? `${deletedText(counts)} ${classDeletedDone(note.name)}`
              : note && fate === 'unknown'
                ? `${deletedText(counts)} ${classUnknownDone(note.name)}`
                : withClass(deletedText(counts), classKeptDone);
        },
        () => {
          if (destroyed) return;
          busy(false);
          message.textContent = ME_TEXT.deleteFailed;
        },
      );
    }),
    message,
    h('h2', {}, 'Your account'),
    ctx.accountControl((text) => {
      if (showHere) showHere(text);
      else {
        farewell = text;
        message.textContent = text;
      }
    }),
  );
  return {
    sync: drawList,
    destroy: () => {
      destroyed = true;
    },
  };
}

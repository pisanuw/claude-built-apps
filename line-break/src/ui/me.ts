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
  clearWhat: 'This removes every level’s breaks, moves and best setting from this browser, and gives it a new device id. It cannot be undone.',
  cleared: 'This browser’s progress is cleared.',
  deleteWhat:
    'This deletes your progress on every level, your saved rule and your classes (with their members and their answers) from your account, and this browser’s copy. Your sign-in record (your email address, name, and when you first and last came) stays until you delete your account. It cannot be undone.',
  deleteFailed: 'Your data could not be deleted: the database did not answer. Nothing was deleted. Try again.',
  downloadFailed: 'Your data could not be downloaded: the database did not answer. Try again.',
  loading: 'Loading your progress from your account.',
  nothing: 'Nothing solved yet.',
} as const;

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
};

export const EXPORT_FILE = 'line-break-my-data.json';

/** The message after "Delete my account", shown once on the signed-out screen that follows. */
let farewell = '';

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
    listSlot.replaceChildren(solvedList(ctx));
    statusLine.textContent = person && cloud.status() === 'syncing' ? ME_TEXT.loading : '';
  };
  drawList();

  /** A button that opens one confirmation in place: what goes, then "Yes, …" and "Keep it". */
  const confirmable = (label: string, what: string, yes: string, act: (done: () => void, busy: (on: boolean) => void) => void) => {
    const open = h('button', { type: 'button', class: 'button' }, label);
    const box = h('div', { class: 'confirm', hidden: '' });
    const go = h('button', { type: 'button', class: 'button primary' }, yes);
    const keep = h('button', { type: 'button', class: 'button' }, 'Keep it');
    box.append(h('p', {}, what), h('div', { class: 'buttons' }, go, keep));
    const close = () => {
      box.hidden = true;
      open.hidden = false;
    };
    open.addEventListener('click', () => {
      message.textContent = '';
      box.hidden = false;
      open.hidden = true;
      go.focus();
    });
    keep.addEventListener('click', () => {
      close();
      open.focus();
    });
    go.addEventListener('click', () =>
      act(
        () => {
          close();
          open.focus();
        },
        (on) => {
          go.disabled = on;
          keep.disabled = on;
        },
      ),
    );
    return h('div', { class: 'me-action' }, open, box);
  };

  if (!person) {
    message.textContent = farewell;
    farewell = '';
    section.append(
      h('p', {}, ME_TEXT.signedOut, ' ', ME_TEXT.signInToKeep),
      listSlot,
      confirmable('Clear it', ME_TEXT.clearWhat, 'Yes, clear it', (done) => {
        cloud.clearDevice();
        done();
        message.textContent = ME_TEXT.cleared;
      }),
      message,
    );
    return { sync: drawList, destroy: () => undefined };
  }

  const account = cloud.account;
  const download = h('button', { type: 'button', class: 'button' }, 'Download my data');
  download.addEventListener('click', async () => {
    if (!account) return;
    download.disabled = true;
    message.textContent = 'Preparing your file.';
    try {
      const data = await account.exportData();
      io.download(EXPORT_FILE, `${JSON.stringify(data, null, 2)}\n`);
      message.textContent = `Your data is saved as ${EXPORT_FILE}.`;
    } catch {
      message.textContent = ME_TEXT.downloadFailed;
    } finally {
      download.disabled = false;
    }
  });
  let destroyed = false;
  section.append(
    h('p', {}, `Signed in as ${person.email ?? 'you'}. Your best setting of each level is kept in your account, so it shows on every device you sign in on.`),
    statusLine,
    listSlot,
    h('h2', {}, 'Your data'),
    h('p', {}, 'The file holds your progress, your saved rule, your classes and when you first and last came, as JSON.'),
    h('div', { class: 'me-action' }, download),
    confirmable('Delete my data', ME_TEXT.deleteWhat, 'Yes, delete my data', (done, busy) => {
      busy(true);
      message.textContent = 'Deleting.';
      cloud.deleteData().then(
        (counts) => {
          if (destroyed) return;
          busy(false);
          done();
          message.textContent = deletedText(counts);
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
      farewell = text;
      message.textContent = text;
    }),
  );
  return {
    sync: drawList,
    destroy: () => {
      destroyed = true;
    },
  };
}

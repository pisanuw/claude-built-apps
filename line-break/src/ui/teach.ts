/**
 * `#/teach` (AC-68, AC-71): an instructor's classes, and `#/teach/<class id>`, one class's results.
 *
 * - Signed out, it explains the class link and offers the sign-in buttons (they press the top bar's own).
 * - Signed in: a class name and "Make class link"; each class with its link `…/#/class/<code>`, "Copy link", its
 *   results and "Delete class" (one confirmation; its link then says "That class is not here."). The list is read
 *   from the instructor's own `classes` rows, never through `class_results`, so a flooded class does not stop it.
 * - One class's results: a table of nicknames against levels with each first score, computed from the breaks
 *   (src/core/class-table.ts), "Optimal" marked, "Remove" for each member (one confirmation), and "Download CSV". At
 *   375 px the table scrolls inside its own box.
 *
 * It loads on its own, with World 4's paragraphs (src/ui/app.ts), and every call carries onAuth's token
 * (src/lib/teach-api.ts). A change of person draws the screen again, and an answer that comes back after it is dropped.
 */
import { classTable, tableCsv, type Cell, type ClassTable } from '../core/class-table';
import { LEVELS } from '../levels';
import { SET_KEY, SET_OPTIMUM } from '../levels/world4';
import { setTotal } from '../server/sets';
import { emailCodeButton, googleButton } from '../lib/auth';
import type { ClassResults, ClassRow } from '../lib/teach-api';
import type { Ctx, Screen } from './app';
import { h } from './dom';

export const TEACH_TEXT = {
  title: 'Teach with a class link',
  what: 'Make one link for your class. Students open it, get a made-up nickname and play with no account. You see a table of each nickname’s first score on each level, and their best World 4 result.',
  signIn: 'Making a class link needs you to sign in, so that only you see your class’s results.',
  loading: 'Loading',
  updated: 'Updated.',
  listFailed: 'Could not reach your classes. Try again.',
  empty: 'No classes yet.',
  nameLabel: 'Class name',
  make: 'Make class link',
  badName: 'A class name has 1 to 60 characters.',
  limit: 'You have 20 classes, the most there can be. Delete one to make another.',
  makeFailed: 'The class link could not be made. Try again.',
  made: 'Class link made.',
  copied: 'Copied',
  copyBy: 'Copy the link from the box.',
  deleteAsk: 'Its link stops working, and its members’ nicknames and answers are deleted. It cannot be undone.',
  deleteFailed: 'The class could not be deleted. Try again.',
  notHere: 'That class is not here.',
  unreachable: 'Could not reach the class. Try again.',
  nobody: 'Nobody has joined yet.',
  removeAsk: 'Their answers in this class are deleted.',
  removeFailed: 'The member could not be removed. Try again.',
  scrolls: 'The table scrolls sideways.',
} as const;

/** Saves the CSV; tests replace it. */
export const csvIo = {
  download(name: string, text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

/** A class link on this site. */
export const classLink = (win: Window, code: string): string => `${win.location.origin}${win.location.pathname}#/class/${code}`;

const W4 = { key: SET_KEY, total: setTotal, optimum: SET_OPTIMUM };

/** The results table (AC-71) from `class_results`' members. */
export const tableOf = (r: ClassResults): ClassTable => classTable(r.members, LEVELS, W4);

function cellEl(c: Cell): HTMLElement {
  if (c.kind === 'none') return h('td', { class: 'none' }, h('span', { class: 'sr-only' }, 'Not played'), h('span', { 'aria-hidden': 'true' }, '–'));
  if (c.kind === 'changed') return h('td', { class: 'changed' }, 'This level has changed');
  const n = c.total.toLocaleString('en-US');
  return h('td', { class: c.optimal ? 'optimal' : '' },
    n,
    c.steps !== undefined ? h('span', { class: 'small' }, ` in ${c.steps.toLocaleString('en-US')} steps`) : '',
    c.optimal ? h('span', { class: 'mark mark-optimal' }, h('span', { 'aria-hidden': 'true' }, ' ★'), ' Optimal') : '',
  );
}

/** Copies a link, saying "Copied"; where the clipboard refuses, the link is selected in its box to copy by hand. */
async function copy(win: Window, text: string, status: HTMLElement, box: HTMLInputElement | null): Promise<void> {
  try {
    if (!win.navigator.clipboard?.writeText) throw new Error('no clipboard');
    await win.navigator.clipboard.writeText(text);
    status.textContent = TEACH_TEXT.copied;
  } catch {
    status.textContent = TEACH_TEXT.copyBy;
    box?.focus();
    box?.select();
  }
}

export function mountTeach(main: HTMLElement, ctx: Ctx, classId?: string, win: Window = window): Screen {
  let closed = false;
  const person = ctx.cloud.person();
  const section = h('section', { class: 'screen teach', 'aria-labelledby': 'teach-title' });
  main.replaceChildren(section);
  const title = (text: string) => h('h1', { id: 'teach-title', tabindex: '-1' }, text);
  const hadFocus = () => section.contains(win.document.activeElement);
  const focusTitle = () => (section.querySelector('h1') as HTMLElement | null)?.focus();

  if (!person) {
    // The top bar's own buttons do the signing in; these press them, so a sign-in comes back here (AC-51's note).
    const press = (selector: string) => () => (win.document.querySelector(`#signin ${selector}`) as HTMLElement | null)?.click();
    const g = googleButton(press('.hw-signin-google'));
    const e = emailCodeButton(press('.hw-signin-magic'));
    for (const b of [g, e]) b.classList.remove('hw-signin-icon');
    section.append(title(TEACH_TEXT.title), h('p', { class: 'lead' }, TEACH_TEXT.what), h('p', {}, TEACH_TEXT.signIn), h('div', { class: 'teach-signin' }, g, e));
    return { sync: () => undefined, destroy: () => undefined };
  }
  const api = ctx.teach;

  // ---- the list of classes ------------------------------------------------------------------------------------------
  function mountList(): void {
    const status = h('p', { class: 'small', role: 'status' });
    const input = h('input', { id: 'class-name', type: 'text', maxlength: '60', autocomplete: 'off' });
    const make = h('button', { type: 'submit', class: 'button primary' }, TEACH_TEXT.make);
    const form = h('form', { class: 'make-class' }, h('label', { for: 'class-name' }, TEACH_TEXT.nameLabel), h('div', { class: 'row' }, input, make));
    const list = h('div', { class: 'class-list', 'aria-live': 'polite' });
    let making = false;
    let asking: string | null = null;
    let classes: readonly ClassRow[] = [];
    section.replaceChildren(title('Your classes'), h('p', { class: 'lead' }, TEACH_TEXT.what), form, status, h('h2', {}, 'Class links'), list);

    const drawList = (focus?: string) => {
      if (!classes.length) {
        list.replaceChildren(h('p', {}, TEACH_TEXT.empty));
        return;
      }
      list.replaceChildren(h('ul', { class: 'classes' }, ...classes.map((c) => {
        const link = classLink(win, c.code);
        const box = h('input', { type: 'text', readonly: '', value: link, class: 'link-box', 'aria-label': `Link of ${c.name}` });
        const said = h('span', { class: 'small', role: 'status' });
        const copyBtn = h('button', { type: 'button', class: 'button small' }, 'Copy link');
        copyBtn.dataset.id = c.id;
        copyBtn.addEventListener('click', () => void copy(win, link, said, box));
        const del = h('button', { type: 'button', class: 'button small', 'aria-expanded': String(asking === c.id) }, 'Delete class');
        del.addEventListener('click', () => {
          asking = asking === c.id ? null : c.id;
          drawList(asking ? `yes:${c.id}` : `del:${c.id}`);
        });
        del.dataset.del = c.id;
        const item = h('li', { class: 'class-item' },
          h('h3', {}, c.name),
          h('p', { class: 'link-row' }, box, ' ', copyBtn, ' ', said),
          h('p', { class: 'buttons' }, h('a', { href: `#/teach/${c.id}`, class: 'button small' }, 'Results'), del),
        );
        if (asking === c.id) {
          const yes = h('button', { type: 'button', class: 'button small danger' }, 'Yes, delete the class');
          yes.dataset.yes = c.id;
          const no = h('button', { type: 'button', class: 'button small' }, 'Keep it');
          yes.addEventListener('click', () => void remove(c));
          no.addEventListener('click', () => {
            asking = null;
            drawList(`del:${c.id}`);
          });
          item.append(h('div', { class: 'confirm', role: 'group', 'aria-label': `Delete the class ${c.name}?` }, h('span', {}, `Delete the class ${c.name}? ${TEACH_TEXT.deleteAsk} `), yes, no));
        }
        return item;
      })));
      if (focus) {
        const [kind, id] = focus.split(':');
        (list.querySelector(kind === 'yes' ? `[data-yes="${id}"]` : kind === 'copy' ? `[data-id="${id}"]` : `[data-del="${id}"]`) as HTMLElement | null)?.focus();
      }
    };

    const load = (focus?: string) => {
      if (!api) {
        list.replaceChildren(h('p', {}, TEACH_TEXT.listFailed));
        return;
      }
      if (!classes.length) list.replaceChildren(h('p', { role: 'status' }, TEACH_TEXT.loading));
      void api.list().then(
        (rows) => {
          if (closed) return;
          classes = rows;
          drawList(focus);
        },
        () => {
          if (closed) return;
          const again = h('button', { type: 'button', class: 'button small' }, 'Try again');
          again.addEventListener('click', () => load());
          list.replaceChildren(h('p', {}, TEACH_TEXT.listFailed), again);
        },
      );
    };

    async function remove(c: ClassRow) {
      if (!api) return;
      status.textContent = '';
      try {
        await api.remove(c.id);
      } catch {
        if (!closed) status.textContent = TEACH_TEXT.deleteFailed;
        return;
      }
      if (closed) return;
      asking = null;
      classes = classes.filter((x) => x.id !== c.id);
      status.textContent = `The class ${c.name} is deleted.`;
      drawList();
      input.focus();
      load();
    }

    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (making || !api) return;
      const name = input.value.trim();
      if (name.length < 1 || name.length > 60) {
        status.textContent = TEACH_TEXT.badName;
        input.focus();
        return;
      }
      making = true;
      make.setAttribute('aria-disabled', 'true');
      status.textContent = '';
      void api.create(name).then(
        (r) => {
          if (closed) return;
          making = false;
          make.setAttribute('aria-disabled', 'false');
          if (r === 'bad_name') status.textContent = TEACH_TEXT.badName;
          else if (r === 'limit') status.textContent = TEACH_TEXT.limit;
          else {
            input.value = '';
            status.textContent = TEACH_TEXT.made;
            classes = [...classes.filter((x) => x.id !== r.id), { id: r.id, code: r.code, name, created_at: new Date().toISOString() }];
            drawList(`copy:${r.id}`);
            load(`copy:${r.id}`);
          }
        },
        () => {
          if (closed) return;
          making = false;
          make.setAttribute('aria-disabled', 'false');
          status.textContent = TEACH_TEXT.makeFailed;
        },
      );
    });
    load();
  }

  // ---- one class's results ----------------------------------------------------------------------------------------
  function mountResults(id: string): void {
    let results: ClassResults | null = null;
    let asking: string | null = null;
    let refreshing = false;
    const status = h('p', { class: 'small', role: 'status' });
    const backLink = h('p', { class: 'crumb' }, h('a', { href: '#/teach' }, 'Your classes'));

    const drawResults = (focus?: string) => {
      if (!results) return;
      const focusWas = hadFocus();
      const t = tableOf(results);
      const csv = h('button', { type: 'button', class: 'button' }, 'Download CSV');
      csv.addEventListener('click', () => csvIo.download(`line-break-class.csv`, tableCsv(t)));
      // Reads the class again, for members who joined or played since the page opened (Manager's observation 1).
      const refresh = h('button', { type: 'button', class: 'button', 'data-refresh': '' }, 'Refresh');
      refresh.addEventListener('click', () => {
        if (refreshing) return;
        refreshing = true;
        status.textContent = TEACH_TEXT.loading;
        load();
      });
      const parts: HTMLElement[] = [backLink, title(results.name)];
      if (!t.rows.length) parts.push(h('p', {}, TEACH_TEXT.nobody), h('p', { class: 'buttons' }, refresh), status);
      else {
        const head = h('tr', {}, h('th', { scope: 'col' }, 'Nickname'), ...t.levels.map((l) => h('th', { scope: 'col' }, h('abbr', { title: l.title }, `${l.world}-${l.number}`))), ...(t.world4 ? [h('th', { scope: 'col' }, 'World 4')] : []), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Remove')));
        const body = t.rows.map((r) => {
          const rm = h('button', { type: 'button', class: 'button small', 'aria-label': `Remove ${r.nickname}`, 'aria-expanded': String(asking === r.memberId) }, 'Remove');
          rm.dataset.rm = r.memberId;
          rm.addEventListener('click', () => {
            asking = asking === r.memberId ? null : r.memberId;
            drawResults(asking ? `yes:${r.memberId}` : `rm:${r.memberId}`);
          });
          const cell = h('td', {}, rm);
          if (asking === r.memberId) {
            const yes = h('button', { type: 'button', class: 'button small danger' }, `Yes, remove ${r.nickname}`);
            yes.dataset.yes = r.memberId;
            const no = h('button', { type: 'button', class: 'button small' }, 'Keep');
            yes.addEventListener('click', () => void removeMember(r.memberId, r.nickname));
            no.addEventListener('click', () => {
              asking = null;
              drawResults(`rm:${r.memberId}`);
            });
            cell.append(h('div', { class: 'confirm', role: 'group', 'aria-label': `Remove ${r.nickname}?` }, h('span', {}, `Remove ${r.nickname}? ${TEACH_TEXT.removeAsk} `), yes, no));
          }
          return h('tr', {}, h('th', { scope: 'row' }, r.nickname), ...r.cells.map(cellEl), ...(t.world4 ? [cellEl(r.world4)] : []), cell);
        });
        parts.push(
          h('p', {}, `${t.rows.length.toLocaleString('en-US')} ${t.rows.length === 1 ? 'member' : 'members'}. Each score is the member’s first setting of the level in this class; for World 4, their best result. Column 1-3 is World 1, level 3.`),
          h('div', { class: 'table-box', role: 'region', 'aria-label': `Results of ${results.name}. ${TEACH_TEXT.scrolls}`, tabindex: '0' },
            h('table', { class: 'class-table' }, h('caption', { class: 'sr-only' }, `First scores in ${results.name}`), h('thead', {}, head), h('tbody', {}, ...body))),
          h('p', { class: 'buttons' }, csv, refresh),
          status,
        );
      }
      section.replaceChildren(...parts);
      if (focus === 'refresh') (section.querySelector('[data-refresh]') as HTMLElement).focus();
      else if (focus) {
        const [kind, mid] = focus.split(':');
        const el = section.querySelector(kind === 'yes' ? `[data-yes="${mid}"]` : `[data-rm="${mid}"]`) as HTMLElement | null;
        if (el) el.focus();
        else focusTitle();
      } else if (focusWas) focusTitle();
    };

    async function removeMember(memberId: string, nickname: string) {
      if (!api) return;
      try {
        await api.removeMember(memberId);
      } catch {
        if (!closed) status.textContent = TEACH_TEXT.removeFailed;
        return;
      }
      if (closed || !results) return;
      asking = null;
      results = { ...results, members: results.members.filter((m) => m.member_id !== memberId) };
      drawResults();
      status.textContent = `${nickname} is removed.`;
      focusTitle();
      load();
    }

    const load = () => {
      if (!api) return;
      if (!results) section.replaceChildren(backLink, title(TEACH_TEXT.loading), h('p', { role: 'status' }, TEACH_TEXT.loading));
      void api.results(id).then(
        (r) => {
          if (closed) return;
          const focusWas = hadFocus();
          if (r === 'not_found') {
            results = null;
            section.replaceChildren(backLink, title(TEACH_TEXT.notHere), h('p', {}, h('a', { href: '#/teach', class: 'button' }, 'Your classes')));
            if (focusWas) focusTitle();
            return;
          }
          results = r;
          if (refreshing) {
            refreshing = false;
            drawResults('refresh');
            status.textContent = TEACH_TEXT.updated;
          } else drawResults();
        },
        () => {
          if (closed) return;
          refreshing = false;
          const focusWas = hadFocus();
          const again = h('button', { type: 'button', class: 'button' }, 'Try again');
          again.addEventListener('click', load);
          if (results) status.textContent = TEACH_TEXT.unreachable;
          else section.replaceChildren(backLink, title('Class results'), h('p', {}, TEACH_TEXT.unreachable), again);
          if (focusWas) focusTitle();
        },
      );
    };
    load();
  }

  if (classId) mountResults(classId);
  else mountList();
  return {
    sync: () => undefined,
    destroy: () => {
      closed = true;
    },
  };
}

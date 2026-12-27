/**
 * "Saved arrangements" (SPEC section 4, screen 1; AC-30 to AC-33, milestone 5). Signed out, the list is this
 * browser's (src/ui/saved-store.ts). Signed in, it is the account's (src/lib/account-data.ts), with "Copy this
 * browser's saved arrangements to my account" when this browser has saves, "Download my data" and "Delete all my
 * data".
 *
 * The controller lives as long as the page; the workshop draws it into its slot each time it is shown. A change of
 * person (sign-in, sign-out, another person) starts a new era: the last person's list, message and work in flight
 * leave the page at once, and any answer that comes back for an earlier era is dropped.
 */
import type { AccountData, AccountRow, SaveRefusal } from '../lib/account-data';
import { SaveError } from '../lib/account-data';
import { countComparisons } from '../core/sort';
import { sameCards } from '../core/arrangements';
import { el } from './dom';
import { addSaved, clearSaved, readSaved, removeSaved, type BrowserSave } from './saved-store';
import { copiedText, countText, dateText, SAVED } from './states';
import type { Store } from './storage';

export interface SavedDeps {
  store: Store | null;
  now: () => Date;
  confirm: (message: string) => boolean;
  /** Hands the visitor a file (AC-33's download). */
  download: (name: string, text: string) => void;
  /** Puts `cards` in the workshop as a load: the best stays, Undo puts back what it replaced. */
  load: (cards: number[]) => void;
}

/** The person whose account is shown, with their data. */
export interface Holder {
  id: string;
  data: AccountData;
}

type AccountList = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; rows: AccountRow[] };

export interface Saved {
  setPerson(next: Holder | null): void;
  /** The workshop's Save button. */
  save(cards: number[]): Promise<void>;
  mount(slot: HTMLElement): void;
  unmount(): void;
  /** Another tab changed this browser's saves. */
  redraw(): void;
}

/**
 * How long the status line stays empty before a sentence that repeats the last one (R5.2-3): a live region whose text
 * does not change is not read again, so it is emptied first and the sentence comes back a moment later.
 */
export const REPEAT_GAP = 150;

/** Sorts account rows newest first, as the database lists them. */
const newestFirst = (rows: AccountRow[]) => [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? -1 : 1));

export function createSaved(deps: SavedDeps): Saved {
  let holder: Holder | null = null;
  let era = 0;
  let list: AccountList = { kind: 'ready', rows: [] };
  let message = '';
  let busy: 'download' | 'deleteAll' | 'copy' | null = null;
  let slot: HTMLElement | null = null;
  let parts: ReturnType<typeof build> | null = null;
  let rowIds = 0;
  /** While a repeated sentence waits to be said again, the status line is empty. */
  let repeat: ReturnType<typeof setTimeout> | null = null;

  function build() {
    const heading = el('h2', { id: 'saved-title', tabindex: '-1' }, SAVED.title);
    const where = el('p', { class: 'saved-where', id: 'saved-where' });
    const status = el('p', { class: 'saved-status', id: 'saved-status', role: 'status' });
    const box = el('div', { class: 'saved-list' });
    const copyBtn = el('button', { type: 'button', class: 'saved-copy' }, SAVED.copy);
    const downloadBtn = el('button', { type: 'button' }, SAVED.download);
    const deleteAllBtn = el('button', { type: 'button' }, SAVED.deleteAll);
    const accountActions = el('div', { class: 'actions saved-account' }, downloadBtn, deleteAllBtn);
    const section = el('section', { class: 'saved', id: 'saved', 'aria-labelledby': 'saved-title' }, heading, where, status, box, el('p', { class: 'saved-copy-box' }, copyBtn), accountActions);
    copyBtn.addEventListener('click', () => void copy());
    downloadBtn.addEventListener('click', () => void download());
    deleteAllBtn.addEventListener('click', () => void deleteAll());
    return { section, heading, where, status, box, copyBtn, downloadBtn, deleteAllBtn, accountActions };
  }

  const busyButton = (b: HTMLButtonElement, label: string, on: boolean) => {
    // Disabled for every reader (aria-disabled), but keeps the focus, so the press never drops it to the page.
    if (on) b.setAttribute('aria-disabled', 'true');
    else b.removeAttribute('aria-disabled');
    b.textContent = on ? SAVED.working : label;
  };

  function rowItem(cards: number[], date: string, onDelete: () => void): HTMLLIElement {
    const id = `saved-row-${(rowIds += 1)}`;
    const load = el('button', { type: 'button', 'aria-describedby': id }, SAVED.load);
    const del = el('button', { type: 'button', 'aria-describedby': id }, SAVED.delete);
    load.addEventListener('click', () => deps.load([...cards]));
    del.addEventListener('click', onDelete);
    return el(
      'li',
      { class: 'saved-row' },
      el(
        'p',
        { class: 'saved-text', id },
        el('strong', { class: 'saved-count' }, countText(countComparisons(cards))),
        ' ',
        el('span', { class: 'saved-cards' }, cards.join(' ')),
        ' ',
        el('span', { class: 'saved-date' }, dateText(date)),
      ),
      el('span', { class: 'saved-buttons' }, load, del),
    );
  }

  function draw(): void {
    if (!parts) return;
    const p = parts;
    const hadFocus = p.box.contains(document.activeElement);
    p.status.textContent = repeat ? '' : message;
    const browser = readSaved(deps.store);
    let content: Node;
    if (!holder) {
      p.where.textContent = SAVED.inBrowser;
      content = browser.length
        ? el('ul', { class: 'saved-rows' }, ...browser.map((s) => rowItem(s.cards, s.saved_at, () => removeBrowser(s))))
        : el('p', { class: 'saved-empty' }, SAVED.empty);
    } else {
      p.where.textContent = SAVED.inAccount;
      if (list.kind === 'loading') content = el('p', { class: 'saved-loading' }, SAVED.loading);
      else if (list.kind === 'error') {
        const retry = el('button', { type: 'button' }, SAVED.tryAgain);
        retry.addEventListener('click', () => loadList());
        content = el('div', { class: 'saved-error' }, el('p', {}, SAVED.loadError), retry);
      } else {
        const rows = list.rows;
        content = rows.length
          ? el('ul', { class: 'saved-rows' }, ...rows.map((r) => rowItem(r.cards, r.created_at, () => void removeAccount(r))))
          : el('p', { class: 'saved-empty' }, SAVED.empty);
      }
    }
    p.box.replaceChildren(content);
    // AC-32: offered while signed in, when this browser has saves of its own.
    p.copyBtn.parentElement!.hidden = !holder || browser.length === 0;
    p.accountActions.hidden = !holder;
    busyButton(p.copyBtn, SAVED.copy, busy === 'copy');
    busyButton(p.downloadBtn, SAVED.download, busy === 'download');
    busyButton(p.deleteAllBtn, SAVED.deleteAll, busy === 'deleteAll');
    // A row that went away took the focus with it: it goes to the list's heading, not to the top of the page.
    if (hadFocus && !p.section.contains(document.activeElement)) p.heading.focus();
  }

  const quiet = () => {
    if (repeat) clearTimeout(repeat);
    repeat = null;
  };
  /** Shows and says `text` in the status line (a live region that stays in the page, empty or not). */
  const say = (text: string) => {
    const again = text !== '' && text === message;
    quiet();
    message = text;
    if (again)
      repeat = setTimeout(() => {
        repeat = null;
        draw();
      }, REPEAT_GAP);
    draw();
  };

  function loadList(): void {
    if (!holder) return;
    const mine = era;
    list = { kind: 'loading' };
    draw();
    holder.data.list().then(
      (rows) => {
        if (mine !== era) return;
        list = { kind: 'ready', rows };
        draw();
      },
      () => {
        if (mine !== era) return;
        list = { kind: 'error' };
        draw();
      },
    );
  }

  function removeBrowser(s: BrowserSave): void {
    if (!deps.confirm(SAVED.confirmDelete)) return;
    say(removeSaved(deps.store, s.cards) ? SAVED.deleted : SAVED.writeError);
  }

  async function removeAccount(r: AccountRow): Promise<void> {
    if (!holder || !deps.confirm(SAVED.confirmDelete)) return;
    const mine = era;
    try {
      await holder.data.remove(r.id);
    } catch {
      if (mine === era) say(SAVED.writeError);
      return;
    }
    if (mine !== era) return;
    if (list.kind === 'ready') list = { kind: 'ready', rows: list.rows.filter((x) => x.id !== r.id) };
    say(SAVED.deleted);
  }

  async function save(cards: number[]): Promise<void> {
    if (!holder) {
      const answer = addSaved(deps.store, cards, deps.now());
      say({ saved: SAVED.saved, duplicate: SAVED.duplicate, limit: SAVED.limit, failed: SAVED.writeError }[answer]);
      return;
    }
    const mine = era;
    const h = holder;
    try {
      const row = await h.data.add([...cards]);
      if (mine !== era) return;
      if (list.kind === 'ready') list = { kind: 'ready', rows: newestFirst([row, ...list.rows]) };
      else loadList();
      say(SAVED.saved);
    } catch (e) {
      if (mine !== era) return;
      const kind = e instanceof SaveError ? e.kind : 'failed';
      say({ duplicate: SAVED.duplicate, limit: SAVED.limit, failed: SAVED.writeError }[kind]);
    }
  }

  /** AC-32: adds the browser's saves the account does not have, oldest first, up to the account's 50. */
  async function copy(): Promise<void> {
    if (!holder || busy) return;
    const mine = era;
    const h = holder;
    busy = 'copy';
    draw();
    let added = 0;
    let leftOut = 0;
    let failed = false;
    const have = list.kind === 'ready' ? list.rows : [];
    const todo = readSaved(deps.store)
      .filter((s) => !have.some((r) => sameCards(r.cards, s.cards)))
      .reverse();
    for (let i = 0; i < todo.length; i++) {
      let refused: SaveRefusal | null = null;
      try {
        await h.data.add(todo[i].cards, todo[i].saved_at);
        added++;
      } catch (e) {
        refused = e instanceof SaveError ? e.kind : 'failed';
      }
      // Whatever the answer, a change of person meanwhile ends the copy: nothing more is sent (R5.1-1).
      if (mine !== era) return;
      if (refused === 'duplicate') continue;
      if (refused === 'limit') {
        leftOut = todo.length - i;
        break;
      }
      if (refused) {
        failed = true;
        break;
      }
    }
    busy = null;
    say(failed ? SAVED.writeError : copiedText(added, leftOut));
    loadList();
  }

  async function download(): Promise<void> {
    if (!holder || busy) return;
    const mine = era;
    busy = 'download';
    draw();
    try {
      const data = await holder.data.exportData();
      if (mine !== era) return;
      deps.download(SAVED.fileName, `${JSON.stringify(data, null, 2)}\n`);
      busy = null;
      say(SAVED.downloaded);
    } catch {
      if (mine !== era) return;
      busy = null;
      say(SAVED.downloadError);
    }
  }

  /** AC-33: the account's rows first; this browser's saves only once both deletes have succeeded. */
  async function deleteAll(): Promise<void> {
    if (!holder || busy || !deps.confirm(SAVED.confirmDeleteAll)) return;
    const mine = era;
    busy = 'deleteAll';
    draw();
    try {
      await holder.data.deleteAll();
    } catch {
      if (mine !== era) return;
      busy = null;
      say(SAVED.deleteAllError);
      loadList();
      return;
    }
    if (mine !== era) return;
    const cleared = clearSaved(deps.store);
    busy = null;
    // R5.1-2: the sentence says the browser's saves are gone only when the write that empties them succeeded.
    say(cleared ? SAVED.deletedAll : SAVED.deletedAllBrowserKept);
    loadList();
  }

  return {
    setPerson(next) {
      if ((holder?.id ?? null) === (next?.id ?? null)) return;
      holder = next;
      era += 1;
      quiet();
      message = '';
      busy = null;
      list = { kind: 'ready', rows: [] };
      if (holder) loadList();
      else draw();
    },
    save,
    mount(s) {
      slot = s;
      parts = build();
      slot.replaceChildren(parts.section);
      draw();
    },
    unmount() {
      quiet();
      slot?.replaceChildren();
      slot = null;
      parts = null;
    },
    redraw: draw,
  };
}

/**
 * The puzzle page when signed in (milestone 4; SPEC section 4, "My solves"; section 5.6). Loaded after the first
 * drawing, and only by a build with sign-in (src/main.ts):
 * - the template's two sign-in buttons at the right of the header, and in the signed-in person's panel "My solves"
 *   beside the template's "Delete my account" (AC-38);
 * - `record_visit()` on each page load while signed in and on each sign-in, once for each person the page shows: a
 *   repeat SIGNED_IN for the same person (the library sends one when the tab is shown again) records nothing (AC-38);
 * - keeping a solve (AC-40): the move that finishes a puzzle while signed in saves it once; any other finished line on
 *   the board (after a page load, or finished while signed out and then signed in) is offered with "Save to my
 *   solves"; signed out, the winning panel says "Sign in to keep your solves." A refusal because the line is saved
 *   already counts as saved. Lines over 600 moves are not saved;
 * - "My solves" (AC-40, AC-41): the list, "Export my data" and "Delete all my solves", with loading, empty and error
 *   states.
 *
 * Change of person (roles/builder/ROLE.md; knowledge 2026-11-20, 2026-11-23, 2026-12-02, 2026-12-24): every call is
 * made for the person the page shows and carries that person's token (src/lib/solves.ts), so it is never sent for
 * another; what a save did is kept by person and line, so B never sees A's "Saved"; "My solves" closes and its list
 * is cleared when the person changes; an answer that comes back after a change of person, or after a newer request of
 * the same kind, is dropped. The game on the board stays: it is this browser's, not the account's.
 */
import type { User } from '@supabase/supabase-js';
import { mountSignIn, onAuth, type SignInOptions } from '../lib/auth';
import { exportJson, MAX_SAVED_MOVES, PersonChanged, solvesApi, type Solve, type SolvesApi } from '../lib/solves';
import { getSupabase, type AppClient } from '../lib/supabase';
import type { App, Finished } from './app';
import { BACK_ONLINE } from './words';

export const SIGN_IN_TO_KEEP = 'Sign in to keep your solves.';
export const SAVE = 'Save to my solves';
export const SAVING = 'Saving to your solves…';
export const SAVED = 'Saved to your solves.';
export const SAVE_FAILED = `Could not save this solve. Your game is still here: check your connection and try again. ${BACK_ONLINE}`;
export const TOO_LONG_TO_SAVE = `Lines over ${MAX_SAVED_MOVES} moves are not saved.`;
export const MY_SOLVES = 'My solves';
export const LOADING = 'Loading your solves…';
export const NO_SOLVES = 'No solves yet. Finish the puzzle and it appears here.';
export const LOAD_FAILED = `Could not load your solves. Check your connection and try again. ${BACK_ONLINE}`;
export const DELETE_ASK = 'Delete all your saved solves? This cannot be undone.';
export const DELETED = 'Your saved solves are deleted.';
export const DELETE_FAILED = `Could not delete your solves. Nothing was deleted that you can see here: check your connection and try again. ${BACK_ONLINE}`;
export const EXPORTING = 'Getting your data…';
export const EXPORT_FAILED = `Could not get your data for the export. Check your connection and try again. ${BACK_ONLINE}`;
export const EXPORT_FILE = 'tangle-to-untie-my-data.json';
export const NO_WARM_LINK = 'no replay link: a replay link replays the real puzzle';

export interface AccountOptions {
  /** The page's one client (default getSupabase()). */
  client?: AppClient;
  api?: SolvesApi;
  /** The template's sign-in options (tests pass fakes for the email and the URL). */
  signIn?: Omit<SignInOptions, 'client' | 'panelExtras'>;
  /** Hands the export to the browser as a download. */
  download?: (name: string, text: string) => void;
  now?: () => Date;
}

export interface Account {
  /** The person the page shows, or null. */
  person(): string | null;
  /** Resolves when every request under way has answered (tests). */
  settled(): Promise<void>;
  unmount(): void;
}

function browserDownload(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const PUZZLE_NAME = { goeritz: "Goeritz's loop", warmup: 'Warm-up' } as const;
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

const PANEL = `
  <div class="solves-head">
    <h2 id="solves-title" tabindex="-1">${MY_SOLVES}</h2>
    <button type="button" class="btn" data-solves="close">Close</button>
  </div>
  <p class="solves-status" role="status"></p>
  <button type="button" class="btn" data-solves="retry" hidden>Try again</button>
  <ol class="solves-list"></ol>
  <div class="row solves-actions" hidden>
    <button type="button" class="btn" data-solves="export">Export my data</button>
    <button type="button" class="btn" data-solves="delete">Delete all my solves</button>
  </div>
  <div class="solves-confirm" role="group" aria-label="Delete all my solves" hidden>
    <p>${DELETE_ASK}</p>
    <div class="row">
      <button type="button" class="btn" data-solves="delete-yes">Yes, delete them</button>
      <button type="button" class="btn" data-solves="delete-no">Keep them</button>
    </div>
  </div>
`;

export function mountAccount(app: App, root: HTMLElement, opts: AccountOptions = {}): Account {
  const client = opts.client ?? getSupabase();
  const api = opts.api ?? solvesApi(client);
  const download = opts.download ?? browserDownload;
  const now = opts.now ?? (() => new Date());
  const $ = <T extends Element = HTMLElement>(sel: string, from: ParentNode = root) => from.querySelector(sel) as T;

  let known = false; // the first answer about the session has come
  let person: User | null = null;
  /** The person record_visit() last ran for in this page; null after a sign-out, so the next sign-in records again. */
  let recorded: string | null = null;
  const saved = new Set<string>();
  const saving = new Set<string>();
  const failed = new Set<string>();
  /** A press of "Save to my solves" moves the focus to the result once it is drawn. */
  let focusResult = false;
  const pending = new Set<Promise<unknown>>();
  const track = <T>(p: Promise<T>): Promise<T> => {
    pending.add(p);
    void p.finally(() => pending.delete(p)).catch(() => undefined);
    return p;
  };

  // ------------------------------------------------------------------------------------- the winning panel (AC-40)

  const keyOf = (id: string, f: Finished) => `${id}|${f.puzzle}|${f.replay}`;

  function drawKeep(): void {
    const box = root.querySelector<HTMLElement>('.win-keep');
    if (!box) return;
    const f = app.finished();
    if (!f || !known) {
      box.replaceChildren();
      return;
    }
    const text = document.createElement('p');
    text.className = 'keep-text';
    text.tabIndex = -1;
    const parts: Node[] = [text];
    if (!person) text.textContent = SIGN_IN_TO_KEEP;
    else if (f.moves > MAX_SAVED_MOVES) text.textContent = TOO_LONG_TO_SAVE;
    else {
      const key = keyOf(person.id, f);
      if (saved.has(key)) text.textContent = SAVED;
      else if (saving.has(key)) text.textContent = SAVING;
      else {
        text.textContent = failed.has(key) ? SAVE_FAILED : '';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn primary';
        b.dataset.keep = 'save';
        b.textContent = SAVE;
        parts.push(b);
        if (!text.textContent) parts.shift();
      }
    }
    const hadFocus = box.contains(document.activeElement);
    box.replaceChildren(...parts);
    if (focusResult || hadFocus) {
      // the pressed button is replaced: the focus stays in the place, on its result
      if (!saving.size) focusResult = false;
      const target = box.querySelector<HTMLElement>('button') ?? box.querySelector<HTMLElement>('.keep-text');
      target?.focus({ preventScroll: true });
    }
  }

  function save(f: Finished, id: string): void {
    if (f.moves > MAX_SAVED_MOVES) return;
    const key = keyOf(id, f);
    if (saved.has(key) || saving.has(key)) return;
    saving.add(key);
    failed.delete(key);
    drawKeep();
    void track(api.save(id, f))
      .then(
        () => {
          saved.add(key);
          if (openFor === id) void loadList();
        },
        (e: unknown) => {
          // R4.2-1: a failure is kept only while the page still shows the person the save was for; a refused renewal
          // has already signed the page out, so it leaves nothing for that person's next sign-in
          if (!(e instanceof PersonChanged) && person?.id === id) failed.add(key);
        },
      )
      .finally(() => {
        saving.delete(key);
        drawKeep();
      });
  }

  app.onDraw(drawKeep);
  app.onWin((f) => {
    // only the move that finishes a puzzle saves on its own, and only for the person signed in when it was made
    if (known && person) save(f, person.id);
  });
  root.addEventListener('click', (e) => {
    const b = (e.target as Element).closest?.('[data-keep="save"]');
    if (!b || !person) return;
    const f = app.finished();
    if (!f) return;
    focusResult = true;
    save(f, person.id);
  });

  // ------------------------------------------------------------------------------------- My solves (AC-40, AC-41)

  const panel = document.createElement('section');
  panel.className = 'my-solves';
  panel.setAttribute('aria-labelledby', 'solves-title');
  panel.hidden = true;
  panel.innerHTML = PANEL;
  const main = root.querySelector('main');
  main?.prepend(panel);
  const statusEl = $('.solves-status', panel);
  const listEl = $('.solves-list', panel);
  const retryEl = $<HTMLButtonElement>('[data-solves="retry"]', panel);
  const actionsEl = $('.solves-actions', panel);
  const confirmEl = $('.solves-confirm', panel);
  const deleteEl = $<HTMLButtonElement>('[data-solves="delete"]', panel);
  const exportEl = $<HTMLButtonElement>('[data-solves="export"]', panel);
  /** The person whose list is open, or null. */
  let openFor: string | null = null;
  let solves: Solve[] = [];
  let seq = 0; // the newest request of the panel: older answers are dropped
  let retry: (() => void) | null = null;
  /**
   * The export or the delete under way (its sequence number), or 0. While one is, neither button does anything, so a
   * second press cannot drop the first one's answer (R4.1-3, D-63). `aria-disabled` keeps the focus on the pressed
   * button, which `disabled` would lose.
   */
  let busy = 0;
  function setBusy(n: number): void {
    busy = n;
    for (const b of [exportEl, deleteEl]) {
      if (n) b.setAttribute('aria-disabled', 'true');
      else b.removeAttribute('aria-disabled');
    }
  }

  function status(text: string, again: (() => void) | null = null): void {
    statusEl.textContent = text;
    retry = again;
    retryEl.hidden = !again;
  }

  function drawList(): void {
    listEl.replaceChildren(
      ...solves.map((s) => {
        const li = document.createElement('li');
        li.className = 'solve';
        const date = document.createElement('span');
        date.className = 'solve-when';
        date.textContent = when(s.created_at);
        const facts = document.createElement('span');
        facts.textContent = ` ${PUZZLE_NAME[s.puzzle]}: ${plural(s.moves, 'move')}, peak ${s.peak}, ${plural(s.hints, 'hint')}. `;
        li.append(date, facts);
        if (s.puzzle === 'goeritz') {
          const a = document.createElement('a');
          a.href = `./#r=1:${s.replay}`;
          a.className = 'solve-replay';
          a.textContent = 'Replay';
          a.setAttribute('aria-label', `Replay the solve of ${date.textContent}`);
          li.append(a);
        } else {
          const note = document.createElement('span');
          note.className = 'solve-note';
          note.textContent = `(${NO_WARM_LINK})`;
          li.append(note);
        }
        return li;
      }),
    );
    actionsEl.hidden = false;
    deleteEl.hidden = solves.length === 0;
  }

  async function loadList(): Promise<void> {
    const id = openFor;
    if (!id) return;
    const mine = ++seq;
    if (!solves.length) status(LOADING);
    try {
      const list = await track(api.list(id));
      if (mine !== seq) return;
      solves = list;
      drawList();
      status(list.length ? `${plural(list.length, 'solve')}, newest first.` : NO_SOLVES);
    } catch (e) {
      if (mine !== seq || e instanceof PersonChanged) return;
      status(LOAD_FAILED, () => void loadList());
    }
  }

  function openSolves(): void {
    if (!person) return;
    openFor = person.id;
    panel.hidden = false;
    confirmEl.hidden = true;
    $<HTMLElement>('#solves-title', panel).focus();
    void loadList();
  }

  /** Closes "My solves" and forgets its list (sign-out, a change of person, Close). */
  function closeSolves(): void {
    seq++;
    setBusy(0);
    openFor = null;
    solves = [];
    panel.hidden = true;
    listEl.replaceChildren();
    actionsEl.hidden = true;
    confirmEl.hidden = true;
    status('');
  }

  async function doExport(): Promise<void> {
    const id = openFor;
    if (!id || busy) return;
    const mine = ++seq;
    setBusy(mine);
    status(EXPORTING);
    try {
      const [list, visit] = await track(Promise.all([api.list(id), api.visit(id)]));
      if (mine !== seq) return;
      download(EXPORT_FILE, exportJson(list, visit, now()));
      solves = list;
      drawList();
      status(`Your data is downloading: ${EXPORT_FILE}, with ${plural(list.length, 'solve')}.`);
    } catch (e) {
      if (mine !== seq || e instanceof PersonChanged) return;
      status(EXPORT_FAILED, () => void doExport());
    } finally {
      if (busy === mine) setBusy(0);
    }
  }

  async function doDelete(): Promise<void> {
    const id = openFor;
    if (!id || busy) return;
    const mine = ++seq;
    setBusy(mine);
    confirmEl.hidden = true;
    status('Deleting your solves…');
    try {
      await track(api.deleteAll(id));
      for (const k of [...saved]) if (k.startsWith(`${id}|`)) saved.delete(k);
      if (mine !== seq) return;
      solves = [];
      drawList();
      status(DELETED);
      $<HTMLElement>('#solves-title', panel).focus();
      drawKeep();
    } catch (e) {
      if (mine !== seq || e instanceof PersonChanged) return;
      status(DELETE_FAILED, () => void doDelete());
    } finally {
      if (busy === mine) setBusy(0);
    }
  }

  panel.addEventListener('click', (e) => {
    const target = e.target as Element;
    if (target.closest('a.solve-replay')) {
      closeSolves(); // the replay opens on the board, which comes up to where the list was
      // the pressed link is gone with the list: the focus goes to the status line, which then reads the replay's step
      // (Manager's note 1, acceptance/m4.md)
      root.querySelector<HTMLElement>('.status')?.focus({ preventScroll: true });
      return;
    }
    const b = target.closest<HTMLButtonElement>('[data-solves]');
    if (!b) return;
    switch (b.dataset.solves) {
      case 'close':
        closeSolves();
        return void root.querySelector<HTMLElement>('.status')?.focus({ preventScroll: true });
      case 'retry':
        return retry?.();
      case 'export':
        return void doExport();
      case 'delete':
        if (busy) return;
        confirmEl.hidden = false;
        return void $<HTMLButtonElement>('[data-solves="delete-no"]', panel).focus();
      case 'delete-no':
        confirmEl.hidden = true;
        return deleteEl.focus();
      case 'delete-yes':
        return void doDelete();
    }
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !confirmEl.hidden) {
      confirmEl.hidden = true;
      deleteEl.focus();
      e.stopPropagation();
    }
  });

  // ------------------------------------------------------------------------------------- sign-in (AC-38)

  const solvesButton = (_user: User, close: () => void): Node[] => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hw-signin-button hw-solves-open';
    b.textContent = MY_SOLVES;
    b.addEventListener('click', () => {
      close();
      openSolves();
    });
    return [b];
  };

  function onPerson(user: User | null): void {
    known = true;
    // a change of person closes My solves; closing bumps the panel's sequence, so every answer under way is dropped
    if ((user?.id ?? null) !== (person?.id ?? null)) {
      closeSolves();
      failed.clear(); // R4.2-1: a failed save belongs to the sign-in it happened in
    }
    person = user;
    if (!user) recorded = null;
    else if (recorded !== user.id) {
      recorded = user.id;
      void track(api.recordVisit(user.id)).catch(() => undefined); // a visit is best effort
    }
    drawKeep();
  }

  const slot = root.querySelector<HTMLElement>('.signin-slot');
  const off = slot ? mountSignIn(slot, { ...opts.signIn, client, panelExtras: solvesButton }) : () => undefined;
  const unsubscribe = onAuth((user) => onPerson(user), client);

  return {
    person: () => person?.id ?? null,
    async settled() {
      while (pending.size) await Promise.allSettled([...pending]);
    },
    unmount() {
      off();
      unsubscribe();
    },
  };
}

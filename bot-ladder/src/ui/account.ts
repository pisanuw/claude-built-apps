/**
 * The signed-in parts of the page (AC-30 to AC-38): Save from the editor, with the display name asked for at the
 * first save and the sign-in asked for when signed out; "Save replay" under the viewer; screen 2, "My bots", with
 * every version, "Share source", rename and delete, the saved replays, "Export my data" and "Delete all my data";
 * and a shared version's page (`#/version/<id>`), which reads a source through `bot_source` (AC-34).
 * Every answer from the store is shown in words; nothing here throws.
 */
import type { Replay } from '../core/replay.ts';
import { sha256 } from '../core/sha256.ts';
import { emailCodeButton, googleButton } from '../lib/auth.ts';
import type { LadderStore } from '../lib/ladder.ts';
import { isLocked, LOCKED_TEXT } from '../lib/moderation.ts';
import { exportFile, HANDLE_RULE, NO_CHANGES, type BotStore, type BotSummary, type SavedReplayInfo } from '../lib/store.ts';
import { markPendingSave, pendingSave, pendingSaveTime, SAVE_PRESS_KEY, type KeyStore } from './draft.ts';
import { entryControls, type EntryContext, type Notice } from './entry.ts';

export interface Person {
  id: string;
  email: string | null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of children) e.append(c);
  return e;
}

export function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

export const SIGN_IN_TO_SAVE = 'Sign in to save your bot. It stays in the editor, and it is saved as soon as you are signed in.';
/** An empty state's sentence with its words "home page" a link to the editor (AC-77: plain words and a way on). */
export function withHomeLink(text: string): HTMLElement {
  const at = text.indexOf('home page');
  if (at < 0) return el('p', { class: 'empty' }, text);
  return el('p', { class: 'empty' }, text.slice(0, at), el('a', { href: '#/' }, 'home page'), text.slice(at + 'home page'.length));
}
export const NAME_FIRST = 'Give your bot a name first.';
export const BOT_GONE = 'This bot is no longer in your account. Press New bot to save the text as a new bot.';
export const NO_BOTS = 'No bots yet. Write one on the home page and press Save.';
export const NO_REPLAYS = 'No saved replays yet. Run a match on the home page, then press Save replay.';
/** After "Not now" on the display-name form (R2.F1-4 (3)). */
export const NAME_LATER = 'Not saved. Save asks for a display name again.';
/** Beside the display-name field when an admin removed the person's name (AC-94): the save can go on without one. */
export const SAVE_WITHOUT_NAME = 'Save without a display name';

/**
 * Opens the top bar's email form for "Email code" under Save (AC-38). It waits for the click that asked to finish:
 * the panel closes on any click outside it, and that click is outside it. A form already open is not toggled shut;
 * its field gets the focus.
 */
export function openEmailPanel(root: ParentNode = document, later: (f: () => void) => void = (f) => void setTimeout(f, 0)): void {
  later(() => {
    const button = root.querySelector<HTMLButtonElement>('#signin button.hw-signin-magic');
    if (!button) return;
    if (button.getAttribute('aria-expanded') === 'true') root.querySelector<HTMLInputElement>('#signin input[type="email"], #signin input.hw-signin-code-input')?.focus();
    else button.click();
  });
}

export interface SaveFlowDeps {
  area: HTMLElement;
  replayArea: HTMLElement;
  storage: KeyStore | null;
  /** This tab's own storage (sessionStorage in the page), for the Save press (R6b.2-1). */
  tabStorage: KeyStore | null;
  store: () => BotStore | null;
  person: () => Person | null;
  editor: () => { source: string; bot: { id: string; name: string } | null; name: string };
  /** A save went through (or found no change): the bot, the text that is now its newest version, and the editor as the save began. */
  saved: (bot: { id: string; name: string }, source: string, began: { bot: { id: string; name: string } | null; name: string }) => void;
  /** Save found the open bot gone ("This bot is no longer in your account"): its text no longer counts as saved (R2.3-3). */
  botGone: (bot: { id: string; name: string }) => void;
  signInWithGoogle: () => void;
  openEmailCode: () => void;
}

/** Save (AC-30, AC-31, AC-32, AC-38) and "Save replay" (AC-35). */
export class SaveFlow {
  private readonly d: SaveFlowDeps;
  /** The era a save is running in: a save of a person who has left does not block the next person's (R2.1-4). */
  private busyEra: number | null = null;
  /** Counts changes of person: an answer that arrives after one is dropped (R2.1-1). */
  private era = 0;
  /**
   * Whether Save was pressed signed out in this tab, and its mark not yet taken (R6b.1-1). Only this tab's edits move
   * the mark to new text: the mark is shared by every tab, and a key typed in another tab is not a Save. The press is
   * the time of the mark this tab wrote, kept in the tab's own storage so that a reload keeps it (R6b.2-1); it holds
   * only while the mark still carries that time, so another tab's later Save takes the mark from this tab.
   */
  get savePressedHere(): boolean {
    try {
      const pressed = this.d.tabStorage?.getItem(SAVE_PRESS_KEY) ?? null;
      return pressed !== null && pressed === pendingSaveTime(this.d.storage);
    } catch {
      return false;
    }
  }

  /** The mark was cleared (Reset to starter, New bot), or a person signed in: this tab's press is over too. */
  forgetSavePress(): void {
    try {
      this.d.tabStorage?.removeItem(SAVE_PRESS_KEY);
    } catch {
      // Storage refused: the press is then read as over anyway once the mark is gone.
    }
  }

  private notePress(time: number): void {
    try {
      this.d.tabStorage?.setItem(SAVE_PRESS_KEY, String(time));
    } catch {
      // Storage refused: this tab's later typing does not move the mark; the text Save was pressed for is still saved.
    }
  }
  /** Settles the open display-name form; a change of person settles it with false (R2.1-4). */
  private settleName: ((kept: boolean) => void) | null = null;
  /**
   * The era in which the database said this person's name was removed by an admin. A later save still asks for a
   * name, since an admin may have allowed a new one meanwhile (AC-94 "at once"; R5.1-8), and offers "Save without a
   * display name" from the start.
   */
  private nameLockedEra: number | null = null;

  constructor(d: SaveFlowDeps) {
    this.d = d;
  }

  private status(text: string, error = false): void {
    this.d.area.replaceChildren(el('p', { class: `save-status${error ? ' save-error' : ''}`, role: error ? 'alert' : 'status' }, text));
  }

  /** Signed out: asks for a sign-in, keeps the text, and saves once signed in (AC-38). */
  private askSignIn(): void {
    // The mark names the text Save was pressed for: another tab with other text does not take it (RM2.R6-1).
    const now = Date.now();
    markPendingSave(this.d.storage, true, now, sha256(this.d.editor().source));
    this.notePress(now);
    // The template's own buttons, with the Google mark of the branding rules; the label always shows here.
    const google = googleButton(() => this.d.signInWithGoogle());
    const email = emailCodeButton(() => this.d.openEmailCode());
    google.id = 'save-google';
    email.id = 'save-email';
    for (const b of [google, email]) b.classList.remove('hw-signin-icon');
    this.d.area.replaceChildren(el('p', { class: 'save-status', role: 'status' }, SIGN_IN_TO_SAVE), el('div', { class: 'save-signin' }, google, email));
  }

  /** The first save: a display name (AC-30); resolves true once one is kept. `locked`: the last answer was the lock's. */
  private askName(store: BotStore, locked = false): Promise<boolean> {
    return new Promise((settle) => {
      const done = (kept: boolean) => {
        if (this.settleName !== done) return;
        this.settleName = null;
        settle(kept);
      };
      this.settleName = done;
      const input = el('input', { id: 'display-name', type: 'text', maxlength: '20', autocomplete: 'nickname', 'aria-describedby': 'display-name-rule display-name-error' });
      const go = el('button', { type: 'submit', id: 'save-display-name' }, 'Save name');
      // A way to decline, so the save answers false and the page can offer kept text (R2.F1-4 (3)).
      const later = el('button', { type: 'button', id: 'display-name-later' }, 'Not now');
      later.addEventListener('click', () => {
        if (this.settleName !== done) return;
        done(false);
        this.status(NAME_LATER);
      });
      const err = el('p', { id: 'display-name-error', class: 'save-error', role: 'alert' });
      err.hidden = true;
      // A name the lock refused earlier in this page: its sentence is beside the field from the start (R5.2-3 (3)).
      if (locked) {
        err.textContent = `Your display name: ${LOCKED_TEXT}`;
        err.hidden = false;
      }
      // AC-94: after the lock's refusal, shown beside the field in the database's words, the save can go on
      // without a display name, so nothing else on the screen is disabled.
      const skip = el('button', { type: 'button', id: 'display-name-skip' }, SAVE_WITHOUT_NAME);
      skip.hidden = !locked;
      skip.addEventListener('click', () => {
        if (this.settleName !== done) return;
        this.nameLockedEra = this.era;
        done(true);
      });
      const form = el(
        'form',
        { class: 'display-name-form' },
        el('label', { for: 'display-name' }, 'Choose a display name'),
        el('p', { id: 'display-name-rule', class: 'hint' }, `${HANDLE_RULE} Others see it beside your bots in a ladder.`),
        input,
        go,
        later,
        err,
        skip,
      );
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        go.disabled = true;
        // "Not now" waits for the answer, so a name being saved is not left half-asked (R2.F2-3).
        later.disabled = true;
        void store.setDisplayName(input.value).then((r) => {
          go.disabled = false;
          later.disabled = false;
          if (r.ok) {
            this.nameLockedEra = null;
            done(true);
          } else {
            if (isLocked(r.message)) locked = true;
            err.textContent = isLocked(r.message) ? `Your display name: ${r.message}` : r.message;
            err.hidden = false;
            // Once the lock has refused a name, the way on stays, also after a refusal of another rule (R5.2-3 (3)).
            skip.hidden = !locked;
          }
        });
      });
      this.d.area.replaceChildren(form);
      input.focus();
    });
  }

  /**
   * Saves the editor's text. Resolves true when the text is now the newest version of a bot (saved, or "No changes
   * to save"), and false when nothing was saved: refused, a person who left, or no display name given. The kept
   * text of a person who signs in is settled only after this answer (R2.3-1).
   */
  async save(): Promise<boolean> {
    if (this.busyEra === this.era) return false;
    const store = this.d.store();
    if (!this.d.person() || !store) {
      this.askSignIn();
      return false;
    }
    const era = this.era;
    this.busyEra = era;
    // After each answer: if the person changed meanwhile, the answer is theirs no longer and nothing is shown (R2.1-1).
    const gone = () => era !== this.era;
    const refuse = (message: string) => {
      this.status(message, true);
      return false;
    };
    try {
      const name = await store.displayName();
      if (gone()) return false;
      if (!name.ok) return refuse(name.message);
      if (name.value === null && !(await this.askName(store, this.nameLockedEra === era))) return false;
      if (gone()) return false;
      const ed = this.d.editor();
      if (ed.bot) {
        const r = await store.saveVersion(ed.bot.id, ed.source);
        if (gone()) return false;
        if (!r.ok) {
          if (r.message !== 'Not found') return refuse(r.message);
          this.d.botGone(ed.bot);
          return refuse(BOT_GONE);
        }
        // The text is the newest version either way, so it is not unsaved (R2.2-6 (6)).
        this.d.saved(ed.bot, ed.source, ed);
        this.status(r.value === 'unchanged' ? NO_CHANGES : `Saved ${ed.bot.name}, version ${r.value.version}.`);
        return true;
      }
      if (!ed.name.trim()) return refuse(NAME_FIRST);
      const r = await store.saveNewBot(ed.name, ed.source);
      if (gone()) return false;
      if (!r.ok) return refuse(r.message);
      this.d.saved(r.value.bot, ed.source, ed);
      this.status(`Saved ${r.value.bot.name}, version ${r.value.version.version}.`);
      return true;
    } finally {
      if (this.busyEra === era) this.busyEra = null;
    }
  }

  /**
   * A change of person: a save asked for while signed out happens now (AC-38); anything shown for the last person
   * goes. Returns that save's answer (see save()), or null when no save was asked for.
   */
  personChanged(): Promise<boolean> | null {
    this.era++;
    // Whoever takes the mark, a sign-in ends this tab's press; a later edit here moves nothing. Only a person signing
    // in ends it: the page's first report, nobody signed in, comes at every load and must not undo a press (R6b.2-1).
    if (this.d.person()) this.forgetSavePress();
    this.settleName?.(false);
    this.d.area.replaceChildren();
    // The tab that hears the sign-in with the mark set takes it at once and saves, as at 1708872 (D-65: the Web Lock
    // of D-58 is taken out; a second tab that still sees the mark may save too, R2.F1-3, carried to milestone 5).
    if (this.d.person() && pendingSave(this.d.storage, Date.now(), sha256(this.d.editor().source))) {
      markPendingSave(this.d.storage, false);
      return this.save();
    }
    return null;
  }

  /** Under the viewer, signed in: "Save replay" with a label (AC-35). */
  offerReplay(replay: Replay): void {
    const area = this.d.replayArea;
    const store = this.d.store();
    if (!this.d.person() || !store) {
      area.hidden = true;
      area.replaceChildren();
      return;
    }
    const label = el('input', { id: 'replay-label', type: 'text', maxlength: '80', autocomplete: 'off' });
    label.value = `${replay.a.name} v ${replay.b.name}, ${replay.mapId}, seed ${replay.seed}`.slice(0, 80);
    const go = el('button', { type: 'submit', id: 'save-replay' }, 'Save replay');
    const status = el('p', { class: 'save-status', role: 'status' });
    const form = el('form', { class: 'replay-save-form' }, el('label', { for: 'replay-label' }, 'Replay label'), label, go, status);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      go.disabled = true;
      void store.saveReplay(label.value, replay).then((r) => {
        go.disabled = false;
        status.className = r.ok ? 'save-status' : 'save-status save-error';
        status.textContent = r.ok ? `Saved the replay as "${r.value.label}". It is under Saved replays in My bots.` : r.message;
      });
    });
    area.replaceChildren(form);
    area.hidden = false;
  }
}

export interface MyBotsDeps {
  store: BotStore | null;
  /** The signed-in account as the top bar names it, for the question of "Delete all my data". */
  account: string;
  /** The ladders, for each bot's entry controls (milestone 5); absent in a build without them. */
  ladder?: { store: LadderStore; userId: string };
  confirm: (text: string) => boolean;
  download: (name: string, text: string) => void;
  open: (source: string, bot: { id: string; name: string }) => void;
  openReplay: (replay: unknown) => void;
  afterDeleteAll: () => void;
  openBotId: () => string | null;
  forgetOpenBot: () => void;
  /** The bot open in the editor was renamed: the editor keeps it, under its new name (R2.1-6). */
  renamedOpenBot: (name: string) => void;
}

let generation = 0;

/** Screen 2, "My bots" (AC-33 to AC-37). */
export function mountMyBots(root: HTMLElement, d: MyBotsDeps): void {
  const gen = ++generation;
  // "My bots" is still shown: not mounted again, and not left for another page (whose route empties `root`).
  let section: HTMLElement | null = null;
  const live = () => gen === generation && !!section?.isConnected;
  const heading = el('h2', { id: 'my-bots-heading' }, 'My bots');
  if (!d.store) {
    root.replaceChildren(el('section', { class: 'pane', 'aria-labelledby': 'my-bots-heading' }, heading, el('p', {}, 'Sign in to see your bots.')));
    return;
  }
  const store = d.store;
  const botsBox = el('div', { id: 'bots-list' });
  const replaysBox = el('div', { id: 'saved-replays' });
  const dataStatus = el('p', { id: 'data-status', role: 'status' });
  const exportBtn = el('button', { type: 'button', id: 'export-data' }, 'Export my data');
  const deleteAllBtn = el('button', { type: 'button', id: 'delete-all-data' }, 'Delete all my data');
  section = el(
    'section',
    { class: 'pane my-bots', 'aria-labelledby': 'my-bots-heading' },
    heading,
    botsBox,
    el('h2', { id: 'saved-replays-heading' }, 'Saved replays'),
    replaysBox,
    el('h2', {}, 'Your data'),
    el('div', { class: 'data-bar' }, exportBtn, deleteAllBtn),
    dataStatus,
  );
  root.replaceChildren(section);

  const tryAgain = (again: () => void) => {
    const b = el('button', { type: 'button', class: 'entries-again' }, 'Try again');
    b.addEventListener('click', again);
    return b;
  };
  const retry = (box: HTMLElement, message: string, again: () => void) => {
    const b = el('button', { type: 'button' }, 'Try again');
    b.addEventListener('click', again);
    box.replaceChildren(el('p', { class: 'save-error', role: 'alert' }, message), b);
  };

  /** What every bot's entry controls read, once a load (milestone 5); null without the ladders or when a read failed. */
  let entryCtx: EntryContext | null = null;
  let entryProblem: string | null = null;
  /** The line of the change that reloaded the list, kept for a bot's item when its entry controls cannot be drawn. */
  let shownNotice: Notice | undefined;
  async function loadEntryContext(notice?: Notice): Promise<void> {
    entryCtx = null;
    entryProblem = null;
    const l = d.ladder;
    if (!l) return;
    const [pub, classes, entries, notes] = await Promise.all([l.store.publicLadders(), l.store.myClasses(l.userId), l.store.myEntries(), l.store.myNotes(l.userId)]);
    const bad = [pub, classes, entries, notes].find((x) => !x.ok);
    if (bad && !bad.ok) {
      entryProblem = `The ladders could not be read: ${bad.message}`;
      return;
    }
    if (!pub.ok || !classes.ok || !entries.ok || !notes.ok) return;
    entryCtx = { store: l.store, publicLadders: pub.value, classes: classes.value, entries: entries.value, notes: notes.value, confirm: d.confirm, reload: (n) => void loadBots(n), notice, live };
  }

  async function loadBots(notice?: Notice): Promise<void> {
    shownNotice = notice;
    botsBox.replaceChildren(el('p', { role: 'status' }, 'Loading your bots...'));
    const [r] = await Promise.all([store.listBots(), loadEntryContext(notice)]);
    if (!live()) return;
    // The change's line waits through a failed reload and its Retry (R5.2-3 (6)).
    if (!r.ok) return retry(botsBox, r.message, () => void loadBots(notice));
    if (r.value.length === 0) {
      // AC-77: the empty state's way on is a link to the editor, in the sentence's own words.
      botsBox.replaceChildren(withHomeLink(NO_BOTS));
      return;
    }
    // A failed ladder read has its own Try again, which keeps the change's line (R5.3-2 (3)).
    const problem = entryProblem ? [el('p', { class: 'save-error', role: 'alert' }, entryProblem), tryAgain(() => void loadBots(notice))] : [];
    botsBox.replaceChildren(...problem, el('ul', { class: 'bot-list' }, ...r.value.map(botItem)));
    // The change's own line, under its bot, takes the focus the reload took away (R5.1-9 (2)).
    botsBox.querySelector<HTMLElement>('.entry-notice')?.focus();
  }

  function botItem(b: BotSummary): HTMLElement {
    const li = el('li', { class: 'bot-item', 'data-bot': b.id });
    const title = el('h3', {}, b.name);
    const latest = b.versions[0];
    const status = el('p', { class: 'save-status', role: 'status' });
    const versions = el('select', { 'aria-label': `Version of ${b.name}` });
    for (const v of b.versions) versions.append(el('option', { value: v.id }, `Version ${v.version}, ${when(v.createdAt)}`));
    // Each name holds its bot's, so a screen reader's list of buttons tells them apart (R2.1-8 (8), AC-75).
    const open = el('button', { type: 'button', class: 'open-version', 'aria-label': `Open in editor: ${b.name}` }, 'Open in editor');
    open.addEventListener('click', () => {
      void store.readSource(versions.value).then((s) => {
        // An answer after the person left "My bots" opens nothing (R2.3-7 (5)).
        if (!live()) return;
        if (s.ok) d.open(s.value, { id: b.id, name: title.textContent ?? b.name });
        else status.textContent = s.message;
      });
    });
    const shareId = `share-${b.id}`;
    const share = el('input', { type: 'checkbox', id: shareId });
    share.checked = b.shareSource;
    const link = el('a', { class: 'share-link', href: latest ? `#/version/${latest.id}` : '#/my-bots' }, 'Link to the latest version');
    link.hidden = !b.shareSource || !latest;
    share.addEventListener('change', () => {
      const want = share.checked;
      share.disabled = true;
      void store.setShareSource(b.id, want).then((r) => {
        share.disabled = false;
        if (r.ok) {
          share.checked = r.value;
          link.hidden = !r.value || !latest;
          status.textContent = r.value ? 'Any signed-in person with the link can now read this bot\'s source.' : 'Only you can read this bot\'s source.';
        } else {
          share.checked = !want;
          status.textContent = r.message;
        }
      });
    });
    const renameErrId = `rename-error-${b.id}`;
    const rename = el('input', { type: 'text', maxlength: '40', 'aria-label': `New name for ${b.name}`, 'aria-describedby': renameErrId });
    rename.value = b.name;
    const renameBtn = el('button', { type: 'button', class: 'rename', 'aria-label': `Rename: ${b.name}` }, 'Rename');
    // AC-94: a name an admin removed is refused in the database's words, beside the field.
    const renameError = el('p', { class: 'save-error rename-error', role: 'alert', id: renameErrId });
    renameError.hidden = true;
    renameBtn.addEventListener('click', () => {
      renameError.hidden = true;
      void store.renameBot(b.id, rename.value).then((r) => {
        if (r.ok) {
          title.textContent = r.value;
          status.textContent = `Renamed to ${r.value}.`;
          if (d.openBotId() === b.id) d.renamedOpenBot(r.value);
        } else if (isLocked(r.message)) {
          renameError.textContent = `The name of this bot: ${r.message}`;
          renameError.hidden = false;
        } else status.textContent = r.message;
      });
    });
    const del = el('button', { type: 'button', class: 'delete-bot', 'aria-label': `Delete: ${b.name}` }, 'Delete');
    del.addEventListener('click', () => {
      const n = b.versions.length;
      if (!d.confirm(`Delete ${title.textContent}? Its ${n} ${n === 1 ? 'version' : 'versions'}, its ladder entries and the matches they played are deleted too.`)) return;
      void store.deleteBot(b.id).then((r) => {
        if (!r.ok) {
          status.textContent = r.message;
          return;
        }
        if (d.openBotId() === b.id) d.forgetOpenBot();
        void loadBots();
      });
    });
    li.append(
      title,
      el('p', {}, latest ? `Version ${latest.version}, saved ${when(latest.createdAt)}` : 'No version'),
      el('p', { class: 'ladder-status' }, b.ladderStatus),
      // A bot left with no version (D-33) has nothing to open (R2.1-8 (3)).
      ...(latest ? [el('div', { class: 'bot-row' }, versions, open)] : []),
      el('div', { class: 'bot-row' }, el('label', { for: shareId, class: 'inline' }, share, ' Share source'), link),
      el('div', { class: 'bot-row' }, rename, renameBtn, del),
      renameError,
      status,
    );
    if (entryCtx && latest) {
      const byId = new Map(b.versions.map((v) => [v.id, v.version]));
      li.append(entryControls(entryCtx, { id: b.id, name: title.textContent ?? b.name }, () => (byId.has(versions.value) ? { id: versions.value, version: byId.get(versions.value)! } : null), (id) => byId.get(id) ?? null));
    }
    // Without the controls, the change's line is still said under its bot, and takes the focus (R5.3-2 (3)).
    else if (shownNotice?.botId === b.id) li.append(el('p', { class: 'save-status entry-notice', role: 'status', tabindex: '-1' }, shownNotice.text));
    return li;
  }

  async function loadReplays(): Promise<void> {
    replaysBox.replaceChildren(el('p', { role: 'status' }, 'Loading your saved replays...'));
    const r = await store.listSavedReplays();
    if (!live()) return;
    if (!r.ok) return retry(replaysBox, r.message, () => void loadReplays());
    if (r.value.length === 0) {
      replaysBox.replaceChildren(withHomeLink(NO_REPLAYS));
      return;
    }
    replaysBox.replaceChildren(el('ul', { class: 'replay-list' }, ...r.value.map(replayItem)));
  }

  function replayItem(x: SavedReplayInfo): HTMLElement {
    const status = el('span', { class: 'save-status', role: 'status' });
    const open = el('button', { type: 'button', class: 'open-replay', 'aria-label': `Open: ${x.label}` }, 'Open');
    open.addEventListener('click', () => {
      void store.openSavedReplay(x.id).then((r) => {
        if (!live()) return;
        if (r.ok) d.openReplay(r.value);
        else status.textContent = r.message;
      });
    });
    const del = el('button', { type: 'button', class: 'delete-replay', 'aria-label': `Delete: ${x.label}` }, 'Delete');
    del.addEventListener('click', () => {
      if (!d.confirm(`Delete the saved replay "${x.label}"?`)) return;
      void store.deleteSavedReplay(x.id).then((r) => {
        if (r.ok) void loadReplays();
        else status.textContent = r.message;
      });
    });
    return el('li', { class: 'replay-item' }, el('span', { class: 'replay-label' }, x.label), ' ', el('span', { class: 'muted' }, when(x.createdAt)), ' ', open, del, status);
  }

  exportBtn.addEventListener('click', () => {
    dataStatus.textContent = 'Gathering your data...';
    void store.exportData().then((r) => {
      if (!r.ok) {
        dataStatus.textContent = r.message;
        return;
      }
      const f = exportFile(r.value);
      d.download(f.name, f.text);
      dataStatus.textContent = `Downloaded ${f.name}.`;
    });
  });

  deleteAllBtn.addEventListener('click', () => {
    void store.taughtLadders().then((t) => {
      if (!t.ok) {
        dataStatus.textContent = t.message;
        return;
      }
      let text = `Delete all the Bot Ladder data of ${d.account}: your bots and every version, your ladder entries, saved replays, class memberships and your display name? Your account stays.`;
      if (t.value.length) {
        text += ` The class ladders you teach go too, with your students' entries in them: ${t.value.map((l) => `${l.name} (${l.students} ${l.students === 1 ? 'student' : 'students'})`).join(', ')}.`;
      }
      if (!d.confirm(text)) return;
      void store.deleteMyData().then((r) => {
        if (!r.ok) {
          dataStatus.textContent = r.message;
          return;
        }
        d.afterDeleteAll();
        dataStatus.textContent = 'Your Bot Ladder data is deleted. Your account stays: "Delete my account" in the account panel removes it too.';
        void loadBots();
        void loadReplays();
      });
    });
  });

  void loadBots();
  void loadReplays();
}

export interface VersionPageDeps {
  store: BotStore | null;
  person: Person | null;
  versionId: string;
  open: (source: string) => void;
}

/** A shared version's source (AC-34): readable by its owner, by anyone signed in when shared, and by a class teacher. */
export function mountVersionPage(root: HTMLElement, d: VersionPageDeps): void {
  const gen = ++generation;
  const heading = el('h2', { id: 'version-heading' }, "A bot's source");
  const box = el('div', { id: 'version-source' });
  root.replaceChildren(el('section', { class: 'pane', 'aria-labelledby': 'version-heading' }, heading, box));
  if (!d.store || !d.person) {
    box.append(el('p', {}, "Sign in to read a shared bot's source."));
    return;
  }
  box.append(el('p', { role: 'status' }, 'Loading the source...'));
  void d.store.readSource(d.versionId).then((r) => {
    if (gen !== generation || !root.isConnected) return;
    if (!r.ok) {
      box.replaceChildren(el('p', { class: 'save-error', role: 'alert' }, r.message));
      return;
    }
    const open = el('button', { type: 'button', id: 'open-shared' }, 'Open in the editor');
    open.addEventListener('click', () => d.open(r.value));
    box.replaceChildren(el('pre', { class: 'code shared-source' }, el('code', {}, r.value)), open);
  });
}

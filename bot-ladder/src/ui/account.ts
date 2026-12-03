/**
 * The signed-in parts of the page (AC-30 to AC-38): Save from the editor, with the display name asked for at the
 * first save and the sign-in asked for when signed out; "Save replay" under the viewer; screen 2, "My bots", with
 * every version, "Share source", rename and delete, the saved replays, "Export my data" and "Delete all my data";
 * and a shared version's page (`#/version/<id>`), which reads a source through `bot_source` (AC-34).
 * Every answer from the store is shown in words; nothing here throws.
 */
import type { Replay } from '../core/replay.ts';
import { emailCodeButton, googleButton } from '../lib/auth.ts';
import { exportFile, HANDLE_RULE, NO_CHANGES, type BotStore, type BotSummary, type SavedReplayInfo } from '../lib/store.ts';
import { markPendingSave, pendingSave, type KeyStore } from './draft.ts';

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
export const NAME_FIRST = 'Give your bot a name first.';
export const BOT_GONE = 'This bot is no longer in your account. Press New bot to save the text as a new bot.';
export const NO_BOTS = 'No bots yet. Write one on the home page and press Save.';
export const NO_REPLAYS = 'No saved replays yet. After a match, press Save replay.';
/** After "Not now" on the display-name form (R2.F1-4 (3)). */
export const NAME_LATER = 'Not saved. Save asks for a display name again.';
/** The Web Lock under which one tab takes the "save after sign-in" mark (R2.F1-3). */
export const SAVE_MARK_LOCK = 'bot-ladder.save-after-sign-in';

/** The part of the Web Locks API the page uses (navigator.locks; null where the browser has none). */
export interface Locks {
  request<T>(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => T | Promise<T>): Promise<T>;
}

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
  store: () => BotStore | null;
  person: () => Person | null;
  editor: () => { source: string; bot: { id: string; name: string } | null; name: string };
  /** A save went through (or found no change): the bot, the text that is now its newest version, and the editor as the save began. */
  saved: (bot: { id: string; name: string }, source: string, began: { bot: { id: string; name: string } | null; name: string }) => void;
  /** Save found the open bot gone ("This bot is no longer in your account"): its text no longer counts as saved (R2.3-3). */
  botGone: (bot: { id: string; name: string }) => void;
  signInWithGoogle: () => void;
  openEmailCode: () => void;
  /** Web Locks, so that one tab takes the save-after-sign-in mark (R2.F1-3); null: the mark is taken without a lock. */
  locks?: Locks | null;
}

/** Save (AC-30, AC-31, AC-32, AC-38) and "Save replay" (AC-35). */
export class SaveFlow {
  private readonly d: SaveFlowDeps;
  /** The era a save is running in: a save of a person who has left does not block the next person's (R2.1-4). */
  private busyEra: number | null = null;
  /** Counts changes of person: an answer that arrives after one is dropped (R2.1-1). */
  private era = 0;
  /** Settles the open display-name form; a change of person settles it with false (R2.1-4). */
  private settleName: ((kept: boolean) => void) | null = null;

  constructor(d: SaveFlowDeps) {
    this.d = d;
  }

  private status(text: string, error = false): void {
    this.d.area.replaceChildren(el('p', { class: `save-status${error ? ' save-error' : ''}`, role: error ? 'alert' : 'status' }, text));
  }

  /** Signed out: asks for a sign-in, keeps the text, and saves once signed in (AC-38). */
  private askSignIn(): void {
    markPendingSave(this.d.storage, true);
    // The template's own buttons, with the Google mark of the branding rules; the label always shows here.
    const google = googleButton(() => this.d.signInWithGoogle());
    const email = emailCodeButton(() => this.d.openEmailCode());
    google.id = 'save-google';
    email.id = 'save-email';
    for (const b of [google, email]) b.classList.remove('hw-signin-icon');
    this.d.area.replaceChildren(el('p', { class: 'save-status', role: 'status' }, SIGN_IN_TO_SAVE), el('div', { class: 'save-signin' }, google, email));
  }

  /** The first save: a display name (AC-30); resolves true once one is kept. */
  private askName(store: BotStore): Promise<boolean> {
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
      const form = el(
        'form',
        { class: 'display-name-form' },
        el('label', { for: 'display-name' }, 'Choose a display name'),
        el('p', { id: 'display-name-rule', class: 'hint' }, `${HANDLE_RULE} Others see it beside your bots in a ladder.`),
        input,
        go,
        later,
        err,
      );
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        go.disabled = true;
        void store.setDisplayName(input.value).then((r) => {
          go.disabled = false;
          if (r.ok) done(true);
          else {
            err.textContent = r.message;
            err.hidden = false;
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
      if (name.value === null && !(await this.askName(store))) return false;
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
    this.settleName?.(false);
    this.d.area.replaceChildren();
    if (!this.d.person() || !pendingSave(this.d.storage)) return null;
    const locks = this.d.locks;
    if (!locks) {
      markPendingSave(this.d.storage, false);
      return this.save();
    }
    // Two tabs hear one sign-in (the email's link opens a second), and storage can show the other tab's change a
    // moment late. So the mark is taken under a lock held for the whole save: a tab that finds the lock held answers
    // false and saves nothing; one that gets it later reads the mark after the first save cleared it (R2.F1-3).
    const era = this.era;
    return locks
      .request(SAVE_MARK_LOCK, { ifAvailable: true }, (lock) => {
        if (!lock || era !== this.era || !pendingSave(this.d.storage)) return false;
        markPendingSave(this.d.storage, false);
        return this.save();
      })
      .catch(() => false);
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

  const retry = (box: HTMLElement, message: string, again: () => void) => {
    const b = el('button', { type: 'button' }, 'Try again');
    b.addEventListener('click', again);
    box.replaceChildren(el('p', { class: 'save-error', role: 'alert' }, message), b);
  };

  async function loadBots(): Promise<void> {
    botsBox.replaceChildren(el('p', { role: 'status' }, 'Loading your bots...'));
    const r = await store.listBots();
    if (!live()) return;
    if (!r.ok) return retry(botsBox, r.message, () => void loadBots());
    if (r.value.length === 0) {
      botsBox.replaceChildren(el('p', { class: 'empty' }, NO_BOTS));
      return;
    }
    botsBox.replaceChildren(el('ul', { class: 'bot-list' }, ...r.value.map(botItem)));
  }

  function botItem(b: BotSummary): HTMLElement {
    const li = el('li', { class: 'bot-item', 'data-bot': b.id });
    const title = el('h3', {}, b.name);
    const latest = b.versions[0];
    const status = el('p', { class: 'save-status', role: 'status' });
    const versions = el('select', { 'aria-label': `Version of ${b.name}` });
    for (const v of b.versions) versions.append(el('option', { value: v.id }, `Version ${v.version}, ${when(v.createdAt)}`));
    const open = el('button', { type: 'button', class: 'open-version' }, 'Open in editor');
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
    const rename = el('input', { type: 'text', maxlength: '40', 'aria-label': `New name for ${b.name}` });
    rename.value = b.name;
    const renameBtn = el('button', { type: 'button', class: 'rename' }, 'Rename');
    renameBtn.addEventListener('click', () => {
      void store.renameBot(b.id, rename.value).then((r) => {
        if (r.ok) {
          title.textContent = r.value;
          status.textContent = `Renamed to ${r.value}.`;
          if (d.openBotId() === b.id) d.renamedOpenBot(r.value);
        } else status.textContent = r.message;
      });
    });
    const del = el('button', { type: 'button', class: 'delete-bot' }, 'Delete');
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
      status,
    );
    return li;
  }

  async function loadReplays(): Promise<void> {
    replaysBox.replaceChildren(el('p', { role: 'status' }, 'Loading your saved replays...'));
    const r = await store.listSavedReplays();
    if (!live()) return;
    if (!r.ok) return retry(replaysBox, r.message, () => void loadReplays());
    if (r.value.length === 0) {
      replaysBox.replaceChildren(el('p', { class: 'empty' }, NO_REPLAYS));
      return;
    }
    replaysBox.replaceChildren(el('ul', { class: 'replay-list' }, ...r.value.map(replayItem)));
  }

  function replayItem(x: SavedReplayInfo): HTMLElement {
    const status = el('span', { class: 'save-status', role: 'status' });
    const open = el('button', { type: 'button', class: 'open-replay' }, 'Open');
    open.addEventListener('click', () => {
      void store.openSavedReplay(x.id).then((r) => {
        if (!live()) return;
        if (r.ok) d.openReplay(r.value);
        else status.textContent = r.message;
      });
    });
    const del = el('button', { type: 'button', class: 'delete-replay' }, 'Delete');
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
      let text = 'Delete all your Bot Ladder data: your bots and every version, your ladder entries, saved replays, class memberships and your display name? Your account stays.';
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

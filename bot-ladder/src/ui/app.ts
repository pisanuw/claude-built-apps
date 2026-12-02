/**
 * The page (SPEC section 4): screen 1, home (the editor with the starter bot, the opponent, map and seed, Run,
 * the replay viewer, the result and the bot console), which works signed out (AC-9); and, signed in, Save, "Save
 * replay" and screen 2, "My bots" (src/ui/account.ts), with a shared version's page beside it. The routes are in
 * the address's hash: `#/my-bots` and `#/version/<id>`; anything else is home.
 */
import { HOUSE_BOTS } from '../core/house/index.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { resimulate, type Replay } from '../core/replay.ts';
import { RULES } from '../core/rules.ts';
import { ASYNC_MEMORY, ASYNC_WORD } from '../core/sandbox.ts';
import type { BotStore } from '../lib/store.ts';
import type { RunResult } from '../worker/protocol.ts';
import { mountMyBots, mountVersionPage, SaveFlow, type Person } from './account.ts';
import { BotConsole } from './console.ts';
import { clearDraft, defaultStore, readDraft, writeDraft, type KeyStore } from './draft.ts';
import type { RunHandle, RunMatch } from './runner.ts';
import { STARTER_BOT } from './starter.ts';
import { Viewer, type ViewerDeps } from './viewer.ts';

/** The signed-in part of the page: who is signed in, their store, and the ways to sign in. */
export interface AccountDeps {
  /** Calls back with the person now and on every change (null when signed out). */
  onPerson(cb: (p: Person | null) => void): void;
  storeFor(userId: string): BotStore;
  signInWithGoogle(): void;
  /** Opens the top bar's "Email code" panel. */
  openEmailCode(): void;
}

export interface AppDeps extends Pick<ViewerDeps, 'readToken' | 'raf' | 'cancelRaf'> {
  runMatch: RunMatch;
  /** Mounts the sign-in controls in the top bar (only when the build has the Supabase values). */
  mountSignIn?: (el: HTMLElement) => void;
  account?: AccountDeps;
  /** Browser storage for the draft (AC-15); default localStorage, wrapped. */
  storage?: KeyStore | null;
  confirm?: (text: string) => boolean;
  /** Saves a file for the visitor (the export, AC-36). */
  download?: (name: string, text: string) => void;
  /** The page's address hash and its change event (tests pass their own). */
  location?: { hash: string };
}

export interface App {
  editor: HTMLTextAreaElement;
  viewer: Viewer;
  console: BotConsole;
  run(): Promise<void>;
  /** Shows a replay (one just played, or a saved one) in the viewer; false when it cannot be read. */
  showReplay(replay: unknown, source?: string): boolean;
  route(): void;
  save: SaveFlow | null;
}

const DEFAULT_OPPONENT = 'rusher';
export const RESET_CONFIRM = 'Put the starter bot back in the editor? Your text there is replaced; saved versions stay.';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of children) e.append(c);
  return e;
}

/** The result in plain words, for the visitor's bot (side A) against the house bot (AC-11, AC-12). */
export function resultLines(replay: Replay): string[] {
  const r = replay.result;
  const lines: string[] = [];
  const opp = replay.b.name;
  if (r.winner === 'draw') {
    if (r.reason === 'cap') lines.push(`A draw at the tick cap (${r.ticks} ticks): equal value on both sides.`);
    else if (r.reason === 'forfeit') lines.push(`A draw: both bots forfeited on tick ${r.ticks} (${r.forfeitReason === 'memory' ? 'out of memory' : 'their whole time budget'}).`);
    else lines.push(`A draw: both bases fell on tick ${r.ticks}.`);
  } else {
    const who = r.winner === 'a' ? 'Your bot wins' : `${opp} wins`;
    if (r.reason === 'base') lines.push(`${who}: ${r.winner === 'a' ? `the ${opp}'s` : 'your'} base was destroyed on tick ${r.ticks}.`);
    else if (r.reason === 'cap') lines.push(`${who} on value at the tick cap (${r.ticks} ticks): ${r.value?.[0] ?? 0} to ${r.value?.[1] ?? 0}.`);
    else {
      const loser = r.forfeit === 'a' ? 'Your bot' : opp;
      lines.push(
        r.forfeitReason === 'memory'
          ? `${who}: ${loser} ran out of memory (${RULES.memoryLimitBytes / 1048576} MB) on tick ${r.ticks} and forfeits.`
          : `${who}: ${loser} used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks and forfeits (tick ${r.ticks}).`,
      );
    }
  }
  if (r.overBudget[0] > 0) {
    const n = r.overBudget[0];
    lines.push(`Bot used its whole time budget on ${n} ${n === 1 ? 'tick' : 'ticks'}${n >= RULES.overBudgetForfeitTicks ? '' : `; at ${RULES.overBudgetForfeitTicks} it forfeits`}. ${n === 1 ? "That tick's" : "Those ticks'"} commands were not used.`);
  }
  if (r.errors[0] > 0) lines.push(`Your bot threw an error on ${r.errors[0]} ${r.errors[0] === 1 ? 'tick' : 'ticks'}; those ticks' commands were not used (see the bot console).`);
  return lines;
}

/** For a visitor's bot that forfeited for memory and mentions `async`: why, since an async function is never freed (R1.F1-2). */
export function memoryNote(replay: Replay, source: string): string | null {
  const r = replay.result;
  const mine = r.forfeit === 'a' || r.forfeit === 'both';
  return mine && r.forfeitReason === 'memory' && ASYNC_WORD.test(source) ? ASYNC_MEMORY : null;
}

/** What the editor shows for a bot that could not start, with its line (AC-13). */
export function loadErrorText(r: Extract<RunResult, { type: 'load-error' }>): string {
  const at = r.error.line ? `Line ${r.error.line}: ` : '';
  switch (r.status) {
    case 'fuel':
      return 'Your bot used its whole time budget while loading (its code outside onTick, and onStart).';
    case 'memory':
      return 'Your bot ran out of memory while loading.';
    default:
      return `${at}${r.error.message}`;
  }
}

/** Saves a text file through a link (the export, AC-36). */
export function browserDownload(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountApp(root: HTMLElement, deps: AppDeps): App {
  const storage = deps.storage === undefined ? defaultStore() : deps.storage;
  const confirmFn = deps.confirm ?? ((t: string) => window.confirm(t));
  const loc = deps.location ?? window.location;

  const signin = el('div', { id: 'signin', class: 'signin-slot', role: 'region', 'aria-label': 'Account' });
  const nav = el('nav', { class: 'top-nav', 'aria-label': 'Pages' });
  const homeLink = el('a', { href: '#/' }, 'Home');
  const myBotsLink = el('a', { href: '#/my-bots', id: 'my-bots-link' }, 'My bots');
  myBotsLink.hidden = true;
  nav.append(homeLink, myBotsLink);
  const header = el('header', { class: 'top-bar' }, el('h1', {}, 'Bot Ladder'), nav, el('hw-theme-toggle'), signin);

  // ---- Editor -------------------------------------------------------------
  const editor = el('textarea', { id: 'bot-source', class: 'code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', rows: '24', 'aria-describedby': 'editor-error' });
  const editorError = el('p', { id: 'editor-error', class: 'editor-error', role: 'alert' });
  editorError.hidden = true;
  const botName = el('input', { id: 'bot-name', type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'My first bot' });
  const editingNote = el('p', { id: 'editing-note', class: 'editing-note' });
  const newBotBtn = el('button', { type: 'button', id: 'new-bot' }, 'New bot');
  const saveBtn = el('button', { type: 'button', id: 'save' }, 'Save');
  const resetBtn = el('button', { type: 'button', id: 'reset-starter' }, 'Reset to starter');
  const saveArea = el('div', { id: 'save-area', class: 'save-area' });
  const opponent = el('select', { id: 'opponent' });
  for (const b of HOUSE_BOTS) {
    const o = el('option', { value: b.key }, `${b.name}: ${b.blurb}`);
    if (b.key === DEFAULT_OPPONENT) o.selected = true;
    opponent.append(o);
  }
  const map = el('select', { id: 'map' });
  for (const m of MAP_FILES) map.append(el('option', { value: m.id }, `${m.name} (${m.width} by ${m.height})`));
  const seed = el('input', { id: 'seed', type: 'number', min: '1', max: '999999', step: '1', value: '1', inputmode: 'numeric' });
  const runBtn = el('button', { id: 'run', type: 'button', class: 'primary' }, 'Run');
  const editorPane = el(
    'section',
    { class: 'pane editor-pane', 'aria-labelledby': 'editor-heading' },
    el('h2', { id: 'editor-heading' }, 'Your bot'),
    el('label', { for: 'bot-source' }, "Your bot's JavaScript: onTick(view, api) runs every tick"),
    editor,
    editorError,
    el('div', { class: 'run-bar' }, el('label', { for: 'opponent' }, 'Opponent'), opponent, el('label', { for: 'map' }, 'Map'), map, el('label', { for: 'seed' }, 'Seed'), seed, runBtn),
    el('div', { class: 'save-bar' }, el('label', { for: 'bot-name' }, 'Bot name'), botName, saveBtn, newBotBtn, resetBtn),
    editingNote,
    saveArea,
  );

  // ---- Viewer ---------------------------------------------------------------
  const viewerBox = el('div', { id: 'viewer' });
  const result = el('div', { id: 'result', class: 'result', role: 'status' });
  result.hidden = true;
  const replayArea = el('div', { id: 'replay-save', class: 'replay-save' });
  replayArea.hidden = true;
  const consoleBox = el('div', { class: 'console-box' });
  const viewerPane = el('section', { class: 'pane viewer-pane', 'aria-labelledby': 'viewer-heading' }, el('h2', { id: 'viewer-heading' }, 'Replay'), viewerBox, result, replayArea, consoleBox);

  const home = el(
    'div',
    { id: 'home' },
    el('p', { class: 'promise' }, 'Write a bot for a tiny real-time strategy game, run it against a house bot in your browser and watch the replay. No sign-in needed.'),
    el('div', { class: 'layout' }, editorPane, viewerPane),
  );
  const other = el('div', { id: 'other-page' });
  other.hidden = true;
  const main = el('main', {}, home, other);
  root.replaceChildren(header, main);

  const botConsole = new BotConsole(consoleBox);
  let current: RunHandle | null = null;
  const viewer = new Viewer(viewerBox, {
    readToken: deps.readToken,
    raf: deps.raf,
    cancelRaf: deps.cancelRaf,
    onRunAgain: () => void run(),
    onCancel: () => current?.cancel(),
    onTickShown: (t) => botConsole.showTick(t),
  });

  // ---- The draft (AC-15) ----------------------------------------------------
  /** The saved bot the editor's text belongs to, or null for a new one. */
  let openBot: { id: string; name: string } | null = null;
  /** Who typed the draft: a person's id, or null when signed out (AC-38 keeps a signed-out draft across sign-in). */
  let draftOwner: string | null = null;
  const draft = readDraft(storage);
  editor.value = draft?.source ?? STARTER_BOT;
  if (draft) {
    openBot = draft.bot;
    botName.value = draft.bot?.name ?? draft.name;
    draftOwner = draft.owner;
  }
  function keepDraft(): void {
    writeDraft(storage, { source: editor.value, bot: openBot, name: botName.value, owner: draftOwner });
  }
  function showEditing(): void {
    editingNote.textContent = openBot ? `Editing ${openBot.name}: Save adds a version.` : 'A new bot: Save names it and keeps version 1.';
    botName.readOnly = !!openBot;
    newBotBtn.hidden = !openBot;
  }
  editor.addEventListener('input', () => keepDraft());
  botName.addEventListener('input', () => keepDraft());
  resetBtn.addEventListener('click', () => {
    if (!confirmFn(RESET_CONFIRM)) return;
    editor.value = STARTER_BOT;
    openBot = null;
    botName.value = '';
    clearDraft(storage);
    showEditing();
  });
  newBotBtn.addEventListener('click', () => {
    openBot = null;
    botName.value = '';
    keepDraft();
    showEditing();
  });
  showEditing();

  /** Puts a source in the editor, as a saved bot's version or as a new bot. */
  function openInEditor(source: string, bot: { id: string; name: string } | null): void {
    editor.value = source;
    openBot = bot;
    botName.value = bot?.name ?? '';
    keepDraft();
    showEditing();
    loc.hash = '#/';
    route();
  }

  // ---- Matches and replays --------------------------------------------------
  let shown: { replay: Replay; source: string } | null = null;

  function showReplay(replay: unknown, source = ''): boolean {
    const sim = resimulate(replay);
    if (!sim.ok) {
      viewer.setError(sim.reason === 'format' ? 'The replay could not be read.' : sim.message);
      botConsole.setReplay(null);
      result.hidden = true;
      replayArea.hidden = true;
      shown = null;
      return false;
    }
    const r = replay as Replay;
    shown = { replay: r, source };
    botConsole.setReplay(r);
    viewer.show(r, sim.states);
    const note = memoryNote(r, source);
    result.replaceChildren(...[...resultLines(r), ...(note ? [note] : [])].map((t) => el('p', {}, t)));
    result.hidden = false;
    save?.offerReplay(r);
    return true;
  }

  async function run(): Promise<void> {
    current?.cancel();
    editorError.hidden = true;
    editorError.textContent = '';
    editor.removeAttribute('aria-invalid');
    result.hidden = true;
    replayArea.hidden = true;
    shown = null;
    botConsole.setReplay(null);
    viewer.setRunning();
    runBtn.disabled = true;
    const seedValue = Math.max(1, Math.min(999999, Math.trunc(Number(seed.value)) || 1));
    const req = { mapId: map.value, seed: seedValue, source: editor.value, opponent: opponent.value };
    const handle = deps.runMatch(req);
    current = handle;
    const r = await handle.done;
    if (current !== handle) return;
    current = null;
    runBtn.disabled = false;
    if (r.type === 'cancelled') {
      viewer.setEmpty('Match cancelled. Run a match to see it here');
      return;
    }
    if (r.type === 'failed') {
      viewer.setError(r.message);
      return;
    }
    if (r.type === 'load-error') {
      const text = loadErrorText(r);
      if (r.side === 'a') {
        editorError.textContent = text;
        editorError.hidden = false;
        editor.setAttribute('aria-invalid', 'true');
        viewer.setError('Your bot could not start, so no match was played. The reason is under the editor.');
      } else viewer.setError(`The house bot could not start: ${text}`);
      return;
    }
    showReplay(r.replay, req.source);
  }
  runBtn.addEventListener('click', () => void run());

  // ---- Signed in (AC-30 to AC-38) ---------------------------------------------
  let save: SaveFlow | null = null;
  let person: Person | null = null;
  let store: BotStore | null = null;
  if (deps.account) {
    const account = deps.account;
    save = new SaveFlow({
      area: saveArea,
      replayArea,
      storage,
      store: () => store,
      person: () => person,
      editor: () => ({ source: editor.value, bot: openBot, name: botName.value }),
      saved: (bot) => {
        openBot = bot;
        botName.value = bot.name;
        draftOwner = person?.id ?? null;
        keepDraft();
        showEditing();
      },
      signInWithGoogle: () => account.signInWithGoogle(),
      openEmailCode: () => account.openEmailCode(),
    });
    saveBtn.addEventListener('click', () => void save?.save());
    account.onPerson((p) => {
      const before = person?.id ?? null;
      const now = p?.id ?? null;
      if (before === now && store) return;
      person = p;
      store = p ? account.storeFor(p.id) : null;
      myBotsLink.hidden = !p;
      // A change of person: what came from the last person's account leaves the page (their opened bot, a replay
      // they saved, their lists); a draft typed signed out stays and is adopted (AC-38).
      if (draftOwner !== null && draftOwner !== now) {
        editor.value = STARTER_BOT;
        openBot = null;
        botName.value = '';
        draftOwner = null;
        clearDraft(storage);
        showEditing();
        viewer.setEmpty();
        botConsole.setReplay(null);
        result.hidden = true;
        shown = null;
      }
      if (now && draftOwner === null && editor.value !== STARTER_BOT) draftOwner = now;
      keepDraft();
      save?.personChanged();
      if (shown) save?.offerReplay(shown.replay);
      else replayArea.hidden = true;
      if (p) void store?.touchVisit();
      route();
    });
  } else {
    saveBtn.addEventListener('click', () => {
      saveArea.replaceChildren(el('p', { class: 'save-status', role: 'status' }, 'Saving needs sign-in, which is off in this preview.'));
    });
  }

  // ---- Routes ---------------------------------------------------------------
  function route(): void {
    const h = loc.hash;
    const version = /^#\/version\/([0-9a-f-]{36})$/.exec(h);
    if (h === '#/my-bots' || version) {
      home.hidden = true;
      other.hidden = false;
      viewer.pause();
      if (version) mountVersionPage(other, { store, person, versionId: version[1], open: (source) => openInEditor(source, null) });
      else
        mountMyBots(other, {
          store,
          confirm: confirmFn,
          download: deps.download ?? browserDownload,
          open: (source, bot) => openInEditor(source, bot),
          openReplay: (replay) => {
            loc.hash = '#/';
            route();
            showReplay(replay);
          },
          afterDeleteAll: () => {
            openBot = null;
            botName.value = '';
            keepDraft();
            showEditing();
          },
          openBotId: () => openBot?.id ?? null,
          forgetOpenBot: () => {
            openBot = null;
            botName.value = '';
            keepDraft();
            showEditing();
          },
        });
      return;
    }
    other.hidden = true;
    other.replaceChildren();
    home.hidden = false;
  }
  if (!deps.location) window.addEventListener('hashchange', () => route());
  route();

  if (deps.mountSignIn) deps.mountSignIn(signin);
  else signin.append(el('span', { class: 'signin-note' }, 'Sign-in is off in this preview.'));
  return { editor, viewer, console: botConsole, run, showReplay, route, save };
}

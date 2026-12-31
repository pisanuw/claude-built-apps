/**
 * The page (SPEC section 4): screen 1, home (the editor with the starter bot, the opponent, map and seed, Run,
 * the replay viewer, the result and the bot console), which works signed out (AC-9); and, signed in, Save, "Save
 * replay" and screen 2, "My bots" (src/ui/account.ts), with a shared version's page beside it. Milestone 5 adds
 * the ladder, bot and match pages (src/ui/ladder.ts), the classes (src/ui/classes.ts), the page for coding agents
 * (src/ui/agent.ts), the privacy note (src/ui/privacy.ts) and the admin panel (src/ui/admin.ts). The routes are in
 * the address's hash: `#/my-bots`, `#/version/<id>`, `#/ladder`, `#/ladder/agent`, `#/bot/<ladder>/<bot>`,
 * `#/match/<ladder>/<match>[/<bot>]`, `#/classes`, `#/class/<id>`, `#/agent`, `#/privacy` and `#/admin`; anything else is
 * home. An address such as `/admin` or `/ladder` (one segment, which the site serves as the page) opens the same.
 */
import { HOUSE_BOTS } from '../core/house/index.ts';
import { MAP_FILES } from '../core/maps/index.ts';
import { resimulate, type Replay } from '../core/replay.ts';
import { RULES } from '../core/rules.ts';
import { ASYNC_MEMORY, ASYNC_WORD, HOST_STACK_ERROR } from '../core/sandbox.ts';
import { sha256 } from '../core/sha256.ts';
import type { Hub, LadderStore } from '../lib/ladder.ts';
import type { BotStore } from '../lib/store.ts';
import type { PracticeDrops, RunResult } from '../worker/protocol.ts';
import { mountMyBots, mountVersionPage, SaveFlow, type Person } from './account.ts';
import { mountAdmin } from './admin.ts';
import { mountAgentPage } from './agent.ts';
import { mountClassesPage, mountClassPage } from './classes.ts';
import { mountBotPage, mountLadderPage, mountMatchPage, type PageCtx } from './ladder.ts';
import { mountDocsPage } from './docs.ts';
import { EDITOR_HINT, wireEditorKeys } from './editor-keys.ts';
import { mountPrivacyPage } from './privacy.ts';
import { BotConsole } from './console.ts';
import { clearAside, clearDraft, defaultStore, markOffered, memoryStore, markPendingSave, pendingSave, readAside, readDraft, retargetPendingSave, setAside, writeDraft, type KeyStore } from './draft.ts';
import type { RunHandle, RunMatch } from './runner.ts';
import { sampleConfirm, samplesList } from './samples.ts';
import { PAST_STARTER_SHAS, STARTER_BOT } from './starter.ts';
import { Viewer, type ViewerDeps } from './viewer.ts';

/** The signed-in part of the page: who is signed in, their store, and the ways to sign in. */
export interface AccountDeps {
  /** Calls back with the person now and on every change (null when signed out). */
  onPerson(cb: (p: Person | null) => void): void;
  storeFor(userId: string): BotStore;
  /** The ladders as this person, their own calls included; absent: `AppDeps.ladder` serves everyone. */
  ladderFor?(userId: string): LadderStore;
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
  /** This tab's own storage (the page passes sessionStorage) for the Save press (R6b.2-1); absent or null: in memory. */
  tabStorage?: KeyStore | null;
  confirm?: (text: string) => boolean;
  /** Saves a file for the visitor (the export, AC-36; the file for coding agents, AC-71). */
  download?: (name: string, text: string, type?: string) => void;
  /** The page's address hash and its change event (tests pass their own). */
  location?: { hash: string };
  /** The ladders (milestone 5) for a signed-out visitor (a person's are `AccountDeps.ladderFor`); absent in a build without the Supabase values. */
  ladder?: LadderStore;
  /** The hub's admin routes ("Run round now", "Authorize the runner"). */
  hub?: Hub;
  /** Waits between the admin panel's progress polls (tests pass their own). */
  later?: (f: () => void, ms: number) => void;
  /**
   * Whether this tab can ask a question now: a browser answers false at once to confirm() from a tab behind
   * (R2.F1-1). Default: the document is visible.
   */
  visible?: () => boolean;
}

export interface App {
  editor: HTMLTextAreaElement;
  viewer: Viewer;
  console: BotConsole;
  run(): Promise<void>;
  /** Shows a replay (one just played, or a saved one) in the viewer; false when it cannot be read. */
  showReplay(replay: unknown, source?: string, drops?: PracticeDrops): boolean;
  route(): void;
  save: SaveFlow | null;
}

const DEFAULT_OPPONENT = 'rusher';
export const RESET_CONFIRM = 'Put the starter bot back in the editor? Your text there is replaced; saved versions stay.';
/** Asked before a saved or shared version replaces text that was not saved (R2.1-5). */
export const OPEN_CONFIRM = 'Open this version in the editor? Your text there is replaced; saved versions stay.';
/**
 * Asked when a person comes back to text of theirs that was set aside, the editor holds other text, and no save waits
 * (R2.2-2). The words say what happens to each text (R2.3-1).
 */
export const ASIDE_CONFIRM = 'Text you had before you were signed out is still kept. OK puts it back in the editor in place of the text there now, which is then gone. Cancel leaves the editor as it is, and the kept text waits under the editor, to put back or delete.';
/** Asked after a Save pressed signed out has saved the editor's text, when text of the person's was set aside (R2.3-1). */
export const SAVED_ASIDE_CONFIRM = 'Your bot is saved. Text you had before you were signed out is kept too. OK puts it in the editor in place of the bot just saved, which stays in My bots. Cancel leaves it waiting under the editor, to put back or delete.';
/**
 * Under the editor while the kept text waits: the question was cancelled, could not be asked (a tab behind), or the
 * save was refused or the text changed since (R2.3-1, R2.F1-1). No answer to a question deletes it; "Delete it" does.
 * One slot holds it, so a sign-out with other unsaved text replaces it, which the line says (R2.F1-4 (1), D-46).
 */
export const KEPT_NOTE = 'Text you had before you were signed out is kept. A sign-out with unsaved text in the editor replaces it.';
/** Asked by "Delete it" on the kept line. */
export const DELETE_KEPT_CONFIRM = 'Delete the kept text? It cannot be brought back.';
/** Asked before "Put it back" replaces text that is not saved. */
export const PUT_BACK_CONFIRM = 'Put the kept text back in the editor? Your text there is replaced; saved versions stay.';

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
    else if (r.reason === 'forfeit') lines.push(`A draw: both bots forfeited on tick ${r.ticks} (${hostStackForfeit(replay, 0) ? 'your bot recursed deeper than this browser allows' : r.forfeitReason === 'memory' ? 'out of memory' : 'their whole time budget'}).`);
    else lines.push(`A draw: both bases fell on tick ${r.ticks}.`);
  } else {
    const who = r.winner === 'a' ? 'Your bot wins' : `${opp} wins`;
    if (r.reason === 'base') lines.push(`${who}: ${r.winner === 'a' ? `the ${opp}'s` : 'your'} base was destroyed on tick ${r.ticks}.`);
    else if (r.reason === 'cap') lines.push(`${who} on value at the tick cap (${r.ticks} ticks): ${r.value?.[0] ?? 0} to ${r.value?.[1] ?? 0}.`);
    else {
      const loser = r.forfeit === 'a' ? 'Your bot' : opp;
      lines.push(
        hostStackForfeit(replay, r.forfeit === 'a' ? 0 : 1)
          ? `${who}: ${loser} recursed deeper than this browser allows on tick ${r.ticks} and forfeits.`
          : r.forfeitReason === 'memory'
          ? `${who}: ${loser} ran out of memory (${RULES.memoryLimitBytes / 1048576} MB) on tick ${r.ticks} and forfeits.`
          : runOn(replay, r.forfeit === 'a' ? 0 : 1)
            ? `${loser} ran far past its time budget on tick ${r.ticks} and forfeits.`
            : `${who}: ${loser} used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks and forfeits (tick ${r.ticks}).`,
      );
    }
  }
  if (runOn(replay, 0)) {
    // AC-98 (CR-11 (a), D-50): a call far past its fuel forfeits at once; the 100-tick words are not this forfeit's.
    const before = r.overBudget[0] - 1;
    lines.push(`Your bot ran far past its time budget on tick ${r.ticks}. That tick's commands were not used.${before > 0 ? ` Before that it used its whole time budget on ${before} ${before === 1 ? 'tick' : 'ticks'}.` : ''}`);
  } else if (r.overBudget[0] > 0) {
    const n = r.overBudget[0];
    lines.push(`Bot used its whole time budget on ${n} ${n === 1 ? 'tick' : 'ticks'}${n >= RULES.overBudgetForfeitTicks ? '' : `; at ${RULES.overBudgetForfeitTicks} it forfeits`}. ${n === 1 ? "That tick's" : "Those ticks'"} commands were not used.`);
  }
  if (r.errors[0] > 0) lines.push(`Your bot threw an error on ${r.errors[0]} ${r.errors[0] === 1 ? 'tick' : 'ticks'}; those ticks' commands were not used (see the bot console).`);
  return lines;
}

/**
 * A forfeit by fuel at once (D-50): the call ran on far past its fuel, by more than `runOnUnits`, so the bot
 * forfeited with `forfeitReason: 'fuel'` before it reached `overBudgetForfeitTicks` over-budget ticks (AC-98).
 */
export function runOn(replay: Replay, side: 0 | 1): boolean {
  const r = replay.result;
  const mine = r.forfeit === (side === 0 ? 'a' : 'b') || r.forfeit === 'both';
  return r.reason === 'forfeit' && mine && r.forfeitReason === 'fuel' && r.overBudget[side] < RULES.overBudgetForfeitTicks;
}

/**
 * AC-92 (CR-29): the side's memory forfeit was the browser's own stack running out (the worker's line on the forfeit
 * tick, run-match.ts withHostStack), not a full memory, so the page says the bot recursed too deep.
 */
export function hostStackForfeit(replay: Replay, side: 0 | 1): boolean {
  const r = replay.result;
  const name = side === 0 ? 'a' : 'b';
  if (r.reason !== 'forfeit' || r.forfeitReason !== 'memory' || (r.forfeit !== name && r.forfeit !== 'both')) return false;
  return (replay.errors ?? []).some(([tick, s, message]) => tick === r.ticks && s === name && message === HOST_STACK_ERROR);
}

/** For a visitor's bot that forfeited for memory and mentions `async`: why, since an async function is never freed (R1.F1-2). */
export function memoryNote(replay: Replay, source: string): string | null {
  const r = replay.result;
  const mine = r.forfeit === 'a' || r.forfeit === 'both';
  return mine && r.forfeitReason === 'memory' && !hostStackForfeit(replay, 0) && ASYNC_WORD.test(source) ? ASYNC_MEMORY : null;
}

/** What the editor shows for a bot that could not start, with its line (AC-13). */
export function loadErrorText(r: Extract<RunResult, { type: 'load-error' }>): string {
  const at = r.error.line ? `Line ${r.error.line}: ` : '';
  switch (r.status) {
    case 'fuel':
      return 'Your bot used its whole time budget while loading (its code outside onTick, and onStart).';
    case 'memory':
      // onStart's call ran out of the browser's own stack (AC-92, CR-29): the recursion, not the memory.
      return r.error.message === HOST_STACK_ERROR ? 'Your bot recursed deeper than this browser allows while loading (in onStart).' : 'Your bot ran out of memory while loading.';
    default:
      return `${at}${r.error.message}`;
  }
}

/** Saves a text file through a link (the export, AC-36). */
export function browserDownload(name: string, text: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** An id in a route. */
const UUID = '[0-9a-f-]{36}';

export function mountApp(root: HTMLElement, deps: AppDeps): App {
  const storage = deps.storage === undefined ? defaultStore() : deps.storage;
  const confirmFn = deps.confirm ?? ((t: string) => window.confirm(t));
  const canAsk = deps.visible ?? (() => document.visibilityState === 'visible');
  const loc = deps.location ?? window.location;

  const signin = el('div', { id: 'signin', class: 'signin-slot', role: 'region', 'aria-label': 'Account' });
  const nav = el('nav', { class: 'top-nav', 'aria-label': 'Pages' });
  const homeLink = el('a', { href: '#/' }, 'Home');
  const ladderLink = el('a', { href: '#/ladder', id: 'ladder-link' }, 'Ladder');
  const classesLink = el('a', { href: '#/classes', id: 'classes-link' }, 'Classes');
  const myBotsLink = el('a', { href: '#/my-bots', id: 'my-bots-link' }, 'My bots');
  myBotsLink.hidden = true;
  classesLink.hidden = true;
  const adminLink = el('a', { href: '#/admin', id: 'admin-link' }, 'Admin');
  adminLink.hidden = true;
  const privacyLink = el('a', { href: '#/privacy', id: 'privacy-link' }, 'Privacy');
  const docsLink = el('a', { href: '#/docs', id: 'docs-link' }, 'Docs');
  nav.append(homeLink, ladderLink, classesLink, myBotsLink, adminLink, docsLink, privacyLink);
  const header = el('header', { class: 'top-bar' }, el('h1', {}, 'Bot Ladder'), nav, el('hw-theme-toggle'), signin);

  // ---- Editor -------------------------------------------------------------
  const editor = el('textarea', { id: 'bot-source', class: 'code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', rows: '24', 'aria-describedby': 'editor-hint editor-error' });
  wireEditorKeys(editor);
  const editorHint = el('p', { id: 'editor-hint', class: 'editor-hint' }, EDITOR_HINT);
  const editorError = el('p', { id: 'editor-error', class: 'editor-error', role: 'alert' });
  editorError.hidden = true;
  const botName = el('input', { id: 'bot-name', type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'My first bot' });
  const editingNote = el('p', { id: 'editing-note', class: 'editing-note' });
  const putBackBtn = el('button', { type: 'button', id: 'put-back' }, 'Put it back');
  const deleteKeptBtn = el('button', { type: 'button', id: 'delete-kept' }, 'Delete it');
  const keptText = el('span', { id: 'kept-text' });
  const keptNote = el('p', { id: 'kept-note', class: 'editing-note', role: 'status' }, keptText, ' ', putBackBtn, ' ', deleteKeptBtn);
  keptNote.hidden = true;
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
  // AC-102 (d): a sample opens as a version does, asking first when unsaved text would go (openInEditor, below).
  const samples = samplesList((sample) => {
    if (!openInEditor(sample.source, null, sampleConfirm(sample.name))) return false;
    // R7.F2-2: a Save this tab pressed signed out was for the text the sample replaced, so it is over, as at Reset and
    // New bot, and its line goes. Another tab's press stays its own (R6b.1-1).
    if (save?.savePressedHere) {
      markPendingSave(storage, false);
      save.forgetSavePress();
      saveArea.replaceChildren();
    }
    // R7.F2-4: the editor, often off screen under the open list on a phone, takes the focus, with the caret at the
    // start, so the sample's header (its plan) is what shows, not its last lines (Manager's minor (i)).
    editor.setSelectionRange(0, 0);
    editor.scrollTop = 0;
    editor.focus();
    // With the caret at the start, focus() alone may leave the editor just below a phone's screen (R7.F4-1).
    editor.scrollIntoView?.({ block: 'nearest' });
    return true;
  });
  const editorPane = el(
    'section',
    { class: 'pane editor-pane', 'aria-labelledby': 'editor-heading' },
    el('h2', { id: 'editor-heading' }, 'Your bot'),
    samples,
    el('label', { for: 'bot-source' }, "Your bot's JavaScript: onTick(view, api) runs every tick"),
    editorHint,
    editor,
    editorError,
    el('div', { class: 'run-bar' }, el('label', { for: 'opponent' }, 'Opponent'), opponent, el('label', { for: 'map' }, 'Map'), map, el('label', { for: 'seed' }, 'Seed'), seed, runBtn),
    el('div', { class: 'save-bar' }, el('label', { for: 'bot-name' }, 'Bot name'), botName, saveBtn, newBotBtn, resetBtn),
    editingNote,
    keptNote,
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

  // ---- Who is signed in (set by the account's callback below) ---------------------------------------------
  let save: SaveFlow | null = null;
  let person: Person | null = null;
  let store: BotStore | null = null;
  /** The ladders as the person signed in, or as a visitor. */
  let ladder: LadderStore | null = deps.ladder ?? null;
  /** Counts changes of person: an answer asked for before one is dropped when it arrives (R2.1-1). */
  let epoch = 0;
  /** Counts the pages shown: an answer for a page that has gone, or for another person, is dropped. */
  let pageGen = 0;
  let pageViewer: Viewer | null = null;

  // ---- The draft (AC-15) ----------------------------------------------------
  /** The saved bot the editor's text belongs to, or null for a new one. */
  let openBot: { id: string; name: string } | null = null;
  /**
   * Whose the editor's text is: the signed-in person who put it there (typed, opened or saved), or null for text
   * typed signed out, which the next person to sign in adopts (AC-38). R2.1-1: every signed-in edit sets it.
   */
  let draftOwner: string | null = null;
  const STARTER_SHA = sha256(STARTER_BOT);
  /**
   * The hash of the text last opened or saved: other text that is not the starter is unsaved. Replacing unsaved text
   * asks (R2.1-5), and only unsaved text is set aside at a sign-out (R2.2-3). Kept in the draft across a reload.
   */
  let loadedSha: string | null = STARTER_SHA;
  const isPastStarter = (source: string) => PAST_STARTER_SHAS.includes(sha256(source));
  const draft = readDraft(storage);
  editor.value = draft?.source ?? STARTER_BOT;
  if (draft) {
    openBot = draft.bot;
    botName.value = draft.bot?.name ?? draft.name;
    draftOwner = draft.owner;
    loadedSha = draft.loaded ?? null;
    // An untouched starter of an older release is the starter, not typed text (R6a.2-4).
    if (!draft.bot && isPastStarter(draft.source)) {
      editor.value = STARTER_BOT;
      loadedSha = STARTER_SHA;
      writeDraft(storage, { ...draft, source: STARTER_BOT, loaded: STARTER_SHA });
    }
  }
  // The same for text set aside at a sign-out: an old starter there is nothing to put back.
  const asideAtLoad = readAside(storage);
  if (asideAtLoad && !asideAtLoad.bot && isPastStarter(asideAtLoad.source)) clearAside(storage);
  function keepDraft(): void {
    writeDraft(storage, { source: editor.value, bot: openBot, name: botName.value, owner: draftOwner, loaded: loadedSha });
  }
  const unsaved = (than: string | null = null) => editor.value !== STARTER_BOT && editor.value !== than && sha256(editor.value) !== loadedSha;
  function edited(): void {
    if (person) draftOwner = person.id;
    // Text changed after Save was pressed signed out is what gets saved at the sign-in (RM2.R6-1), only in the tab
    // where Save was pressed: another tab's keys do not move the shared mark (R6b.1-1).
    else if (save?.savePressedHere && pendingSave(storage)) retargetPendingSave(storage, sha256(editor.value));
    keepDraft();
  }
  function showEditing(): void {
    editingNote.textContent = openBot ? `Editing ${openBot.name}: Save adds a version.` : 'A new bot: Save names it and keeps version 1.';
    botName.readOnly = !!openBot;
    newBotBtn.hidden = !openBot;
  }
  // The Samples list's status line names the sample in the editor; once the text changes it no longer does (Manager's
  // minor (ii)): a key typed, or any other text put in (putInEditor).
  const sampleStatus = samples.querySelector<HTMLElement>('#samples-status');
  const clearSampleStatus = () => {
    if (!sampleStatus || sampleStatus.textContent === '') return;
    // R7.F4-2: the emptied line keeps the height its text had (one line, or two where the fonts wrap it), so the
    // editor below does not move up under the first key. The next sample's line lets it go (samplesList).
    sampleStatus.style.minHeight = `${sampleStatus.offsetHeight}px`;
    sampleStatus.textContent = '';
  };
  editor.addEventListener('input', () => {
    clearSampleStatus();
    edited();
  });
  botName.addEventListener('input', () => edited());
  /** Puts text in the editor without asking: the starter, a version, or a draft set aside; `write` false keeps the stored draft as it is. */
  function putInEditor(source: string, bot: { id: string; name: string } | null, name: string, owner: string | null, loaded: string | null, write = true): void {
    editor.value = source;
    clearSampleStatus();
    // The last Run's load error was about the text now gone (R7.F2-4).
    editorError.hidden = true;
    editorError.textContent = '';
    editor.removeAttribute('aria-invalid');
    openBot = bot;
    botName.value = bot?.name ?? name;
    draftOwner = owner;
    loadedSha = loaded;
    if (write) keepDraft();
    showEditing();
  }
  resetBtn.addEventListener('click', () => {
    if (!confirmFn(RESET_CONFIRM)) return;
    putInEditor(STARTER_BOT, null, '', null, STARTER_SHA);
    clearDraft(storage);
    markPendingSave(storage, false);
    save?.forgetSavePress();
  });
  newBotBtn.addEventListener('click', () => {
    openBot = null;
    botName.value = '';
    markPendingSave(storage, false);
    save?.forgetSavePress();
    edited();
    showEditing();
  });
  showEditing();

  /**
   * Puts a source in the editor, as a saved bot's version or as a new bot (a version, or a sample: AC-102 (d)); asks
   * first, in `question`'s words, when unsaved text would go (R2.1-5). Answers whether it went in (Cancel: false).
   */
  function openInEditor(source: string, bot: { id: string; name: string } | null, question = OPEN_CONFIRM): boolean {
    if (unsaved(source) && !confirmFn(question)) return false;
    putInEditor(source, bot, '', person?.id ?? null, sha256(source));
    loc.hash = '#/';
    route();
    return true;
  }

  // ---- Matches and replays --------------------------------------------------
  let shown: { replay: Replay; source: string } | null = null;

  function showReplay(replay: unknown, source = '', drops?: PracticeDrops): boolean {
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
    botConsole.setReplay(r, drops);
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
    // `drops`: the worker also says which commands the engine dropped, for the console (AC-95, AC-96).
    const req = { mapId: map.value, seed: seedValue, source: editor.value, opponent: opponent.value, drops: true };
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
    showReplay(r.replay, req.source, r.drops);
  }
  runBtn.addEventListener('click', () => void run());

  // ---- Signed in (AC-30 to AC-38) ---------------------------------------------
  if (deps.account) {
    const account = deps.account;
    save = new SaveFlow({
      area: saveArea,
      replayArea,
      storage,
      // A tab whose sessionStorage cannot be had keeps its press in memory, as before R6b.2-1 (R7.1-4 (1)).
      tabStorage: deps.tabStorage ?? memoryStore(),
      store: () => store,
      person: () => person,
      editor: () => ({ source: editor.value, bot: openBot, name: botName.value }),
      saved: (bot, source, began) => {
        // A save answered after the editor moved on ("New bot", another version opened) does not tie the editor back
        // to the saved bot; only the status line says what was saved (R2.2-5).
        const same = (openBot?.id ?? null) === (began.bot?.id ?? null) && (began.bot !== null || botName.value === began.name);
        if (!same) return;
        openBot = bot;
        botName.value = bot.name;
        // Only text the editor still holds counts as saved: a version opened meanwhile stays as it was (R2.3-7 (4)).
        if (editor.value === source) loadedSha = sha256(source);
        edited();
        showEditing();
      },
      botGone: (bot) => {
        // The bot is in no row any more, so its text is not saved (R2.3-3).
        if (openBot?.id !== bot.id) return;
        loadedSha = null;
        keepDraft();
      },
      signInWithGoogle: () => account.signInWithGoogle(),
      openEmailCode: () => account.openEmailCode(),
    });
    saveBtn.addEventListener('click', () => void save?.save());
    let known = false;
    /**
     * Shows the line under the editor that offers the kept text back (R2.3-1). Its text is written each time it is
     * shown, after it is shown, so it is announced (R2.F1-4 (4), R2.F2-3 (3)). Once the person has seen it, later reports show it again and ask
     * nothing (R2.F1-4 (2)); a tab behind, which they cannot see, does not record that, so the tab in front still asks.
     */
    const offerKept = () => {
      // Shown first, then written: a live region that appears with its text already in it is often not announced
      // (R2.F2-3 (3)).
      keptText.textContent = '';
      keptNote.hidden = false;
      keptText.textContent = KEPT_NOTE;
      if (canAsk()) markOffered(storage);
    };
    /**
     * Asks whether the kept text goes back in the editor. OK puts it back; Cancel, or a false answer of any kind,
     * leaves it kept and shows the line (R2.F1-1). A tab that cannot ask, or text already offered, gets the line.
     */
    const askKept = (text: string, aside: NonNullable<ReturnType<typeof readAside>>, owner: string) => {
      if (aside.offered || !canAsk()) offerKept();
      else if (confirmFn(text)) {
        putInEditor(aside.source, aside.bot, aside.name, owner, aside.loaded ?? null);
        clearAside(storage);
      } else offerKept();
    };
    /** The kept text of the person signed in, or null (and the line goes) when the slot holds nothing of theirs. */
    const keptOfPerson = () => {
      const aside = readAside(storage);
      if (person && aside?.owner === person.id) return aside;
      keptNote.hidden = true;
      return null;
    };
    putBackBtn.addEventListener('click', () => {
      const aside = keptOfPerson();
      if (!aside || !person) return;
      if (unsaved() && !confirmFn(PUT_BACK_CONFIRM)) return;
      putInEditor(aside.source, aside.bot, aside.name, person.id, aside.loaded ?? null);
      clearAside(storage);
      keptNote.hidden = true;
    });
    deleteKeptBtn.addEventListener('click', () => {
      if (!keptOfPerson() || !confirmFn(DELETE_KEPT_CONFIRM)) return;
      clearAside(storage);
      keptNote.hidden = true;
    });
    account.onPerson((p) => {
      const before = person?.id ?? null;
      const now = p?.id ?? null;
      // The same person reported again (the tab became visible, a token refreshed) changes nothing.
      if (known && before === now) return;
      known = true;
      epoch++;
      person = p;
      store = p ? account.storeFor(p.id) : null;
      ladder = (p && account.ladderFor?.(p.id)) || (deps.ladder ?? null);
      myBotsLink.hidden = !p;
      classesLink.hidden = !p;
      adminLink.hidden = true;
      if (p && ladder) {
        const asked = epoch;
        void ladder.isAdmin().then((r) => {
          if (asked === epoch) adminLink.hidden = !(r.ok && r.value);
        });
      }
      keptNote.hidden = true;
      // A person who leaves takes what was on the screen with them: a replay, its result and its console (R2.1-1).
      // What was shown signed out stays for the person who signs in. At the page's first report the person who leaves
      // is the owner of the stored draft, when that is not the person reported: what was run from it goes (R2.3-2).
      if (before !== null || (draftOwner !== null && draftOwner !== now)) {
        // A match still running is theirs too: it is stopped, and the error line under the editor goes (R2.1-1).
        current?.cancel();
        current = null;
        runBtn.disabled = false;
        editorError.hidden = true;
        editorError.textContent = '';
        editor.removeAttribute('aria-invalid');
        viewer.setEmpty();
        botConsole.setReplay(null);
        result.hidden = true;
        shown = null;
      }
      // A signed-in person's text is set aside, not deleted, when the page reports someone else or nobody: nobody is
      // also what a session that could not be refreshed reports (R2.1-2).
      // Only text that is not saved is kept: a version opened and left unchanged is in the database already (R2.2-3).
      // Only the tab whose text the stored draft holds sets it aside and writes the starter; another tab, with older
      // text of the same person, shows the starter and writes nothing, so it does not replace the newer text (R2.3-4).
      // R2.F1-2: a tab whose text is not the stored draft gives way only when the stored draft is itself unsaved text
      // of the same person, or the slot already holds text of theirs set aside at this sign-out; otherwise (another
      // tab reset, opened a version or saved) its own unsaved text is set aside. A slot already offered is older than
      // this sign-out (Cancel leaves it waiting, D-57), so it gives way, as the line says (R2.F2-2).
      if (draftOwner !== null && draftOwner !== now) {
        const stored = readDraft(storage);
        const mine = stored?.source === editor.value;
        const newer = !mine && stored !== null && stored.owner === draftOwner && ((stored.source !== STARTER_BOT && sha256(stored.source) !== (stored.loaded ?? null)) || (!stored.bot && stored.name !== ''));
        const slot = readAside(storage);
        // A name typed on the starter is not text that replaces a kept text of the same person (R2.F3-1).
        const keep = unsaved() || (!openBot && botName.value !== '' && slot?.owner !== draftOwner);
        if (keep && (mine || (!newer && (slot?.owner !== draftOwner || slot.offered === true)))) setAside(storage, { source: editor.value, bot: openBot, name: botName.value, owner: draftOwner, loaded: loadedSha });
        putInEditor(STARTER_BOT, null, '', null, STARTER_SHA, mine);
      }
      /** The same person's kept text waits for the answer of a save pressed signed out (R2.3-1). */
      let keptWaits = false;
      if (now) {
        const aside = readAside(storage);
        // Another person signed in: the last person's set-aside text is deleted.
        if (aside && aside.owner !== now) clearAside(storage);
        else if (aside) {
          // The same person is back. Their text comes back over the starter. Over other text (typed while the page
          // reported nobody), with Save pressed for that text, the save comes first, as AC-38 promises, and the kept
          // text is settled when it has answered (R2.3-1). Over other text with no save waiting, they are asked
          // (R2.2-2); Cancel keeps it under the editor (R2.F1-1).
          if (editor.value === STARTER_BOT) {
            putInEditor(aside.source, aside.bot, aside.name, now, aside.loaded ?? null);
            // A save asked for signed out for the starter is not for this (R2.2-6 (2)); one for another tab's text stays
            // for that tab (RM2.R6-1).
            if (pendingSave(storage, Date.now(), STARTER_SHA)) markPendingSave(storage, false);
            clearAside(storage);
          } else if (pendingSave(storage, Date.now(), sha256(editor.value))) keptWaits = true;
          else askKept(ASIDE_CONFIRM, aside, now);
        }
        // Text typed signed out is adopted by the person who signs in (AC-38). Only a change is written, so a second
        // tab that changed nothing does not write over the stored draft (R2.2-4).
        if (draftOwner === null && editor.value !== STARTER_BOT) {
          draftOwner = now;
          keepDraft();
        }
      }
      const saving = save?.personChanged() ?? null;
      if (keptWaits) {
        const asked = epoch;
        void (saving ?? Promise.resolve(false)).then((ok) => {
          // After another change of person, that change has settled the kept text.
          if (asked !== epoch) return;
          const aside = readAside(storage);
          if (aside?.owner !== now) return;
          // Saved, and the editor still holds what was saved: ask, in words that name both texts. Otherwise (refused,
          // no display name, or the text changed meanwhile) nothing is asked and the kept text stays, offered by a line.
          if (ok && !unsaved()) askKept(SAVED_ASIDE_CONFIRM, aside, now);
          else offerKept();
        });
      }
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
    pageGen++;
    pageViewer?.dispose();
    pageViewer = null;
    const h = loc.hash;
    const version = /^#\/version\/([0-9a-f-]{36})$/.exec(h);
    const known = h === '#/my-bots' || version;
    const page = known ? null : ladderRoute(h);
    if (known || page) {
      home.hidden = true;
      other.hidden = false;
      viewer.pause();
    }
    if (page) {
      const gen = pageGen;
      const asked = epoch;
      const ctx: PageCtx = {
        ladder,
        person,
        bots: person ? store : null,
        renamedBot: (id, name) => {
          if (openBot?.id === id) renamedOpenBot(name);
        },
        live: () => gen === pageGen && asked === epoch,
        viewer: { readToken: deps.readToken, raf: deps.raf, cancelRaf: deps.cancelRaf },
        ownViewer: (v) => {
          if (gen === pageGen) pageViewer = v;
          else v.dispose();
        },
      };
      // On the real address the hash change routes once by itself; a test's location has no listener (R5.1-9 (1)).
      const go = (hash: string) => {
        const same = loc.hash === hash;
        loc.hash = hash;
        if (deps.location || same) route();
      };
      page(other, { ...ctx, confirm: confirmFn, go, hub: deps.hub ?? null, later: deps.later, download: deps.download ?? browserDownload });
      return;
    }
    if (known) {
      // An answer that arrives after a change of person is the last person's: it is dropped (R2.1-1).
      const asked = epoch;
      const still = () => asked === epoch;
      const asker = person?.id ?? null;
      if (version) mountVersionPage(other, { store, person, versionId: version[1], open: (source) => still() && openInEditor(source, null) });
      else
        mountMyBots(other, {
          store,
          account: person?.email ?? person?.id ?? '',
          ladder: ladder && person ? { store: ladder, userId: person.id } : undefined,
          confirm: confirmFn,
          download: deps.download ?? browserDownload,
          open: (source, bot) => still() && openInEditor(source, bot),
          openReplay: (replay) => {
            if (!still()) return;
            loc.hash = '#/';
            route();
            showReplay(replay);
          },
          afterDeleteAll: () => {
            // Dropped when another person is signed in by then (R2.2-6 (1)); applied for the same person after a
            // sign-out and sign-in, since their rows are gone either way (R2.F1-5 (3)).
            if ((person?.id ?? null) !== asker) return;
            openBot = null;
            botName.value = '';
            // The text is in no row any more, so it is not saved (R2.3-3).
            loadedSha = null;
            keepDraft();
            showEditing();
          },
          openBotId: () => openBot?.id ?? null,
          // These two are called only while the editor holds the bot the answer is about (openBotId), which is never
          // another person's; so they hold after the same person signs out and in again (R2.3-7 (3)).
          forgetOpenBot: () => {
            openBot = null;
            botName.value = '';
            loadedSha = null;
            keepDraft();
            showEditing();
          },
          renamedOpenBot,
        });
      return;
    }
    other.hidden = true;
    other.replaceChildren();
    home.hidden = false;
  }

  /** The editor's bot was renamed (on My bots or on its page): its name field and draft follow. */
  function renamedOpenBot(name: string): void {
    if (!openBot) return;
    openBot = { id: openBot.id, name };
    botName.value = name;
    keepDraft();
    showEditing();
  }

  type PageDeps = PageCtx & { confirm: (t: string) => boolean; go: (hash: string) => void; hub: Hub | null; later?: (f: () => void, ms: number) => void; download: (name: string, text: string, type?: string) => void };
  /** Milestone 5's pages by their address, or null for another address. */
  function ladderRoute(h: string): ((root: HTMLElement, d: PageDeps) => void) | null {
    if (h === '#/ladder' || h === '#/ladder/human') return (r, d) => mountLadderPage(r, d, 'human');
    if (h === '#/ladder/agent') return (r, d) => mountLadderPage(r, d, 'agent');
    if (h === '#/classes') return (r, d) => mountClassesPage(r, d);
    if (h === '#/agent') return (r, d) => mountAgentPage(r, d);
    if (h === '#/privacy') return (r) => mountPrivacyPage(r);
    if (h === '#/docs') return (r) => mountDocsPage(r);
    if (h === '#/admin') return (r, d) => mountAdmin(r, d);
    const two = new RegExp(`^#/bot/(${UUID})/(${UUID})$`).exec(h);
    if (two) return (r, d) => mountBotPage(r, d, two[1], two[2]);
    // A match's address may carry a bot of the match (R5.1-5), whose list holds the match also when it is old.
    const match = new RegExp(`^#/match/(${UUID})/(${UUID})(?:/(${UUID}))?$`).exec(h);
    if (match) return (r, d) => mountMatchPage(r, d, match[1], match[2], match[3]);
    const cls = new RegExp(`^#/class/(${UUID})$`).exec(h);
    if (cls) return (r, d) => mountClassPage(r, d, cls[1]);
    return null;
  }
  if (!deps.location) {
    // `/admin`, `/ladder`, `/classes`, `/agent` and `/privacy` (served as the page by the site's fallback) open the hash route.
    const m = /^\/(admin|ladder|classes|agent|privacy|docs)$/.exec(window.location.pathname);
    if (m && !window.location.hash) history.replaceState(null, '', `/#/${m[1]}`);
    window.addEventListener('hashchange', () => route());
  }
  route();

  if (deps.mountSignIn) deps.mountSignIn(signin);
  else signin.append(el('span', { class: 'signin-note' }, 'Sign-in is off in this preview.'));
  return { editor, viewer, console: botConsole, run, showReplay, route, save };
}

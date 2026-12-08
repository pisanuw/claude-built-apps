/**
 * Entering a saved version in a ladder, and withdrawing it (US-11, US-13), in "My bots": AC-63 (pending, then
 * active after its first round, or rejected with the reason; at most 3 entries a ladder, the database's limit),
 * AC-64 (a newer version withdraws the old entry and starts at 1000, and the page says so before the owner
 * confirms), AC-65 (withdraw), AC-67 (a class ladder the person joined), AC-70 ("Agent bot" needs a note of at
 * most 500 characters and goes in the agent ladder; a bot is in one track only) and AC-94 (a note an admin removed
 * cannot be put back: the database's words, beside the note).
 */
import type { ClassLadder, LadderStore, MyEntry, PublicLadder } from '../lib/ladder.ts';
import { isLocked } from '../lib/moderation.ts';
import { el } from './dom.ts';

export const NOTE_MAX = 500;
export const NOTE_NEEDED = 'An agent bot needs a note of at most 500 characters: the agent, the prompt or time limit, and what the agent was given.';
export const ALREADY_ENTERED = 'This version is already entered. Save a new version to enter it again.';
/** The database's words for a version rejected in that ladder (0001's enter_ladder), said before any request (R5.3-2 (1)). */
export const REJECTED_HERE = 'This version was rejected in this ladder: enter a new version.';

/** What My bots read once for every bot's entry controls. */
export interface EntryContext {
  store: LadderStore;
  publicLadders: PublicLadder[];
  classes: ClassLadder[];
  entries: MyEntry[];
  /** The person's bots' own agent notes, which start each note box (R5.1-9 (3)). */
  notes: Map<string, string>;
  confirm: (text: string) => boolean;
  /** Reloads My bots after a change; `notice` is shown under that bot's controls afterwards (R5.1-9 (2)). */
  reload: (notice?: Notice) => void;
  /** A line to show under one bot's controls, from the change that reloaded the list. */
  notice?: Notice;
  live: () => boolean;
}

export interface Notice {
  botId: string;
  text: string;
}

interface LadderChoice {
  id: string;
  label: string;
  agent: boolean;
  kind: 'public' | 'class';
}

function choices(ctx: EntryContext): LadderChoice[] {
  const pub = ctx.publicLadders.map((l) => ({ id: l.id, label: l.track === 'agent' ? 'Agent bots (the agent track)' : 'Human bots', agent: l.track === 'agent', kind: 'public' as const }));
  pub.sort((a, b) => Number(a.agent) - Number(b.agent));
  return [...pub, ...ctx.classes.map((c) => ({ id: c.id, label: `Class: ${c.name}`, agent: false, kind: 'class' as const }))];
}

/** The ladder's name as the person reads it. */
export function ladderLabel(ctx: Pick<EntryContext, 'publicLadders' | 'classes'>, id: string): string {
  const p = ctx.publicLadders.find((l) => l.id === id);
  if (p) return p.track === 'agent' ? 'Agent bots' : 'Human bots';
  const c = ctx.classes.find((l) => l.id === id);
  return c ? c.name : 'A ladder';
}

/** The track a bot is in, from its entries in the public ladders (a bot is in one track only, AC-70). */
export function trackOf(ctx: Pick<EntryContext, 'publicLadders' | 'entries'>, botId: string): 'human' | 'agent' | null {
  for (const e of ctx.entries) {
    if (e.botId !== botId) continue;
    const p = ctx.publicLadders.find((l) => l.id === e.ladderId);
    if (p) return p.track;
  }
  return null;
}

/** The confirmation of AC-64, or null when the bot has no live entry in that ladder. */
export function replaceText(ctx: Pick<EntryContext, 'publicLadders' | 'classes' | 'entries'>, botName: string, botId: string, ladderId: string, newVersion: number, versionOf: (versionId: string) => number | null): string | null {
  const live = ctx.entries.find((e) => e.botId === botId && e.ladderId === ladderId && (e.status === 'pending' || e.status === 'active'));
  if (!live) return null;
  const old = versionOf(live.versionId);
  return `Enter version ${newVersion} of ${botName} in ${ladderLabel(ctx, ladderId)}? Your entry of ${old === null ? 'an older version' : `version ${old}`} is withdrawn: it stays in the history and is not scheduled again. Version ${newVersion} starts at rating 1000.`;
}

function statusText(e: MyEntry): string {
  if (e.status === 'pending') return 'pending: it plays in the next round';
  if (e.status === 'active') return `active, rating ${Math.round(e.rating)}`;
  // The reason is a sentence with its own full stop, which is not doubled (Manager's minor (a) of acceptance/m5.md).
  if (e.status === 'rejected') return `rejected: ${(e.rejectReason ?? 'no reason given').replace(/\.+$/, '')}. Enter a new version to play again`;
  return e.status;
}

/**
 * The entry controls under one bot: the ladder, the note for the agent track, Enter, and the bot's entries with
 * Withdraw. `version()` is the version picked in the bot's own version list.
 */
export function entryControls(ctx: EntryContext, bot: { id: string; name: string }, version: () => { id: string; version: number } | null, versionOf: (versionId: string) => number | null): HTMLElement {
  const box = el('div', { class: 'entry-box' });
  const ladderSel = el('select', { 'aria-label': `Ladder for ${bot.name}`, class: 'entry-ladder' });
  const track = trackOf(ctx, bot.id);
  for (const c of choices(ctx)) {
    // A bot is in one track only: the other public ladder is not offered once the first entry fixed it (AC-70).
    if (c.kind === 'public' && track !== null && c.agent !== (track === 'agent')) continue;
    ladderSel.append(el('option', { value: c.id, 'data-agent': String(c.agent) }, c.label));
  }
  const noteId = `note-${bot.id}`;
  const note = el('textarea', { id: noteId, class: 'entry-note', maxlength: String(NOTE_MAX), rows: '3', 'aria-describedby': `${noteId}-hint ${noteId}-error` });
  note.value = ctx.notes.get(bot.id) ?? '';
  const noteHint = el('p', { class: 'hint', id: `${noteId}-hint` }, 'Required for an agent bot (at most 500 characters): the agent, the prompt or time limit, what the agent was given. The standings show it as self-declared.');
  const noteError = el('p', { class: 'save-error', role: 'alert', id: `${noteId}-error` });
  noteError.hidden = true;
  const noteBox = el('div', { class: 'note-box' }, el('label', { for: noteId }, 'Agent note'), noteHint, note, noteError);
  const isAgent = () => ladderSel.selectedOptions[0]?.getAttribute('data-agent') === 'true';
  const showNote = () => (noteBox.hidden = !isAgent());
  ladderSel.addEventListener('change', showNote);
  showNote();
  const enterBtn = el('button', { type: 'button', class: 'enter-ladder' }, 'Enter');
  const status = el('p', { class: 'save-status', role: 'status', tabindex: '-1' });
  if (ctx.notice?.botId === bot.id) {
    status.textContent = ctx.notice.text;
    status.classList.add('entry-notice');
  }
  enterBtn.addEventListener('click', () => {
    noteError.hidden = true;
    status.textContent = '';
    const v = version();
    if (!v) return;
    const agent = isAgent();
    // A version the database would refuse in that ladder, already entered or rejected there: nothing to ask and
    // nothing to send, before the note is looked at (R5.2-4; R5.3-2 (1) and (2)). A note does not change it, and an
    // admin may have removed the note, so the page promises nothing about the next version's note.
    const here = ctx.entries.filter((e) => e.botId === bot.id && e.ladderId === ladderSel.value && e.versionId === v.id);
    if (here.some((e) => e.status === 'pending' || e.status === 'active')) return void (status.textContent = ALREADY_ENTERED);
    // A reject reason stays when the entry is later withdrawn, and the database refuses on either (R5.F1-1).
    if (here.some((e) => e.status === 'rejected' || e.rejectReason !== null)) return void (status.textContent = REJECTED_HERE);
    const text = note.value.trim();
    if (agent && (text.length === 0 || [...note.value].length > NOTE_MAX)) {
      noteError.textContent = NOTE_NEEDED;
      noteError.hidden = false;
      return;
    }
    const ask = replaceText(ctx, bot.name, bot.id, ladderSel.value, v.version, versionOf);
    if (ask && !ctx.confirm(ask)) return;
    enterBtn.disabled = true;
    const ladderId = ladderSel.value;
    void ctx.store.enter(ladderId, v.id, agent ? note.value : null).then((r) => {
      enterBtn.disabled = false;
      if (!ctx.live()) return;
      if (r.ok) {
        ctx.reload({ botId: bot.id, text: `Entered ${bot.name} version ${v.version} in ${ladderLabel(ctx, ladderId)}. It is pending until its first round.` });
      } else if (agent && isLocked(r.message)) {
        // AC-94: beside the note, the database's words unchanged; nothing else is disabled.
        noteError.textContent = `Your agent note: ${r.message}`;
        noteError.hidden = false;
      } else status.textContent = r.message;
    });
  });

  const list = el('ul', { class: 'entry-list' });
  for (const e of ctx.entries.filter((x) => x.botId === bot.id && x.status !== 'withdrawn')) {
    const v = versionOf(e.versionId);
    const li = el('li', { class: `entry entry-${e.status}`, 'data-entry': e.id }, `${ladderLabel(ctx, e.ladderId)}: version ${v ?? '?'}, ${statusText(e)}. `);
    if (e.status === 'pending' || e.status === 'active') {
      const w = el('button', { type: 'button', class: 'withdraw' }, 'Withdraw');
      w.addEventListener('click', () => {
        if (!ctx.confirm(`Withdraw ${bot.name} from ${ladderLabel(ctx, e.ladderId)}? It stops playing and leaves the standings. Its past matches stay visible unless you delete the bot.`)) return;
        void ctx.store.withdraw(e.id).then((r) => {
          if (!ctx.live()) return;
          // Its line, under the bot, takes the focus the reload took away (R5.2-3 (6)).
          if (r.ok) ctx.reload({ botId: bot.id, text: `Withdrew ${bot.name} from ${ladderLabel(ctx, e.ladderId)}.` });
          else li.append(el('span', { class: 'save-error' }, r.message));
        });
      });
      li.append(w);
    }
    list.append(li);
  }
  box.append(el('h4', {}, 'Ladders'), ...(list.childElementCount ? [list] : []), el('div', { class: 'bot-row' }, ladderSel, enterBtn), noteBox, status);
  return box;
}

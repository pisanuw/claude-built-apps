// "AI replies" (AC-20 to AC-25): the note, the person's own key, "Suggest replies", and up to three replies to edit
// and use. Nothing is added to the chat without a press of "Use this one".
import { cleanKey, forgetKey, keepKey, readKey, type Outcome, type Why } from '../ai';
import type { Chat } from '../chat';
import { NOTE_MAX, canSuggest, cutCodePoints, replyInput, type ReplyInput } from '../replies';
import { el } from './dom';

export const AI_TEXT = {
  heading: 'AI replies',
  sends: 'Asking for replies sends the messages in this chat and your note to Anthropic. Your photo is never sent.',
  note: 'How should they sound?',
  noteHint: 'Optional, up to 200 characters.',
  keyLabel: 'Your Anthropic API key',
  keepKey: 'Keep my key',
  keyHint: 'It is kept in this browser until you forget it, and sent only to Anthropic.',
  keyKept: 'Your Anthropic key is kept in this browser.',
  keyForVisit: 'Your Anthropic key is kept for this visit only: this browser does not let the page keep it.',
  badKey: 'That key has a character a key cannot have. Copy it again from your Anthropic console.',
  forget: 'Forget my key',
  needKey: 'Paste your Anthropic API key first.',
  notKept: 'This browser would not keep the key. Allow site data, or use a normal window.',
  suggest: 'Suggest replies',
  cancel: 'Cancel',
  writeFirst: 'Write your message first, then ask for a reply.',
  waiting: 'Writing replies…',
  ready: 'The replies are below.',
  use: 'Use this one',
  tryAgain: 'Try again',
  close: 'Close',
  full: 'A chat holds at most 200 messages. Delete one to use a reply.',
} as const;

/** AC-24: a plain sentence for each way a request can fail. A cancel says nothing. */
export const WHY_TEXT: Readonly<Record<Exclude<Why, 'cancelled'>, string>> = {
  key: 'Anthropic did not accept this key. Check it, or forget it and paste another.',
  limit: 'Your key has reached a rate or credit limit at Anthropic. Wait a little, or check your plan and credit.',
  connection: 'The connection was lost before the replies came. Check your connection and try again.',
  unreadable: 'The answer could not be read. Try again.',
  declined: 'Anthropic declined to write replies for this chat. Change the chat or the note and try again.',
  other: 'Anthropic could not answer just now. Try again in a moment.',
};

export interface RepliesDeps {
  /** This browser's localStorage, where the key is kept. */
  storage: Storage;
  askReplies(key: string, input: ReplyInput, signal: AbortSignal): Promise<Outcome>;
  /** Calls back when another tab changes the kept key (the window's `storage` event). */
  onStorage(listener: () => void): void;
  /** True when the browser refused its storage and the key is kept in memory for this visit only. */
  keyForVisitOnly?: boolean;
}

export interface RepliesHost {
  chat(): Chat;
  /** Puts a reply in the chat and redraws; returns false when the chat is full. */
  use(text: string): boolean;
}

export interface RepliesPanel {
  element: HTMLElement;
  /** Called after every redraw: the chat may now allow or forbid a request. */
  update(): void;
  /** Drops a running request and the replies shown: the chat they were for was replaced (R2.1-6). */
  reset(): void;
}

export function repliesPanel(host: RepliesHost, deps: RepliesDeps): RepliesPanel {
  let waiting: AbortController | null = null;
  let seq = 0;
  let message = '';

  const sendsNote = el('p', { class: 'note', id: 'ai-sends' }, AI_TEXT.sends);
  const note = el('input', {
    type: 'text',
    autocomplete: 'off',
    'aria-describedby': 'ai-note-hint',
    oninput: () => {
      // Up to 200 code points (AC-20); maxlength would count UTF-16 units.
      const cut = cutCodePoints(note.value, NOTE_MAX);
      if (cut !== note.value) note.value = cut;
    },
  });
  const noteField = el('label', { class: 'f' }, AI_TEXT.note, note, el('span', { class: 'hint', id: 'ai-note-hint' }, AI_TEXT.noteHint));

  const keyInput = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'ai-key-hint' });
  const keepButton = el('button', { type: 'button', onclick: () => keep() }, AI_TEXT.keepKey);
  const askKey = el(
    'div',
    { class: 'key' },
    el('label', { class: 'f' }, AI_TEXT.keyLabel, keyInput),
    keepButton,
    el('p', { class: 'note', id: 'ai-key-hint' }, AI_TEXT.keyHint),
  );
  const forgetButton = el('button', { type: 'button', onclick: () => forget() }, AI_TEXT.forget);
  const kept = el('div', { class: 'key row' }, el('p', {}, deps.keyForVisitOnly ? AI_TEXT.keyForVisit : AI_TEXT.keyKept), forgetButton);

  const suggest = el('button', { type: 'button', 'aria-describedby': 'ai-sends', onclick: () => ask() }, AI_TEXT.suggest);
  const cancel = el('button', { type: 'button', hidden: true, onclick: () => stop() }, AI_TEXT.cancel);
  const status = el('p', { class: 'ai-status', role: 'status' });

  const list = el('ol', { class: 'replies-list', 'aria-label': 'Replies' });
  const again = el('button', { type: 'button', onclick: () => ask() }, AI_TEXT.tryAgain);
  const close = el('button', { type: 'button', onclick: () => closeReplies() }, AI_TEXT.close);
  const replies = el('div', { class: 'replies', hidden: true }, list, el('div', { class: 'row' }, again, close));

  const element = el(
    'section',
    { class: 'ai', 'aria-labelledby': 'ai-h' },
    el('h2', { id: 'ai-h' }, AI_TEXT.heading),
    noteField,
    askKey,
    kept,
    el('div', { class: 'row' }, suggest, cancel),
    sendsNote,
    status,
    replies,
  );

  function renderKey(): void {
    const has = readKey(deps.storage) !== null;
    askKey.hidden = has;
    kept.hidden = !has;
  }

  function update(): void {
    const ok = canSuggest(host.chat().m);
    suggest.disabled = !ok || !!waiting;
    again.disabled = !ok || !!waiting;
    cancel.hidden = !waiting;
    // A sentence about the last press or the key (R2.1-3), and AC-20's sentence whenever the button is disabled for
    // want of your message, both when both hold (R2.2-1). Written only when it changes, so a screen reader is not told
    // it again at every keystroke.
    const text = waiting ? AI_TEXT.waiting : [message, ok ? '' : AI_TEXT.writeFirst].filter(Boolean).join(' ');
    if (status.textContent !== text) status.textContent = text;
  }

  function say(text: string): void {
    message = text;
    update();
  }

  /** Keeps the typed key. "Keep my key" then puts the focus on "Forget my key"; "Suggest replies" leaves it on the
   * press, so the replies can take it and a second Enter cannot forget the key just pasted (R2.2-2). */
  function keep(moveFocus = true): boolean {
    if (!keyInput.value.trim()) {
      say(AI_TEXT.needKey);
      keyInput.focus();
      return false;
    }
    // Quotes and spaces around a pasted key are taken off; a character no key has is refused (R2.1-4).
    const typed = cleanKey(keyInput.value);
    if (!typed) {
      say(AI_TEXT.badKey);
      keyInput.focus();
      return false;
    }
    if (!keepKey(deps.storage, typed)) {
      say(AI_TEXT.notKept);
      return false;
    }
    keyInput.value = '';
    renderKey();
    say('');
    if (moveFocus) forgetButton.focus();
    return true;
  }

  function forget(): void {
    forgetKey(deps.storage);
    renderKey();
    say('');
    keyInput.focus();
  }

  /** Drops a running request: its answer, when it comes, is not shown. */
  function drop(): void {
    seq++;
    waiting?.abort();
    waiting = null;
  }

  function stop(): void {
    if (!waiting) return;
    drop();
    say('');
    suggest.focus();
  }

  /** Where the focus may be taken from when replies arrive: the press that asked, or nowhere (R2.1-2). */
  function focusIsOurs(): boolean {
    const a = document.activeElement;
    return !a || a === document.body || a === suggest || a === again || a === cancel || list.contains(a);
  }

  function ask(): void {
    if (waiting || !canSuggest(host.chat().m)) return;
    // A key typed but not yet kept is kept by the press; the kept key is read at every press (AC-21).
    if (keyInput.value.trim() && !keep(false)) return;
    const key = readKey(deps.storage);
    if (!key) {
      renderKey();
      say(AI_TEXT.needKey);
      keyInput.focus();
      return;
    }
    if (cleanKey(key) !== key) {
      say(AI_TEXT.badKey);
      return;
    }
    const id = ++seq;
    const ctrl = new AbortController();
    waiting = ctrl;
    message = '';
    update();
    void deps.askReplies(key, replyInput(host.chat(), note.value), ctrl.signal).then((out) => {
      if (id !== seq) return;
      waiting = null;
      if (out.kind == 'replies') {
        showReplies(out.replies);
        say(AI_TEXT.ready);
      } else if (out.why == 'cancelled') say('');
      else say(WHY_TEXT[out.why]);
    });
  }

  function showReplies(texts: string[]): void {
    // The person may have gone on typing in the chat while waiting: the focus moves only if it is still where the
    // press left it, or in the replies about to be replaced. Read before they are removed (R2.1-2, R2.2-3).
    const take = focusIsOurs();
    list.replaceChildren(
      ...texts.map((t, i) => {
        const n = i + 1;
        const use = el('button', { type: 'button', 'aria-label': `${AI_TEXT.use} (reply ${n})`, onclick: () => useReply(box.value) }, AI_TEXT.use);
        // An emptied reply cannot be used: it would add an empty bubble.
        const box = el('textarea', { 'aria-label': `Reply ${n}`, rows: 3, maxlength: 2000, oninput: () => (use.disabled = !box.value.trim()) });
        box.value = t;
        return el('li', {}, box, use);
      }),
    );
    replies.hidden = false;
    if (take) list.querySelector('textarea')?.focus();
  }

  function useReply(text: string): void {
    if (!host.use(text)) {
      say(AI_TEXT.full);
      return;
    }
    // A request still running is for the chat as it was: drop it.
    if (waiting) drop();
    replies.hidden = true;
    list.replaceChildren();
    say('');
  }

  function closeReplies(): void {
    // "Try again" may still be running: its answer would open the closed replies again (R2.1-2).
    drop();
    replies.hidden = true;
    list.replaceChildren();
    say('');
    suggest.focus();
  }

  function reset(): void {
    drop();
    replies.hidden = true;
    list.replaceChildren();
    say('');
  }

  deps.onStorage(renderKey);
  renderKey();
  update();
  return { element, update, reset };
}

// "AI replies" (AC-20 to AC-25): the note, the person's own key, "Suggest replies", and up to three replies to edit
// and use. Nothing is added to the chat without a press of "Use this one".
import { forgetKey, keepKey, readKey, type Outcome, type Why } from '../ai';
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
  forget: 'Forget my key',
  needKey: 'Paste your Anthropic API key first.',
  notKept: 'This browser would not keep the key. Allow site data, or use a normal window.',
  suggest: 'Suggest replies',
  cancel: 'Cancel',
  writeFirst: 'Write your message first, then ask for a reply.',
  waiting: 'Writing replies…',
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
  const kept = el('div', { class: 'key row' }, el('p', {}, AI_TEXT.keyKept), forgetButton);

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
    status.textContent = waiting ? AI_TEXT.waiting : ok ? message : AI_TEXT.writeFirst;
  }

  function say(text: string): void {
    message = text;
    update();
  }

  function keep(): boolean {
    const typed = keyInput.value.trim();
    if (!typed) {
      say(AI_TEXT.needKey);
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
    forgetButton.focus();
    return true;
  }

  function forget(): void {
    forgetKey(deps.storage);
    renderKey();
    say('');
    keyInput.focus();
  }

  function stop(): void {
    if (!waiting) return;
    seq++;
    waiting.abort();
    waiting = null;
    say('');
    suggest.focus();
  }

  function ask(): void {
    if (waiting || !canSuggest(host.chat().m)) return;
    // A key typed but not yet kept is kept by the press; the kept key is read at every press (AC-21).
    if (keyInput.value.trim() && !keep()) return;
    const key = readKey(deps.storage);
    if (!key) {
      renderKey();
      say(AI_TEXT.needKey);
      keyInput.focus();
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
        say('');
      } else if (out.why == 'cancelled') say('');
      else say(WHY_TEXT[out.why]);
    });
  }

  function showReplies(texts: string[]): void {
    list.replaceChildren(
      ...texts.map((t, i) => {
        const n = i + 1;
        const box = el('textarea', { 'aria-label': `Reply ${n}`, rows: 3, maxlength: 2000 });
        box.value = t;
        const use = el('button', { type: 'button', 'aria-label': `${AI_TEXT.use} (reply ${n})`, onclick: () => useReply(box.value) }, AI_TEXT.use);
        return el('li', {}, box, use);
      }),
    );
    replies.hidden = false;
    list.querySelector('textarea')?.focus();
  }

  function useReply(text: string): void {
    if (!host.use(text)) {
      say(AI_TEXT.full);
      return;
    }
    // A request still running is for the chat as it was: drop it.
    if (waiting) {
      seq++;
      waiting.abort();
      waiting = null;
    }
    replies.hidden = true;
    list.replaceChildren();
    say('');
  }

  function closeReplies(): void {
    replies.hidden = true;
    list.replaceChildren();
    say('');
    suggest.focus();
  }

  deps.onStorage(renderKey);
  renderKey();
  update();
  return { element, update };
}

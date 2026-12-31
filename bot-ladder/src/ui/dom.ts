/**
 * The small DOM helpers milestone 5's screens share. Every string goes in as text (`append` of a string makes a
 * text node), never as HTML, so what a person wrote (a bot name, an agent note, a class ladder's name, a handle)
 * cannot become markup (AC-85).
 */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const c of children) e.append(c);
  return e;
}

/** A date and time in the reader's own form. */
export function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/** A message of the database's or the hub's, as an alert line. */
export function errorLine(text: string, id?: string): HTMLParagraphElement {
  return el('p', { class: 'save-error', role: 'alert', ...(id ? { id } : {}) }, text);
}

/** The failure state of a screen: the words and Retry (AC-60's "could not load them and offers Retry"). */
export function retryBox(box: HTMLElement, message: string, again: () => void): void {
  const b = el('button', { type: 'button', class: 'retry' }, 'Retry');
  b.addEventListener('click', again);
  box.replaceChildren(errorLine(message), b);
}

/** What `askInPage` needs: the button that asks, where the question goes, and what a yes does. */
export interface AskInPage {
  trigger: HTMLButtonElement;
  /** The element the question is appended to. */
  box: HTMLElement;
  question: string;
  /** The yes button's words, and its accessible name when the words alone do not say which item it is for. */
  yes: string;
  yesName?: string;
  onYes: () => void;
}

/**
 * A question asked in the page rather than with `window.confirm`, which the in-app browsers of mail and chat apps
 * often answer "no" at once without showing it. Pressing the trigger shows the question with its yes button and
 * Cancel, and moves the focus to the question; Cancel, Escape or the trigger again close it and give the focus back
 * to the trigger. Only the yes button calls `onYes`, so the action never happens without the question answered yes.
 */
let asked = 0;
export function askInPage(o: AskInPage): void {
  let open: HTMLElement | null = null;
  const close = () => {
    open?.remove();
    open = null;
    o.trigger.setAttribute('aria-expanded', 'false');
    o.trigger.focus();
  };
  o.trigger.setAttribute('aria-expanded', 'false');
  o.trigger.addEventListener('click', () => {
    if (open) return close();
    const q = el('p', { class: 'ask-question', tabindex: '-1' }, o.question);
    const yes = el('button', { type: 'button', class: 'ask-yes', ...(o.yesName ? { 'aria-label': o.yesName } : {}) }, o.yes);
    const no = el('button', { type: 'button', class: 'ask-cancel' }, 'Cancel');
    const box = el('div', { class: 'ask', role: 'group' }, q, el('div', { class: 'bot-row' }, yes, no));
    q.id = `ask-question-${++asked}`;
    box.setAttribute('aria-labelledby', q.id);
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
    });
    no.addEventListener('click', close);
    yes.addEventListener('click', () => {
      close();
      o.onYes();
    });
    open = box;
    o.trigger.setAttribute('aria-expanded', 'true');
    o.box.append(box);
    q.focus();
  });
}

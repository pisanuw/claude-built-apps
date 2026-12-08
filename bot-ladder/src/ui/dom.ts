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

/**
 * A copy button (AC-36, AC-37): it copies its text to the clipboard and says "Copied."; with no clipboard (or one the
 * browser refuses) the text is shown in a box, selected, to copy by hand.
 */
import { el } from './dom';

export const COPIED = 'Copied.';
export const COPY_BY_HAND = 'Copy it from the box below.';

export interface Copier {
  root: HTMLElement;
  button: HTMLButtonElement;
  /** Takes away the last "Copied." and the box (a new run makes a new link). */
  reset(): void;
}

export function createCopier(o: { label: string; boxLabel: string; text(): string; copied(): void; className: string }): Copier {
  const button = el('button', { type: 'button', class: 'secondary' }, o.label);
  const status = el('p', { class: 'copy-status', role: 'status' });
  const box = el('textarea', { class: 'copy-box', readonly: true, rows: 2, 'aria-label': o.boxLabel, hidden: true });
  const root = el('div', { class: `copier ${o.className}` }, button, status, box);
  const byHand = (text: string) => {
    box.value = text;
    box.hidden = false;
    status.textContent = COPY_BY_HAND;
    box.focus({ preventScroll: true });
    box.select();
  };
  button.addEventListener('click', () => {
    const text = o.text();
    box.hidden = true;
    status.textContent = '';
    const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clip?.writeText) {
      byHand(text);
      return;
    }
    clip.writeText(text).then(
      () => {
        status.textContent = COPIED;
        o.copied();
      },
      () => byHand(text),
    );
  });
  return {
    root,
    button,
    reset() {
      status.textContent = '';
      box.hidden = true;
      box.value = '';
    },
  };
}

/**
 * A dialog that asks before an action (the adult confirmation of AC-58, "Delete deck", "Stop sharing", "Delete all my
 * decks"): a labelled `role="dialog"` with `aria-modal`, the focus inside it and kept there, Escape or "Cancel" to
 * close, and the focus back on the button that opened it. It is drawn inside the screen it belongs to, so when the
 * screen is drawn again (a change of person, AC-62) the question goes with it and its action never runs.
 */
import { MESSAGES } from '../core/messages';
import { button, el, type Child } from './dom';

export interface AskOptions {
  /** Where the dialog is drawn: the screen's own node. */
  host: HTMLElement;
  title: string;
  body?: Child[];
  confirm: string;
  /** Checked when the confirm button is pressed: a sentence keeps the dialog open and says why. */
  check?: () => string | null;
  /** The control the focus returns to; by default the element that had it. */
  opener?: HTMLElement | null;
  /** The element that takes the focus first; by default the first control. */
  first?: () => HTMLElement | null;
  /** A destructive question: the focus starts on "Cancel", so a second Enter does not act (Manager's observation 2). */
  safe?: boolean;
}

let dialogs = 0;

/** Asks; true when confirmed, false on Cancel or Escape. Never settles if the screen is drawn again first. */
export function ask(opts: AskOptions): Promise<boolean> {
  const doc = opts.host.ownerDocument;
  const opener = opts.opener ?? (doc.activeElement as HTMLElement | null);
  const id = `dlg${++dialogs}`;
  return new Promise((resolve) => {
    const why = el('p', { class: 'field-error', role: 'alert', hidden: true });
    const done = (yes: boolean) => {
      box.remove();
      if (opener?.isConnected) opener.focus();
      resolve(yes);
    };
    const ok = button(opts.confirm, () => {
      const reason = opts.check?.() ?? null;
      why.textContent = reason ?? '';
      why.hidden = !reason;
      if (!reason) done(true);
    }, { class: 'primary' });
    const cancel = button(MESSAGES.cancel, () => done(false));
    const box = el(
      'div',
      { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-t` },
      el('h2', { id: `${id}-t` }, opts.title),
      ...(opts.body ?? []),
      why,
      el('div', { class: 'actions' }, ok, cancel),
    );
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        done(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const focusable = [...box.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href]')].filter((x) => !x.hidden && !x.closest('[hidden]'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && doc.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && doc.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    opts.host.append(box);
    (opts.first?.() ?? (opts.safe ? cancel : box.querySelector<HTMLElement>('input, button')))?.focus();
  });
}

/**
 * "Send to a friend" (AC-23) and "Make a link" (AC-27): the device's share sheet where `navigator.share` exists,
 * otherwise the clipboard, and what the page shows for each outcome.
 */
import { SHARE_TEXT } from '../core/messages';
import { el } from './dom';

/**
 * - `shared`: the share sheet took it;
 * - `cancelled`: the player closed the share sheet;
 * - `copied`: the text is on the clipboard;
 * - `failed`: neither worked, so the page shows the text, selected, to copy by hand.
 */
export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/**
 * Shares `text` as one piece of text (its address is inside it, so a share target does not add it twice). A share
 * sheet that fails for another reason than the player's cancel falls back to the clipboard (D-47).
 */
export async function sendText(text: string, nav: Navigator): Promise<ShareOutcome> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ text });
      return 'shared';
    } catch (e) {
      // A DOMException; read by its name, which is all every browser agrees on.
      if (typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError') return 'cancelled';
    }
  }
  try {
    if (!nav.clipboard) return 'failed';
    await nav.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * A share button with its "Copied" line and the box that shows the text when copying fails (AC-23, AC-27). The text
 * is read at the press. An answer that comes after the button left the page, or after `stillShown` turned false,
 * writes nothing. "Copied" is brought into view, the least scroll, when it lands outside the window; the focus stays
 * on the button (AC-51, D-55).
 */
export interface ShareControls {
  button: HTMLButtonElement;
  status: HTMLElement;
  fallback: HTMLElement;
  /** Clears "Copied" and hides the box, as a new solve does. */
  reset(): void;
}

export function shareControls(id: string, label: string, textOf: () => string, stillShown: () => boolean, onPress?: () => void): ShareControls {
  const button = el('button', { type: 'button', class: 'secondary' }, label);
  const status = el('p', { class: 'share-status', role: 'status', 'data-testid': 'share-status' });
  const field = el('textarea', { id, class: 'share-text', readonly: true, rows: '3', 'data-testid': 'share-text' });
  const fallback = el('p', { class: 'share-fallback', hidden: true }, el('label', { for: id }, SHARE_TEXT.copyLabel), field);
  const reset = () => {
    status.textContent = '';
    fallback.hidden = true;
  };
  button.addEventListener('click', async () => {
    const text = textOf();
    reset();
    onPress?.();
    const win = button.ownerDocument.defaultView ?? window;
    const outcome = await sendText(text, win.navigator);
    // The player may have moved on while the share sheet was open.
    if (!button.isConnected || !stillShown()) return;
    if (outcome === 'copied') {
      status.textContent = SHARE_TEXT.copied;
      reveal(status, win);
    }
    if (outcome === 'failed') {
      field.value = text;
      fallback.hidden = false;
      field.focus();
      field.select();
    }
  });
  return { button, status, fallback, reset };
}

/** Scrolls the least that shows `target` wholly, when it is not; the focus does not move. */
export function reveal(target: HTMLElement, win: Window): void {
  const r = target.getBoundingClientRect();
  if (r.top >= 0 && r.bottom <= win.innerHeight) return;
  target.scrollIntoView({ block: 'nearest' });
}

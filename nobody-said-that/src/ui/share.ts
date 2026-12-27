/**
 * "Send to a friend" (AC-23): the device's share sheet where `navigator.share` exists, otherwise the clipboard. What
 * the page shows for each outcome is in `case-view.ts`.
 */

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

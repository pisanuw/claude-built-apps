/**
 * The editor's keys (AC-75): Tab types two spaces, as a code editor does, so the focus does not leave on every
 * indent; Escape lets the next Tab (or Shift+Tab) move the focus out, and Shift+Tab always moves it back. The hint
 * under the label says so, so a keyboard user is never trapped.
 */
export const EDITOR_HINT = 'Tab types two spaces. To leave the editor by keyboard, press Escape, then Tab.';
export const INDENT = '  ';

export function wireEditorKeys(editor: HTMLTextAreaElement): void {
  let leaving = false;
  editor.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      leaving = true;
      return;
    }
    if (ev.key !== 'Tab' || ev.altKey || ev.ctrlKey || ev.metaKey) {
      leaving = false;
      return;
    }
    // Shift+Tab, or Tab after Escape: the browser moves the focus on.
    if (leaving || ev.shiftKey) {
      leaving = false;
      return;
    }
    ev.preventDefault();
    const { selectionStart: a, selectionEnd: b } = editor;
    // The browser's own edit keeps Undo working; where it does not exist, the text is set directly.
    const typed = typeof document.execCommand === 'function' && document.execCommand('insertText', false, INDENT);
    if (!typed) {
      editor.setRangeText(INDENT, a, b, 'end');
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  editor.addEventListener('blur', () => (leaving = false));
}

/**
 * A saved model's name (AC-20): 1 to 60 characters as the database counts
 * them, code points, and no control characters.
 */

/** A model name is at most 60 characters (AC-20). */
export const MAX_NAME = 60;

/**
 * A name cut to 60 characters as the database counts them, code points (R5b.1-3): `slice` counts UTF-16 units and
 * could leave half of an emoji at the end.
 */
export const cutName = (name: string): string => [...name].slice(0, MAX_NAME).join('');

/** A name for a saved model (AC-20): 1 to 60 characters, no control characters. */
export const nameAllowed = (name: string): boolean => [...name].length >= 1 && [...name].length <= MAX_NAME && !/[\u0000-\u001f\u007f-\u009f]/.test(name); // eslint-disable-line no-control-regex

/** Characters as the limit counts them: code points, after the leading spaces Save trims (R6.1-2). */
const counted = (s: string): number => [...s.trimStart()].length;

/**
 * The longest start of `data` that fits between `before` and `after` within 60 characters. Adding characters
 * never lowers the count, so a binary search over the code points finds it.
 */
export function fitInsert(before: string, data: string, after: string): string {
  const cps = [...data];
  let lo = 0;
  let hi = cps.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (counted(before + cps.slice(0, mid).join('') + after) <= MAX_NAME) lo = mid;
    else hi = mid - 1;
  }
  return cps.slice(0, lo).join('');
}

/**
 * Puts `text` in place of `start` to `end` through the browser's own editing, so the edit is on its undo stack
 * and Ctrl+Z takes it back (R6.F-1). Where `execCommand` does nothing (jsdom, or a browser that refuses it), the
 * text goes in with `setRangeText` and an `input` event instead.
 */
function replaceRange(input: HTMLInputElement, text: string, start: number, end: number): void {
  const want = input.value.slice(0, start) + text + input.value.slice(end);
  input.setSelectionRange(start, end);
  let done = false;
  try {
    done = document.execCommand('insertText', false, text) && input.value === want;
  } catch {
    done = false;
  }
  if (done) return;
  input.setRangeText(text, start, end, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A line break pasted into a one-line box becomes a space, as the browser makes it (R6.F-2). */
const oneLine = (s: string): string => s.replace(/\r\n|\r|\n/g, ' ');

/**
 * A name box (R6.1-2, D-106, D-108 and D-110). `maxlength` counts UTF-16 units, so it is twice 60, which lets 60
 * astral characters in. Text that would take the name past 60 characters is cut where it goes in, not from the
 * end: typing in the middle of a full name adds nothing and leaves the caret where it was, and a paste keeps only
 * its start, its line breaks made spaces first. The cut text goes in through the browser's editing, so Undo
 * takes it back. An IME's composition is left alone while it runs; what it commits is cut once, at its end, from
 * the committed text. The box counts after the leading spaces, which Save trims.
 */
export function nameBox(input: HTMLInputElement): HTMLInputElement {
  input.maxLength = 2 * MAX_NAME;
  let composedFrom = 0;
  input.addEventListener('beforeinput', (e: InputEvent) => {
    if (e.isComposing || !e.inputType.startsWith('insert') || e.inputType === 'insertCompositionText') return;
    const data = oneLine(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const before = input.value.slice(0, start);
    const after = input.value.slice(end);
    if (counted(before + data + after) <= MAX_NAME) return;
    e.preventDefault();
    const fit = fitInsert(before, data, after);
    if (fit === '' && start === end) return;
    replaceRange(input, fit, start, end);
  });
  input.addEventListener('compositionstart', () => {
    composedFrom = input.selectionStart ?? input.value.length;
  });
  input.addEventListener('compositionend', () => {
    if (counted(input.value) <= MAX_NAME) return;
    const end = input.selectionEnd ?? input.value.length;
    const from = Math.min(composedFrom, end);
    const fit = fitInsert(input.value.slice(0, from), input.value.slice(from, end), input.value.slice(end));
    replaceRange(input, fit, from, end);
  });
  return input;
}

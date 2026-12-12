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

/**
 * A name box (R6.1-2): `maxlength` counts UTF-16 units, so it is twice 60 to let 60 astral characters in; what is
 * typed or pasted past 60 code points is cut at once, so a plain name stops at 60 as it did, and the caret stays
 * at the end of what is kept.
 */
export function nameBox(input: HTMLInputElement): HTMLInputElement {
  input.maxLength = 2 * MAX_NAME;
  input.addEventListener('input', () => {
    const cut = cutName(input.value);
    if (cut !== input.value) input.value = cut;
  });
  return input;
}

/**
 * A name box for a team or a player: at most 20 characters, counted by code points as the engines count them (an
 * emoji is one), and nothing is kept outside the page (AC-33). It behaves as `maxlength` would if `maxlength` counted
 * characters (R2.2-1): an insertion that would pass the limit keeps only as much of the inserted text as fits, the
 * rest of the name stays as it was and the caret stays after what was inserted. Nothing is cut while an input method
 * is still composing; the composed text is checked once it is done.
 */
import { LIMITS } from '../core/limits';
import { el } from './dom';

const cps = (s: string) => Array.from(s);

/**
 * The value to keep when `next` (the box after an edit) replaced `prev` (the last kept value), with at most `max`
 * code points: the common start and end of the two are kept, and the inserted middle is cut to what fits. Returns
 * the value and the caret's place in UTF-16 units.
 */
export function limitEdit(prev: string, next: string, max: number, caretAfter = -1): { value: string; caret: number } {
  if (cps(next).length <= max) return { value: next, caret: -1 };
  const a = cps(prev);
  const b = cps(next);
  // Where the browser left the caret, the text after it is the part of the name the edit did not touch: with it the
  // inserted text is found exactly, even when it equals its neighbour ("Mississippi", R3.1-9). Without it, the
  // longest common start and end.
  const after = caretAfter >= 0 && caretAfter <= next.length ? cps(next.slice(caretAfter)) : null;
  const known = after !== null && after.length <= a.length && after.join('') === a.slice(a.length - after.length).join('') ? after.length : -1;
  let start = 0;
  const startLimit = known >= 0 ? Math.min(a.length, b.length) - known : Math.min(a.length, b.length);
  while (start < startLimit && a[start] === b[start]) start++;
  // With the caret known, the untouched end is exactly what follows it (R3.2-4: searching for it could run into a
  // pasted text that ends as the replaced selection did). Without it, the longest common end after `start`.
  let end = known;
  if (end < 0) {
    end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  }
  const head = b.slice(0, start);
  const tail = b.slice(b.length - end);
  const inserted = b.slice(start, b.length - end);
  const room = Math.max(0, max - head.length - tail.length);
  const kept = [...head, ...inserted.slice(0, room)];
  // A name that was already too long (it cannot be, but a value set from outside could be) is cut from its end.
  const value = [...kept, ...tail].slice(0, max).join('');
  return { value, caret: Math.min(kept.join('').length, value.length) };
}

export interface NameInputOptions {
  id: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  max?: number;
}

export function nameInput(o: NameInputOptions): HTMLInputElement {
  const max = o.max ?? LIMITS.teamName;
  // maxlength counts UTF-16 units: twice the limit lets 20 emoji in, and the listener counts code points.
  const input = el('input', { id: o.id, type: 'text', maxlength: String(max * 2), placeholder: o.placeholder, autocomplete: 'off', spellcheck: 'false' });
  input.value = cps(o.value).slice(0, max).join('');
  let kept = input.value;
  const check = () => {
    const { value, caret } = limitEdit(kept, input.value, max, input.selectionEnd ?? -1);
    if (value !== input.value) {
      input.value = value;
      if (caret >= 0) input.setSelectionRange(caret, caret);
    }
    if (kept !== input.value) {
      kept = input.value;
      o.onChange(kept);
    }
  };
  input.addEventListener('input', (e) => {
    if ((e as InputEvent).isComposing) return;
    check();
  });
  input.addEventListener('compositionend', check);
  return input;
}

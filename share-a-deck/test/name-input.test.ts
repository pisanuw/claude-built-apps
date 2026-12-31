// @vitest-environment jsdom
/**
 * R2.2-1: a name box at its 20-character limit keeps the name and the caret when a letter is typed or text is pasted
 * in its middle, and does not cut a composition in progress; the cases R2.1-10 named (20 emoji, 20 ASCII letters)
 * still hold.
 */
import { describe, expect, it, vi } from 'vitest';
import { limitEdit, nameInput } from '../src/ui/name-input';

const FULL = 'ABCDEFGHIJKLMNOPQRST';

describe('limitEdit', () => {
  it('keeps an edit within the limit as it is', () => {
    expect(limitEdit('Red', 'Reds', 20)).toEqual({ value: 'Reds', caret: -1 });
    expect(limitEdit(FULL, FULL.slice(1), 20)).toEqual({ value: FULL.slice(1), caret: -1 });
  });

  it('refuses a letter typed in the middle of a full name: the name is unchanged and the caret stays where it was', () => {
    expect(limitEdit(FULL, 'ABCxDEFGHIJKLMNOPQRST', 20)).toEqual({ value: FULL, caret: 3 });
    expect(limitEdit(FULL, `x${FULL}`, 20)).toEqual({ value: FULL, caret: 0 });
    expect(limitEdit(FULL, `${FULL}x`, 20)).toEqual({ value: FULL, caret: 20 });
  });

  it('keeps as much of a paste as fits, and the rest of the name', () => {
    expect(limitEdit('Red Dragons', 'Red Mighty Fire Dragons', 20)).toEqual({ value: 'Red Mighty FiDragons', caret: 13 });
    expect(limitEdit('', 'x'.repeat(30), 20)).toEqual({ value: 'x'.repeat(20), caret: 20 });
  });

  it('counts emoji as one character each and never halves one', () => {
    const fox = '🦊';
    expect(limitEdit(fox.repeat(19), fox.repeat(21), 20)).toEqual({ value: fox.repeat(20), caret: 40 });
    expect(limitEdit(fox.repeat(20), `${fox.repeat(10)}a${fox.repeat(10)}`, 20)).toEqual({ value: fox.repeat(20), caret: 20 });
  });

  it('R3.2-4: a paste over a selection that ends as the selection did keeps what maxlength would keep', () => {
    // "DEF" selected, "12345F" pasted: the browser leaves the caret after the paste, at 9.
    expect(limitEdit(FULL, 'ABC12345FGHIJKLMNOPQRST', 20, 9)).toEqual({ value: 'ABC123GHIJKLMNOPQRST', caret: 6 });
    // The nearest case the old code got right: a paste that ends differently from the selection.
    expect(limitEdit(FULL, 'ABC12345GHIJKLMNOPQRST', 20, 8)).toEqual({ value: 'ABC123GHIJKLMNOPQRST', caret: 6 });
    // Another form: the paste ends with the two letters the selection ended with, and with emoji.
    expect(limitEdit(FULL, 'ABC1234EFGHIJKLMNOPQRST', 20, 9)).toEqual({ value: 'ABC123GHIJKLMNOPQRST', caret: 6 });
    const fox = '🦊';
    expect(limitEdit(FULL, `ABC${fox.repeat(4)}FGHIJKLMNOPQRST`, 20, 3 + 8 + 1)).toEqual({ value: `ABC${fox.repeat(3)}GHIJKLMNOPQRST`, caret: 9 });
  });

  it('R3.1-9: with the browser’s caret, a refused letter equal to its neighbour leaves the caret where it was', () => {
    const name = 'Team Mississippi 123';
    expect(name.length).toBe(20);
    // "s" typed with the caret at 8: the browser's caret is at 9.
    expect(limitEdit(name, 'Team Misssissippi 123', 20, 9)).toEqual({ value: name, caret: 8 });
    // Without the caret, the longest common start puts it one further (the old reading).
    expect(limitEdit(name, 'Team Misssissippi 123', 20)).toEqual({ value: name, caret: 9 });
    // The nearest cases with the caret: the middle of a full name, a paste that partly fits, and a caret that does
    // not match the old name's end (the common start and end are used).
    expect(limitEdit(FULL, 'ABCxDEFGHIJKLMNOPQRST', 20, 4)).toEqual({ value: FULL, caret: 3 });
    expect(limitEdit('Red Dragons', 'Red Mighty Fire Dragons', 20, 16)).toEqual({ value: 'Red Mighty FiDragons', caret: 13 });
    expect(limitEdit(FULL, 'ABCxDEFGHIJKLMNOPQRST', 20, 99)).toEqual({ value: FULL, caret: 3 });
    expect(limitEdit(FULL, 'ABCxDEFGHIJKLMNOPQRST', 20, 1)).toEqual({ value: FULL, caret: 3 });
  });

  it('a selection replaced by longer text keeps what fits in its place', () => {
    // "DEF" selected and replaced by "123456": three fit.
    expect(limitEdit(FULL, 'ABC123456GHIJKLMNOPQRST', 20)).toEqual({ value: 'ABC123GHIJKLMNOPQRST', caret: 6 });
  });
});

describe('the name box in the page', () => {
  const box = () => {
    const onChange = vi.fn();
    const input = nameInput({ id: 'n', placeholder: 'Team 1', value: '', onChange });
    document.body.replaceChildren(input);
    return { input, onChange };
  };
  const type = (input: HTMLInputElement, value: string, caret: number, composing = false) => {
    input.value = value;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: composing }));
  };

  it('a letter typed after "C" in a full name: the name stays and the caret is at 3', () => {
    const { input, onChange } = box();
    type(input, FULL, 20);
    expect(onChange).toHaveBeenLastCalledWith(FULL);
    type(input, 'ABCxDEFGHIJKLMNOPQRST', 4);
    expect(input.value).toBe(FULL);
    expect(input.selectionStart).toBe(3);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('R3.1-9: "s" typed at 8 into "Team Mississippi 123" leaves the name and the caret at 8', () => {
    const { input } = box();
    type(input, 'Team Mississippi 123', 20);
    type(input, 'Team Misssissippi 123', 9);
    expect(input.value).toBe('Team Mississippi 123');
    expect(input.selectionStart).toBe(8);
  });

  it('25 emoji keep 20, 30 letters keep 20, a space types', () => {
    const { input, onChange } = box();
    type(input, '🦊'.repeat(25), 50);
    expect(Array.from(input.value).length).toBe(20);
    type(input, 'a'.repeat(30), 30);
    expect(input.value).toBe('a'.repeat(20));
    type(input, 'ab ', 3);
    expect(input.value).toBe('ab ');
    expect(onChange).toHaveBeenLastCalledWith('ab ');
    expect(input.maxLength).toBe(40);
  });

  it('waits for a composition to end before cutting', () => {
    const { input, onChange } = box();
    type(input, FULL, 20);
    type(input, `${FULL}にほ`, 22, true);
    expect(input.value).toBe(`${FULL}にほ`);
    expect(onChange).toHaveBeenCalledTimes(1);
    input.dispatchEvent(new Event('compositionend'));
    expect(input.value).toBe(FULL);
    // The nearest case: a composition that fits is kept whole.
    type(input, 'ABC', 3);
    type(input, 'ABCにほん', 6, true);
    input.dispatchEvent(new Event('compositionend'));
    expect(input.value).toBe('ABCにほん');
  });

  it('a value given from outside that is too long is cut to 20', () => {
    const input = nameInput({ id: 'm', placeholder: 'P', value: 'Z'.repeat(30), onChange: () => undefined });
    expect(input.value).toBe('Z'.repeat(20));
  });
});

// @vitest-environment jsdom
/**
 * AC-75's editor keys, by unit (R6b.1-5 (7), M12): Tab types two spaces; Shift+Tab, Tab after Escape, and Tab with
 * Alt, Ctrl or Meta are left to the browser, which moves the focus.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { INDENT, wireEditorKeys } from '../src/ui/editor-keys.ts';

afterEach(() => document.body.replaceChildren());

function editor(): HTMLTextAreaElement {
  const t = document.createElement('textarea');
  document.body.append(t);
  wireEditorKeys(t);
  t.focus();
  return t;
}

/** Presses a key on the editor; true when the editor kept it (the browser's own action was prevented). */
function press(t: HTMLTextAreaElement, key: string, mods: KeyboardEventInit = {}): boolean {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods });
  t.dispatchEvent(ev);
  return ev.defaultPrevented;
}

describe('AC-75: the editor keys', () => {
  it('Tab types two spaces and keeps the focus', () => {
    const t = editor();
    expect(press(t, 'Tab')).toBe(true);
    expect(t.value).toBe(INDENT);
  });

  it('Shift+Tab is always left to the browser, with or without Escape before it', () => {
    const t = editor();
    expect(press(t, 'Tab', { shiftKey: true })).toBe(false);
    expect(t.value).toBe('');
    press(t, 'Escape');
    expect(press(t, 'Tab', { shiftKey: true })).toBe(false);
    expect(t.value).toBe('');
  });

  it('Escape lets the next Tab leave, once; another key or a blur in between takes it back', () => {
    const t = editor();
    press(t, 'Escape');
    expect(press(t, 'Tab')).toBe(false);
    expect(press(t, 'Tab')).toBe(true);
    press(t, 'Escape');
    press(t, 'a');
    expect(press(t, 'Tab')).toBe(true);
    press(t, 'Escape');
    t.dispatchEvent(new FocusEvent('blur'));
    expect(press(t, 'Tab')).toBe(true);
    expect(t.value).toBe(INDENT.repeat(3));
  });

  it('Tab with Alt, Ctrl or Meta is the browser\'s', () => {
    const t = editor();
    for (const m of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) expect(press(t, 'Tab', m)).toBe(false);
    expect(t.value).toBe('');
  });
});

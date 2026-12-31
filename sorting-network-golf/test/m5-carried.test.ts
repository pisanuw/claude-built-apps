// @vitest-environment jsdom
// Milestone 5: the findings carried to it (R3.2-4, R4.2-2) and Manager's observation on the focus when "Undo"
// or "Clear" disables itself (acceptance/m1.md, Observation 2). Each has its case, the nearest case the old
// code got right, and another form of the same input.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../src/core/progress';
import { RESET_ELSEWHERE } from '../src/ui/app';
import { FIXTURES, pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
/** Another tab of the game reset all progress: the key is gone, and this tab hears it (or, with `heard` false, never does). */
function resetElsewhere(heard = true, key: string | null = STORAGE_KEY) {
  localStorage.removeItem(STORAGE_KEY);
  if (heard) window.dispatchEvent(new StorageEvent('storage', { key, newValue: null }));
}
const title = (p: Page) => p.$('.hole-title');
const active = () => document.activeElement;
const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

afterEach(() => vi.restoreAllMocks());

describe('R3.2-4: when a tab learns of a Reset elsewhere, the focus never falls to the page', () => {
  it('(a) the finding\'s case: the question open, the focus on "Keep", a Reset heard: the focus goes to the hole\'s title', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    p.button('Reset all progress')!.click();
    const keep = p.button('Keep')!;
    keep.focus();
    resetElsewhere();
    expect(p.$('.reset-question').hidden).toBe(true);
    expect(active()).toBe(title(p));
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(p.strokes()).toBe(0);
  });

  it('(a) other forms: the focus on "Reset", or on the question itself, and a storage cleared whole (key null)', async () => {
    for (const [focus, key] of [
      ['Reset', STORAGE_KEY],
      ['question', null],
    ] as const) {
      const p = await openPage('#/hole/3');
      addAll(p, '12');
      p.button('Reset all progress')!.click();
      (focus === 'Reset' ? p.button('Reset')! : p.$('#reset-question-text')).focus();
      resetElsewhere(true, key);
      expect(active(), focus).toBe(title(p));
    }
  });

  it('(a) the nearest case the old code got right: a Reset heard with the focus on a control that stays keeps it there', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const wire = p.wireButton(2);
    wire.focus();
    resetElsewhere();
    expect(active()).toBe(wire);
    // The question was never open, and stays closed.
    expect(p.$('.reset-question').hidden).toBe(true);
  });

  it('(b) the finding\'s case: a tab that never heard the Reset, the focus on "Undo", Enter: the change is dropped and the focus goes to the title', async () => {
    for (const name of ['Undo', 'Clear']) {
      const p = await openPage('#/hole/3');
      addAll(p, '12 34');
      resetElsewhere(false);
      const button = p.button(name)!;
      button.focus();
      button.click();
      expect(p.strokes(), name).toBe(0);
      expect(button.disabled, name).toBe(true);
      expect(active(), name).toBe(title(p));
      expect(p.live(), name).toBe(RESET_ELSEWHERE);
      expect(localStorage.getItem(STORAGE_KEY), name).toBeNull();
    }
  });

  it('(b) another form: "Copy link" in a tab that never heard the Reset disables itself; the focus goes to the title', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    resetElsewhere(false);
    const copy = p.$<HTMLButtonElement>('button.copy-link');
    copy.focus();
    copy.click();
    await settle();
    expect(copy.disabled).toBe(true);
    expect(active()).toBe(title(p));
    expect(p.live()).toBe(RESET_ELSEWHERE);
  });

  it('another form: the copy-by-hand field has the focus when another tab\'s better best hides it: the focus goes to the title', async () => {
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }, configurable: true });
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24 12 23');
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    const field = p.$<HTMLInputElement>('#share-text');
    expect(active()).toBe(field);
    // Another tab of the same progress (the same epoch) saves a shorter best on this hole.
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
    value.holes['3'] = { ...value.holes['3'], best: '1234132423' };
    const text = JSON.stringify(value);
    localStorage.setItem(STORAGE_KEY, text);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: text }));
    expect(p.$('.copy-fallback').hidden).toBe(true);
    expect(active()).toBe(title(p));
  });

  it('(b) the nearest case: "Undo" with the progress still there keeps the focus while it has a change to reverse', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    const undo = p.button('Undo')!;
    undo.focus();
    undo.click();
    expect(p.strokes()).toBe(1);
    expect(active()).toBe(undo);
    expect(p.live()).toBe('Comparator removed. 10 of 16 inputs still come out wrong.');
  });

  it('the Reset heard is also shown in the notice line until the next action (acceptance/m3.md, suggestion 15)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    expect(p.text('.notice')).toBe('');
    resetElsewhere();
    expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
    // A choice of wire is the next action: the line goes.
    p.wireButton(1).click();
    expect(p.text('.notice')).toBe('');
    p.wireButton(2).click();
    expect(p.network()).toBe('1-2');
    // A deaf tab: the dropped change says it, until the next change of hole.
    resetElsewhere(false);
    p.button('Undo')!.click();
    expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
    await p.go('#/hole/4');
    expect(p.text('.notice')).toBe('');
    // Not on other screens: the how page clears it, and a Reset heard there says nothing.
    addAll(p, '12');
    await p.go('#/how');
    resetElsewhere();
    await p.go('#/hole/4');
    expect(p.text('.notice')).toBe('');
  });
});

describe('milestone 1, Observation 2: "Undo" or "Clear" that disables itself hands the focus to the board', () => {
  it('the case: the last Undo, and Clear, each with the focus on it', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const undo = p.button('Undo')!;
    undo.focus();
    undo.click();
    expect(undo.disabled).toBe(true);
    expect(active()).toBe(p.$('.board'));
    addAll(p, '12 34');
    const clear = p.button('Clear')!;
    clear.focus();
    clear.click();
    expect(clear.disabled).toBe(true);
    expect(active()).toBe(p.$('.board'));
  });

  it('another form: Ctrl+Z with the focus on "Undo" that then disables itself', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const undo = p.button('Undo')!;
    undo.focus();
    p.key(undo, 'z', { ctrlKey: true });
    expect(undo.disabled).toBe(true);
    expect(active()).toBe(p.$('.board'));
  });

  it('the nearest case: "Undo" after "Clear" stays enabled and keeps the focus; a focus outside the play view is left alone', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    p.button('Clear')!.click();
    const undo = p.button('Undo')!;
    undo.focus();
    undo.click();
    expect(p.strokes()).toBe(2);
    expect(active()).toBe(undo);
    // The focus on the page itself (nothing focused) stays there: a draw moves only a focus it took away.
    undo.blur();
    p.button('Clear')!.click();
    expect(active()).toBe(document.body);
  });
});

describe('R4.2-2: a copy by hand says "Link copied." in the live region', () => {
  let clipboard: 'works' | 'refuses' = 'refuses';
  beforeEach(() => {
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText: () => (clipboard === 'works' ? Promise.resolve() : Promise.reject(new DOMException('denied', 'NotAllowedError'))) },
      configurable: true,
    });
  });

  it('the finding\'s case: the whole text copied from the field is said, and the field keeps its focus and selection', async () => {
    clipboard = 'refuses';
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    const field = p.$<HTMLInputElement>('#share-text');
    expect(p.live()).toBe('Sorted in 5 strokes. Par.');
    field.select();
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(p.live()).toBe('Link copied.');
    expect(active()).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    // A second copy is said again (the region tells repeats apart).
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(p.live()).toBe('Link copied.');
  });

  it('the nearest case: the clipboard\'s own path says it, as before', async () => {
    clipboard = 'works';
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    expect(p.live()).toBe('Link copied.');
  });

  it('other forms: a part of the text, and a copy from the field once it is hidden, say nothing', async () => {
    clipboard = 'refuses';
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    const field = p.$<HTMLInputElement>('#share-text');
    field.setSelectionRange(0, 5);
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(p.live()).toBe('Sorted in 5 strokes. Par.');
    // The bests change (hole 1 solved): the field is hidden, and a copy from it says nothing.
    await p.go('#/hole/1');
    addAll(p, '12');
    const said = p.live();
    field.select();
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(p.live()).toBe(said);
  });
});

describe('R5.1-2: the Reset heard is shown in the notice line on whichever hole is open', () => {
  for (const hole of [1, 5, 7]) {
    it(`hole ${hole}: heard at once, and in a tab that never heard it (Undo)`, async () => {
      const p = await openPage(`#/hole/${hole}`);
      addAll(p, '12');
      resetElsewhere();
      expect(p.text('.hole-title')).toBe(`Hole ${hole}: ${hole + 1} wires`);
      expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
      p.wireButton(1).click();
      expect(p.text('.notice')).toBe('');
      p.wireButton(1).click();
      addAll(p, '12');
      resetElsewhere(false);
      p.button('Undo')!.click();
      expect(p.text('.hole-title')).toBe(`Hole ${hole}: ${hole + 1} wires`);
      expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
      expect(active()).toBe(title(p));
    });
  }

  it('the nearest case: a change of hole the player asks for still takes the line away', async () => {
    const p = await openPage('#/hole/5');
    addAll(p, '12');
    resetElsewhere();
    expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
    await p.go('#/hole/6');
    expect(p.text('.notice')).toBe('');
  });

  it('another form: "Copy link" in a tab that never heard the Reset, on hole 2', async () => {
    const p = await openPage('#/hole/2');
    addAll(p, '12 23 12');
    resetElsewhere(false);
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    expect(p.text('.hole-title')).toBe('Hole 2: 3 wires');
    expect(p.text('.notice')).toBe(RESET_ELSEWHERE);
  });
});

describe('R5.1-3: a click on an input value chooses its wire (AC-4)', () => {
  const digit = (p: Page, wire: number) => p.$(`.input-digit[data-input="${wire}"]`);

  it('the finding\'s case: the values of wires 1 and 3 add 1-3; the spans stay hidden from screen readers', async () => {
    const p = await openPage('#/hole/3');
    digit(p, 1).click();
    expect(p.wireButton(1).getAttribute('aria-pressed')).toBe('true');
    digit(p, 3).click();
    expect(p.network()).toBe('1-3');
    expect(digit(p, 1).getAttribute('aria-hidden')).toBe('true');
  });

  it('the nearest case: the round button beside it still chooses; the chosen wire\'s value clears the choice; real numbers on a solved hole refuse as any press does', async () => {
    const p = await openPage('#/hole/3');
    p.wireButton(2).click();
    digit(p, 2).click();
    expect(p.wireButton(2).getAttribute('aria-pressed')).toBe('false');
    expect(p.strokes()).toBe(0);
    addAll(p, FIXTURES[4]);
    digit(p, 1).click();
    expect(p.strokes()).toBe(5);
    expect(p.text('.notice')).toBe('This hole sorts. Undo or Clear to keep playing.');
  });

  it('another form: after a change of hole the new column\'s values choose their own wires', async () => {
    const p = await openPage('#/hole/3');
    await p.go('#/hole/7');
    digit(p, 8).click();
    digit(p, 2).click();
    expect(p.network()).toBe('2-8');
  });
});

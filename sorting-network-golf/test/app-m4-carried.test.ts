// @vitest-environment jsdom
// The findings carried from milestone 3 to milestone 4 (build/review-m3-r2.md): R3.1-5, R3.2-2, R3.2-3
// and R3.2-5. Each has its case, the nearest case the old code got right, and another form.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY, type StorageLike } from '../src/core/progress';
import { RESET_ELSEWHERE } from '../src/ui/app';
import { pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const removeButtons = (p: Page) => p.$$<HTMLButtonElement>('.comparator-row button');
const stored = () => localStorage.getItem(STORAGE_KEY);
const storedValue = () => JSON.parse(stored()!) as { epoch?: string; holes: Record<string, { network: string; best?: string }> };

/** Another tab wrote `value` (or removed it, null), and this tab hears it. */
function otherTabWrites(value: string | null, event: { key?: string | null; newValue?: string | null } = {}) {
  if (value === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, value);
  window.dispatchEvent(new StorageEvent('storage', { key: 'key' in event ? event.key : STORAGE_KEY, newValue: 'newValue' in event ? event.newValue : value }));
}

afterEach(() => vi.restoreAllMocks());

describe('R3.1-5: a pointer "Remove" on the last row does not move the page to the heading', () => {
  /** Records each call to the heading's focus, with whether the last row was still in the list at that moment. */
  function watchHeading(p: Page) {
    const heading = p.$('#comparators-heading');
    const focus = heading.focus.bind(heading);
    const calls: { options: FocusOptions | undefined; rows: number }[] = [];
    heading.focus = (o?: FocusOptions) => {
      calls.push({ options: o, rows: p.$$('.comparator-row').length });
      focus(o);
    };
    return { heading, calls };
  }
  const pointerClick = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

  it('the finding\'s case: the focus goes to the heading once, without scrolling, before the row is taken out', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    const { heading, calls } = watchHeading(p);
    const last = removeButtons(p)[3];
    last.focus();
    pointerClick(last);
    // One call, with preventScroll, made while the 4 rows were still there: no draw handed the focus on.
    expect(calls).toEqual([{ options: { preventScroll: true }, rows: 4 }]);
    expect(document.activeElement).toBe(heading);
    expect(p.network()).toBe('1-2 3-4 1-3');
  });

  it('the nearest case: a keyboard press on the last row still scrolls to the heading, so the focus is seen', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13');
    const { heading, calls } = watchHeading(p);
    const last = removeButtons(p)[2];
    last.focus();
    last.click(); // detail 0: Enter or Space
    expect(calls).toEqual([{ options: { preventScroll: false }, rows: 3 }]);
    expect(document.activeElement).toBe(heading);
  });

  it('another form: the only comparator, by a pointer, and a middle row by a pointer', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const { calls } = watchHeading(p);
    pointerClick(removeButtons(p)[0]);
    expect(calls).toEqual([{ options: { preventScroll: true }, rows: 1 }]);
    expect(p.$('.list-empty').hidden).toBe(false);
    addAll(p, '12 34 13');
    calls.length = 0;
    pointerClick(removeButtons(p)[1]);
    expect(calls).toEqual([{ options: { preventScroll: true }, rows: 3 }]);
  });

  it('Ctrl+Z with the focus on the last row\'s "Remove" still lets the draw show the heading (a keyboard change)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    const { heading, calls } = watchHeading(p);
    removeButtons(p)[1].focus();
    p.key(removeButtons(p)[1], 'z', { ctrlKey: true });
    // Undo takes the last comparator out; the draw hands the focus on with no options (it scrolls).
    expect(calls).toEqual([{ options: undefined, rows: 1 }]);
    expect(document.activeElement).toBe(heading);
  });
});

describe('R3.2-2: a click with a modifier on the name link is the browser\'s', () => {
  function brand() {
    const a = document.createElement('a');
    a.className = 'brand';
    a.href = '#/';
    a.textContent = 'Sorting Network Golf';
    document.body.prepend(a);
    return a;
  }
  /** Whether the page held the click back. The click is then stopped, so jsdom never follows the link (a late hashchange). */
  const click = (el: Element, init: MouseEventInit) => {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
    let defaultPrevented = false;
    // The window hears the click after the document, where the page listens.
    window.addEventListener(
      'click',
      (ev) => {
        defaultPrevented = ev.defaultPrevented;
        ev.preventDefault();
      },
      { once: true },
    );
    el.dispatchEvent(e);
    return { defaultPrevented };
  };

  it('the finding\'s case: Ctrl-click and Shift-click are not held back (a new tab, a new window)', async () => {
    await openPage('#/hole/3');
    const a = brand();
    expect(click(a, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(click(a, { shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('the nearest case: a plain click on hole 5 still does nothing (R3.1-6)', async () => {
    await openPage('#/hole/5');
    const a = brand();
    expect(click(a, {}).defaultPrevented).toBe(true);
    expect(window.location.hash).toBe('#/hole/5');
  });

  it('other forms: Cmd-click (Mac), Alt-click, a click of another button, and a modified click on text inside the link', async () => {
    await openPage('#/hole/2');
    const a = brand();
    expect(click(a, { metaKey: true }).defaultPrevented).toBe(false);
    expect(click(a, { altKey: true }).defaultPrevented).toBe(false);
    expect(click(a, { button: 1 }).defaultPrevented).toBe(false);
    const span = document.createElement('span');
    a.append(span);
    expect(click(span, { metaKey: true }).defaultPrevented).toBe(false);
    expect(click(span, {}).defaultPrevented).toBe(true);
  });
});

describe('R3.2-3: a tab takes the epoch of the value it hears', () => {
  it('the finding\'s case: opened on an empty store, it hears the other tab\'s first save, then saves with that epoch; the other tab\'s next save is not a Reset', async () => {
    const p = await openPage('#/hole/3');
    expect(stored()).toBeNull();
    // The other tab (B) makes the first save: its epoch.
    const first = JSON.stringify({ version: 1, epoch: 'b-epoch', last: 5, holes: { '5': { network: '12' } } });
    otherTabWrites(first);
    await p.go('#/hole/4');
    addAll(p, '12');
    expect(storedValue().epoch).toBe('b-epoch');
    expect(storedValue().holes['5']).toEqual({ network: '12' });
    // B saves again, under its epoch, with this tab's change merged.
    const second = JSON.stringify({ version: 1, epoch: 'b-epoch', last: 5, holes: { '4': { network: '12' }, '5': { network: '1213' } } });
    otherTabWrites(second);
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
    addAll(p, '34');
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
    expect(storedValue()).toMatchObject({ epoch: 'b-epoch', holes: { '4': { network: '1234' }, '5': { network: '1213' } } });
  });

  it('another form: the other tab\'s first save is not heard, and is found at this tab\'s first save', async () => {
    const p = await openPage('#/hole/3');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'b-epoch', last: 5, holes: { '5': { network: '12' } } }));
    addAll(p, '12');
    expect(storedValue()).toMatchObject({ epoch: 'b-epoch', holes: { '3': { network: '12' }, '5': { network: '12' } } });
  });

  it('the nearest case: another epoch than the one this tab knew is still a Reset elsewhere', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const mine = storedValue().epoch;
    expect(mine).toBeTruthy();
    otherTabWrites(JSON.stringify({ version: 1, epoch: 'after-a-reset', last: 2, holes: { '2': { network: '12' } } }));
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(p.network()).toBe('');
    addAll(p, '34');
    expect(storedValue()).toMatchObject({ epoch: 'after-a-reset', holes: { '2': { network: '12' }, '3': { network: '34' } } });
  });
});

describe('R3.2-5: the storage event is answered from the store, not from its newValue', () => {
  it('the finding\'s case: an event that arrives after this tab\'s own newer save changes nothing', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    // The other tab saves hole 5; its event is late.
    const theirs = storedValue();
    theirs.holes['5'] = { network: '12' };
    const late = JSON.stringify(theirs);
    localStorage.setItem(STORAGE_KEY, late);
    // This tab saves first: it reads the other tab's value, merges it and writes a newer one.
    addAll(p, '34');
    const newer = stored();
    expect(storedValue().holes).toMatchObject({ '3': { network: '1234' }, '5': { network: '12' } });
    // The late event, carrying the older value.
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: late }));
    expect(p.network()).toBe('1-2 3-4');
    expect(stored()).toBe(newer);
    // The next change writes from the board as it is.
    addAll(p, '13');
    expect(storedValue().holes['3']).toEqual({ network: '123413' });
    p.button('Undo')!.click();
    expect(storedValue().holes).toMatchObject({ '3': { network: '1234' }, '5': { network: '12' } });
  });

  it('the nearest case: an event in the usual order still shows the other tab\'s change at once', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    await p.go('#/hole/5');
    const theirs = storedValue();
    theirs.holes['5'] = { network: '1213' };
    otherTabWrites(JSON.stringify(theirs));
    expect(p.network()).toBe('1-2 1-3');
  });

  it('another form: an event that says "removed", while the store already holds a value saved after that Reset, resets and shows it', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'new', last: 3, holes: { '3': { network: '13' } } }));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(p.network()).toBe('1-3');
  });

  it('another form: a storage that throws on reading falls back to the event\'s value', async () => {
    let throwing = false;
    const storage = (): StorageLike => {
      if (throwing) throw new Error('blocked');
      return localStorage;
    };
    const p = await openPage('#/hole/3', undefined, { storage });
    addAll(p, '12');
    const theirs = storedValue();
    theirs.holes['3'] = { network: '1234' };
    throwing = true;
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(theirs) }));
    expect(p.network()).toBe('1-2 3-4');
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
    expect(p.text('.storage-note')).toBe('Progress is not being saved in this browser.');
    // A removal heard the same way still resets.
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(p.network()).toBe('');
  });
});

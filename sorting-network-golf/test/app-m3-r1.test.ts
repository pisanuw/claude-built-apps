// @vitest-environment jsdom
// Milestone 3, review round 1: R3.1-1 to R3.1-7. Each finding has its case, the nearest case
// the old code got right, and another form of the same input.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../src/core/progress';
import { DOUBLE_PRESS_MS, RESET_ELSEWHERE } from '../src/ui/app';
import { FIXTURES, pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const removeButtons = (p: Page) => p.$$<HTMLButtonElement>('.comparator-row button');
const stored = () => localStorage.getItem(STORAGE_KEY);
const cells = (p: Page) => p.$$('.score-table tbody tr').map((tr) => [...tr.children].map((c) => c.textContent));

type PointerKind = 'mouse' | 'touch' | 'pen';
type ClickOptions = { pointerType?: PointerKind; down?: PointerKind };

/**
 * A click as a mouse or a finger makes it (detail 1 or more), at a given event time. By default it
 * lands on the middle of the button's row of a page that does not move: rows 50 px apart. A point
 * may be given instead, for a page that moved under the pointer (R3.F1-1).
 * jsdom has no PointerEvent: `pointerType` is set on the click when given, and missing otherwise,
 * as in a browser whose click is a plain MouseEvent (R3.F2-1, R3.F3-2). `down` sends a `pointerdown`
 * of that type on the button first, as every browser with pointer events does.
 */
function pointerClick(el: Element, timeStamp: number, detail = 1, point?: { x: number; y: number }, opts: ClickOptions = {}) {
  const row = [...document.querySelectorAll('.comparator-row button')].indexOf(el);
  const { x, y } = point ?? { x: 300, y: 400 + 50 * row };
  if (opts.down) {
    const d = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(d, 'pointerType', { value: opts.down });
    el.dispatchEvent(d);
  }
  const e = new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX: x, clientY: y });
  Object.defineProperty(e, 'timeStamp', { value: timeStamp });
  if (opts.pointerType) Object.defineProperty(e, 'pointerType', { value: opts.pointerType });
  el.dispatchEvent(e);
}

/** Another tab of the game saved (newValue) or reset (null); key null is a cleared storage. */
function otherTab(newValue: string | null, key: string | null = STORAGE_KEY) {
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
}

afterEach(() => vi.restoreAllMocks());

describe('R3.1-1: a double press on "Remove" takes one comparator', () => {
  it('the finding\'s case: two pointer clicks on row 2 within the double-press time take only row 2', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 1000, 1);
    pointerClick(removeButtons(p)[1], 1000 + 150, 2);
    expect(p.network()).toBe('1-2 1-3 2-4');
  });

  it('another form: a double tap (each tap with detail 1), and a triple click', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 2000);
    pointerClick(removeButtons(p)[1], 2000 + DOUBLE_PRESS_MS - 1);
    expect(p.network()).toBe('1-2 1-3 2-4');
    pointerClick(removeButtons(p)[0], 5000, 1);
    pointerClick(removeButtons(p)[0], 5100, 2);
    pointerClick(removeButtons(p)[0], 5200, 3);
    expect(p.network()).toBe('1-3 2-4');
  });

  it('the nearest case the old code got right: a second press after the double-press time takes the next one, and a keyboard press is never held back', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 3000);
    pointerClick(removeButtons(p)[1], 3000 + DOUBLE_PRESS_MS);
    expect(p.network()).toBe('1-2 2-4');
    // A keyboard press (detail 0) just after a pointer press.
    pointerClick(removeButtons(p)[0], 9000);
    pointerClick(removeButtons(p)[0], 9001, 0);
    expect(p.network()).toBe('');
  });
});

describe('R3.1-2: two tabs', () => {
  const otherBest = JSON.stringify({ version: 1, last: 3, holes: { '3': { network: '1234132423', best: '1234132423' } } });

  it('(a) the finding\'s case: a best another tab saved is kept when this tab saves, and shown here', async () => {
    const p = await openPage('#/hole/3');
    // The other tab solved hole 3 at par; this tab has not heard of it (no event).
    localStorage.setItem(STORAGE_KEY, otherBest);
    addAll(p, '12');
    const saved = JSON.parse(stored()!);
    expect(saved.holes['3']).toEqual({ network: '12', best: '1234132423' });
    expect(cells(p)[2]).toEqual(['3', '4', '5', '5', '0']);
    expect(p.holeButton(3).getAttribute('aria-label')).toBe('Hole 3, 4 wires, solved');
    // The board keeps this tab's network.
    expect(p.network()).toBe('1-2');
  });

  it('(a) the nearest case: this tab\'s own better best replaces a worse stored one', async () => {
    const p = await openPage('#/hole/3');
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, holes: { '3': { network: '', best: '121234132423' } } }));
    addAll(p, FIXTURES[4]);
    expect(JSON.parse(stored()!).holes['3'].best).toBe('1234132423');
    expect(cells(p)[2][3]).toBe('5');
  });

  it('(a) another form: the other tab\'s save is heard at once: its best and its networks are shown here, and nothing is written back', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    await p.click(p.holeButton(5));
    const before = stored();
    localStorage.setItem(STORAGE_KEY, otherBest);
    otherTab(otherBest);
    expect(cells(p)[2][3]).toBe('5');
    expect(p.text('.totals')).toBe('1 of 7 holes, at par');
    // Hearing it writes nothing: the store holds what the other tab wrote.
    expect(stored()).toBe(otherBest);
    expect(stored()).not.toBe(before);
    await p.click(p.holeButton(3));
    expect(p.network()).toBe('1-2 3-4 1-3 2-4 2-3');
    // An unreadable value from the other tab changes nothing here.
    otherTab('{oops');
    expect(cells(p)[2][3]).toBe('5');
    expect(p.network()).toBe('1-2 3-4 1-3 2-4 2-3');
  });

  it('(b) the finding\'s case: a reset in the other tab resets this one, so its next action writes nothing back', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    await p.go('#/hole/5');
    addAll(p, '12');
    localStorage.removeItem(STORAGE_KEY);
    otherTab(null);
    expect(p.text('.totals')).toBe('No hole solved yet.');
    expect(p.network()).toBe('');
    expect(p.live()).toBe(RESET_ELSEWHERE);
    await p.click(p.holeButton(2));
    expect(stored()).toBeNull();
    await p.click(p.holeButton(3));
    expect(p.network()).toBe('');
    expect(stored()).toBeNull();
  });

  it('(b) another form: the other tab cleared the storage (key null)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    localStorage.clear();
    otherTab(null, null);
    expect(p.network()).toBe('');
    await p.click(p.holeButton(4));
    expect(stored()).toBeNull();
  });

  it('(b) the nearest case: an event for another key changes nothing', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    otherTab(null, 'hw-theme');
    expect(p.network()).toBe('1-2 3-4');
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
  });

  it('(b) a reset heard while "How it works" is shown empties the game too, and the course opens hole 3', async () => {
    const p = await openPage('#/hole/5');
    addAll(p, '12');
    await p.go('#/how');
    localStorage.removeItem(STORAGE_KEY);
    otherTab(null);
    await p.go('#/');
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    expect(stored()).toBeNull();
  });
});

describe('R3.1-3: "Remove" is saved', () => {
  it('after a reload the removed comparator stays gone (AC-23, AC-26)', async () => {
    const p = await openPage('#/hole/3');
    for (const w of [1, 2, 3, 4, 1, 3]) p.wireButton(w).click();
    removeButtons(p)[1].click();
    expect(p.network()).toBe('1-2 1-3');
    const r = await openPage('#/hole/3', undefined, { keepStorage: true });
    expect(r.network()).toBe('1-2 1-3');
  });

  it('another form: Undo of a removal is saved too', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13');
    removeButtons(p)[1].click();
    p.button('Undo')!.click();
    const r = await openPage('#/hole/3', undefined, { keepStorage: true });
    expect(r.network()).toBe('1-2 3-4 1-3');
  });
});

describe('R3.1-4: a held Enter on "Keep" does not open the question again', () => {
  it('a repeated Enter on "Reset all progress" is held back; the first Enter is not', async () => {
    const p = await openPage('#/hole/3');
    const btn = p.button('Reset all progress')!;
    const held = p.key(btn, 'Enter', { repeat: true });
    expect(held.defaultPrevented).toBe(true);
    const first = p.key(btn, 'Enter');
    expect(first.defaultPrevented).toBe(false);
    // Another key held is left alone.
    expect(p.key(btn, ' ', { repeat: true }).defaultPrevented).toBe(false);
  });
});

describe('R3.1-5: no jump to the heading after a pointer "Remove"', () => {
  it('a pointer press focuses the heading without scrolling; a keyboard press scrolls to it', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13');
    const calls: (FocusOptions | undefined)[] = [];
    const heading = p.$('#comparators-heading');
    const focus = heading.focus.bind(heading);
    heading.focus = (o?: FocusOptions) => {
      calls.push(o);
      focus(o);
    };
    pointerClick(removeButtons(p)[1], 1000);
    removeButtons(p)[0].click();
    expect(calls).toEqual([{ preventScroll: true }, { preventScroll: false }]);
    expect(document.activeElement).toBe(heading);
  });
});

describe('R3.1-6: a link to #/ on the play screen adds no history entry', () => {
  function brand() {
    const a = document.createElement('a');
    a.className = 'brand';
    a.href = '#/';
    a.textContent = 'Sorting Network Golf';
    document.body.prepend(a);
    return a;
  }

  it('the finding\'s case: the name link on hole 5 does nothing', async () => {
    const p = await openPage('#/hole/5');
    const a = brand();
    const e = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(window.location.hash).toBe('#/hole/5');
    expect(p.text('h1')).toBe('Hole 5: 6 wires');
  });

  it('the nearest case: on "How it works" the link goes to the course', async () => {
    const p = await openPage('#/hole/5');
    await p.go('#/how');
    const a = brand();
    const e = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('another form: a click on the link\'s text inside it', async () => {
    await openPage('#/hole/2');
    const a = brand();
    const span = document.createElement('span');
    span.textContent = 'Golf';
    a.append(span);
    const e = new MouseEvent('click', { bubbles: true, cancelable: true });
    span.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});

describe('R3.1-7: a first visit stores nothing until something is played', () => {
  it('the finding\'s case: a first visit to #/hole/5 stores nothing, nor do the hole buttons after it', async () => {
    const p = await openPage('#/hole/5');
    expect(stored()).toBeNull();
    await p.click(p.holeButton(2));
    await p.click(p.holeButton(6));
    expect(stored()).toBeNull();
  });

  it('the nearest case: with a comparator played, a change of hole is saved as the hole last played', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    await p.click(p.holeButton(6));
    expect(JSON.parse(stored()!).last).toBe(6);
  });

  it('another form: a best alone is progress too', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    p.button('Clear')!.click();
    await p.click(p.holeButton(4));
    expect(JSON.parse(stored()!)).toEqual({ version: 1, epoch: expect.any(String), last: 4, holes: { '1': { network: '', best: '12' } } });
  });
});

describe('Manager\'s re-check (acceptance/m3.md): a tab that never hears the other tabs', () => {
  /** Another tab writes the store, and this tab hears nothing (no event): only the read before each write can tell. */
  function silentlyWrite(change: (v: { version: 1; epoch?: string; last: number | null; holes: Record<string, { network?: string; best?: string }> }) => void) {
    const v = JSON.parse(stored() ?? '{"version":1,"last":null,"holes":{}}');
    change(v);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
  }

  async function staleTab() {
    // This tab played hole 3 and hole 5, and saved.
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    await p.go('#/hole/5');
    addAll(p, '12');
    // The other tab, opened later, changes hole 3 and solves hole 1 at par.
    silentlyWrite((v) => {
      v.holes['3'] = { network: '123413' };
      v.holes['1'] = { network: '12', best: '12' };
    });
    return p;
  }

  const firstChanges: [string, (p: Page) => void | Promise<void>][] = [
    ['an add', (p) => addAll(p, '34')],
    ['a Remove', (p) => removeButtons(p)[0].click()],
    ['an Undo', (p) => p.button('Undo')!.click()],
    ['a Clear', (p) => p.button('Clear')!.click()],
    ['a change of hole', (p) => p.click(p.holeButton(2))],
  ];

  for (const [name, act] of firstChanges) {
    it(`the stale tab's first change is ${name}: the other tab's network and best stay`, async () => {
      const p = await staleTab();
      await act(p);
      const v = JSON.parse(stored()!);
      expect(v.holes['3'].network).toBe('123413');
      expect(v.holes['1']).toEqual({ network: '12', best: '12' });
      // This tab shows them too.
      expect(p.text('.totals')).toBe('1 of 7 holes, at par');
      await p.click(p.holeButton(3));
      expect(p.network()).toBe('1-2 3-4 1-3');
    });
  }

  it('the nearest case: the stale tab\'s own change to its own hole is written', async () => {
    const p = await staleTab();
    addAll(p, '34');
    expect(JSON.parse(stored()!).holes['5'].network).toBe('1234');
  });

  for (const [name, act] of firstChanges) {
    it(`after a Reset in the other tab, ${name} here brings nothing back and says why`, async () => {
      const p = await staleTab();
      localStorage.removeItem(STORAGE_KEY);
      await act(p);
      expect(stored()).toBeNull();
      expect(p.text('.totals')).toBe('No hole solved yet.');
      expect(p.live()).toBe(RESET_ELSEWHERE);
      const r = await openPage('#/', undefined, { keepStorage: true });
      expect(r.text('.totals')).toBe('No hole solved yet.');
      expect(r.network()).toBe('');
    });
  }

  it('after a Reset in the other tab and a new game there, a change here keeps only the new game', async () => {
    const p = await staleTab();
    // The other tab resets, then plays hole 2: a new value with a new epoch.
    localStorage.removeItem(STORAGE_KEY);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'after-reset', last: 2, holes: { '2': { network: '12' } } }));
    addAll(p, '34');
    const v = JSON.parse(stored() ?? 'null');
    expect(v).toEqual({ version: 1, epoch: 'after-reset', last: 2, holes: { '2': { network: '12' } } });
    expect(p.text('.totals')).toBe('No hole solved yet.');
    expect(p.live()).toBe(RESET_ELSEWHERE);
    await p.click(p.holeButton(2));
    expect(p.network()).toBe('1-2');
  });

  it('a best is never made longer or removed by a stale tab: its own longer best loses to the stored shorter one', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, `12 ${FIXTURES[4]}`);
    expect(cells(p)[2][3]).toBe('6');
    silentlyWrite((v) => (v.holes['3'] = { network: '1234132423', best: '1234132423' }));
    await p.click(p.holeButton(4));
    expect(JSON.parse(stored()!).holes['3'].best).toBe('1234132423');
    expect(cells(p)[2][3]).toBe('5');
  });
});

describe('after a Reset in this tab', () => {
  it('the next change here is kept and saved, under a new epoch (not taken for a Reset elsewhere)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    const before = JSON.parse(stored()!).epoch;
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    addAll(p, '12');
    expect(p.network()).toBe('1-2');
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
    const v = JSON.parse(stored()!);
    expect(v.holes['3']).toEqual({ network: '12' });
    expect(v.epoch).not.toBe(before);
  });
});

describe('R3.2-1 and Manager\'s re-check at eaccd26: only a second press on the same row is held back', () => {
  it('the finding\'s case: quick pointer presses on two different rows take both', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[3], 1000);
    pointerClick(removeButtons(p)[0], 1082);
    expect(p.network()).toBe('3-4 1-3');
    // Manager's walk: the first, then the last.
    addAll(p, '12 24');
    pointerClick(removeButtons(p)[0], 3000);
    pointerClick(removeButtons(p)[2], 3001);
    expect(p.network()).toBe('1-3 1-2');
  });

  it('the nearest case the code at eaccd26 got right: a double press on one row takes one, and a triple click too', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 1000, 1);
    pointerClick(removeButtons(p)[1], 1150, 2);
    pointerClick(removeButtons(p)[1], 1300, 3);
    expect(p.network()).toBe('1-2 1-3 2-4');
  });

  it('another form: another row, then a double press on that row: two taken, the repeat held back', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[0], 1000);
    pointerClick(removeButtons(p)[1], 1100);
    pointerClick(removeButtons(p)[1], 1200, 2);
    expect(p.network()).toBe('3-4 2-4');
  });

  it('a held-back press does not start the window again: presses 400 ms apart on one row take the first and the third', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 1000);
    pointerClick(removeButtons(p)[1], 1400);
    pointerClick(removeButtons(p)[1], 1800);
    expect(p.network()).toBe('1-2 2-4');
  });

  it('after a held-back press the focus is on the list\'s heading, not on the "Remove" the press landed on', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    const row2 = removeButtons(p)[1];
    row2.focus();
    pointerClick(row2, 1000);
    // The second press of the double press focuses the button first, as a browser does.
    row2.focus();
    pointerClick(row2, 1100, 2);
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
    expect(p.network()).toBe('1-2 1-3 2-4');
  });
});

describe('R3.F1-1: a double press at one point takes one, whatever row the page moves under it', () => {
  it('the finding\'s case: the last row, then the row the page moved under the same point, 150 ms apart, takes one', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    // Scrolled to the bottom: after the last row goes, the row above it lands where it was.
    pointerClick(removeButtons(p)[3], 1000, 1, { x: 600, y: 700 });
    pointerClick(removeButtons(p)[2], 1150, 2, { x: 600, y: 700 });
    expect(p.network()).toBe('1-2 3-4 1-3');
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
  });

  it('another form: a long list whose page jumped, an early row under the point, a few px off', async () => {
    const p = await openPage('#/hole/7');
    for (let i = 0; i < 6; i++) addAll(p, '12 23');
    pointerClick(removeButtons(p)[11], 1000, 1, { x: 600, y: 640 });
    pointerClick(removeButtons(p)[2], 1120, 1, { x: 600 + 15, y: 640 - 18 });
    expect(p.$$('.comparator-row')).toHaveLength(11);
  });

  it('the nearest case the old code got right: row 4, then row 1 three rows away, both taken; and the next row 21 px away', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[3], 1000, 1, { x: 600, y: 700 });
    pointerClick(removeButtons(p)[0], 1150, 1, { x: 600, y: 700 - 3 * 50 });
    expect(p.network()).toBe('3-4 1-3');
    // Just over the distance, on the next row (half a row is 22 px): taken.
    addAll(p, '12 24');
    pointerClick(removeButtons(p)[3], 3000, 1, { x: 600, y: 700 });
    pointerClick(removeButtons(p)[2], 3100, 1, { x: 600, y: 700 - 21 });
    expect(p.network()).toBe('3-4 1-3');
  });

  it('another form of the nearest case: the same point after a scroll by the player (or a test runner) is taken', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[0], 1000, 1, { x: 600, y: 700 });
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 150 });
    try {
      pointerClick(removeButtons(p)[2], 1100, 1, { x: 600, y: 700 });
    } finally {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    }
    expect(p.network()).toBe('3-4 1-3');
  });

  it('a double tap that drifts along the same "Remove" (30 px across, past the point\'s 20 px) still takes one: the same row', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 1000, 1, { x: 600, y: 450 });
    pointerClick(removeButtons(p)[1], 1150, 1, { x: 630, y: 452 });
    expect(p.network()).toBe('1-2 1-3 2-4');
  });

  it('the same point after the double-press time is taken (a deliberate press)', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[3], 1000, 1, { x: 600, y: 700 });
    pointerClick(removeButtons(p)[2], 1500, 1, { x: 600, y: 700 });
    expect(p.network()).toBe('1-2 3-4');
  });
});

describe('R3.F2-1: a quick single click on a row the page moved under the mouse, with no scroll, is taken', () => {
  // Hole 3 solved with 1-2 3-4 1-3 2-4 2-3 at 1280 x 800, the page at its top (Reviewer's diag-shift-top):
  // removing row 1 ends the solved state, the page above the list gets 150 px shorter, and the last row
  // comes to rest 11 px below the point where row 1 was pressed. scrollY stays 0 throughout.
  const ROW1 = { x: 1180, y: 718 };
  const LAST_MOVED = { x: 1180, y: 729 };
  const mouse: ClickOptions = { pointerType: 'mouse' };
  const SOLVED = '12 34 13 24 23';

  it.each([80, 300, 450])('the finding\'s case: row 1, then the last row %i ms later, both by single clicks: both taken', async (gap) => {
    const p = await openPage('#/hole/3');
    addAll(p, SOLVED);
    expect(p.network()).toBe('1-2 3-4 1-3 2-4 2-3');
    pointerClick(removeButtons(p)[0], 1000, 1, ROW1, mouse);
    pointerClick(removeButtons(p)[3], 1000 + gap, 1, LAST_MOVED, mouse);
    expect(p.network()).toBe('3-4 1-3 2-4');
    expect(p.strokes()).toBe(3);
  });

  it('the nearest case the old code got right: a double-click on row 1 there (the second click with detail 2) takes one', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, SOLVED);
    pointerClick(removeButtons(p)[0], 1000, 1, ROW1, mouse);
    pointerClick(removeButtons(p)[3], 1150, 2, LAST_MOVED, mouse);
    expect(p.network()).toBe('3-4 1-3 2-4 2-3');
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
  });

  it('the nearest case the old code got right: a double-click on the last row, the page scrolled to its bottom, takes one', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    // R3.F1-1's case by mouse: the row above lands where the last one was.
    pointerClick(removeButtons(p)[3], 1000, 1, { x: 600, y: 700 }, mouse);
    pointerClick(removeButtons(p)[2], 1150, 2, { x: 600, y: 700 }, mouse);
    expect(p.network()).toBe('1-2 3-4 1-3');
    // And a double-click on the same row by mouse, which the same-row rule holds back whatever detail says.
    pointerClick(removeButtons(p)[1], 3000, 1, undefined, mouse);
    pointerClick(removeButtons(p)[1], 3150, 2, undefined, mouse);
    expect(p.network()).toBe('1-2 1-3');
  });

  it('another form: a tap, a pen or a click without pointerType at the same moved point keeps the point rule (held back)', async () => {
    for (const pointerType of ['touch', 'pen', undefined] as const) {
      const p = await openPage('#/hole/3');
      addAll(p, SOLVED);
      pointerClick(removeButtons(p)[0], 1000, 1, ROW1, { pointerType });
      pointerClick(removeButtons(p)[3], 1300, 1, LAST_MOVED, { pointerType });
      expect(p.network()).toBe('3-4 1-3 2-4 2-3');
    }
  });
});

describe('R3.F2-2, explained in D-40: two taps on adjacent rows near their shared edge count as one point by touch, not by mouse', () => {
  // Two "Remove" buttons, 44 px tall, about 10.6 px apart: row 1's box ends at 417.4, row 2's starts at 428.
  const ROW_2_TOP_EDGE = { x: 1180, y: 430 };
  const ROW_1_BOTTOM_EDGE = { x: 1180, y: 415.4 };

  it('the trade-off: row 2 tapped 2 px inside its top edge, then row 1 2 px inside its bottom edge, 14.6 px and 200 ms apart: only the first taken', async () => {
    for (const pointerType of ['touch', 'pen'] as const) {
      const p = await openPage('#/hole/3');
      addAll(p, '12 34 13 24');
      pointerClick(removeButtons(p)[1], 1000, 1, ROW_2_TOP_EDGE, { pointerType });
      pointerClick(removeButtons(p)[0], 1200, 1, ROW_1_BOTTOM_EDGE, { pointerType });
      expect(p.network()).toBe('1-2 1-3 2-4');
      expect(document.activeElement).toBe(p.$('#comparators-heading'));
    }
  });

  it('by mouse, the same two points as single clicks (detail 1 each) are both taken', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[1], 1000, 1, ROW_2_TOP_EDGE, { pointerType: 'mouse' });
    pointerClick(removeButtons(p)[0], 1200, 1, ROW_1_BOTTOM_EDGE, { pointerType: 'mouse' });
    expect(p.network()).toBe('1-3 2-4');
  });

  it('a double tap that drifts 14 px onto the row the clamp moved there takes one', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24');
    pointerClick(removeButtons(p)[3], 1000, 1, { x: 1180, y: 700 }, { pointerType: 'touch' });
    pointerClick(removeButtons(p)[2], 1150, 1, { x: 1180, y: 714 }, { pointerType: 'touch' });
    expect(p.network()).toBe('1-2 3-4 1-3');
  });
});

describe('R3.F3-1: a double tap near the edge of the last row on a long list takes one', () => {
  // Hole 7 with 12 rows; the last row's "Remove" spans y 472.8 to 516.8 and is tapped 3.8 px inside its
  // bottom edge. The removal jumps the page to the heading and row 4 comes under the finger. Touch
  // adjustment moves the second tap's click 5.5 px further down, outside the first button's box.
  const fill12 = (p: Page) => {
    for (let i = 0; i < 6; i++) addAll(p, '12 23');
  };

  it("the finding's case: the last row at (278, 513), then a tap on another row at (278, 520) 150 ms later: one taken", async () => {
    const p = await openPage('#/hole/7');
    fill12(p);
    pointerClick(removeButtons(p)[11], 1000, 1, { x: 277.7, y: 513 }, { pointerType: 'touch', down: 'touch' });
    pointerClick(removeButtons(p)[3], 1150, 1, { x: 278, y: 520 }, { pointerType: 'touch', down: 'touch' });
    expect(p.$$('.comparator-row')).toHaveLength(11);
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
  });

  it('another form: near the top edge, the second tap 7 px above the first and on another row, by touch and by pen: one taken', async () => {
    for (const pointerType of ['touch', 'pen'] as const) {
      const p = await openPage('#/hole/7');
      fill12(p);
      pointerClick(removeButtons(p)[11], 1000, 1, { x: 278, y: 474.8 }, { pointerType });
      pointerClick(removeButtons(p)[5], 1150, 2, { x: 279, y: 467.8 }, { pointerType });
      expect(p.$$('.comparator-row')).toHaveLength(11);
    }
  });

  it('the nearest cases the old code got right: a double tap at the centre takes one; a tap 21 px away takes the next one', async () => {
    const p = await openPage('#/hole/7');
    fill12(p);
    pointerClick(removeButtons(p)[11], 1000, 1, { x: 278, y: 494.8 }, { pointerType: 'touch' });
    pointerClick(removeButtons(p)[3], 1150, 1, { x: 278, y: 494.8 }, { pointerType: 'touch' });
    expect(p.$$('.comparator-row')).toHaveLength(11);
    pointerClick(removeButtons(p)[10], 3000, 1, { x: 278, y: 494.8 }, { pointerType: 'touch' });
    pointerClick(removeButtons(p)[3], 3150, 1, { x: 278, y: 494.8 + 21 }, { pointerType: 'touch' });
    expect(p.$$('.comparator-row')).toHaveLength(9);
  });
});

describe("R3.F3-2: a click with no pointerType takes its pointer type from the button's pointerdown", () => {
  // R3.F2-1's case (hole 3 solved, the last row moved 11 px from row 1's press, no scroll), in a browser
  // whose click is a plain MouseEvent (Firefox before 129, Safari before 18.2).
  const SOLVED = '12 34 13 24 23';
  const ROW1 = { x: 1180, y: 718 };
  const LAST_MOVED = { x: 1180, y: 729 };

  it("the finding's case: a mouse pointerdown, then a click with no pointerType, single clicks 300 ms apart: both taken", async () => {
    const p = await openPage('#/hole/3');
    addAll(p, SOLVED);
    pointerClick(removeButtons(p)[0], 1000, 1, ROW1, { down: 'mouse' });
    pointerClick(removeButtons(p)[3], 1300, 1, LAST_MOVED, { down: 'mouse' });
    expect(p.network()).toBe('3-4 1-3 2-4');
  });

  it("the nearest case the old code got right: the same with the second click a double-click's (detail 2): one taken", async () => {
    const p = await openPage('#/hole/3');
    addAll(p, SOLVED);
    pointerClick(removeButtons(p)[0], 1000, 1, ROW1, { down: 'mouse' });
    pointerClick(removeButtons(p)[3], 1150, 2, LAST_MOVED, { down: 'mouse' });
    expect(p.network()).toBe('3-4 1-3 2-4 2-3');
  });

  it("another form: a touch pointerdown keeps the point rule; the click's own type comes first; with neither, the point rule", async () => {
    const cases: [ClickOptions, string][] = [
      [{ down: 'touch' }, '3-4 1-3 2-4 2-3'],
      [{ down: 'touch', pointerType: 'mouse' }, '3-4 1-3 2-4'],
      [{ down: 'mouse', pointerType: 'touch' }, '3-4 1-3 2-4 2-3'],
      [{}, '3-4 1-3 2-4 2-3'],
    ];
    for (const [opts, net] of cases) {
      const p = await openPage('#/hole/3');
      addAll(p, SOLVED);
      pointerClick(removeButtons(p)[0], 1000, 1, ROW1, opts);
      pointerClick(removeButtons(p)[3], 1300, 1, LAST_MOVED, opts);
      expect(p.network()).toBe(net);
    }
  });
});

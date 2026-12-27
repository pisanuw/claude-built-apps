// @vitest-environment jsdom
// Milestone 3 on the page: the comparator list and Remove (AC-23), comparators that do
// nothing (AC-24), the scorecard (AC-25), saved progress (AC-26, AC-27), Reset (AC-28),
// and the findings carried from milestone 2 (R2.1-1, R2.1-2).
import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, type StorageLike } from '../src/core/progress';
import { FIXTURES, bubble, pairs } from './helpers';
import { animations, openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const rows = (p: Page) => p.$$('.comparator-row .row-text').map((r) => r.textContent);
const removeButtons = (p: Page) => p.$$<HTMLButtonElement>('.comparator-row button');
const stored = () => localStorage.getItem(STORAGE_KEY);
const cells = (p: Page) => p.$$('.score-table tbody tr').map((tr) => [...tr.children].map((c) => c.textContent));

describe('the comparator list and Remove (AC-23)', () => {
  it('lists each comparator in order with a "Remove" button', async () => {
    const p = await openPage('#/hole/3');
    expect(p.text('#comparators-heading')).toBe('Comparators');
    expect(rows(p)).toEqual([]);
    expect(p.$('.list-empty').hidden).toBe(false);
    addAll(p, '13 24 12');
    expect(rows(p)).toEqual(['1. wires 1 and 3', '2. wires 2 and 4', '3. wires 1 and 2']);
    expect(p.$('.list-empty').hidden).toBe(true);
    const buttons = removeButtons(p);
    expect(buttons.map((b) => b.textContent)).toEqual(['Remove', 'Remove', 'Remove']);
    expect(buttons[1].getAttribute('aria-label')).toBe('Remove comparator 2, wires 2 and 4');
    // The list sits under the board and the status, in the play screen's order (section 4).
    const order = ['.board', '.status', '.comparators', '.scorecard'].map((sel) => p.$(sel));
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('removing the middle one re-checks the network at once, draws at once and says so', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    expect(p.$('.board').classList.contains('solved')).toBe(true);
    animations.length = 0;
    removeButtons(p)[2].click();
    expect(p.network()).toBe('1-2 3-4 2-4 2-3');
    expect(p.strokes()).toBe(4);
    expect(p.$('.board').classList.contains('solved')).toBe(false);
    expect(p.text('.failing')).toMatch(/^\d+ of 16 inputs of 0s and 1s come out wrong$/);
    expect(p.text('.status')).toMatch(/^One of them: /);
    expect(rows(p)).toEqual(['1. wires 1 and 2', '2. wires 3 and 4', '3. wires 2 and 4', '4. wires 2 and 3']);
    expect(p.live()).toMatch(/^Comparator removed\. \d+ of 16 inputs still come out wrong\.$/);
    // AC-18: after Remove the trace is drawn at once.
    expect(animations).toHaveLength(0);
  });

  it('Undo puts a removed comparator back in its place and says "Comparator 1-3 put back." (S3-3 (d)); one change per press', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 13 34');
    removeButtons(p)[1].click();
    expect(p.network()).toBe('1-2 3-4');
    p.button('Undo')!.click();
    expect(p.network()).toBe('1-2 1-3 3-4');
    expect(p.live()).toMatch(/^Comparator 1-3 put back\. \d+ of 16 inputs still come out wrong\.$/);
    p.key(document.body, 'z', { ctrlKey: true });
    expect(p.network()).toBe('1-2 1-3');
    expect(p.live()).toMatch(/^Comparator removed\./);
  });

  it('after "Remove" the focus goes to the list\'s heading, never to another "Remove" or to "Undo": the middle, then the last (S3-3 (b))', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13');
    const middle = removeButtons(p)[1];
    middle.focus();
    middle.click();
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
    expect(p.network()).toBe('1-2 1-3');
    // A second Enter now lands on the heading, which does nothing.
    p.key(document.activeElement!, 'Enter');
    expect(p.network()).toBe('1-2 1-3');

    // The last row: its button goes, the heading stays, with the empty line.
    removeButtons(p)[1].focus();
    removeButtons(p)[1].click();
    removeButtons(p)[0].focus();
    removeButtons(p)[0].click();
    expect(p.network()).toBe('');
    expect(p.$('#comparators-heading').isConnected).toBe(true);
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
    expect(p.text('.list-empty')).toBe('No comparator on this hole yet.');
    expect(p.$('.list-empty').hidden).toBe(false);
  });

  it('Ctrl+Z with the focus on the last row\'s "Remove" hands the focus to the heading, not to the page', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34');
    const last = removeButtons(p)[1];
    last.focus();
    p.key(last, 'z', { ctrlKey: true });
    expect(p.network()).toBe('1-2');
    expect(last.isConnected).toBe(false);
    expect(document.activeElement).toBe(p.$('#comparators-heading'));
    // The nearest case: Ctrl+Z with the focus on a row that stays keeps it there.
    const first = removeButtons(p)[0];
    addAll(p, '34');
    first.focus();
    p.key(first, 'z', { ctrlKey: true });
    expect(document.activeElement).toBe(first);
  });

  it('a removal on a hole that sorts is allowed, and a list after a reload counts the stored comparators as added in order', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    removeButtons(p)[0].click();
    expect(p.strokes()).toBe(0);
    const q = await openPage('#/hole/3');
    addAll(q, '12 34 13');
    const r = await openPage('#/hole/3', undefined, { keepStorage: true });
    expect(r.network()).toBe('1-2 3-4 1-3');
    r.button('Undo')!.click();
    expect(r.network()).toBe('1-2 3-4');
    r.button('Undo')!.click();
    r.button('Undo')!.click();
    expect(r.network()).toBe('');
    expect(r.button('Undo')!.disabled).toBe(true);
  });
});

describe('comparators that do nothing (AC-24)', () => {
  it('for 4 wires, the second of 12 12 is dashed on the board and its row says "Does nothing: remove it"', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 12');
    const comps = p.$$('[data-comparator] .comp');
    expect(comps[0].hasAttribute('stroke-dasharray')).toBe(false);
    expect(comps[1].getAttribute('stroke-dasharray')).toBe('6 5');
    expect(p.$$('[data-comparator]')[1].classList.contains('idle')).toBe(true);
    const notes = p.$$('.comparator-row .idle-note').map((n) => n.textContent);
    expect(notes).toEqual(['', 'Does nothing: remove it']);
  });

  it('in 12 34 13 24 12 23 (sorted, Bogey) the fifth is marked; removing it leaves the hole sorted at Par', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24 12 23');
    expect(p.text('.solved-message')).toBe('Sorted in 6 strokes. Bogey (+1).');
    const marked = p.$$('.comparator-row').map((r, i) => (r.classList.contains('idle') ? i + 1 : 0)).filter(Boolean);
    expect(marked).toEqual([5]);
    expect(p.$$('[data-comparator]')[4].querySelector('.comp')!.getAttribute('stroke-dasharray')).toBe('6 5');
    removeButtons(p)[4].click();
    expect(p.$('.board').classList.contains('solved')).toBe(true);
    expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
    expect(p.live()).toBe('Comparator removed. Sorted in 5 strokes. Par.');
    expect(p.$$('.comparator-row.idle')).toHaveLength(0);
  });
});

describe('the scorecard (AC-25)', () => {
  it('with none solved: every hole with "-" and "No hole solved yet."', async () => {
    const p = await openPage('#/hole/3');
    expect(p.$$('.score-table thead th').map((t) => t.textContent)).toEqual(['Hole', 'Wires', 'Par', 'Your best', 'Over par']);
    expect(cells(p)).toEqual([
      ['1', '2', '1', '-', '-'],
      ['2', '3', '3', '-', '-'],
      ['3', '4', '5', '-', '-'],
      ['4', '5', '9', '-', '-'],
      ['5', '6', '12', '-', '-'],
      ['6', '7', '16', '-', '-'],
      ['7', '8', '19', '-', '-'],
    ]);
    expect(p.text('.totals')).toBe('No hole solved yet.');
  });

  it('shows your best and strokes over par, and the totals; a longer solve after it keeps the best', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    expect(cells(p)[0]).toEqual(['1', '2', '1', '1', '0']);
    expect(p.text('.totals')).toBe('1 of 7 holes, at par');
    await p.go('#/hole/4');
    addAll(p, bubble(5).map(([a, b]) => `${a + 1}${b + 1}`).join(' '));
    expect(cells(p)[3]).toEqual(['4', '5', '9', '10', '1']);
    expect(p.text('.totals')).toBe('2 of 7 holes, 1 over par');
    await p.go('#/hole/3');
    addAll(p, `12 12 ${FIXTURES[4]}`);
    expect(cells(p)[2]).toEqual(['3', '4', '5', '7', '2']);
    p.button('Clear')!.click();
    addAll(p, `12 12 12 ${FIXTURES[4]}`);
    expect(cells(p)[2]).toEqual(['3', '4', '5', '7', '2']);
    expect(p.text('.totals')).toBe('3 of 7 holes, 3 over par');
  });

  it('the hole button\'s tick follows the best, so a solved hole stays marked after Clear', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    p.button('Clear')!.click();
    expect(p.$('.board').classList.contains('solved')).toBe(false);
    expect(p.holeButton(3).getAttribute('aria-label')).toBe('Hole 3, 4 wires, solved');
    expect(p.holeButton(3).textContent).toContain('\u2713');
    expect(p.holeButton(2).getAttribute('aria-label')).toBe('Hole 2, 3 wires');
  });
});

describe('saved progress (AC-26)', () => {
  it('a network on each of two holes and a best are back after a reload at #/, with the hole last played', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    p.button('Clear')!.click();
    addAll(p, '12 34');
    await p.go('#/hole/5');
    addAll(p, '16');
    expect(JSON.parse(stored()!)).toEqual({ version: 1, epoch: expect.any(String), last: 5, holes: { '3': { network: '1234', best: '1234132423' }, '5': { network: '16' } } });

    const r = await openPage('#/', undefined, { keepStorage: true });
    expect(r.text('h1')).toBe('Hole 5: 6 wires');
    expect(r.network()).toBe('1-6');
    expect(cells(r)[2]).toEqual(['3', '4', '5', '5', '0']);
    expect(r.holeButton(3).getAttribute('aria-label')).toBe('Hole 3, 4 wires, solved');
    await r.click(r.holeButton(3));
    expect(r.network()).toBe('1-2 3-4');
    expect(r.$('.storage-note').hidden).toBe(true);
  });

  it('a stored best that does not sort, or a comparator outside its hole\'s wires, is dropped', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, last: 3, holes: { '3': { network: '1215342301', best: '1234' }, '1': { best: '12' } } }));
    const r = await openPage('#/', undefined, { keepStorage: true });
    expect(r.text('h1')).toBe('Hole 3: 4 wires');
    expect(r.network()).toBe('1-2 3-4 2-3');
    expect(cells(r)[2]).toEqual(['3', '4', '5', '-', '-']);
    expect(cells(r)[0]).toEqual(['1', '2', '1', '1', '0']);
    // Dropped silently: this is not an unreadable value.
    expect(r.$('.storage-note').hidden).toBe(true);
  });

  it('a first visit stores nothing until something is played; choosing a wire, Replay and Another list store nothing', async () => {
    const p = await openPage('#/');
    expect(stored()).toBeNull();
    p.wireButton(1).click();
    p.button('Replay')!.click();
    expect(stored()).toBeNull();
    p.wireButton(2).click();
    expect(stored()).not.toBeNull();
  });
});

describe('storage that fails (AC-27)', () => {
  const throwing = (): StorageLike => {
    throw new DOMException('denied', 'SecurityError');
  };

  it('storage that throws: the game still plays and says "Progress is not being saved in this browser."', async () => {
    const p = await openPage('#/hole/3', undefined, { storage: throwing });
    expect(p.text('.storage-note')).toBe('Progress is not being saved in this browser.');
    expect(p.$('.storage-note').hidden).toBe(false);
    addAll(p, FIXTURES[4]);
    expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
    expect(cells(p)[2][3]).toBe('5');
    removeButtons(p)[0].click();
    p.button('Undo')!.click();
    expect(p.strokes()).toBe(5);
  });

  it('a store that reads but cannot write says so from the first save', async () => {
    const reads: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => {},
    };
    const p = await openPage('#/hole/3', undefined, { storage: () => reads });
    expect(p.$('.storage-note').hidden).toBe(true);
    addAll(p, '12');
    expect(p.strokes()).toBe(1);
    expect(p.text('.storage-note')).toBe('Progress is not being saved in this browser.');
  });

  it('an unreadable stored value: "Saved progress could not be read, so you start fresh."', async () => {
    for (const bad of ['{not json', '{"version":7}', '[1,2]']) {
      localStorage.setItem(STORAGE_KEY, bad);
      const p = await openPage('#/', undefined, { keepStorage: true });
      expect(p.text('.storage-note')).toBe('Saved progress could not be read, so you start fresh.');
      expect(p.text('h1')).toBe('Hole 3: 4 wires');
      expect(p.strokes()).toBe(0);
      // The next save writes a fresh value over it.
      addAll(p, '12');
      expect(JSON.parse(stored()!).holes['3'].network).toBe('12');
    }
  });
});

describe('Reset all progress (AC-28)', () => {
  async function withProgress() {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    await p.go('#/hole/5');
    addAll(p, '12 34');
    return p;
  }

  it('asks in the page, with "Reset" and "Keep"; the question takes the focus, not one of its buttons', async () => {
    const p = await withProgress();
    expect(p.$('.reset-question').hidden).toBe(true);
    p.button('Reset all progress')!.click();
    expect(p.$('.reset-question').hidden).toBe(false);
    expect(p.$$('.reset-question button').map((b) => b.textContent)).toEqual(['Reset', 'Keep']);
    expect(document.activeElement).toBe(p.$('#reset-question-text'));
  });

  it('"Keep" changes nothing', async () => {
    const p = await withProgress();
    const before = stored();
    p.button('Reset all progress')!.click();
    p.button('Keep')!.click();
    expect(p.$('.reset-question').hidden).toBe(true);
    expect(stored()).toBe(before);
    expect(p.network()).toBe('1-2 3-4');
    expect(cells(p)[0][3]).toBe('1');
    expect(document.activeElement).toBe(p.button('Reset all progress'));
  });

  it('"Reset" removes the stored value, empties the card and every hole, and opens hole 3 as on a first visit', async () => {
    const p = await withProgress();
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    // Wait for the address to follow, then check the storage again: nothing put the key back.
    await new Promise((r) => window.addEventListener('hashchange', r, { once: true }));
    expect(window.location.hash).toBe('#/hole/3');
    expect(stored()).toBeNull();
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    expect(p.text('.failing')).toBe('11 of 16 inputs of 0s and 1s come out wrong');
    expect(p.text('.hint')).toBe('Click one wire, then another, to join them with a comparator.');
    expect(p.text('.totals')).toBe('No hole solved yet.');
    expect(p.$$('.holes button').filter((b) => b.classList.contains('solved'))).toHaveLength(0);
    expect(p.button('Undo')!.disabled).toBe(true);
    expect(document.activeElement).toBe(p.$('h1'));
    expect(p.live()).toBe('All progress reset.');
    // A reload after Reset is a first visit, and hole 5 is empty.
    const r = await openPage('#/', undefined, { keepStorage: true });
    expect(r.text('h1')).toBe('Hole 3: 4 wires');
    expect(r.text('.totals')).toBe('No hole solved yet.');
    await r.go('#/hole/5');
    expect(r.network()).toBe('');
  });

  it('"Reset" on hole 3 itself (no change of address) also leaves the storage empty', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    expect(stored()).toBeNull();
    expect(p.network()).toBe('');
  });

  it('after Reset with an unreadable value, the note goes', async () => {
    localStorage.setItem(STORAGE_KEY, 'oops');
    const p = await openPage('#/', undefined, { keepStorage: true });
    expect(p.$('.storage-note').hidden).toBe(false);
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    expect(p.$('.storage-note').hidden).toBe(true);
  });
});

describe('R2.1-1: "Another list" and "Next hole" keep the focus', () => {
  it('"Another list" keeps the keyboard focus (R2.1-1)', async () => {
    const p = await openPage('#/hole/1');
    p.wireButton(1).click();
    p.wireButton(2).click();
    const btn = p.button('Another list')!;
    btn.focus();
    btn.click();
    expect(document.activeElement?.textContent).toBe('Another list');
    expect(document.activeElement).toBe(btn);
    // Pressed again, still there, and the numbers changed.
    const said = p.text('.numbers-message');
    btn.click();
    btn.click();
    expect(document.activeElement).toBe(btn);
    expect(p.text('.numbers-message')).not.toBe(said);
  });

  it('the nearest case the old code got right: "Next hole" moves the focus to the board of the next hole', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    await p.click(p.button('Next hole')!);
    expect(p.text('h1')).toBe('Hole 2: 3 wires');
    expect(document.activeElement).toBe(p.$('.board'));
  });

  it('another form: Ctrl+Z with the focus on "Another list" opens the hole again and gives the focus to the board, not the page', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    const btn = p.button('Another list')!;
    btn.focus();
    p.key(btn, 'z', { ctrlKey: true });
    expect(p.strokes()).toBe(0);
    expect(btn.isConnected).toBe(false);
    expect(document.activeElement).toBe(p.$('.board'));
    // Undo is focused and stays while it still has a change to reverse; when it disables itself, the focus
    // goes to the board (milestone 5, D-53; before, it stayed on the disabled button and the browser dropped it).
    const undo = p.button('Undo')!;
    addAll(p, '12');
    p.button('Clear')!.click();
    undo.focus();
    undo.click();
    expect(document.activeElement).toBe(undo);
    undo.click();
    expect(undo.disabled).toBe(true);
    expect(document.activeElement).toBe(p.$('.board'));
  });

  it('hole 7 solved has no "Next hole"; hole 6 solved has one', async () => {
    const p = await openPage('#/hole/7');
    addAll(p, FIXTURES[8]);
    expect(p.button('Next hole')).toBeUndefined();
    await p.go('#/hole/6');
    addAll(p, FIXTURES[7]);
    expect(p.button('Next hole')).toBeDefined();
  });
});

describe('R2.1-2: a resize keeps the newest comparator in view', () => {
  /** jsdom has no layout: give the box a width, a content width and a scroll position. */
  function fakeBox(p: Page, clientWidth: number, scrollWidth: number, scrollLeft: number) {
    const box = p.$('.board');
    const g = { clientWidth, scrollWidth, scrollLeft };
    Object.defineProperty(box, 'clientWidth', { configurable: true, get: () => g.clientWidth });
    Object.defineProperty(box, 'scrollWidth', { configurable: true, get: () => g.scrollWidth });
    Object.defineProperty(box, 'scrollLeft', {
      configurable: true,
      get: () => g.scrollLeft,
      set: (v: number) => (g.scrollLeft = Math.max(0, Math.min(v, g.scrollWidth - g.clientWidth))),
    });
    return g;
  }

  it('a box at its end that gets narrower is scrolled to its end again (the finding\'s case)', async () => {
    const p = await openPage('#/hole/7');
    for (let i = 0; i < 15; i++) addAll(p, '12 23');
    const g = fakeBox(p, 1200, 1600, 0);
    p.$('.board').scrollLeft = 1600;
    p.$('.board').dispatchEvent(new Event('scroll'));
    expect(g.scrollLeft).toBe(400);
    g.clientWidth = 600;
    window.dispatchEvent(new Event('resize'));
    expect(g.scrollLeft).toBe(1000);
  });

  it('the nearest case: a box the player scrolled away from its end keeps its scroll (D-22)', async () => {
    const p = await openPage('#/hole/7');
    for (let i = 0; i < 15; i++) addAll(p, '12 23');
    const g = fakeBox(p, 1200, 1600, 0);
    p.$('.board').dispatchEvent(new Event('scroll'));
    g.clientWidth = 600;
    window.dispatchEvent(new Event('resize'));
    expect(g.scrollLeft).toBe(0);
  });

  it('another form: a resize that keeps the width (a phone\'s address bar) draws nothing, so a movement is not cut short', async () => {
    const p = await openPage('#/hole/3');
    const g = fakeBox(p, 600, 600, 0);
    // A draw at this width first.
    window.dispatchEvent(new Event('resize'));
    addAll(p, '12');
    const before = p.$$('svg *');
    window.dispatchEvent(new Event('resize'));
    expect(p.$$('svg *')).toEqual(before);
    expect(before.every((el) => el.isConnected)).toBe(true);
    g.clientWidth = 500;
    window.dispatchEvent(new Event('resize'));
    expect(before[0].isConnected).toBe(false);
  });
});

describe('Back from the next hole (D-10, the review note on m2 fix 1)', () => {
  it('#/ names the hole it shows, with no new history entry, so Back from the next hole returns to it', async () => {
    const p = await openPage('#/');
    expect(window.location.hash).toBe('#/hole/3');
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    // The nearest case: an address with a hole is left as it is.
    const q = await openPage('#/hole/2');
    expect(window.location.hash).toBe('#/hole/2');
    expect(q.text('h1')).toBe('Hole 2: 3 wires');
  });
});

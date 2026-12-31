// @vitest-environment jsdom
/**
 * A level in jsdom: AC-2 to AC-9 (the editor), AC-13 and AC-14 (the reveal, Try again, Next level) and AC-36 (the
 * events). Layout-dependent checks (row heights, button sizes, no sideways scroll) are in the Playwright run.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readiness } from '../src/core/editor';
import { LEVELS, solutionOf } from '../src/levels';
import { all, clickWord, control, FakeStorage, go, key, live, mount, pointer, rowsOfPage, stubLayout, touchStart, word, type Page } from './helpers/page';
import { seeded } from './helpers/random';

const L1 = LEVELS[0]; // "Mrs. Dalloway said she would buy the flowers herself. ..." at 30
const OPT1 = solutionOf(L1).optimum.answer; // [5, 9, 15, 21, 26]
let page: Page;
const realRect = Element.prototype.getBoundingClientRect;

beforeEach(() => {
  page = mount('#/level/w1-01');
});
afterEach(() => {
  page.app.destroy();
  Element.prototype.getBoundingClientRect = realRect;
  delete (window as unknown as { hintwise?: unknown }).hintwise;
});

const editor = () => document.querySelector('.play .editor') as HTMLElement;
const setBtn = () => control('Set it');
const setOptimum = () => OPT1.forEach((k) => clickWord(k - 1));

describe('AC-2: the first opening', () => {
  it('rules the column at W characters, shows the paragraph unset, and explains the game', () => {
    expect(OPT1).toEqual([5, 9, 15, 21, 26]);
    expect(editor().style.getPropertyValue('--w')).toBe('30');
    expect(rowsOfPage().every((r) => r.classList.contains('row-unset'))).toBe(true);
    const howto = document.getElementById('howto') as HTMLElement;
    expect(howto.hidden).toBe(false);
    expect(howto.textContent).toContain('Tap the word that should end a line');
    expect(howto.textContent).toContain('square of its empty space');
    expect(howto.textContent).toContain('The last line is free');
  });

  it('closes, and reopens with "How to play"', () => {
    const howto = document.getElementById('howto') as HTMLElement;
    control('Got it').click();
    expect(howto.hidden).toBe(true);
    const btn = control('How to play');
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    btn.click();
    expect(howto.hidden).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });

  it('is closed when the level is opened again', () => {
    page.app.destroy();
    page = mount('#/level/w1-01', page.storage);
    expect((document.getElementById('howto') as HTMLElement).hidden).toBe(true);
  });
});

describe('AC-3: tapping words', () => {
  it('ends a line after a tapped word, draws it set with its slack and cost, and leaves the rest unset', () => {
    clickWord(4); // "would"
    const rows = rowsOfPage();
    expect(rows[0].classList.contains('row-set')).toBe(true);
    expect(all('.w', rows[0]).map((w) => w.textContent).join(' ')).toBe('Mrs. Dalloway said she would');
    expect(rows[0].querySelector('.cost')?.textContent).toBe('2 short4');
    expect(rows.slice(1).every((r) => r.classList.contains('row-unset') && r.querySelector('.cost')?.textContent === '')).toBe(true);
    clickWord(4);
    expect(rowsOfPage().every((r) => r.classList.contains('row-unset'))).toBe(true);
  });

  it('takes the word nearest to a tap anywhere in a row', () => {
    stubLayout();
    clickWord(4);
    const row = rowsOfPage()[1]; // "buy the flowers herself. For ..." unset
    const e = new MouseEvent('click', { bubbles: true, clientX: 100, clientY: 50 }); // over "flowers" (x 80 to 150)
    row.querySelector('.txt')?.dispatchEvent(e);
    expect(rowsOfPage()[1].textContent).toContain('buy the flowers');
    expect(rowsOfPage()[1].classList.contains('row-set')).toBe(true);
    expect(all('.w', rowsOfPage()[1]).map((w) => w.textContent)).toEqual(['buy', 'the', 'flowers']);
    // a tap far right of a set row takes its last word, which removes the break
    rowsOfPage()[1].querySelector('.cost')?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 900, clientY: 50 }));
    expect(all('.w', rowsOfPage()[1]).map((w) => w.textContent)).not.toEqual(['buy', 'the', 'flowers']);
  });

  it('says so for the paragraph’s last word, which ends a line anyway', () => {
    clickWord(L1.scoring.words.length - 1);
    expect(live()).toContain('the end of the paragraph');
  });
});

describe('AC-4: dragging an end marker, and Move left and Move right', () => {
  it('moves a break by dragging its marker to another word', () => {
    stubLayout();
    clickWord(4);
    clickWord(14);
    const handle = rowsOfPage()[0].querySelector('.end') as HTMLElement;
    expect(handle.dataset.k).toBe('5');
    pointer('pointerdown', handle, 300, 15);
    pointer('pointermove', editor(), 50, 55); // row 1, over "the" (index 6, x 40 to 70)
    expect(word(6).classList.contains('drop')).toBe(true);
    pointer('pointerup', editor(), 50, 55);
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([7, 15]);
    expect(live()).toContain('now ends with “the”');
  });

  it('stops a drag before the next break', () => {
    stubLayout();
    clickWord(4);
    clickWord(8);
    pointer('pointerdown', rowsOfPage()[0].querySelector('.end') as HTMLElement, 0, 0);
    pointer('pointermove', editor(), 400, 125); // far down: past the break after "herself."
    pointer('pointerup', editor(), 400, 125);
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([8, 9]);
  });

  it('selects a break with a tap on its marker, and Move left and Move right move it one word', () => {
    clickWord(4);
    clickWord(14);
    const left = control('Move left');
    const right = control('Move right');
    clickWord(4); // removes; selection goes
    clickWord(4); // adds again and selects
    expect((left as HTMLButtonElement).disabled).toBe(false);
    right.click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([6, 15]);
    left.click();
    left.click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([4, 15]);
    // tap on the second line's marker selects it
    const handle = rowsOfPage()[1].querySelector('.end') as HTMLElement;
    pointer('pointerdown', handle, 0, 0);
    pointer('pointerup', editor(), 0, 0);
    expect(live()).toContain('Selected the break after “cut”');
    for (let i = 0; i < 40; i++) left.click(); // stops before the break after word 4
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([4, 5]);
    expect((left as HTMLButtonElement).disabled).toBe(true);
  });

  /**
   * Manager's re-check 2 (D-59): Chromium's touch adjustment moves a finger's pointerdown from the small marker to a
   * word nearby, and the click after it too; the finger's coordinates stay on the marker.
   */
  describe('with touch adjustment (re-check 2)', () => {
    const MARKER = { left: 300, right: 322, top: 0, bottom: 30 };
    const stubMarker = () => {
      stubLayout();
      const words = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if ((this as HTMLElement).classList?.contains('end') && (this as HTMLElement).dataset.k === '5')
          return { ...MARKER, width: 22, height: 30, x: MARKER.left, y: 0, toJSON: () => ({}) } as DOMRect;
        return words.call(this);
      };
    };

    it('starts the drag from a pointerdown aimed at a word when its point is on the marker', () => {
      stubMarker();
      clickWord(4);
      clickWord(14);
      pointer('pointerdown', word(3), 311, 15); // the event's target is a word; its point is on the marker of line 1
      pointer('pointermove', editor(), 50, 55);
      pointer('pointerup', editor(), 50, 55);
      // A drag that moved sends no click on a word: a finger's tap gesture is gone, and a mouse's click goes to the
      // common ancestor of the press and the captured release, the editor, which does nothing (R1b.F3-3).
      editor().click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([7, 15]);
    });

    it('takes a tap on the marker, its click moved to a word, as a tap on the marker: the break is selected', () => {
      stubMarker();
      clickWord(4);
      clickWord(14);
      pointer('pointerdown', word(4), 311, 15);
      pointer('pointerup', editor(), 311, 15);
      word(4).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5, 15]);
      expect(live()).toContain('Selected the break after');
      expect(word(4).classList.contains('selected')).toBe(true);
    });

    it('leaves a press on a word, off the marker, to toggle that word', () => {
      stubMarker();
      clickWord(4);
      pointer('pointerdown', word(2), 25, 15);
      pointer('pointerup', word(2), 25, 15);
      word(2).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([3, 5]);
    });

    it('leaves the paragraph\'s touch-action to the page (R1b.F3-1, R1b.F3-2): no pan-y rule, the marker itself none', () => {
      const css = readFileSync('src/styles.css', 'utf8');
      expect(css).not.toMatch(/touch-action: pan-y/);
      expect(css).not.toMatch(/\.editor[^{]*\{[^}]*touch-action/);
      expect(css).toMatch(/\.end \{[^}]*touch-action: none;/);
    });
  });

  /**
   * R1b.F3-1 and R1b.F3-2 (D-72): a touch whose point is on a marker's box cancels the page's pan at touchstart, in
   * every direction; a touch on a word, and a two-finger touch, keep the page's scrolling and zoom.
   */
  describe('touchstart (R1b.F3-1, R1b.F3-2)', () => {
    const MARKER = { left: 300, right: 322, top: 0, bottom: 30 };
    const stubMarker = () => {
      stubLayout();
      const words = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if ((this as HTMLElement).classList?.contains('end') && (this as HTMLElement).dataset.k === '5')
          return { ...MARKER, width: 22, height: 30, x: MARKER.left, y: 0, toJSON: () => ({}) } as DOMRect;
        return words.call(this);
      };
    };

    it('cancels the pan of a touch aimed at a word whose point is on the marker, at every corner of the box', () => {
      stubMarker();
      clickWord(4);
      for (const [x, y] of [[311, 15], [300, 0], [322, 0], [300, 30], [322, 30]] as [number, number][]) expect(touchStart(word(3), [x, y])).toBe(true);
    });

    it('cancels the pan of a touch whose target is the marker itself', () => {
      stubMarker();
      clickWord(4);
      expect(touchStart(rowsOfPage()[0].querySelector('.end') as HTMLElement, [0, 0])).toBe(true);
    });

    it('keeps the page\'s pan for a touch on a word off the marker, just past each edge, and for two fingers', () => {
      stubMarker();
      clickWord(4);
      for (const [x, y] of [[25, 15], [299, 15], [323, 15], [311, 31]] as [number, number][]) expect(touchStart(word(2), [x, y])).toBe(false);
      expect(touchStart(word(3), [311, 15], [25, 15])).toBe(false); // a pinch that starts with a finger on the marker
    });
  });

  /** R1b.F3-3: the click flag of a press on a marker is cleared wherever no click will follow. */
  describe('the marker\'s click flag (R1b.F3-3)', () => {
    it('is cleared by a drag that moved the break: the next click toggles a word', () => {
      stubLayout();
      clickWord(4);
      clickWord(14);
      pointer('pointerdown', rowsOfPage()[0].querySelector('.end') as HTMLElement, 300, 15, 1, 'touch');
      pointer('pointermove', editor(), 50, 55);
      pointer('pointerup', editor(), 50, 55, 1, 'touch');
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([7, 15]);
      word(0).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([1, 7, 15]);
    });

    it('is cleared by pointercancel: the next click toggles a word', () => {
      stubLayout();
      clickWord(4);
      pointer('pointerdown', rowsOfPage()[0].querySelector('.end') as HTMLElement, 0, 0, 1, 'touch');
      pointer('pointercancel', editor(), 0, 0, 1, 'touch');
      word(0).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([1, 5]);
    });

    it('is cleared after a finger\'s tap whose touchstart was cancelled (no click follows): the tap selects, the next click toggles', () => {
      stubLayout();
      clickWord(4);
      const handle = rowsOfPage()[0].querySelector('.end') as HTMLElement;
      pointer('pointerdown', handle, 0, 0, 1, 'touch');
      expect(touchStart(handle, [0, 0])).toBe(true);
      pointer('pointerup', editor(), 0, 0, 1, 'touch');
      expect(live()).toContain('Selected the break after');
      word(0).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([1, 5]);
    });

    it('still eats the click a mouse tap on the marker sends, moved to a word (the nearest case, R1b.F2-2)', () => {
      stubLayout();
      clickWord(4);
      const handle = rowsOfPage()[0].querySelector('.end') as HTMLElement;
      pointer('pointerdown', handle, 0, 0);
      pointer('pointerup', editor(), 0, 0);
      word(4).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
      expect(word(4).classList.contains('selected')).toBe(true);
      word(0).click(); // the flag is used up: this click toggles
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([1, 5]);
    });

    it('still eats the click after a touch tap whose touchstart was not cancelled (a two-finger start), moved to a word', () => {
      stubLayout();
      clickWord(4);
      const handle = rowsOfPage()[0].querySelector('.end') as HTMLElement;
      pointer('pointerdown', handle, 0, 0, 1, 'touch');
      expect(touchStart(handle, [0, 0], [50, 55])).toBe(false);
      pointer('pointerup', editor(), 0, 0, 1, 'touch');
      word(4).click();
      expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
    });
  });

  it('cancels a drag with pointercancel and ignores another pointer', () => {
    stubLayout();
    clickWord(4);
    pointer('pointerdown', rowsOfPage()[0].querySelector('.end') as HTMLElement, 0, 0, 1);
    pointer('pointermove', editor(), 25, 55, 2);
    pointer('pointerup', editor(), 25, 55, 2);
    pointer('pointercancel', editor(), 25, 55, 1);
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
  });
});

describe('AC-5: an overfull line, and when "Set it" is enabled', () => {
  it('shows "N over" with a mark that is not only colour, and disables "Set it" with the reason', () => {
    clickWord(4);
    clickWord(4 + 7); // "buy the flowers herself. For Lucy had" is 37
    const over = rowsOfPage()[1];
    expect(over.classList.contains('row-over')).toBe(true);
    expect(over.querySelector('.cost')?.textContent).toBe('✕ 7 overnot allowed');
    expect(setBtn().getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('lb-reason')?.textContent).toBe('Line 2 is 7 over the edge.');
    setBtn().click();
    expect((document.querySelector('.reveal') as HTMLElement).hidden).toBe(true);
    expect(live()).toBe('Line 2 is 7 over the edge.');
  });

  it('marks each word of an overfull line that ends past the edge, and keeps its end marker after its last word (R1a.1-2)', () => {
    [4, 8, 14].forEach(clickWord);
    clickWord(4); // line 1 is now "Mrs. Dalloway said she would buy the flowers herself.", 53 at 30
    const row = rowsOfPage()[0];
    expect(row.classList.contains('row-over')).toBe(true);
    expect(all('.w.past', row).map((w) => w.textContent)).toEqual(['buy', 'the', 'flowers', 'herself.']);
    const tail = row.querySelector('.tail') as HTMLElement;
    expect([...tail.children].map((c) => c.className)).toEqual(['w past ends', 'end']);
    expect((tail.querySelector('.end') as HTMLElement).dataset.k).toBe('9');
    // the nearest case: a line one character over marks only the word that crosses the edge; a fitting line marks none
    page.app.destroy();
    page = mount('#/level/w1-01', new FakeStorage());
    clickWord(4);
    clickWord(4 + 7); // line 2 "buy the flowers herself. For Lucy had" is 37: "Lucy" ends at 33, "For" at 28
    expect(all('.w.past', rowsOfPage()[1]).map((w) => w.textContent)).toEqual(['Lucy', 'had']);
    expect(all('.w.past', rowsOfPage()[0])).toHaveLength(0);
    expect(all('.w.past', rowsOfPage()[2])).toHaveLength(0); // unset rows are never over
  });

  it('does not mark a word that ends exactly at the edge of an overfull line (R1a.2-4 c)', () => {
    clickWord(3);
    clickWord(9); // line 2 "would buy the flowers herself. For" is 34: "herself." ends at 30, the edge
    const row = rowsOfPage()[1];
    expect(row.classList.contains('row-over')).toBe(true);
    expect(all('.w.past', row).map((w) => w.textContent)).toEqual(['For']);
  });

  it('enables "Set it" exactly when readiness says so, on 200 seeded random break sets', () => {
    const rnd = seeded(5);
    const n = L1.scoring.words.length;
    for (let t = 0; t < 200; t++) {
      page.app.destroy();
      const breaks = Array.from({ length: n - 1 }, (_, i) => i + 1).filter(() => rnd() < 0.25);
      const storage = new FakeStorage();
      storage.map.set('line-break:progress', JSON.stringify({ v: 1, levels: { 'w1-01': { key: L1.key, breaks, moves: breaks.length, history: [] } }, tracked: [] }));
      page = mount('#/level/w1-01', storage);
      expect(setBtn().getAttribute('aria-disabled')).toBe(String(!readiness(L1.scoring, breaks).ok));
    }
  });
});

describe('AC-6: Undo, Clear and the moves', () => {
  it('undoes back to the unset paragraph, clears after one confirmation, and counts every move', () => {
    const moves = () => document.querySelector('.moves')?.textContent;
    expect(moves()).toBe('Moves: 0');
    clickWord(4);
    clickWord(8);
    control('Move right').click();
    expect(moves()).toBe('Moves: 3');
    control('Undo').click();
    control('Undo').click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
    control('Undo').click();
    expect(rowsOfPage().every((r) => r.classList.contains('row-unset'))).toBe(true);
    expect((control('Undo') as HTMLButtonElement).disabled).toBe(true);
    expect(moves()).toBe('Moves: 6');
    clickWord(4);
    clickWord(8);
    control('Clear').click();
    const confirm = document.querySelector('.confirm') as HTMLElement;
    expect(confirm.hidden).toBe(false);
    control('Cancel').click();
    expect(confirm.hidden).toBe(true);
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5, 9]);
    control('Clear').click();
    control('Yes, clear').click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([]);
    expect(moves()).toBe('Moves: 9');
    control('Undo').click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5, 9]);
    expect(moves()).toBe('Moves: 10');
  });
});

describe('AC-7: kept across a reload', () => {
  it('restores the breaks, the moves and the undo steps', () => {
    clickWord(4);
    clickWord(8);
    page.app.destroy();
    page = mount('#/level/w1-01', page.storage);
    expect(page.storage.progress().levels['w1-01']).toMatchObject({ breaks: [5, 9], moves: 2 });
    expect(rowsOfPage()[1].classList.contains('row-set')).toBe(true);
    expect(document.querySelector('.moves')?.textContent).toBe('Moves: 2');
    control('Undo').click();
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
  });

  it('still plays when localStorage throws', () => {
    page.app.destroy();
    const storage = new FakeStorage();
    storage.throwing = true;
    page = mount('#/level/w1-01', storage);
    setOptimum();
    setBtn().click();
    expect(document.querySelector('.reveal h2')?.textContent).toContain('Optimal');
  });
});

describe('AC-8 and AC-9: the keyboard and the screen reader', () => {
  it('is one tab stop with a name; arrows move a cursor; Enter and Space end a line; Up and Down change rows', () => {
    const ed = editor();
    expect(ed.tabIndex).toBe(0);
    expect(ed.getAttribute('role')).toBe('application');
    expect(ed.getAttribute('aria-label')).toContain('Enter or Space ends a line');
    expect(all('.play [tabindex="0"]').length).toBe(1);
    ed.focus();
    for (let i = 0; i < 4; i++) key(ed, 'ArrowRight');
    expect(word(4).classList.contains('cursor')).toBe(true);
    expect(live()).toBe('would, line 1');
    key(ed, 'Enter');
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([5]);
    key(ed, 'ArrowDown');
    expect(document.querySelector('.w.cursor')?.closest('.row')).toBe(rowsOfPage()[1]);
    key(ed, 'ArrowUp');
    expect(word(4).classList.contains('cursor')).toBe(true);
    key(ed, ' ');
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual([]);
    key(ed, 'End');
    expect(document.querySelector('.w.cursor')?.textContent).toBe('coming.');
    key(ed, 'Home');
    key(ed, 'ArrowLeft');
    expect(word(0).classList.contains('cursor')).toBe(true);
    key(ed, 'x'); // other keys pass through
  });

  it('solves a level to its optimum with the keyboard alone', () => {
    const ed = editor();
    ed.focus();
    let at = 0;
    for (const k of OPT1) {
      while (at < k - 1) {
        key(ed, 'ArrowRight');
        at++;
      }
      key(ed, 'Enter');
    }
    setBtn().click();
    expect(document.querySelector('.reveal h2')?.textContent).toContain('Optimal');
  });

  it('announces each toggle, labels each line in words, and has the plain text', () => {
    clickWord(4);
    expect(live()).toBe('Line 1 now ends with “would”: 2 characters short, cost 4. Total so far 4.');
    clickWord(4 + 7);
    expect(live()).toBe('Line 2 now ends with “had”: 7 characters over. Total so far 4, with a line over the edge.');
    clickWord(4 + 7);
    expect(live()).toBe('Break after “had” removed. Total so far 4.');
    const items = all('#lb-lines li').map((li) => li.textContent);
    expect(items[0]).toBe('Line 1: Mrs. Dalloway said she would (2 characters short, cost 4)');
    expect(items[1]).toMatch(/^Not yet set: buy the flowers/);
    expect(document.querySelector('.play')?.textContent).toContain(`The paragraph: ${L1.text}`);
    expect(document.getElementById('lb-live')?.getAttribute('aria-live')).toBe('polite');
    [8, 14, 20, 25].forEach((i) => clickWord(i)); // with the break after "would", the optimum
    const last = all('#lb-lines li').at(-1);
    expect(last?.textContent).toBe('Line 6: Rumpelmayer’s men were coming. (the last line, free)');
    clickWord(0);
    expect(all('#lb-lines li')[0].textContent).toBe('Line 1: Mrs. (26 characters short, cost 676)');
  });
});

describe('AC-13 and AC-14: the reveal', () => {
  it('shows nothing of the optimum before "Set it"', () => {
    clickWord(4);
    const reveal = document.querySelector('.reveal') as HTMLElement;
    expect(reveal.hidden).toBe(true);
    expect(reveal.childElementCount).toBe(0);
    expect(document.body.textContent).not.toContain('best setting');
    expect(document.body.textContent).not.toContain('Greedy');
  });

  it('shows both settings, both totals, the lines that differ and the mark with the greedy total', () => {
    const g = solutionOf(L1).greedyAnswer;
    g.forEach((k) => clickWord(k - 1));
    setBtn().click();
    const reveal = document.querySelector('.reveal') as HTMLElement;
    expect(reveal.hidden).toBe(false);
    expect((document.querySelector('.play') as HTMLElement).hidden).toBe(true);
    expect(reveal.querySelector('h2')?.textContent).toBe('● Set');
    expect(reveal.textContent).toContain('Greedy: 179');
    const figs = all('figure', reveal);
    expect(figs.map((f) => f.querySelector('figcaption')?.textContent)).toEqual(['Your settingTotal 179', 'The best settingTotal 85']);
    expect(all('.row-diff', figs[0]).length).toBeGreaterThan(0);
    expect(all('.row-diff .diff-mark', figs[1]).length).toBe(all('.row-diff', figs[1]).length);
    expect(figs[0].querySelector('ol')?.textContent).toContain('differs from the other setting');
    expect(reveal.textContent).toContain('marks the lines where the two settings differ');
  });

  it('marks "Better than greedy" between the two, and "Optimal" at the optimum', () => {
    // greedy's lines 1, 2, 4 and 5 with a better third line: 4 + 4 + 81 + 4 + 16 = 109
    [5, 10, 15, 21, 26].forEach((k) => clickWord(k - 1));
    setBtn().click();
    const total = Number(/Total (\d+)/.exec(document.querySelector('figure figcaption')?.textContent ?? '')?.[1]);
    expect(total).toBeGreaterThan(85);
    expect(total).toBeLessThan(179);
    expect(document.querySelector('.reveal h2')?.textContent).toBe('▲ Better than greedy');
    control('Try again').click();
    clickWord(9); // the break after "For" goes
    clickWord(8); // and one after "herself." comes
    setBtn().click();
    expect(document.querySelector('.reveal h2')?.textContent).toBe('★ Optimal');
    expect(document.querySelector('.reveal')?.textContent).toContain('Your lines are the best lines.');
  });

  it('"Try again" goes back to the setting, and "Next level" opens the next level or, at the end, home', () => {
    setOptimum();
    setBtn().click();
    control('Try again').click();
    expect((document.querySelector('.play') as HTMLElement).hidden).toBe(false);
    expect(page.storage.progress().levels['w1-01'].breaks).toEqual(OPT1);
    setBtn().click();
    expect(control('Next level').getAttribute('href')).toBe('#/level/w1-02');
    go('#/level/w1-08');
    solutionOf(LEVELS[7]).optimum.answer.forEach((k) => clickWord(k - 1));
    setBtn().click();
    expect(control('Next level').getAttribute('href')).toBe('#/');
  });
});

describe('AC-36: the events', () => {
  it('tracks level_start, level_solved (with optimal) and world_done once each, with ids only', () => {
    page.app.destroy();
    const trackFn = vi.fn();
    (window as unknown as { hintwise: unknown }).hintwise = { track: trackFn };
    const storage = new FakeStorage();
    // seven levels already solved on this device
    const levels: Record<string, unknown> = {};
    for (const l of LEVELS.slice(1)) {
      const s = solutionOf(l);
      levels[l.id] = { key: l.key, breaks: [], moves: 1, history: [], best: { key: l.key, answer: s.greedyAnswer, total: s.greedyTotal } };
    }
    storage.map.set('line-break:progress', JSON.stringify({ v: 1, levels, tracked: [] }));
    page = mount('#/level/w1-01', storage);
    go('#/');
    go('#/level/w1-01');
    expect(trackFn.mock.calls).toEqual([['level_start', { level: 'w1-01' }]]);
    setOptimum();
    setBtn().click();
    control('Try again').click();
    setBtn().click();
    expect(trackFn.mock.calls).toEqual([
      ['level_start', { level: 'w1-01' }],
      ['level_solved', { level: 'w1-01', optimal: true }],
      ['world_done', { world: 1 }],
    ]);
  });

  it('never breaks the game when the analytics call throws or is missing', () => {
    (window as unknown as { hintwise: unknown }).hintwise = { track: () => { throw new Error('x'); } };
    go('#/level/w1-02');
    expect(document.querySelector('h1')?.textContent).toBe('The Time Traveller');
  });
});

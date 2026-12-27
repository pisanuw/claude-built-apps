// @vitest-environment jsdom
/**
 * Milestone 2 on the page, under jsdom: AC-18 (the workings panel), AC-19 (the rungs and the target line), AC-21
 * (Copy link), AC-22 (opening a link), AC-23 (About's "How it counts" and the spoiler), the findings carried from
 * milestone 1 (R1.2-1, R1.2-2) and Manager's hardening of "Show it" (acceptance/m1.md, Re-check). e2e/m2.spec.ts does
 * the same in Chromium.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { runAdversary } from '../src/core/adversary';
import { linkHash } from '../src/core/link';
import { countComparisons } from '../src/core/sort';
import { mountApp, routeOf, type App, type AppOptions } from '../src/ui/app';
import { rungText, targetsText } from '../src/ui/states';
import { KEYS, type Store } from '../src/ui/storage';
import type { Clipboard } from '../src/ui/workshop-view';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const ADVERSARY = runAdversary(20).arrangement;
const ROTATED = [...sortedCards().slice(1), 1]; // Shuffle with a source that gives 0: 82

class MemoryStore implements Store {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

let app: App | null = null;
const start = (options: AppOptions = {}) => {
  document.body.innerHTML = bodyHtml;
  app = mountApp(document.getElementById('main')!, { store: new MemoryStore(), random: () => 0, columns: () => 10, clipboard: null, ...options });
  return app;
};
const main = () => document.getElementById('main')!;
const cards = () => [...main().querySelectorAll<HTMLButtonElement>('.card')];
const values = () => cards().map((c) => Number(c.querySelector('.card-number')!.textContent));
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = (sel: string) => main().querySelector(sel)!.textContent;
const go = (hash: string) => {
  location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const stored = (store: MemoryStore, key: string) => JSON.parse(store.getItem(key)!) as number[];

beforeEach(() => {
  history.replaceState(null, '', '/');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  app?.destroy();
  app = null;
});

describe('AC-18 the workings panel', () => {
  it('is closed at first, named "Where the comparisons go", and says where a call costs most', () => {
    start();
    const panel = main().querySelector('details.workings') as HTMLDetailsElement;
    expect(panel.open).toBe(false);
    expect(panel.querySelector('summary')!.textContent).toBe('Where the comparisons go');
    expect(panel.textContent).toContain('A call costs most later on when one side gets nearly everything.');
  });

  it('sorted cards: 12 rows nested by depth, the first "choosing the pivot 2 + splitting 19 = 21" and "9 smaller, 10 larger"', () => {
    start();
    const rows = [...main().querySelectorAll('.workings li')];
    expect(rows).toHaveLength(12);
    const first = rows[0].querySelector('.call')!;
    expect(first.textContent).toContain('choosing the pivot 2 + splitting 19 = 21');
    expect(first.textContent).toContain('9 smaller, 10 larger');
    expect(first.querySelector('.call-cards')!.textContent).toBe(sortedCards().join(' '));
    // The candidates and the pivot, by shape (classes the stylesheet draws) and in words.
    expect([...first.querySelectorAll('.candidate')].map((x) => x.textContent)).toEqual(['1', '20']);
    expect(first.querySelector('.pivot')!.textContent).toBe('10');
    expect(first.querySelector('.call-pivot')!.textContent).toBe('pivot 10, the median of 1, 10 and 20');
    // Nested: the calls on the two sides of the first are a list inside its item.
    const top = main().querySelector('.workings ul.calls')!;
    expect(top.children).toHaveLength(1);
    const children = rows[0].querySelector(':scope > ul')!;
    expect([...children.children].map((li) => li.querySelector('.call-cards')!.textContent)).toEqual([sortedCards(9).join(' '), sortedCards(20).slice(10).join(' ')]);
    // Every row's costs add up to the count.
    const total = rows.reduce((t, li) => {
      const m = li.querySelector('.call-cost')!.textContent!.match(/= (\d+)$/)!;
      return t + Number(m[1]);
    }, 0);
    expect(total).toBe(68);
  });

  it('a call on two cards names its pivot as the second card and marks no candidates', () => {
    start();
    const two = [...main().querySelectorAll('.workings .call')].find((p) => p.querySelector('.call-cards')!.textContent!.split(' ').length === 2)!;
    expect(two.querySelector('.call-pivot')!.textContent).toMatch(/^pivot \d+, the second card$/);
    expect(two.querySelectorAll('.candidate')).toHaveLength(0);
    expect(two.querySelector('.call-cost')!.textContent).toBe('choosing the pivot 0 + splitting 1 = 1');
  });

  it('follows every change and stays open across one', () => {
    start();
    const panel = main().querySelector('details.workings') as HTMLDetailsElement;
    panel.open = true;
    button('Reversed').click();
    expect(panel.open).toBe(true);
    const rows = [...main().querySelectorAll('.workings li')];
    const total = rows.reduce((t, li) => t + Number(li.querySelector('.call-cost')!.textContent!.match(/= (\d+)$/)![1]), 0);
    expect(total).toBe(75);
    expect(rows[0].querySelector('.call-cards')!.textContent).toBe(reversedCards().join(' '));
  });
});

describe('AC-19 the rungs and the target line', () => {
  it('names the highest rung reached, none below 81', () => {
    const cases: [number, string][] = [
      [68, ''],
      [80, ''],
      [81, 'Better than an average shuffle.'],
      [94, 'Better than an average shuffle.'],
      [95, 'Only about 1 shuffle in 100 does this well.'],
      [117, 'Only about 1 shuffle in 100 does this well.'],
      [118, 'Par. You matched the adversary.'],
      [119, 'You beat the adversary.'],
      [126, 'You beat the adversary.'],
      [127, '127: the most this sort can do with 20 cards. Nobody can beat it.'],
    ];
    for (const [best, sentence] of cases) expect(rungText(best), String(best)).toBe(sentence);
    expect(targetsText(117)).toBe('Average shuffle: about 80 · Par, the adversary: 118');
    expect(targetsText(118)).toBe('Average shuffle: about 80 · Par, the adversary: 118 · The most possible: 127');
  });

  it('on the page: no rung at 68; a rung, said with the change that reached it; the rung and the target line survive a reload', () => {
    const store = new MemoryStore();
    start({ store });
    expect(text('#rung')).toBe('');
    expect(text('#targets')).toBe('Average shuffle: about 80 · Par, the adversary: 118');
    button('Shuffle').click();
    expect(text('#rung')).toBe('Better than an average shuffle.');
    expect(text('#said')).toBe('Cards shuffled. 82 comparisons, up 14. Better than an average shuffle.');
    button('Sorted').click();
    expect(text('#said')).toBe('Cards sorted. 68 comparisons, down 14.');
    app!.destroy();
    start({ store });
    expect(text('#rung')).toBe('Better than an average shuffle.');
  });

  it('from par the target line adds the most possible; at 127 the last rung', () => {
    const store = new MemoryStore();
    store.setItem(KEYS.best, JSON.stringify(ADVERSARY));
    start({ store });
    expect(text('#rung')).toBe('Par. You matched the adversary.');
    expect(text('#targets')).toBe('Average shuffle: about 80 · Par, the adversary: 118 · The most possible: 127');
    app!.destroy();
    store.setItem(KEYS.best, JSON.stringify(organPipe(20)));
    start({ store });
    expect(text('#rung')).toBe('127: the most this sort can do with 20 cards. Nobody can beat it.');
  });
});

describe('AC-21 Copy link', () => {
  const link = (cards: number[]) => `${location.origin}/#/c/${cards.join('.')}`;

  it('puts <origin>/#/c/ and the 20 numbers joined by dots on the clipboard, and says "Link copied"', async () => {
    const writeText = vi.fn<(s: string) => Promise<void>>().mockResolvedValue(undefined);
    start({ clipboard: { writeText } });
    button('Reversed').click();
    button('Copy link').click();
    await vi.waitFor(() => expect(text('#copy-status')).toBe('Link copied'));
    expect(writeText).toHaveBeenCalledWith(link(reversedCards()));
    expect(link(reversedCards())).toMatch(/\/#\/c\/20\.19\.18\.17\.16\.15\.14\.13\.12\.11\.10\.9\.8\.7\.6\.5\.4\.3\.2\.1$/);
    expect((main().querySelector('.copy-box') as HTMLElement).hidden).toBe(true);
  });

  const refusals: [string, Clipboard | null][] = [
    ['a refused write', { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }],
    [
      'a write that throws at once',
      {
        writeText: () => {
          throw new TypeError('no');
        },
      },
    ],
    ['no clipboard at all', null],
  ];
  it.each(refusals)('on %s, shows the link selected in a text field', async (_, clipboard) => {
    start({ clipboard });
    button('Copy link').click();
    const field = main().querySelector<HTMLInputElement>('#copy-field')!;
    await vi.waitFor(() => expect((main().querySelector('.copy-box') as HTMLElement).hidden).toBe(false));
    expect(field.value).toBe(link(sortedCards()));
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    expect(field.readOnly).toBe(true);
    expect(main().querySelector('label[for="copy-field"]')!.textContent).toBe('Link to these cards');
    expect(text('#copy-status')).not.toBe('Link copied');
  });

  it('a change of the cards clears "Link copied" and hides the field', async () => {
    start({ clipboard: null });
    button('Copy link').click();
    button('Reversed').click();
    expect((main().querySelector('.copy-box') as HTMLElement).hidden).toBe(true);
    expect(text('#copy-status')).toBe('');
  });

  it('the page uses the browser clipboard when none is given', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      document.body.innerHTML = bodyHtml;
      app = mountApp(document.getElementById('main')!, { store: null });
      button('Copy link').click();
      await vi.waitFor(() => expect(text('#copy-status')).toBe('Link copied'));
      expect(writeText).toHaveBeenCalledWith(link(sortedCards()));
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
});

describe('AC-22 opening a link', () => {
  const storeWith = (cards: number[], best: number[]) => {
    const store = new MemoryStore();
    store.setItem(KEYS.cards, JSON.stringify(cards));
    store.setItem(KEYS.best, JSON.stringify(best));
    return store;
  };

  it('loads the link\'s cards and counts them; the best and the stored cards stay until a change', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(organPipe(20));
    start({ store });
    expect(app!.route()).toBe('link');
    expect(values()).toEqual(organPipe(20));
    expect(text('#count')).toBe('127 comparisons');
    expect(text('#note')).toBe('Opened from a link: 127 comparisons. Can you beat it?');
    expect(text('.best-value')).toBe('Your best: 75');
    expect(stored(store, KEYS.cards)).toEqual(reversedCards());
    expect(stored(store, KEYS.best)).toEqual(reversedCards());
  });

  it('the first change (a swap) keeps the cards, counts for the best and turns the address into #/', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(ADVERSARY);
    start({ store });
    const replace = vi.spyOn(history, 'replaceState');
    cards()[0].click();
    cards()[18].click(); // places 1 and 19: 127
    expect(text('#count')).toBe('127 comparisons');
    expect(location.hash).toBe('#/');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(stored(store, KEYS.cards)).toEqual(values());
    expect(text('.best-value')).toBe('Your best: 127');
    expect(text('#note')).toBe(''); // emptied, its room kept until the next screen (R2.1-3)
    cards()[0].click();
    cards()[1].click();
    expect(replace).toHaveBeenCalledTimes(1);
    replace.mockRestore();
  });

  it('a button as the first change also keeps the cards and turns the address into #/', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(ADVERSARY);
    start({ store });
    button('Sorted').click();
    expect(location.hash).toBe('#/');
    expect(stored(store, KEYS.cards)).toEqual(sortedCards());
  });

  it('Undo as the first change puts back the cards stored before the link, and turns the address into #/', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(ADVERSARY);
    start({ store });
    button('Undo').click();
    expect(values()).toEqual(reversedCards());
    expect(location.hash).toBe('#/');
    expect(stored(store, KEYS.cards)).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 75');
  });

  it('a second link while the first is unchanged: Undo still goes back to the stored cards', () => {
    const store = storeWith(reversedCards(), reversedCards());
    start({ store });
    go(linkHash(ADVERSARY));
    go(linkHash(organPipe(20)));
    expect(values()).toEqual(organPipe(20));
    button('Undo').click();
    expect(values()).toEqual(reversedCards());
  });

  it('going to another screen and back keeps the link\'s cards on screen, still not kept', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(ADVERSARY);
    start({ store });
    go('#/about');
    go('#/');
    expect(values()).toEqual(ADVERSARY);
    expect(text('#note')).toBe('Opened from a link: 118 comparisons. Can you beat it?');
    expect(stored(store, KEYS.cards)).toEqual(reversedCards());
    cards()[0].click();
    cards()[1].click();
    expect(stored(store, KEYS.cards)).toEqual(values());
  });

  it('a link that is not an arrangement says so and shows the stored cards (or sorted); its text never reaches the page', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = '#/c/<img src=x onerror="window.hacked=1">';
    start({ store });
    expect(text('#note')).toBe('That link does not hold an arrangement of the 20 cards.');
    expect(values()).toEqual(reversedCards());
    expect(document.querySelector('img')).toBeNull();
    expect(document.body.innerHTML).not.toContain('onerror');
    app!.destroy();
    location.hash = '#/c/1.2.3';
    start();
    expect(values()).toEqual(sortedCards());
    expect(text('#note')).toBe('That link does not hold an arrangement of the 20 cards.');
    button('Reversed').click();
    expect(location.hash).toBe('#/');
    expect(text('#note')).toBe(''); // emptied, its room kept until the next screen (R2.1-3)
  });

  it('a bad link after a good one goes back to the stored cards', () => {
    const store = storeWith(reversedCards(), reversedCards());
    start({ store });
    go(linkHash(ADVERSARY));
    go('#/c/oops');
    expect(values()).toEqual(reversedCards());
    expect(text('#note')).toBe('That link does not hold an arrangement of the 20 cards.');
  });

  it('a change on About after leaving a link does not rewrite the address (only a link address is replaced)', () => {
    const store = storeWith(reversedCards(), reversedCards());
    location.hash = linkHash(ADVERSARY);
    start({ store });
    go('#/about');
    button('Show an arrangement that does it').click();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(location.hash).toBe('#/');
    expect(app!.route()).toBe('workshop');
    expect(values()).toEqual(organPipe(20));
  });

  it('routes #/c/... to the link route', () => {
    expect(routeOf('#/c/1.2')).toBe('link');
    expect(routeOf('#/c')).toBe('workshop');
  });
});

describe('AC-23 About: "How it counts" and the spoiler', () => {
  it('gives the steps, says textbooks count in-place versions differently, and cites McIlroy', () => {
    start();
    go('#/about');
    const section = main().querySelector('section.counts')!;
    expect(section.querySelector('h3')!.textContent).toBe('How it counts');
    const t = section.textContent!;
    expect(t).toContain('the median of the first, the middle and the last card');
    expect(t).toContain('Each card smaller than the pivot goes to the left side and every other card to the right side, and each side keeps the order its cards had.');
    expect(t).toContain('A comparison is one question: is this card smaller than that one?');
    expect(t).toContain('Textbooks also print versions of quicksort that rearrange the cards in place.');
    expect(t).toContain('count differently');
    expect(t).toContain('McIlroy, "A Killer Adversary for Quicksort", Software: Practice and Experience 29(4), 1999.');
  });

  it('the closed spoiler holds the argument, the sum, the sentence on the test and the button', () => {
    start();
    go('#/about');
    const spoiler = main().querySelector('details.spoiler') as HTMLDetailsElement;
    expect(spoiler.open).toBe(false);
    expect(spoiler.querySelector('summary')!.textContent).toBe('Spoiler: the most possible');
    expect(spoiler.textContent).toContain('22 + 20 + 18 + 16 + 14 + 12 + 10 + 8 + 6 + 1 = 127');
    expect(spoiler.textContent).toContain('A test tries every split for every size up to 1,000.');
    expect(spoiler.textContent).toContain('never the smallest or the largest');
    expect(spoiler.querySelector('button')!.textContent).toBe('Show an arrangement that does it');
  });

  it('"Show an arrangement that does it" loads the organ pipe (127) into the workshop without changing the best; Undo puts back what it replaced', () => {
    const store = new MemoryStore();
    start({ store });
    button('Reversed').click();
    go('#/about');
    button('Show an arrangement that does it').click();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app!.route()).toBe('workshop');
    expect(values()).toEqual(organPipe(20));
    expect(text('#count')).toBe('127 comparisons');
    expect(text('.best-value')).toBe('Your best: 75');
    expect(stored(store, KEYS.best)).toEqual(reversedCards());
    button('Undo').click();
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 75');
  });
});

describe('carried from milestone 1', () => {
  const pointer = (target: EventTarget, type: string, x: number, y: number, id = 1) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: id });
    target.dispatchEvent(e);
  };

  it('R1.2-1: after a drag the focus and the tab stop are on the card dropped on, and the arrows move from there', () => {
    start();
    const c = cards();
    c[0].focus();
    document.elementFromPoint = () => c[19];
    pointer(c[0], 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 80, 10);
    pointer(window, 'pointerup', 80, 10);
    expect(values()[19]).toBe(1);
    expect(document.activeElement).toBe(c[19]);
    expect(c.filter((x) => x.tabIndex === 0)).toEqual([c[19]]);
    c[19].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(c[18]);
  });

  it('R1.2-1, the nearest case: a drag with the focus outside the cards leaves the focus where it was', () => {
    start();
    const c = cards();
    button('Sorted').focus();
    document.elementFromPoint = () => c[19];
    pointer(c[0], 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 80, 10);
    pointer(window, 'pointerup', 80, 10);
    expect(values()[19]).toBe(1);
    expect(document.activeElement).toBe(button('Sorted'));
    expect(c.filter((x) => x.tabIndex === 0)).toEqual([c[19]]);
  });

  it('R1.2-2: a second finger during a drag cancels it: no card stays drawn as dragged, nothing swaps', () => {
    start();
    const c = cards();
    document.elementFromPoint = () => c[7];
    pointer(c[2], 'pointerdown', 10, 10, 1);
    pointer(window, 'pointermove', 40, 10, 1);
    expect(c[2].classList.contains('dragging')).toBe(true);
    pointer(c[7], 'pointerdown', 50, 10, 2);
    expect(c[2].classList.contains('dragging')).toBe(false);
    pointer(window, 'pointerup', 40, 10, 1);
    pointer(window, 'pointerup', 50, 10, 2);
    expect(main().querySelectorAll('.dragging')).toHaveLength(0);
    expect(values()).toEqual(sortedCards());
    // The next one-finger drag works.
    document.elementFromPoint = () => c[10];
    pointer(c[9], 'pointerdown', 10, 10, 3);
    pointer(window, 'pointermove', 60, 10, 3);
    pointer(window, 'pointerup', 60, 10, 3);
    expect(values().slice(9, 11)).toEqual([11, 10]);
    expect(main().querySelectorAll('.dragging')).toHaveLength(0);
  });

  it('"Show it" reads the stored best first, even when no storage event came (Manager, acceptance/m1.md Re-check)', () => {
    const store = new MemoryStore();
    start({ store });
    store.setItem(KEYS.best, JSON.stringify(ADVERSARY));
    button('Show it').click();
    expect(values()).toEqual(ADVERSARY);
    expect(text('.best-value')).toBe('Your best: 118');
  });

  it('"Show it", the nearest case: a lower stored best leaves the tab\'s own best', () => {
    const store = new MemoryStore();
    start({ store });
    button('Shuffle').click();
    button('Sorted').click();
    store.setItem(KEYS.best, JSON.stringify(reversedCards()));
    button('Show it').click();
    expect(values()).toEqual(ROTATED);
    expect(countComparisons(values())).toBe(82);
  });
});

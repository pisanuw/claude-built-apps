// @vitest-environment jsdom
/**
 * The page under jsdom: AC-1 (what a first visit shows), AC-5 (a drag, with the pointer events a browser sends), AC-6
 * (press to pick and swap), AC-7 (the keys, the names and what is said), AC-8 (the buttons and Undo), AC-9 (the
 * targets, the best, "Show it" and the browser's storage) and AC-16 (About's "What is stored"). e2e/m1.spec.ts does
 * the same in Chromium, with real layout, a mouse and a finger.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { countComparisons } from '../src/core/sort';
import { mountApp, routeOf, type App, type AppOptions } from '../src/ui/app';
import { PRIVACY_M1 } from '../src/ui/privacy';
import { cryptoRandom } from '../src/ui/random';
import { KEYS, type Store } from '../src/ui/storage';
import { DRAG_START, layoutColumns, NARROW_QUERY } from '../src/ui/workshop-view';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));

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
  app = mountApp(document.getElementById('main')!, { store: new MemoryStore(), random: () => 0, columns: () => 10, ...options });
  return app;
};
const main = () => document.getElementById('main')!;
const cards = () => [...main().querySelectorAll<HTMLButtonElement>('.card')];
const values = () => cards().map((c) => Number(c.querySelector('.card-number')!.textContent));
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = (sel: string) => main().querySelector(sel)!.textContent;
const said = () => text('#said');
const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

beforeEach(() => {
  location.hash = '';
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  app?.destroy();
  app = null;
});

describe('AC-1 a first visit', () => {
  it('shows the heading, the sentence, 68 comparisons and the 20 cards in order, with no dialog or sign-in', () => {
    start();
    expect(document.querySelector('header h1')!.textContent).toBe('Worst Case Workshop');
    expect(text('.lede')).toBe('Make quicksort work hard: swap two cards to raise the count. Beat 118.');
    expect(text('#count')).toBe('68 comparisons');
    expect(values()).toEqual(sortedCards());
    expect(document.querySelector('dialog, [role="dialog"], [aria-modal]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/sign in|sign-in|email code/i);
    expect(text('#change')).toBe('');
  });

  it('the static page already holds the header and the sentence before the script runs', () => {
    document.body.innerHTML = bodyHtml;
    expect(document.querySelector('header h1')!.textContent).toBe('Worst Case Workshop');
    expect(document.querySelector('header hw-theme-toggle')).not.toBeNull();
    expect(document.querySelector('#main .lede')!.textContent).toBe('Make quicksort work hard: swap two cards to raise the count. Beat 118.');
  });
});

describe('AC-6 press to pick and swap', () => {
  it('a press picks a card, a second press on another swaps the two and clears the pick', () => {
    start();
    cards()[0].click();
    expect(cards()[0].getAttribute('aria-pressed')).toBe('true');
    expect(cards().filter((c) => c.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
    cards()[19].click();
    expect(values()).toEqual([20, ...sortedCards().slice(1, 19), 1]);
    expect(cards().every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(text('#count')).toBe(`${countComparisons(values())} comparisons`);
  });

  it('pressing the picked card again clears the pick and changes nothing', () => {
    start();
    cards()[4].click();
    cards()[4].click();
    expect(cards()[4].getAttribute('aria-pressed')).toBe('false');
    expect(values()).toEqual(sortedCards());
    expect(button('Undo').disabled).toBe(true);
  });
});

describe('AC-7 the keyboard', () => {
  it('the cards are one group named "Cards", described by its keys, one tab stop, each named "Card V, place P of 20"', () => {
    start();
    const group = main().querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-label')).toBe('Cards');
    const desc = document.getElementById(group.getAttribute('aria-describedby')!)!.textContent!;
    for (const k of ['Left', 'Right', 'Up', 'Down', 'Home', 'End', 'Enter', 'Space', 'Escape']) expect(desc).toContain(k);
    expect(cards().filter((c) => c.tabIndex === 0)).toHaveLength(1);
    expect(cards().map((c) => c.getAttribute('aria-label'))).toEqual(sortedCards().map((v, i) => `Card ${v}, place ${i + 1} of 20`));
    expect(cards().every((c) => c.tagName === 'BUTTON' && c.type === 'button')).toBe(true);
  });

  it('Left, Right, Up, Down, Home and End move the focus without wrapping (10 a row)', () => {
    start();
    const c = cards();
    c[0].focus();
    const at = () => c.indexOf(document.activeElement as HTMLButtonElement);
    key(c[0], 'ArrowLeft');
    expect(at()).toBe(0);
    key(c[0], 'ArrowUp');
    expect(at()).toBe(0);
    key(c[0], 'ArrowRight');
    expect(at()).toBe(1);
    key(c[1], 'ArrowDown');
    expect(at()).toBe(11);
    key(c[11], 'ArrowDown');
    expect(at()).toBe(11);
    key(c[11], 'ArrowUp');
    expect(at()).toBe(1);
    key(c[1], 'End');
    expect(at()).toBe(19);
    key(c[19], 'ArrowRight');
    expect(at()).toBe(19);
    key(c[19], 'Home');
    expect(at()).toBe(0);
    expect(c.filter((x) => x.tabIndex === 0)).toEqual([c[0]]);
  });

  it('Up and Down move 5 places in the narrow layout', () => {
    start({ columns: () => 5 });
    const c = cards();
    c[2].focus();
    key(c[2], 'ArrowDown');
    expect(document.activeElement).toBe(c[7]);
    key(c[7], 'ArrowDown');
    key(c[12], 'ArrowDown');
    expect(document.activeElement).toBe(c[17]);
    key(c[17], 'ArrowDown');
    expect(document.activeElement).toBe(c[17]);
  });

  it('a click (Enter or Space on a button) picks and swaps; Escape clears the pick; a swap is said in a polite region', () => {
    start();
    const region = main().querySelector('#said')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    const c = cards();
    c[0].click();
    key(c[0], 'Escape');
    expect(c[0].getAttribute('aria-pressed')).toBe('false');
    c[0].click();
    c[19].click();
    expect(said()).toBe(`Swapped 1 and 20. ${countComparisons(values())} comparisons, up ${countComparisons(values()) - 68}.`);
    c[0].click();
    c[19].click();
    expect(said()).toBe(`Swapped 20 and 1. 68 comparisons, down ${countComparisons([20, ...sortedCards().slice(1, 19), 1]) - 68}.`);
    // Two cards whose swap keeps the count.
    const before = countComparisons(values());
    let pair: [number, number] | null = null;
    for (let i = 0; i < 20 && !pair; i++)
      for (let j = i + 1; j < 20 && !pair; j++) {
        const t = sortedCards();
        [t[i], t[j]] = [t[j], t[i]];
        if (countComparisons(t) === before) pair = [i, j];
      }
    expect(pair).not.toBeNull();
    c[pair![0]].click();
    c[pair![1]].click();
    expect(said()).toBe(`Swapped ${pair![0] + 1} and ${pair![1] + 1}. 68 comparisons, no change.`);
    expect(text('#change')).toBe('No change');
  });

  it('a key the group does not use is left alone, and Escape with nothing picked does nothing', () => {
    start();
    const c = cards();
    c[3].focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    c[3].dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    c[3].dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(false);
  });

  it('the focus stays on the place of the second card after a swap, and keeps its single tab stop', () => {
    start();
    const c = cards();
    c[2].focus();
    c[2].click();
    c[5].focus();
    c[5].click();
    expect(document.activeElement).toBe(c[5]);
    expect(c.filter((x) => x.tabIndex === 0)).toEqual([c[5]]);
  });
});

describe('AC-5 a drag (pointer events, as the browser sends them)', () => {
  const pointer = (target: EventTarget, type: string, x: number, y: number, id = 1) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: id });
    target.dispatchEvent(e);
  };
  const dragTo = (from: Element, under: Element | null, distance = 40) => {
    document.elementFromPoint = () => under;
    pointer(from, 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 10 + distance / 2, 10);
    pointer(window, 'pointermove', 10 + distance, 10);
    pointer(window, 'pointerup', 10 + distance, 10);
    // The click a mouse sends after letting go on the card it started from.
    (from as HTMLElement).click();
  };

  it('dragging card 1 onto card 20 swaps exactly those two and shows the change line', () => {
    start();
    const c = cards();
    dragTo(c[0], c[19].querySelector('.card-bar'));
    expect(values()).toEqual([20, ...sortedCards().slice(1, 19), 1]);
    expect(text('#count')).toBe(`${countComparisons(values())} comparisons`);
    expect(text('#change')).toBe(`Up ${countComparisons(values()) - 68}`);
    expect(c.every((x) => x.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(c[0].classList.contains('dragging')).toBe(false);
  });

  it('a drag released outside any card, or on its own card, changes nothing and picks nothing', () => {
    start();
    const c = cards();
    dragTo(c[0], document.querySelector('header'));
    dragTo(c[0], null);
    dragTo(c[0], c[0]);
    expect(values()).toEqual(sortedCards());
    expect(c.every((x) => x.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(button('Undo').disabled).toBe(true);
  });

  it('a press that moves less than the drag distance is a press, and a cancelled drag does nothing', () => {
    start();
    const c = cards();
    document.elementFromPoint = () => c[5];
    pointer(c[0], 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 10 + DRAG_START - 3, 10);
    pointer(window, 'pointerup', 10 + DRAG_START - 3, 10);
    c[0].click();
    expect(c[0].getAttribute('aria-pressed')).toBe('true');
    c[0].click();
    pointer(c[0], 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 80, 10);
    expect(c[0].classList.contains('dragging')).toBe(true);
    pointer(window, 'pointercancel', 80, 10);
    expect(c[0].classList.contains('dragging')).toBe(false);
    pointer(window, 'pointerup', 80, 10);
    expect(values()).toEqual(sortedCards());
  });

  it('another pointer, a right button or a press outside the cards starts no drag', () => {
    start();
    const c = cards();
    document.elementFromPoint = () => c[5];
    pointer(c[0], 'pointerdown', 10, 10, 1);
    pointer(window, 'pointermove', 80, 10, 2);
    pointer(window, 'pointerup', 80, 10, 2);
    expect(c[0].classList.contains('dragging')).toBe(false);
    pointer(window, 'pointerup', 10, 10, 1);
    const right = new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10, button: 2 });
    c[1].dispatchEvent(right);
    pointer(window, 'pointermove', 80, 10);
    pointer(window, 'pointerup', 80, 10);
    pointer(main().querySelector('.lede')!, 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 80, 10);
    pointer(window, 'pointerup', 80, 10);
    main().querySelector('.cards')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(values()).toEqual(sortedCards());
  });

  it('the click a mouse sends after a drag is swallowed once, and the next press works', async () => {
    start();
    const c = cards();
    document.elementFromPoint = () => c[3];
    pointer(c[0], 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 80, 10);
    pointer(window, 'pointerup', 80, 10);
    await new Promise((r) => setTimeout(r, 0));
    c[6].click();
    expect(c[6].getAttribute('aria-pressed')).toBe('true');
  });
});

describe('AC-8 the buttons and Undo', () => {
  it('Sorted, Reversed and Shuffle (with the injected source) set the cards; the page uses crypto.getRandomValues', () => {
    start();
    button('Reversed').click();
    expect(values()).toEqual(reversedCards());
    expect(text('#count')).toBe('75 comparisons');
    expect(said()).toBe('Cards reversed. 75 comparisons, up 7.');
    button('Sorted').click();
    expect(values()).toEqual(sortedCards());
    expect(text('#count')).toBe('68 comparisons');
    button('Shuffle').click();
    expect(values()).toEqual([...sortedCards().slice(1), 1]);
    expect(text('#count')).toBe('82 comparisons');
    const spy = vi.spyOn(crypto, 'getRandomValues');
    const r = cryptoRandom();
    expect(spy).toHaveBeenCalled();
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThan(1);
    spy.mockRestore();
  });

  it('by default the page shuffles with crypto.getRandomValues', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    document.body.innerHTML = bodyHtml;
    app = mountApp(document.getElementById('main')!, { store: null });
    button('Shuffle').click();
    expect(spy).toHaveBeenCalledTimes(19);
    spy.mockRestore();
  });

  it('Undo puts back the cards before the last swap or button, is disabled with nothing to undo, and keeps the focus', () => {
    start();
    const undo = button('Undo');
    expect(undo.disabled).toBe(true);
    button('Reversed').click();
    cards()[0].click();
    cards()[1].click();
    expect(undo.disabled).toBe(false);
    undo.click();
    expect(values()).toEqual(reversedCards());
    expect(said()).toMatch(/^Last change undone\. 75 comparisons, /);
    undo.focus();
    undo.click();
    expect(values()).toEqual(sortedCards());
    expect(undo.disabled).toBe(true);
    expect(document.activeElement).toBe(cards()[1]);
  });
});

describe('AC-9 the targets, the best and the browser', () => {
  it('shows the targets and "Your best: 68" on a first visit, and the best rises with a better arrangement', () => {
    start();
    expect(text('.targets')).toBe('Average shuffle: about 80 · Par, the adversary: 118');
    expect(text('.best-value')).toBe('Your best: 68');
    button('Reversed').click();
    expect(text('.best-value')).toBe('Your best: 75');
    button('Sorted').click();
    expect(text('.best-value')).toBe('Your best: 75');
  });

  it('"Show it" loads the best, which does not change, and Undo puts back what it replaced', () => {
    start();
    button('Reversed').click();
    button('Sorted').click();
    cards()[0].click();
    cards()[1].click();
    const replaced = values();
    button('Show it').click();
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 75');
    expect(said()).toBe(`Your best arrangement is on the cards. 75 comparisons, up ${75 - countComparisons(replaced)}.`);
    button('Undo').click();
    expect(values()).toEqual(replaced);
    expect(text('.best-value')).toBe('Your best: 75');
  });

  it('keeps the cards and the best in localStorage, and a reload restores both', () => {
    const store = new MemoryStore();
    start({ store });
    button('Reversed').click();
    cards()[0].click();
    cards()[1].click();
    const cardsNow = values();
    expect(JSON.parse(store.getItem(KEYS.cards)!)).toEqual(cardsNow);
    expect(JSON.parse(store.getItem(KEYS.best)!)).toEqual(app!.state().best.cards);
    expect([...store.map.keys()].every((k) => k.startsWith('wcw.'))).toBe(true);
    app!.destroy();
    start({ store });
    expect(values()).toEqual(cardsNow);
    expect(text('#count')).toBe(`${countComparisons(cardsNow)} comparisons`);
    expect(text('.best-value')).toBe(`Your best: ${app!.state().best.count}`);
    expect(app!.state().best.count).toBe(Math.max(75, countComparisons(cardsNow)));
  });

  it('computes the best from its arrangement: a stored count is never read', () => {
    const store = new MemoryStore();
    store.setItem(KEYS.best, JSON.stringify(organPipe(20)));
    store.setItem('wcw.bestCount', '999');
    start({ store });
    expect(text('.best-value')).toBe('Your best: 127');
    expect(values()).toEqual(sortedCards());
  });

  const bad = ['not json', '"1,2,3"', JSON.stringify(sortedCards(19)), JSON.stringify([...sortedCards(19), 19]), JSON.stringify([...sortedCards(19), 0]), '{}', 'null'];
  it.each(bad)('starts from sorted cards when a stored value is %s', (value) => {
    const store = new MemoryStore();
    store.setItem(KEYS.cards, value);
    store.setItem(KEYS.best, value);
    expect(() => start({ store })).not.toThrow();
    expect(values()).toEqual(sortedCards());
    expect(text('.best-value')).toBe('Your best: 68');
    button('Reversed').click();
    expect(JSON.parse(store.getItem(KEYS.cards)!)).toEqual(reversedCards());
  });

  it('reads each value on its own: good cards with a bad best keep the cards', () => {
    const store = new MemoryStore();
    store.setItem(KEYS.cards, JSON.stringify(reversedCards()));
    store.setItem(KEYS.best, '[1,2]');
    start({ store });
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 68');
  });

  it('with storage blocked it starts sorted, works in memory and throws nothing', () => {
    const blocked: Store = {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('blocked', 'QuotaExceededError');
      },
    };
    expect(() => start({ store: blocked })).not.toThrow();
    expect(values()).toEqual(sortedCards());
    button('Reversed').click();
    expect(text('#count')).toBe('75 comparisons');
    expect(text('.best-value')).toBe('Your best: 75');
  });

  it('with localStorage itself unreachable, the page uses no store and works', () => {
    const desc = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      document.body.innerHTML = bodyHtml;
      expect(() => (app = mountApp(document.getElementById('main')!, { random: () => 0 }))).not.toThrow();
      button('Shuffle').click();
      expect(text('#count')).toBe('82 comparisons');
    } finally {
      Object.defineProperty(window, 'localStorage', desc);
    }
  });

  it('uses window.localStorage when no store is given', () => {
    localStorage.clear();
    document.body.innerHTML = bodyHtml;
    app = mountApp(document.getElementById('main')!, { random: () => 0 });
    button('Reversed').click();
    expect(JSON.parse(localStorage.getItem(KEYS.cards)!)).toEqual(reversedCards());
    localStorage.clear();
  });
});

describe('AC-9 the best is the device\'s, across tabs (review m1 r1, R1.1-1) and across a refused write (R1.1-2)', () => {
  /** Two tabs: two pages over one store, each in its own <main>. */
  const twoTabs = (store: Store, random: () => number = () => 0) => {
    document.body.innerHTML = '<main id="tab-a"></main><main id="tab-b"></main>';
    const mount = (id: string) => mountApp(document.getElementById(id)!, { store, random, columns: () => 10 });
    const a = mount('tab-a');
    const b = mount('tab-b');
    const inTab = (id: string) => ({
      press: (name: string) => [...document.querySelectorAll(`#${id} button`)].find((x) => x.textContent === name)!.dispatchEvent(new MouseEvent('click', { bubbles: true })),
      card: (place: number) => document.querySelector<HTMLButtonElement>(`#${id} .card[data-place="${place}"]`)!,
      best: () => document.querySelector(`#${id} .best-value`)!.textContent,
    });
    return { a, b, A: inTab('tab-a'), B: inTab('tab-b') };
  };
  const others: App[] = [];
  afterEach(() => {
    while (others.length) others.pop()!.destroy();
  });
  const storageEvent = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

  it('a tab opened earlier does not lower the best another tab raised: its next change keeps the higher one', () => {
    const store = new MemoryStore();
    const { a, b, A, B } = twoTabs(store);
    others.push(a, b);
    A.press('Reversed');
    expect(A.best()).toBe('Your best: 75');
    expect(B.best()).toBe('Your best: 68');
    B.card(0).click();
    B.card(1).click();
    expect(JSON.parse(store.getItem(KEYS.best)!)).toEqual(reversedCards());
    expect(B.best()).toBe('Your best: 75');
    expect(b.state().best).toEqual({ count: 75, cards: reversedCards() });
    // The cards are each tab's own: B's are stored, as the last writer's.
    expect(JSON.parse(store.getItem(KEYS.cards)!)).toEqual(b.state().cards);
    // A reload shows the device's best.
    document.body.insertAdjacentHTML('beforeend', '<main id="tab-c"></main>');
    const c = mountApp(document.getElementById('tab-c')!, { store, random: () => 0 });
    others.push(c);
    expect(c.state().best.count).toBe(75);
  });

  it('a tab whose own best counts more still writes it over a lower stored one', () => {
    const store = new MemoryStore();
    const { a, b, A, B } = twoTabs(store);
    others.push(a, b);
    A.press('Reversed');
    B.press('Shuffle'); // 2, 3, ..., 20, 1: 82
    expect(B.best()).toBe('Your best: 82');
    expect(JSON.parse(store.getItem(KEYS.best)!)).toEqual([...sortedCards().slice(1), 1]);
    A.card(0).click();
    A.card(1).click();
    expect(A.best()).toBe('Your best: 82');
    expect(JSON.parse(store.getItem(KEYS.best)!)).toEqual([...sortedCards().slice(1), 1]);
  });

  it('a storage event for the best brings a higher one into the other tab at once, and "Show it" shows it', () => {
    const store = new MemoryStore();
    const { a, b, A, B } = twoTabs(store);
    others.push(a, b);
    A.press('Reversed');
    storageEvent(KEYS.best);
    expect(B.best()).toBe('Your best: 75');
    B.press('Show it');
    expect(b.state().cards).toEqual(reversedCards());
  });

  it('a storage event for the cards, a cleared store, a lower or a bad stored best changes nothing', () => {
    const store = new MemoryStore();
    const { a, b, A, B } = twoTabs(store);
    others.push(a, b);
    A.press('Reversed');
    storageEvent(KEYS.cards);
    storageEvent(null);
    expect(B.best()).toBe('Your best: 68');
    storageEvent(KEYS.best);
    expect(B.best()).toBe('Your best: 75');
    store.setItem(KEYS.best, JSON.stringify(sortedCards()));
    storageEvent(KEYS.best);
    expect(B.best()).toBe('Your best: 75');
    store.setItem(KEYS.best, '[1,2,3]');
    storageEvent(KEYS.best);
    expect(B.best()).toBe('Your best: 75');
    expect(b.state().best.cards).toEqual(reversedCards());
  });

  it('with no store, a storage event does nothing', () => {
    start({ store: null });
    storageEvent(KEYS.best);
    expect(text('.best-value')).toBe('Your best: 68');
  });

  class FailingStore extends MemoryStore {
    constructor(private failing: string) {
      super();
    }
    override setItem(k: string, v: string) {
      if (k === this.failing) throw new DOMException('full', 'QuotaExceededError');
      super.setItem(k, v);
    }
  }

  it('R1.1-2: when the best cannot be written, the cards are not written ahead of it', () => {
    const store = new FailingStore(KEYS.best);
    start({ store });
    button('Reversed').click();
    expect(store.getItem(KEYS.cards)).toBeNull();
    app!.destroy();
    start({ store });
    expect(text('#count')).toBe('68 comparisons');
    expect(text('.best-value')).toBe('Your best: 68');
  });

  it('when only the cards cannot be written, the best is kept and the reload is still consistent', () => {
    const store = new FailingStore(KEYS.cards);
    start({ store });
    button('Reversed').click();
    expect(JSON.parse(store.getItem(KEYS.best)!)).toEqual(reversedCards());
    app!.destroy();
    start({ store });
    expect(values()).toEqual(sortedCards());
    expect(text('.best-value')).toBe('Your best: 75');
  });
});

describe('AC-16 About: "What is stored"', () => {
  it('shows each milestone 1 row of section 5 under its name, word for word', () => {
    start();
    location.hash = '#/about';
    app!.draw();
    const rows = [...main().querySelectorAll('.stored-row')];
    expect(main().querySelector('#what-is-stored')!.textContent).toBe('What is stored');
    // The milestone 1 rows come first; milestone 5's follow (test/m5-page.test.ts, AC-33).
    expect(rows.slice(0, 2).map((r) => r.querySelector('h4')!.textContent)).toEqual(['Your cards and best in this browser', 'Visit counts']);
    expect(rows.slice(0, 2).map((r) => [...r.querySelectorAll('li')].map((li) => li.textContent))).toEqual([
      [
        "They are kept in this browser until you clear this site's data.",
        "Clearing this site's data in your browser removes your cards, your best and your light or dark choice.",
        // CR-2 (SPEC section 5, 2026-12-27): the cards leave this browser by a save to the account or a shared link.
        'Only people who use this browser can see them, unless you save them to your account or share a link to them.',
        '"Download my data" holds them only if you saved them to your account.',
        'Netlify serves the page and, like any web host, sees the address each request comes from; your cards are not sent to it, and they leave this browser only if you save them to your account or share a link to them.',
      ],
      [
        'They are kept with no set end date.',
        'They cannot be picked out and deleted for one person, because they hold no name, email or IP address and cannot be linked from one day to the next.',
        'Nobody sees them as yours: HintWise sees totals, counted without cookies.',
        'No download holds them, because they are not tied to you.',
        'Supabase stores the counts.',
      ],
    ]);
    expect(PRIVACY_M1).toHaveLength(2);
  });

  it('the workshop links to About as "How it works", and going there and back keeps the cards', () => {
    start();
    button('Reversed').click();
    const link = [...main().querySelectorAll('a')].find((a) => a.textContent === 'How it works')!;
    expect(link.getAttribute('href')).toBe('#/about');
    location.hash = '#/about';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app!.route()).toBe('about');
    expect(document.activeElement).toBe(main());
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    location.hash = '#/';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app!.route()).toBe('workshop');
    expect(values()).toEqual(reversedCards());
  });

  it('routes: #/about is About, anything else the workshop', () => {
    expect(routeOf('#/about')).toBe('about');
    expect(routeOf('')).toBe('workshop');
    expect(routeOf('#/')).toBe('workshop');
    expect(routeOf('#/nothing')).toBe('workshop');
  });
});

describe('the layout query', () => {
  it('10 cards a row, or 5 when the narrow query matches', () => {
    const mm = (matches: boolean) => vi.fn().mockReturnValue({ matches }) as unknown as typeof window.matchMedia;
    const orig = window.matchMedia;
    try {
      window.matchMedia = mm(false);
      expect(layoutColumns()).toBe(10);
      window.matchMedia = mm(true);
      expect(layoutColumns()).toBe(5);
      expect(window.matchMedia).toHaveBeenCalledWith(NARROW_QUERY);
    } finally {
      window.matchMedia = orig;
    }
    expect(layoutColumns()).toBe(10);
    // The stylesheet uses the same width for its five-a-row layout.
    expect(fs.readFileSync('src/styles.css', 'utf8')).toContain(`@media ${NARROW_QUERY}`);
  });
});

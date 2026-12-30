// @vitest-environment jsdom
/**
 * Milestone 3 on the page, under jsdom: AC-24 to AC-27 (the adversary's page, Play and its pace, the end, "Use these
 * cards" and the best), SPEC's open item S3-1, and the findings carried from milestone 2 (R2.1-1, R2.1-2, R2.1-4).
 * e2e/m3.spec.ts does the same in Chromium.
 *
 * Routes are set with `history.replaceState` and a `hashchange` the test sends itself (`goQuiet`): jsdom queues a real
 * `hashchange` for `location.hash = x` and fires it after the test's steps, which would draw a route a second time,
 * late. Where the page itself sets `location.hash`, the test waits for that event's draw.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adversarySteps } from '../src/core/adversary';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { linkHash } from '../src/core/link';
import { countComparisons } from '../src/core/sort';
import { PLAY_INTERVAL } from '../src/ui/adversary-view';
import { mountApp, routeOf, type App, type AppOptions } from '../src/ui/app';
import { stepSaid } from '../src/ui/states';
import { KEYS, type Store } from '../src/ui/storage';
import { DRAG_START, type Clipboard } from '../src/ui/workshop-view';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const css = fs.readFileSync('src/styles.css', 'utf8');
const RUN = adversarySteps(20);
const AC3 = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
const START = 'The adversary has not picked any numbers yet. It gives a card a number only when the sort compares two blank cards.';
const END_NOTE = 'Place 19. Never given a number during the sort: it gets the last number, 20.';
const WROTE = 'That is the input it wrote. Sort it again and you get the same 118.';
const NOTE = "This is the adversary's arrangement. One swap can beat it.";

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
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = (sel: string) => main().querySelector(sel)!.textContent;
const goQuiet = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const stored = (store: MemoryStore, key: string) => JSON.parse(store.getItem(key)!) as number[];

// The workshop.
const cards = () => [...main().querySelectorAll<HTMLButtonElement>('.card')];
const values = () => cards().map((c) => Number(c.querySelector('.card-number')!.textContent));
const swapPlaces = (i: number, j: number) => {
  cards()[i - 1].click();
  cards()[j - 1].click();
};

// The adversary's page.
const places = () => [...main().querySelectorAll<HTMLLIElement>('.adv-card')];
const shownValues = () => places().map((p) => p.querySelector('.adv-value')!.textContent);
const compared = () => places().filter((p) => p.classList.contains('compared')).map((p) => Number(p.dataset.place));
const advCount = () => text('#adv-count');
const said = () => text('#adv-said');
const endBox = () => main().querySelector<HTMLElement>('#adv-end')!;

beforeEach(() => {
  history.replaceState(null, '', '/');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  app?.destroy();
  app = null;
  vi.useRealTimers();
});

describe('AC-24 the adversary\'s page opens on 20 blank places', () => {
  it('the workshop links to it as "Watch the adversary", and #/adversary is its route', () => {
    start();
    const link = [...main().querySelectorAll('nav.more a')].find((a) => a.textContent === 'Watch the adversary')!;
    expect(link.getAttribute('href')).toBe('#/adversary');
    expect(routeOf('#/adversary')).toBe('adversary');
    goQuiet('#/adversary');
    expect(app!.route()).toBe('adversary');
    expect(main().querySelector('h2')!.textContent).toBe('The adversary');
  });

  it('shows 20 cards marked "?" with their place numbers, "0 comparisons" and the sentence', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    expect(places()).toHaveLength(20);
    expect(shownValues()).toEqual(new Array(20).fill('?'));
    expect(places().map((p) => p.querySelector('.adv-place')!.textContent)).toEqual(sortedCards().map(String));
    expect(places()[0].querySelector('.adv-name')!.textContent).toBe('Place 1: blank');
    expect(main().querySelector('ol.adv-cards')!.getAttribute('aria-label')).toBe('Places');
    expect(advCount()).toBe('0 comparisons');
    expect(text('#adv-step')).toBe(START);
    expect(said()).toBe(START);
    expect(main().querySelector('#adv-said')!.getAttribute('aria-live')).toBe('polite');
    expect(compared()).toEqual([]);
    expect(endBox().hidden).toBe(true);
    for (const name of ['Next comparison', 'Play', 'Skip to the end', 'Start again', 'Use these cards']) expect(button(name), name).toBeTruthy();
  });
});

describe('AC-25 "Next comparison" makes exactly one', () => {
  it('the first two presses read as AC-25 writes them, mark the two places and show the number given', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    button('Next comparison').click();
    expect(advCount()).toBe('1 comparison');
    expect(said()).toBe('Place 1 or place 10? Both blank: place 1 gets 1, so place 1 is smaller.');
    expect(text('#adv-step')).toBe(said());
    expect(compared()).toEqual([1, 10]);
    expect(shownValues()[0]).toBe('1');
    expect(shownValues()[9]).toBe('?');
    expect(places()[0].querySelector('.adv-name')!.textContent).toBe('Place 1: 1, just compared');
    button('Next comparison').click();
    expect(advCount()).toBe('2 comparisons');
    expect(said()).toBe('Place 10 or place 20? Both blank: place 10 gets 2, so place 10 is smaller.');
    expect(compared()).toEqual([10, 20]);
    expect(shownValues()[9]).toBe('2');
  });

  it('every press up to the end adds one to the count, marks the two compared places and says the run\'s sentence', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    const given = new Array<number>(20).fill(0);
    RUN.steps.forEach((s, k) => {
      button('Next comparison').click();
      expect(advCount()).toBe(k === 0 ? '1 comparison' : `${k + 1} comparisons`);
      expect(compared()).toEqual([s.a, s.b].sort((x, y) => x - y));
      if (s.given) given[s.given.place - 1] = s.given.number;
      if (k < RUN.steps.length - 1) {
        expect(said()).toBe(stepSaid(s));
        expect(shownValues()).toEqual(given.map((v) => (v === 0 ? '?' : String(v))));
      }
    });
    // The last press also ends the run.
    expect(said()).toContain(stepSaid(RUN.steps[117]));
    expect(said()).toContain(WROTE);
    expect(endBox().hidden).toBe(false);
  });
});

describe('AC-26 Play, Pause, Skip to the end and Start again', () => {
  /**
   * The intervals the page has running. `vi.getTimerCount()` would also count timers jsdom sets for itself (its
   * `focus()` sets one), so the page's `setInterval` and `clearInterval` are watched instead.
   */
  const live = new Set<unknown>();
  beforeEach(() => {
    vi.useFakeTimers();
    live.clear();
    const [set, clear] = [globalThis.setInterval, globalThis.clearInterval];
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((f: () => void, ms: number) => {
      const id = set(f, ms);
      live.add(id);
      return id;
    }) as typeof setInterval);
    vi.spyOn(globalThis, 'clearInterval').mockImplementation(((id: ReturnType<typeof setInterval>) => {
      live.delete(id);
      clear(id);
    }) as typeof clearInterval);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Play makes 4 comparisons a second until Pause; the live region speaks only at the pause', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    expect(PLAY_INTERVAL).toBe(250);
    button('Play').click();
    expect(button('Pause')).toBeTruthy();
    expect(advCount()).toBe('0 comparisons');
    vi.advanceTimersByTime(250);
    expect(advCount()).toBe('1 comparison');
    vi.advanceTimersByTime(750);
    expect(advCount()).toBe('4 comparisons');
    // The page shows each comparison; the region is still silent.
    expect(text('#adv-step')).toBe(stepSaid(RUN.steps[3]));
    expect(compared()).toEqual([RUN.steps[3].a, RUN.steps[3].b].sort((x, y) => x - y));
    expect(said()).toBe(START);
    button('Pause').click();
    expect(said()).toBe(`Paused after 4 comparisons. ${stepSaid(RUN.steps[3])}`);
    // One comparison is singular, on the count and when paused.
    button('Start again').click();
    button('Play').click();
    vi.advanceTimersByTime(250);
    button('Pause').click();
    expect(advCount()).toBe('1 comparison');
    expect(said()).toBe(`Paused after 1 comparison. ${stepSaid(RUN.steps[0])}`);
    button('Next comparison').click();
    expect(advCount()).toBe('2 comparisons');
    expect(button('Play')).toBeTruthy();
    vi.advanceTimersByTime(5000);
    expect(advCount()).toBe('2 comparisons');
    expect(live.size).toBe(0);
  });

  it('Play runs to the end and stops there: 118, the end said once, the stepping buttons disabled', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    button('Play').click();
    vi.advanceTimersByTime(250 * 117);
    expect(advCount()).toBe('117 comparisons');
    expect(said()).toBe(START);
    vi.advanceTimersByTime(250);
    expect(advCount()).toBe('118 comparisons');
    expect(said()).toBe(`The sort is done: 118 comparisons. ${END_NOTE} ${WROTE}`);
    expect(live.size).toBe(0);
    expect(button('Play').disabled).toBe(true);
    expect(button('Next comparison').disabled).toBe(true);
    expect(button('Skip to the end').disabled).toBe(true);
    expect(endBox().hidden).toBe(false);
  });

  it('"Skip to the end" finishes at once: the arrangement of AC-3 by place, place 19 marked, and the input it wrote', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    button('Next comparison').click();
    button('Skip to the end').click();
    expect(advCount()).toBe('118 comparisons');
    expect(shownValues()).toEqual(AC3.map(String));
    expect(places().filter((p) => p.classList.contains('late')).map((p) => p.dataset.place)).toEqual(['19']);
    expect(places()[18].querySelector('.adv-name')!.textContent).toContain('Never given a number during the sort: it gets the last number, 20.');
    expect(endBox().hidden).toBe(false);
    expect([...endBox().querySelectorAll('.adv-never')].map((p) => p.textContent)).toEqual([END_NOTE]);
    expect(endBox().textContent).toContain(WROTE);
    expect(countComparisons(AC3)).toBe(118);
    expect(said()).toBe(`The sort is done: 118 comparisons. ${END_NOTE} ${WROTE}`);
  });

  it('"Start again" returns to AC-24, also from Play; Play stops when the page is left', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    button('Skip to the end').click();
    button('Start again').click();
    expect(advCount()).toBe('0 comparisons');
    expect(shownValues()).toEqual(new Array(20).fill('?'));
    expect(compared()).toEqual([]);
    expect(places().filter((p) => p.classList.contains('late'))).toEqual([]);
    expect(endBox().hidden).toBe(true);
    expect(text('#adv-step')).toBe(START);
    expect(said()).toBe(START);
    expect(button('Next comparison').disabled).toBe(false);
    button('Play').click();
    vi.advanceTimersByTime(500);
    button('Start again').click();
    expect(live.size).toBe(0);
    expect(advCount()).toBe('0 comparisons');
    expect(button('Play')).toBeTruthy();
    button('Play').click();
    expect(live.size).toBe(1);
    goQuiet('#/');
    expect(live.size).toBe(0);
    // Each visit starts from the blank places.
    goQuiet('#/adversary');
    expect(advCount()).toBe('0 comparisons');
  });

  it('"Next comparison" during Play pauses it and makes one; Skip during Play stops it', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    button('Play').click();
    vi.advanceTimersByTime(500);
    button('Next comparison').click();
    expect(advCount()).toBe('3 comparisons');
    expect(said()).toBe(stepSaid(RUN.steps[2]));
    expect(live.size).toBe(0);
    button('Play').click();
    button('Skip to the end').click();
    expect(live.size).toBe(0);
    expect(advCount()).toBe('118 comparisons');
  });

  it('at the end the focus goes from a disabled button to the end\'s lines (not a button: R3.1-1), never to the page', () => {
    history.replaceState(null, '', '#/adversary');
    start();
    for (const name of ['Skip to the end', 'Next comparison']) {
      button('Start again').click();
      if (name === 'Next comparison') for (let k = 0; k < 117; k++) button(name).click();
      button(name).focus();
      button(name).click();
      expect(document.activeElement, name).toBe(endBox());
      expect(endBox().tabIndex, name).toBe(-1);
      // The first thing Tab reaches after the lines is "Use these cards".
      expect(endBox().querySelector('button, a, [tabindex="0"]'), name).toBe(button('Use these cards'));
    }
    // The nearest case: the focus elsewhere stays where it is.
    button('Start again').click();
    button('Start again').focus();
    button('Skip to the end').click();
    expect(document.activeElement).toBe(button('Start again'));
  });

  it('with reduced motion nothing animates between steps (the stylesheet turns off the lift and its transition)', () => {
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    const block = reduced.slice(0, reduced.indexOf('\n}\n'));
    expect(block).toMatch(/\.adv-card,\s*\.adv-card\.compared \{\s*transform: none;\s*transition: none;/);
    // Outside that block the lift is animated, so the block is what stops it.
    expect(css).toMatch(/\.adv-card \{[^}]*transition: transform/);
  });
});

describe('AC-27 "Use these cards", and the best (S3-1)', () => {
  const toEnd = () => {
    goQuiet('#/adversary');
    button('Skip to the end').click();
  };
  const use = async () => {
    button('Use these cards').click();
    await vi.waitFor(() => expect(app!.route()).toBe('workshop'));
  };

  it('opens the workshop with the arrangement, 118 and the line; the best stays 68 and the cards are kept', async () => {
    const store = new MemoryStore();
    start({ store });
    toEnd();
    await use();
    expect(location.hash).toBe('#/');
    expect(values()).toEqual(AC3);
    expect(text('#count')).toBe('118 comparisons');
    expect(text('#note')).toBe(NOTE);
    expect(text('.best-value')).toBe('Your best: 68');
    expect(stored(store, KEYS.cards)).toEqual(AC3);
    expect(stored(store, KEYS.best)).toEqual(sortedCards());
    // Another screen and back keeps the line while the cards are unchanged.
    goQuiet('#/about');
    goQuiet('#/');
    expect(text('#note')).toBe(NOTE);
  });

  it('S3-1: from a first visit, a swap of places 1 and 2 makes the best 103, not 118; places 1 and 19 make it 127', async () => {
    const store = new MemoryStore();
    start({ store });
    toEnd();
    await use();
    expect(text('.best-value')).toBe('Your best: 68');
    swapPlaces(1, 2);
    expect(text('#count')).toBe('103 comparisons');
    expect(text('.best-value')).toBe('Your best: 103');
    expect(text('#note')).toBe(''); // emptied, its room kept until the next screen (R2.1-3)
    expect(stored(store, KEYS.best)).toEqual([4, 1, ...AC3.slice(2)]);
    app!.destroy();
    history.replaceState(null, '', '/');
    start();
    toEnd();
    await use();
    swapPlaces(1, 19);
    expect(text('#count')).toBe('127 comparisons');
    expect(text('.best-value')).toBe('Your best: 127');
  });

  it('a button after the load counts for the best, and Undo puts back the arrangement the load replaced', async () => {
    start();
    button('Reversed').click();
    toEnd();
    await use();
    expect(text('.best-value')).toBe('Your best: 75');
    button('Undo').click();
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 75');
    expect(text('#note')).toBe(''); // emptied, its room kept until the next screen (R2.1-3)
    toEnd();
    await use();
    button('Sorted').click();
    expect(text('.best-value')).toBe('Your best: 75');
    button('Undo').click();
    expect(values()).toEqual(AC3);
    // Undo never changes the best, even onto 118.
    expect(text('.best-value')).toBe('Your best: 75');
  });

  it('from a link: the load keeps the cards and Undo goes back to the link\'s cards; the address is #/', async () => {
    const store = new MemoryStore();
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    toEnd();
    await use();
    expect(location.hash).toBe('#/');
    expect(values()).toEqual(AC3);
    expect(stored(store, KEYS.cards)).toEqual(AC3);
    expect(text('.best-value')).toBe('Your best: 68');
    button('Undo').click();
    expect(values()).toEqual(organPipe(20));
  });
});

describe('R2.1-1 a second or bad link shows the device\'s best, not the best from when the first link opened', () => {
  const storeWith = (cards: number[], best: number[]) => {
    const store = new MemoryStore();
    store.setItem(KEYS.cards, JSON.stringify(cards));
    store.setItem(KEYS.best, JSON.stringify(best));
    return store;
  };
  const raiseInOtherTab = (store: MemoryStore, best: number[], event = true) => {
    store.setItem(KEYS.best, JSON.stringify(best));
    if (event) window.dispatchEvent(new StorageEvent('storage', { key: KEYS.best }));
  };

  it('the case named: another tab raises the best, then a second link', () => {
    const store = storeWith(reversedCards(), reversedCards());
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    expect(text('.best-value')).toBe('Your best: 75');
    raiseInOtherTab(store, AC3);
    expect(text('.best-value')).toBe('Your best: 118');
    goQuiet(linkHash(sortedCards()));
    expect(values()).toEqual(sortedCards());
    expect(text('.best-value')).toBe('Your best: 118');
    expect(text('#rung')).toBe('Par. You matched the adversary.');
    // Undo still goes back to the stored cards.
    button('Undo').click();
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 118');
  });

  it('the case named: another tab raises the best, then a bad link', () => {
    const store = storeWith(reversedCards(), reversedCards());
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    raiseInOtherTab(store, AC3);
    goQuiet('#/c/oops');
    expect(values()).toEqual(reversedCards());
    expect(text('.best-value')).toBe('Your best: 118');
    expect(text('#targets')).toContain('The most possible: 127');
  });

  it('another form: the higher best is stored with no storage event, then a second link and a bad one', () => {
    const store = storeWith(reversedCards(), reversedCards());
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    raiseInOtherTab(store, AC3, false);
    goQuiet(linkHash(sortedCards()));
    expect(text('.best-value')).toBe('Your best: 118');
    goQuiet('#/c/1.2.3');
    expect(text('.best-value')).toBe('Your best: 118');
  });

  it('another form: the best this tab saw stays when the store is cleared before the second link', () => {
    const store = storeWith(reversedCards(), reversedCards());
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    raiseInOtherTab(store, AC3);
    store.map.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    goQuiet(linkHash(sortedCards()));
    expect(text('.best-value')).toBe('Your best: 118');
  });

  it('the nearest case: with no other tab, a second link keeps the stored best and nothing is written', () => {
    const store = storeWith(reversedCards(), reversedCards());
    history.replaceState(null, '', linkHash(organPipe(20)));
    start({ store });
    goQuiet(linkHash(AC3));
    expect(text('.best-value')).toBe('Your best: 75');
    expect(stored(store, KEYS.best)).toEqual(reversedCards());
    expect(stored(store, KEYS.cards)).toEqual(reversedCards());
  });
});

describe('R2.1-2 a clipboard answer after the cards changed reports nothing', () => {
  /** A clipboard whose answers the test settles. */
  const slowClipboard = () => {
    const pending: { resolve: () => void; reject: (e: unknown) => void }[] = [];
    const clipboard: Clipboard = { writeText: () => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })) };
    return { clipboard, pending };
  };
  const box = () => main().querySelector<HTMLElement>('.copy-box')!;
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it.each([
    ['Reversed', () => button('Reversed').click()],
    ['Undo', () => button('Undo').click()],
    ['a swap', () => swapPlaces(1, 2)],
  ])('the case named: Copy link, then %s, then the clipboard answers (yes or no)', async (_, changeCards) => {
    for (const answer of ['resolve', 'reject'] as const) {
      const { clipboard, pending } = slowClipboard();
      start({ clipboard });
      button('Shuffle').click();
      button('Copy link').click();
      changeCards();
      if (answer === 'resolve') pending[0].resolve();
      else pending[0].reject(new DOMException('denied', 'NotAllowedError'));
      await settle();
      expect(text('#copy-status'), answer).toBe('');
      expect(box().hidden, answer).toBe(true);
      expect(document.activeElement).not.toBe(main().querySelector('#copy-field'));
      app!.destroy();
    }
  });

  it('the nearest case: with the cards unchanged the late answers still report', async () => {
    const yes = slowClipboard();
    start({ clipboard: yes.clipboard });
    button('Copy link').click();
    // A press that leaves the cards as they were is not a change.
    button('Sorted').click();
    yes.pending[0].resolve();
    await vi.waitFor(() => expect(text('#copy-status')).toBe('Link copied'));
    app!.destroy();
    const no = slowClipboard();
    start({ clipboard: no.clipboard });
    button('Copy link').click();
    no.pending[0].reject(new Error('no'));
    await vi.waitFor(() => expect(box().hidden).toBe(false));
    expect(main().querySelector<HTMLInputElement>('#copy-field')!.value).toBe(`${location.origin}/#/c/${sortedCards().join('.')}`);
  });

  it('another form: only the last press reports, and an answer after the page is left does nothing', async () => {
    const { clipboard, pending } = slowClipboard();
    start({ clipboard });
    button('Copy link').click();
    button('Copy link').click();
    pending[1].resolve();
    await settle();
    pending[0].reject(new Error('late'));
    await settle();
    expect(text('#copy-status')).toBe('Link copied');
    expect(box().hidden).toBe(true);
    button('Copy link').click();
    const field = document.querySelector<HTMLInputElement>('#copy-field')!;
    goQuiet('#/about');
    pending[2].reject(new Error('after'));
    await settle();
    // The left workshop's field is not filled or shown, and the focus stays on About.
    expect(field.value).toBe('');
    expect((field.closest('.copy-box') as HTMLElement).hidden).toBe(true);
    expect(document.activeElement).not.toBe(field);
    expect(app!.route()).toBe('about');
  });
});

describe('R2.1-4 tests for three guards', () => {
  const pointer = (target: EventTarget, type: string, x: number, y: number, id: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: id });
    target.dispatchEvent(e);
  };

  it('(a) a second finger that travels onto another card and lifts swaps nothing (D-20: it starts no drag)', () => {
    start();
    const c = cards();
    document.elementFromPoint = () => c[12];
    pointer(c[2], 'pointerdown', 10, 10, 1);
    pointer(window, 'pointermove', 40, 10, 1);
    pointer(c[7], 'pointerdown', 50, 10, 2);
    pointer(window, 'pointermove', 50 + DRAG_START * 4, 10, 2);
    expect(main().querySelectorAll('.dragging')).toHaveLength(0);
    pointer(window, 'pointerup', 50 + DRAG_START * 4, 10, 2);
    pointer(window, 'pointerup', 40, 10, 1);
    expect(values()).toEqual(sortedCards());
    expect(main().querySelectorAll('.dragging')).toHaveLength(0);
  });

  it('(b) link, swap, then a bad link keeps the swapped cards (the link is no longer the base)', () => {
    const store = new MemoryStore();
    store.setItem(KEYS.cards, JSON.stringify(reversedCards()));
    history.replaceState(null, '', linkHash(AC3));
    start({ store });
    swapPlaces(1, 19);
    const kept = values();
    goQuiet('#/c/oops');
    expect(values()).toEqual(kept);
    expect(text('#note')).toBe('That link does not hold an arrangement of the 20 cards.');
  });

  it('(c) a change on About after leaving a link: the page\'s own hashchange takes it to the workshop', async () => {
    const store = new MemoryStore();
    history.replaceState(null, '', linkHash(AC3));
    start({ store });
    goQuiet('#/about');
    button('Show an arrangement that does it').click();
    // No hashchange sent by the test: only the one the browser fires for the page's own `location.hash = '#/'`.
    await vi.waitFor(() => expect(app!.route()).toBe('workshop'));
    expect(location.hash).toBe('#/');
    expect(values()).toEqual(organPipe(20));
  });
});

// @vitest-environment jsdom
/**
 * Milestone 6 on the page, under jsdom: AC-35 (every state of section 4's table in the words of src/ui/states.ts, and
 * the page with every network call failing), AC-40 (the five events, with no property), the press that changes nothing
 * (acceptance/m1.md: "Show it" was silent), R5.2-3 (the live regions stay in the page and say a repeated sentence
 * again), R2.1-3 (a link's line keeps its room after the first change) and the target line's link to the adversary.
 * e2e/m6.spec.ts does the browser's part: axe, sizes at 375 px, the keyboard, layout shift and the network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { organPipe, reversedCards, sortedCards } from '../src/core/arrangements';
import { countComparisons } from '../src/core/sort';
import { linkHash } from '../src/core/link';
import { mountApp, siteTrack, type App, type AppOptions, type TrackEvent } from '../src/ui/app';
import { REPEAT_GAP } from '../src/ui/saved-view';
import { SAVED_KEY } from '../src/ui/saved-store';
import * as STATES from '../src/ui/states';
import { ADMIN, SAVED } from '../src/ui/states';
import type { Store } from '../src/ui/storage';
import { linkWithin } from '../src/ui/workshop-view';
import { ADMIN as ADMIN_P, ANN, fakeAccount, World, type Method } from './fakes';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const css = fs.readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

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
let confirmAnswer = true;
const start = (options: AppOptions = {}) => {
  document.body.innerHTML = bodyHtml;
  app = mountApp(document.getElementById('main')!, {
    store: new MemoryStore(),
    random: () => 0,
    columns: () => 10,
    clipboard: null,
    confirm: () => confirmAnswer,
    download: () => undefined,
    ...options,
  });
  return app;
};
const main = () => document.getElementById('main')!;
const button = (name: string) => [...main().querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = (sel: string) => main().querySelector(sel)?.textContent ?? null;
const cards = () => [...main().querySelectorAll<HTMLButtonElement>('.card')];
const values = () => cards().map((c) => Number(c.querySelector('.card-number')!.textContent));
const swapPlaces = (i: number, j: number) => {
  cards()[i - 1].click();
  cards()[j - 1].click();
};
const goQuiet = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => {
  for (let i = 0; i < 5; i++) await settle();
};
const said = () => main().querySelector('#said')!.textContent;
/** Every method of the account data: AC-35's "every network call failing". */
const ALL: Method[] = ['list', 'add', 'remove', 'touchVisit', 'exportData', 'deleteAll', 'isAdmin', 'adminUsers'];

beforeEach(() => {
  history.replaceState(null, '', '/');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  confirmAnswer = true;
});
afterEach(() => {
  app?.destroy();
  app = null;
  vi.useRealTimers();
});

describe('AC-35 the words on the screen are those of src/ui/states.ts', () => {
  it('no screen\'s code writes words of its own: every visible string in src/ui (but states.ts and privacy.ts) is a key, a class or code', () => {
    const dir = 'src/ui';
    const allowed = new Set(['Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);
    const found: string[] = [];
    for (const f of fs.readdirSync(dir)) {
      if (['states.ts', 'privacy.ts'].includes(f)) continue;
      const src = fs
        .readFileSync(path.join(dir, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\s\/\/ .*$/gm, '');
      // Every sentence and name on these screens starts with a capital: a string with a capital followed by small
      // letters (its \${...} parts left out) is words a person reads. Class lists and code are all small letters.
      for (const m of src.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)) {
        const s = (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, '');
        if (/(^|[\s("'])[A-Z][a-z]/.test(s) && !allowed.has(s)) found.push(`${f}: ${s}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('each state of section 4\'s table is drawn in the words of states.ts', async () => {
    // Saved arrangements: empty (signed out), loading, error and "Try again", a failed write.
    const world = new World();
    const acct = fakeAccount(world);
    start({ account: acct.hooks });
    expect(text('.saved-empty')).toBe(SAVED.empty);
    const hold = world.hold('list');
    acct.set(ANN);
    expect(text('.saved-loading')).toBe(SAVED.loading);
    world.failing.add('list');
    hold();
    await flush();
    expect(text('.saved-error p')).toBe(SAVED.loadError);
    expect(button(SAVED.tryAgain)).toBeDefined();
    world.failing.delete('list');
    button(SAVED.tryAgain).click();
    await flush();
    expect(text('.saved-empty')).toBe(SAVED.empty);
    world.failing.add('add');
    button(SAVED.save).click();
    await flush();
    expect(text('#saved-status')).toBe(SAVED.writeError);
    // Download and delete: "Working..." on the pressed button while it runs, then the error.
    for (const [method, label, error] of [
      ['exportData', SAVED.download, SAVED.downloadError],
      ['deleteAll', SAVED.deleteAll, SAVED.deleteAllError],
    ] as const) {
      world.failing.add(method);
      const release = world.hold(method);
      button(label).click();
      expect(button(SAVED.working).getAttribute('aria-disabled')).toBe('true');
      release();
      await flush();
      await vi.waitFor(() => expect(text('#saved-status')).toBe(error));
      expect(button(label).getAttribute('aria-disabled')).toBeNull();
    }
    app!.destroy();
    // Admin: loading, empty, error with "Try again".
    const w2 = new World();
    w2.admins.add(ADMIN_P.id);
    // The admin's own visit would put them in the list: without it, the list is empty.
    w2.failing.add('touchVisit');
    const a2 = fakeAccount(w2);
    goQuiet('#/admin');
    start({ account: a2.hooks });
    a2.set(ADMIN_P);
    const held = w2.hold('adminUsers');
    await flush();
    expect(text('#admin-status')).toBe(ADMIN.loading);
    held();
    await flush();
    expect(text('#admin-status')).toBe(ADMIN.empty);
    w2.failing.add('adminUsers');
    goQuiet('#/');
    goQuiet('#/admin');
    await flush();
    expect(text('#admin-status')).toBe(ADMIN.error);
    expect(button(ADMIN.tryAgain)).toBeDefined();
  });

  it('with every network call failing, the workshop, the adversary, the size page and About work in full; only the account\'s parts and admin say an error', async () => {
    const world = new World();
    for (const m of ALL) world.failing.add(m);
    world.admins.add(ANN.id);
    const acct = fakeAccount(world);
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener('error', onError);
    const store = new MemoryStore();
    store.setItem(SAVED_KEY, JSON.stringify([{ cards: organPipe(20), saved_at: '2026-12-20T10:00:00.000Z' }]));
    start({ store, account: acct.hooks });
    acct.set(ANN);
    await flush();
    // The workshop: a swap, the buttons, Undo, Copy link (no clipboard: the field), the workings.
    swapPlaces(1, 20);
    expect(text('#count')).not.toBe('68 comparisons');
    button('Reversed').click();
    expect(text('#count')).toBe('75 comparisons');
    button('Undo').click();
    button('Copy link').click();
    expect(main().querySelector<HTMLInputElement>('#copy-field')!.value).toContain('#/c/');
    expect(main().querySelectorAll('.calls li').length).toBeGreaterThan(0);
    // The account's list: its error; Save, Download and Delete all: theirs.
    expect(text('.saved-error p')).toBe(SAVED.loadError);
    button(SAVED.save).click();
    await flush();
    expect(text('#saved-status')).toBe(SAVED.writeError);
    button(SAVED.download).click();
    await flush();
    expect(text('#saved-status')).toBe(SAVED.downloadError);
    button(SAVED.deleteAll).click();
    await flush();
    expect(text('#saved-status')).toBe(SAVED.deleteAllError);
    expect(JSON.parse(store.getItem(SAVED_KEY)!)).toHaveLength(1);
    // The adversary, to the end and back with its cards.
    goQuiet('#/adversary');
    button('Skip to the end').click();
    expect(text('#adv-count')).toBe('118 comparisons');
    button('Use these cards').click();
    await vi.waitFor(() => expect(text('#count')).toBe('118 comparisons'));
    // The size page.
    goQuiet('#/scale');
    const slider = main().querySelector<HTMLInputElement>('input[type="range"]')!;
    slider.value = '5';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect(text('#ratio')).toBe('The adversary costs 28.0 times as much as sorted order.');
    // About, with the spoiler's button.
    goQuiet('#/about');
    expect(main().querySelectorAll('.stored-row').length).toBe(6);
    button('Show an arrangement that does it').click();
    await vi.waitFor(() => expect(text('#count')).toBe('127 comparisons'));
    // Admin: the error sentence and "Try again", never "Not found", a blank page or a trace.
    goQuiet('#/admin');
    expect(text('#admin-status')).toBe(ADMIN.error);
    for (const route of ['#/', '#/adversary', '#/scale', '#/about', '#/admin']) {
      goQuiet(route);
      const body = main().textContent ?? '';
      expect(body.trim().length, route).toBeGreaterThan(20);
      expect(body, route).not.toMatch(/Error\b|\bat \w+ \(|failed|undefined|null|NaN/);
    }
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
  });
});

describe('AC-40 the events, each with no property', () => {
  const tracked: TrackEvent[] = [];
  const startTracked = (options: AppOptions = {}) => start({ track: (name) => void tracked.push(name), ...options });
  beforeEach(() => {
    tracked.length = 0;
  });

  it('par_reached when the best first reaches 118 or more, max_reached when it first reaches 127; never again, never for a load', async () => {
    const store = new MemoryStore();
    startTracked({ store });
    button('Reversed').click();
    expect(tracked).toEqual([]);
    // A load of 127 (About's button) changes no best, and sends nothing.
    goQuiet('#/about');
    button('Show an arrangement that does it').click();
    await vi.waitFor(() => expect(text('#count')).toBe('127 comparisons'));
    expect(tracked).toEqual([]);
    // The adversary's cards (a load, 118), then the swap of places 1 and 2 (103): nothing; places 1 and 19: both at once.
    goQuiet('#/adversary');
    button('Skip to the end').click();
    tracked.length = 0;
    button('Use these cards').click();
    await vi.waitFor(() => expect(text('#count')).toBe('118 comparisons'));
    swapPlaces(1, 2);
    expect(tracked).toEqual([]);
    button('Undo').click();
    swapPlaces(1, 19);
    expect(text('#count')).toBe('127 comparisons');
    expect(tracked).toEqual(['par_reached', 'max_reached']);
    // Lower, then 127 again: the best was already there.
    button('Sorted').click();
    button('Undo').click();
    swapPlaces(1, 2);
    swapPlaces(1, 2);
    expect(tracked).toEqual(['par_reached', 'max_reached']);
    // The same device on a reload: the stored best is already 127.
    app!.destroy();
    startTracked({ store });
    button('Reversed').click();
    expect(tracked).toEqual(['par_reached', 'max_reached']);
  });

  it('par_reached alone for a best from 118 to 126; a best another tab raised is not counted again here', () => {
    const store = new MemoryStore();
    const adv = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
    // A single swap of the adversary's cards that counts from 119 to 126 (AC-27: 36 swaps count more than 118).
    let pair: [number, number] | null = null;
    for (let i = 0; i < 20 && !pair; i++)
      for (let j = i + 1; j < 20 && !pair; j++) {
        const c = [...adv];
        [c[i], c[j]] = [c[j], c[i]];
        const n = countComparisons(c);
        if (n > 118 && n < 127) pair = [i + 1, j + 1];
      }
    expect(pair).not.toBeNull();
    store.setItem('wcw.cards', JSON.stringify(adv));
    startTracked({ store });
    expect(text('#count')).toBe('118 comparisons');
    swapPlaces(...pair!);
    expect(Number(text('#count')!.split(' ')[0])).toBeGreaterThan(118);
    expect(tracked).toEqual(['par_reached']);
    // Another tab stores a best of 127: this tab's next change does not count it as this tab's first 127.
    store.setItem('wcw.best', JSON.stringify(organPipe(20)));
    button('Reversed').click();
    expect(tracked).toEqual(['par_reached']);
  });

  it('adversary_watched each time the run reaches its end, by Skip, by the last "Next comparison" or by Play; never before', async () => {
    vi.useFakeTimers();
    startTracked();
    goQuiet('#/adversary');
    button('Next comparison').click();
    expect(tracked).toEqual([]);
    button('Skip to the end').click();
    expect(tracked).toEqual(['adversary_watched']);
    button('Start again').click();
    for (let i = 0; i < 117; i++) button('Next comparison').click();
    expect(tracked).toEqual(['adversary_watched']);
    button('Next comparison').click();
    expect(tracked).toEqual(['adversary_watched', 'adversary_watched']);
    button('Start again').click();
    button('Play').click();
    vi.advanceTimersByTime(250 * 117);
    expect(tracked).toHaveLength(2);
    vi.advanceTimersByTime(250 * 3);
    expect(tracked).toEqual(['adversary_watched', 'adversary_watched', 'adversary_watched']);
  });

  it('link_copied when the link reaches the clipboard; not when the clipboard refuses', async () => {
    let refuse = false;
    startTracked({ clipboard: { writeText: () => (refuse ? Promise.reject(new Error('no')) : Promise.resolve()) } });
    button('Copy link').click();
    await vi.waitFor(() => expect(text('#copy-status')).toBe('Link copied'));
    expect(tracked).toEqual(['link_copied']);
    refuse = true;
    button('Copy link').click();
    await flush();
    expect(tracked).toEqual(['link_copied']);
  });

  it('spoiler_opened the first time the spoiler is opened in a page load, and not when it is closed or opened again', async () => {
    startTracked();
    goQuiet('#/about');
    const spoiler = () => main().querySelector<HTMLDetailsElement>('#spoiler')!;
    expect(tracked).toEqual([]);
    spoiler().open = true;
    await vi.waitFor(() => expect(tracked).toEqual(['spoiler_opened']));
    spoiler().open = false;
    await flush();
    spoiler().open = true;
    goQuiet('#/');
    goQuiet('#/about');
    spoiler().open = true;
    await flush();
    expect(tracked).toEqual(['spoiler_opened']);
  });

  it('by default it is window.hintwise.track, with the name alone; no analytics script means nothing, and a throwing one breaks nothing', () => {
    const calls: unknown[][] = [];
    const w = window as unknown as { hintwise?: { track?: (...a: unknown[]) => void } };
    w.hintwise = { track: (...a: unknown[]) => void calls.push(a) };
    siteTrack('link_copied');
    expect(calls).toEqual([['link_copied']]);
    w.hintwise = {
      track: () => {
        throw new Error('down');
      },
    };
    expect(() => siteTrack('par_reached')).not.toThrow();
    delete w.hintwise;
    expect(() => siteTrack('par_reached')).not.toThrow();
  });

  it('arrangements appear only after #: a link is /#/c/..., and the address never holds cards before the #', async () => {
    start({ clipboard: { writeText: async () => undefined } });
    button('Reversed').click();
    goQuiet(`#/${linkHash(organPipe(20)).slice(2)}`);
    expect(location.pathname).toBe('/');
    expect(location.search).toBe('');
    swapPlaces(1, 2);
    expect(location.pathname + location.search).toBe('/');
  });
});

describe('a press that changes nothing is answered (acceptance/m1.md, "Show it" silent; D-61)', () => {
  it('"Show it" with the best on the cards, "Sorted" on sorted and "Reversed" on reversed cards: "No change" and a sentence; no Undo step', async () => {
    vi.useFakeTimers();
    start();
    button('Show it').click();
    expect(text('#change')).toBe('No change');
    expect(said()).toBe('Your best is already on the cards.');
    expect(button('Undo').disabled).toBe(true);
    // Pressed again: the region is emptied, then says it again.
    button('Show it').click();
    expect(said()).toBe('');
    vi.advanceTimersByTime(REPEAT_GAP);
    expect(said()).toBe('Your best is already on the cards.');
    button('Sorted').click();
    expect(said()).toBe('The cards are already sorted.');
    button('Reversed').click();
    expect(said()).toBe('Cards reversed. 75 comparisons, up 7.');
    expect(text('#change')).toBe('Up 7');
    button('Reversed').click();
    expect(said()).toBe('The cards are already reversed.');
    expect(text('#change')).toBe('No change');
    expect(values()).toEqual(reversedCards());
    // A change after a waiting repeat cancels it.
    button('Reversed').click();
    swapPlaces(1, 2);
    vi.advanceTimersByTime(REPEAT_GAP);
    expect(said()).toMatch(/^Swapped 20 and 19\./);
  });
});

describe('R5.2-3 the live regions stay in the page', () => {
  it('no stylesheet rule hides an empty status line: .saved-status and .copy-status are never display: none', () => {
    for (const sel of ['.saved-status', '.copy-status']) {
      const rules = [...css.matchAll(new RegExp(`${sel.replace('.', '\\.')}[^{,]*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);
      expect(rules.length, sel).toBeGreaterThan(0);
      for (const r of rules) expect(r, sel).not.toMatch(/display:\s*none|visibility:\s*hidden/);
    }
  });

  it('a sentence that repeats the last one ("Already saved." twice) empties the region first, then says it again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    start();
    const status = () => main().querySelector('#saved-status')!;
    expect(status().getAttribute('role')).toBe('status');
    button('Save').click();
    expect(status().textContent).toBe('Saved.');
    button('Save').click();
    expect(status().textContent).toBe('Already saved.');
    button('Save').click();
    expect(status().textContent).toBe('');
    vi.advanceTimersByTime(REPEAT_GAP - 1);
    expect(status().textContent).toBe('');
    vi.advanceTimersByTime(1);
    expect(status().textContent).toBe('Already saved.');
    // A different sentence meanwhile wins, and the waiting one is dropped.
    button('Save').click();
    expect(status().textContent).toBe('');
    button('Reversed').click();
    button('Save').click();
    expect(status().textContent).toBe('Saved.');
    vi.advanceTimersByTime(REPEAT_GAP);
    expect(status().textContent).toBe('Saved.');
  });
});

describe('R2.1-3 and the phone\'s first screen', () => {
  it('a link\'s line, emptied at the first change, keeps its room until the next screen', () => {
    start();
    goQuiet(`#/${linkHash(organPipe(20)).slice(2)}`);
    const note = () => main().querySelector<HTMLElement>('#note')!;
    expect(note().hidden).toBe(false);
    note().getBoundingClientRect = () => ({ height: 48.03 }) as DOMRect;
    swapPlaces(1, 2);
    expect(note().textContent).toBe('');
    expect(note().hidden).toBe(false);
    expect(note().style.minHeight).toBe('48.03px');
    swapPlaces(1, 2);
    expect(note().style.minHeight).toBe('48.03px');
    goQuiet('#/about');
    goQuiet('#/');
    expect(note().hidden).toBe(true);
    expect(note().style.minHeight).toBe('');
  });

  it('the stylesheet keeps two lines for the target line and the rung below 640 px', () => {
    const narrow = css.slice(css.indexOf('@media (max-width: 639.98px) {\n  .targets'));
    expect(narrow).toMatch(/^@media \(max-width: 639\.98px\) \{\s*\.targets \{\s*min-height: 3em;\s*\}\s*\.rung \{\s*min-height: 3em;/);
  });

  it('"the adversary" in the target line is a link to its page; the line\'s words are unchanged', () => {
    start();
    const targets = main().querySelector('#targets')!;
    expect(targets.textContent).toBe(STATES.TARGETS);
    const a = targets.querySelector('a')!;
    expect([a.textContent, a.getAttribute('href')]).toEqual(['the adversary', '#/adversary']);
    expect(linkWithin('no such words', 'the adversary', '#/x')).toEqual(['no such words']);
    expect(linkWithin('the adversary', 'the adversary', '#/x').map((x) => (typeof x === 'string' ? x : x.outerHTML))).toEqual(['<a href="#/x">the adversary</a>']);
    button('Reversed').click();
    expect(values()).toEqual(reversedCards());
    expect(sortedCards()).toHaveLength(20);
  });
});

describe('the size slider is said once a move (acceptance/m4.md, observation 2)', () => {
  it('the visible "N cards" is not a live region and does not describe the slider, whose value text says it', () => {
    start();
    goQuiet('#/scale');
    const slider = main().querySelector<HTMLInputElement>('input[type="range"]')!;
    const out = main().querySelector('#size-value')!;
    expect(out.getAttribute('aria-live')).toBe('off');
    expect(slider.hasAttribute('aria-describedby')).toBe(false);
    slider.value = '1';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    expect([slider.getAttribute('aria-valuetext'), out.textContent]).toEqual(['50 cards', '50 cards']);
  });
});

describe('R6.1-3 the target line\'s link keeps the focus when another tab raises the best', () => {
  it('a best raised below par keeps the same link; a best raised to par makes the line again and the new link has the focus', () => {
    const store = new MemoryStore();
    start({ store });
    const link = () => main().querySelector<HTMLAnchorElement>('#targets a')!;
    const first = link();
    first.focus();
    const raise = (cards: number[]) => {
      store.setItem('wcw.best', JSON.stringify(cards));
      window.dispatchEvent(new StorageEvent('storage', { key: 'wcw.best' }));
    };
    // The nearest case: a best of 75, the same words: the very same link, still focused.
    raise(reversedCards());
    expect(text('.best-value')).toBe('Your best: 75');
    expect(link()).toBe(first);
    expect(document.activeElement).toBe(first);
    // The case named, with the words changing: 127 adds "The most possible: 127".
    raise(organPipe(20));
    expect(text('#targets')).toBe('Average shuffle: about 80 · Par, the adversary: 118 · The most possible: 127');
    expect(document.activeElement).toBe(link());
    expect(link().textContent).toBe('the adversary');
    // Without the focus there, a change of words does not take it.
    button('Reversed').focus();
    raise(organPipe(20).reverse());
    expect(document.activeElement!.textContent).toBe('Reversed');
  });
});

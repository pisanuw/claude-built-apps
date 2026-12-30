// @vitest-environment jsdom
// Milestone 4 on the page: "Copy link" (AC-29, AC-30), their card (AC-31), links that are not a card
// (AC-32) and the events (AC-33; S3-2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY } from '../src/core/progress';
import { RESET_ELSEWHERE } from '../src/ui/app';
import { contentLoadedGate, sendEvent, type DocumentLike } from '../src/ui/events';
import { FIXTURES, bubble, pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const stored = () => localStorage.getItem(STORAGE_KEY);
const copyButton = (p: Page) => p.$<HTMLButtonElement>('button.copy-link');
const removeButtons = (p: Page) => p.$$<HTMLButtonElement>('.comparator-row button');
const rows = (p: Page) => p.$$('table tbody tr').map((tr) => [...tr.children].map((c) => c.textContent));
/** Lets promises that are already settled run their callbacks. */
const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};
const as4 = (text: string) => text.replaceAll(' ', '');

/** The clipboard: one that keeps what it is given, one that refuses, or none. */
let clipboardText: string | null = null;
function setClipboard(kind: 'works' | 'refuses' | 'throws' | 'none') {
  clipboardText = null;
  const value =
    kind === 'none'
      ? undefined
      : {
          writeText: (t: string) => {
            if (kind === 'throws') throw new Error('not allowed');
            if (kind === 'refuses') return Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
            clipboardText = t;
            return Promise.resolve();
          },
        };
  Object.defineProperty(window.navigator, 'clipboard', { value, configurable: true });
}

/** A fake `window.hintwise.track`, added to the object the theme switch has already made, as hw-events.js does. */
let calls: [string, unknown][] = [];
function fakeTrack() {
  calls = [];
  const w = window as unknown as { hintwise?: Record<string, unknown> };
  w.hintwise = w.hintwise ?? {};
  w.hintwise.track = (name: string, props: unknown) => calls.push([name, props]);
}
function noTrack() {
  delete (window as unknown as { hintwise?: unknown }).hintwise;
}

beforeEach(() => {
  setClipboard('works');
  fakeTrack();
});
afterEach(() => {
  vi.restoreAllMocks();
  noTrack();
});

const app = () => `${window.location.origin}${window.location.pathname}`;

describe('"Copy link" (AC-29, AC-30)', () => {
  it('bests on holes 1 and 3: the clipboard holds "Sorting Network Golf: 2 of 7 holes, at par" and the link', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    await p.go('#/hole/3');
    addAll(p, FIXTURES[4]);
    copyButton(p).click();
    await settle();
    expect(clipboardText).toBe(`Sorting Network Golf: 2 of 7 holes, at par ${app()}#/card/v1/2-12~4-1234132423`);
    expect(p.text('.copy-status')).toBe('Link copied.');
    expect(p.$('.copy-status').hidden).toBe(false);
    expect(p.live()).toBe('Link copied.');
    // The link has the app's address, with no query or hash of the page.
    expect(clipboardText).not.toContain('#/hole');
  });

  it('"3 over par" in the text, from the bests over par', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, last: 3, holes: { '3': { network: '', best: as4('12 23 34 12 23 12') }, '4': { network: '', best: bubble(5).map(([a, b]) => `${a + 1}${b + 1}`).join('') }, '2': { network: '', best: '12231212' } } }),
    );
    const p = await openPage('#/hole/3', undefined, { keepStorage: true });
    copyButton(p).click();
    await settle();
    expect(clipboardText).toMatch(/^Sorting Network Golf: 3 of 7 holes, 3 over par http/);
    expect(clipboardText).toContain('#/card/v1/3-12231212~4-122334122312~5-');
  });

  it('with no solved hole the button is disabled beside "Solve a hole to share your card."; a solve enables it', async () => {
    const p = await openPage('#/hole/3');
    expect(copyButton(p).disabled).toBe(true);
    expect(copyButton(p).textContent).toBe('Copy link');
    const note = p.$('.share-note');
    expect(note.textContent).toBe('Solve a hole to share your card.');
    expect(note.hidden).toBe(false);
    expect(note.parentElement).toBe(copyButton(p).parentElement);
    copyButton(p).click();
    await settle();
    expect(clipboardText).toBeNull();
    addAll(p, FIXTURES[4]);
    expect(copyButton(p).disabled).toBe(false);
    expect(note.hidden).toBe(true);
  });

  for (const kind of ['refuses', 'throws', 'none'] as const) {
    it(`a clipboard that ${kind === 'none' ? 'is missing' : kind}: a selected read-only field holds the same text`, async () => {
      const p = await openPage('#/hole/3');
      addAll(p, FIXTURES[4]);
      setClipboard(kind);
      copyButton(p).click();
      await settle();
      const field = p.$<HTMLInputElement>('#share-text');
      const text = `Sorting Network Golf: 1 of 7 holes, at par ${app()}#/card/v1/4-1234132423`;
      expect(p.$('.copy-fallback').hidden).toBe(false);
      expect(field.readOnly).toBe(true);
      expect(field.value).toBe(text);
      expect(document.activeElement).toBe(field);
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, text.length]);
      expect(p.$('label[for="share-text"]').textContent).toContain('Copy this text and link');
      expect(p.$('.copy-status').hidden).toBe(true);
      // R4.1-1: a copy of part of the text is not the link: no event, no "Link copied.".
      field.setSelectionRange(0, 5);
      field.dispatchEvent(new Event('copy', { bubbles: true }));
      expect(calls.filter(([n]) => n === 'card_copied')).toEqual([]);
      expect(p.$('.copy-status').hidden).toBe(true);
      // Copied by hand from the field: the event, once; the field, its selection and the focus stay as they are,
      // since the browser copies the selection after the page's listeners return (R4.1-1).
      field.select();
      field.dispatchEvent(new Event('copy', { bubbles: true }));
      expect(p.$('.copy-fallback').hidden).toBe(false);
      expect(document.activeElement).toBe(field);
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, text.length]);
      expect(p.text('.copy-status')).toBe('Link copied.');
      field.dispatchEvent(new Event('copy', { bubbles: true }));
      expect(calls.filter(([n]) => n === 'card_copied')).toEqual([['card_copied', { holes: 1 }]]);
      // A new field (pressed again, refused again) counts its own copy.
      copyButton(p).click();
      await settle();
      field.dispatchEvent(new Event('copy', { bubbles: true }));
      expect(calls.filter(([n]) => n === 'card_copied')).toHaveLength(2);
    });
  }

  it('what "Copy link" said goes when the bests change; the same bests keep it', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    copyButton(p).click();
    await settle();
    expect(p.$('.copy-status').hidden).toBe(false);
    // A change that keeps the bests (a removal) keeps it.
    removeButtons(p)[4].click();
    expect(p.$('.copy-status').hidden).toBe(false);
    await p.go('#/hole/1');
    addAll(p, '12');
    expect(p.$('.copy-status').hidden).toBe(true);
    // A refusal shown for an older card goes too, and a late answer for it shows nothing.
    setClipboard('refuses');
    copyButton(p).click();
    await settle();
    expect(p.$('.copy-fallback').hidden).toBe(false);
    await p.go('#/hole/2');
    addAll(p, '12 23 12');
    expect(p.$('.copy-fallback').hidden).toBe(true);
    // A copy from the hidden field sends nothing: after the bests changed, and after a later press the clipboard took.
    const field = p.$<HTMLInputElement>('#share-text');
    const sent = calls.length;
    field.select();
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(calls.slice(sent)).toEqual([]);
    copyButton(p).click();
    await settle();
    expect(p.$('.copy-fallback').hidden).toBe(false);
    setClipboard('works');
    copyButton(p).click();
    await settle();
    expect(p.$('.copy-fallback').hidden).toBe(true);
    field.select();
    field.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(calls.slice(sent).map(([n]) => n)).toEqual(['card_copied']);
  });

  it('an answer from the clipboard that comes after the bests changed shows nothing and sends nothing', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    let resolve: () => void = () => {};
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: () => new Promise<void>((r) => (resolve = r)) }, configurable: true });
    copyButton(p).click();
    await p.go('#/hole/3');
    addAll(p, FIXTURES[4]);
    resolve();
    await settle();
    expect(p.$('.copy-status').hidden).toBe(true);
    expect(calls.filter(([n]) => n === 'card_copied')).toEqual([]);
  });

  it('a refusal from the clipboard that comes after the bests changed shows no field', async () => {
    const p = await openPage('#/hole/1');
    addAll(p, '12');
    let reject: () => void = () => {};
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: () => new Promise<void>((_, r) => (reject = () => r(new Error('no')))) }, configurable: true });
    copyButton(p).click();
    await p.go('#/hole/3');
    addAll(p, FIXTURES[4]);
    reject();
    await settle();
    expect(p.$('.copy-fallback').hidden).toBe(true);
    expect(document.activeElement).not.toBe(p.$('#share-text'));
  });

  it('the card is built from a fresh read of the store: a shorter best saved by another tab, unheard, is in the link', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 23 34 12 23 12');
    const v = JSON.parse(stored()!);
    v.holes['3'] = { network: '', best: '1234132423' };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    copyButton(p).click();
    await settle();
    expect(clipboardText).toContain('#/card/v1/4-1234132423');
    expect(clipboardText).toContain('1 of 7 holes, at par');
  });

  it('a Reset in another tab, unheard: nothing is copied, the tab resets and says so', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    localStorage.removeItem(STORAGE_KEY);
    copyButton(p).click();
    await settle();
    expect(clipboardText).toBeNull();
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(copyButton(p).disabled).toBe(true);
    expect(stored()).toBeNull();
    expect(calls).toEqual([
      ['hole_solved', { wires: 4 }],
      ['hole_par', { wires: 4 }],
    ]);
  });

  it('the nearest case: with storage that throws (AC-27), the card is built from the game', async () => {
    const throwing = () => {
      throw new Error('blocked');
    };
    const p = await openPage('#/hole/3', undefined, { storage: throwing });
    addAll(p, FIXTURES[4]);
    copyButton(p).click();
    await settle();
    expect(clipboardText).toContain('#/card/v1/4-1234132423');
  });
});

describe('their card (AC-31)', () => {
  const link = '#/card/v1/2-12~4-1234132423';

  it('shows "Their card": strokes, par and over par for each hole in the link, "-" for the others, the totals, "Play the course"', async () => {
    const p = await openPage(link);
    expect(p.text('h1')).toBe('Their card');
    expect(rows(p)).toEqual([
      ['1', '2', '1', '1', '0'],
      ['2', '3', '3', '-', '-'],
      ['3', '4', '5', '5', '0'],
      ['4', '5', '9', '-', '-'],
      ['5', '6', '12', '-', '-'],
      ['6', '7', '16', '-', '-'],
      ['7', '8', '19', '-', '-'],
    ]);
    expect(p.$$('thead th').map((t) => t.textContent)).toEqual(['Hole', 'Wires', 'Par', 'Strokes', 'Over par']);
    expect(p.text('.totals')).toBe('2 of 7 holes, at par');
    expect(p.button('Play the course')).toBeDefined();
  });

  it('each network is hidden until "Show their network (spoils hole h)" is pressed', async () => {
    const p = await openPage(link);
    expect(p.$$('[data-comparator]')).toHaveLength(0);
    expect(p.root.textContent).not.toMatch(/1-2|3-4/);
    expect(p.$$('.their-network button').map((b) => b.textContent)).toEqual(['Show their network (spoils hole 1)', 'Show their network (spoils hole 3)']);
    p.button('Show their network (spoils hole 3)')!.click();
    const shown = p.$('.their-network p');
    expect(shown.textContent).toBe('Hole 3, 5 strokes: 1-2, 3-4, 1-3, 2-4, 2-3.');
    expect(document.activeElement).toBe(shown);
    expect(p.network()).toBe('1-2 3-4 1-3 2-4 2-3');
    // Hole 1 is still hidden.
    expect(p.button('Show their network (spoils hole 1)')).toBeDefined();
    p.button('Show their network (spoils hole 1)')!.click();
    expect(p.$$('.their-network p').map((x) => x.textContent)).toEqual(['Hole 1, 1 stroke: 1-2.', 'Hole 3, 5 strokes: 1-2, 3-4, 1-3, 2-4, 2-3.']);
  });

  it('the visitor\'s own progress and storage are unchanged, also after "Play the course" and a storage event', async () => {
    const own = JSON.stringify({ version: 1, epoch: 'e1', last: 5, holes: { '5': { network: '12' }, '3': { network: '', best: '121234132423' } } });
    localStorage.setItem(STORAGE_KEY, own);
    const p = await openPage(link, undefined, { keepStorage: true });
    expect(stored()).toBe(own);
    p.button('Show their network (spoils hole 3)')!.click();
    // Another tab's save heard on the card: the card stays as it is, with the network shown.
    const other = JSON.stringify({ version: 1, epoch: 'e1', last: 5, holes: { '5': { network: '1213' }, '3': { network: '', best: '121234132423' } } });
    localStorage.setItem(STORAGE_KEY, other);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: other }));
    expect(p.$('.their-network p').textContent).toContain('Hole 3');
    expect(document.activeElement).toBe(p.$('.their-network p'));
    expect(calls).toEqual([['card_opened', { holes: 2 }]]);
    p.button('Play the course')!.click();
    expect(p.text('h1')).toBe('Hole 5: 6 wires');
    expect(window.location.hash).toBe('#/hole/5');
    expect(document.activeElement).toBe(p.$('h1'));
    expect(p.network()).toBe('1-2 1-3');
    expect(p.text('.totals')).toBe('1 of 7 holes, 1 over par');
    expect(stored()).toBe(other);
  });

  it('a fresh browser: nothing is stored, before or after "Play the course"', async () => {
    const p = await openPage(link);
    expect(stored()).toBeNull();
    p.button('Play the course')!.click();
    expect(p.text('h1')).toBe('Hole 3: 4 wires');
    expect(p.text('.totals')).toBe('No hole solved yet.');
    expect(stored()).toBeNull();
    // Back returns to the card.
    window.history.back();
    await new Promise((r) => window.addEventListener('popstate', r, { once: true }));
    p.app.render();
    expect(p.text('h1')).toBe('Their card');
  });
});

describe('a link that is not a valid card (AC-32)', () => {
  const bad = [
    '#/card/v1/4-12',
    '#/card/v1/9-12',
    '#/card/v1/1-',
    '#/card/v1/4-011234132423',
    '#/card/v1/2-21',
    '#/card/v1/2-11',
    '#/card/v1/4-1234132415',
    '#/card/v1/4-123413242',
    `#/card/v1/2-${'12'.repeat(41)}`,
    '#/card/v1/2-12~2-12',
    '#/card/v2/2-12',
    '#/card/<img src=x onerror=alert(1)>',
    '#/card/v1/<img src=x onerror=alert(1)>',
    '#/card/v1/',
    `#/card/v1/2-12${'~'.repeat(5000)}`,
  ];
  for (const hash of bad) {
    it(`${hash.length > 50 ? `${hash.slice(0, 50)}...` : hash}: "This link is not a valid scorecard.", no score, none of its text, the course offered`, async () => {
      const p = await openPage(hash);
      expect(p.text('h1')).toBe('This link is not a valid scorecard.');
      expect(p.$('table')).toBeNull();
      expect(p.$('.totals')).toBeNull();
      expect(p.root.querySelector('img')).toBeNull();
      expect(document.querySelector('img')).toBeNull();
      expect(p.root.innerHTML).not.toMatch(/onerror|img|12|v1|v2/);
      expect(p.button('Play the course')).toBeDefined();
      expect(calls).toEqual([]);
      p.button('Play the course')!.click();
      expect(p.text('h1')).toBe('Hole 3: 4 wires');
      expect(stored()).toBeNull();
    });
  }

  it('#/card alone is not a page (no card route), as before', async () => {
    const p = await openPage('#/card');
    expect(p.text('h1')).toBe('There is no such page.');
  });

  it('from a card to another card: the new one is read and drawn', async () => {
    const p = await openPage('#/card/v1/2-12');
    expect(p.text('.totals')).toBe('1 of 7 holes, at par');
    await p.go('#/card/v1/4-12');
    expect(p.text('h1')).toBe('This link is not a valid scorecard.');
    await p.go('#/card/v1/2-12~4-1234132423');
    expect(p.text('.totals')).toBe('2 of 7 holes, at par');
  });
});

describe('the events (AC-33; S3-2, D-48)', () => {
  it('a hole solved at par: hole_solved {wires} and hole_par {wires}, numbers only, no network', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    expect(calls).toEqual([
      ['hole_solved', { wires: 4 }],
      ['hole_par', { wires: 4 }],
    ]);
    for (const [, props] of calls) for (const v of Object.values(props as object)) expect(typeof v).toBe('number');
  });

  it('S3-2\'s path: AC-24\'s 12 34 13 24 12 23 sends hole_solved; removing the fifth sends hole_par; Remove and Undo send nothing more', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24 12 23');
    expect(calls).toEqual([['hole_solved', { wires: 4 }]]);
    removeButtons(p)[4].click();
    expect(calls).toEqual([
      ['hole_solved', { wires: 4 }],
      ['hole_par', { wires: 4 }],
    ]);
    // Remove, Undo, Clear, Undo after Clear, Clear and solving again: a network back at a best already kept.
    removeButtons(p)[0].click();
    p.button('Undo')!.click();
    p.button('Clear')!.click();
    p.button('Undo')!.click();
    p.button('Clear')!.click();
    addAll(p, FIXTURES[4]);
    expect(calls).toHaveLength(2);
  });

  it('an Undo that sorts the hole for the first time sends hole_solved; a longer solve after par sends nothing', async () => {
    const p = await openPage('#/hole/2');
    addAll(p, '12 23 13 12');
    expect(calls).toEqual([['hole_solved', { wires: 3 }]]);
    calls = [];
    await p.go('#/hole/1');
    addAll(p, '12');
    removeButtons(p)[0].click();
    p.button('Undo')!.click();
    expect(calls).toEqual([
      ['hole_solved', { wires: 2 }],
      ['hole_par', { wires: 2 }],
    ]);
    calls = [];
    // Hole 4 by bubble sort (+1), then the Undo of a removal that leaves it sorted: one hole_solved only.
    await p.go('#/hole/4');
    addAll(p, '12 23 34 45 12 23 34 12 23 12');
    expect(calls).toEqual([['hole_solved', { wires: 5 }]]);
  });

  it('nothing at page load, even with bests stored; nothing when a best only comes from another tab', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'e', last: 3, holes: { '3': { network: as4(FIXTURES[4]), best: as4(FIXTURES[4]) } } }));
    const p = await openPage('#/hole/3', undefined, { keepStorage: true });
    expect(calls).toEqual([]);
    const other = JSON.stringify({ version: 1, epoch: 'e', last: 3, holes: { '3': { network: as4(FIXTURES[4]), best: as4(FIXTURES[4]) }, '1': { network: '12', best: '12' } } });
    localStorage.setItem(STORAGE_KEY, other);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: other }));
    expect(p.text('.totals')).toBe('2 of 7 holes, at par');
    expect(calls).toEqual([]);
  });

  it('a best another tab stored, unheard here: this tab\'s solve of that hole sends nothing; another hole sends', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const v = JSON.parse(stored()!);
    v.holes['3'] = { network: '12', best: '1234132423' };
    v.holes['4'] = { network: '', best: bubble(5).map(([a, b]) => `${a + 1}${b + 1}`).join('') };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    addAll(p, '34 13 24 23');
    expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
    expect(calls).toEqual([]);
    // Hole 4: the other tab's best was over par, so this tab's par is new.
    await p.go('#/hole/4');
    addAll(p, '12 34 13 24 23 15 35 23 45');
    expect(calls).toEqual([['hole_par', { wires: 5 }]]);
  });

  it('a par stored by another tab, unheard, while this tab sits at bogey: reaching par here sends nothing', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12 34 13 24 12 23');
    expect(calls).toEqual([['hole_solved', { wires: 4 }]]);
    const v = JSON.parse(stored()!);
    v.holes['3'].best = '1234132423';
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    removeButtons(p)[4].click();
    expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
    expect(calls).toEqual([['hole_solved', { wires: 4 }]]);
  });

  it('what another tab had stored is forgotten after the save that read it: after a Reset, a solve sends again', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, '12');
    const v = JSON.parse(stored()!);
    v.holes['3'].best = '1234132423';
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    addAll(p, '34');
    expect(calls).toEqual([]);
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    addAll(p, FIXTURES[4]);
    expect(calls).toEqual([
      ['hole_solved', { wires: 4 }],
      ['hole_par', { wires: 4 }],
    ]);
  });

  it('after "Reset all progress" a first solve sends again', async () => {
    const p = await openPage('#/hole/3');
    addAll(p, FIXTURES[4]);
    p.button('Reset all progress')!.click();
    p.button('Reset')!.click();
    addAll(p, FIXTURES[4]);
    expect(calls.map(([n]) => n)).toEqual(['hole_solved', 'hole_par', 'hole_solved', 'hole_par']);
  });

  it('a link copied: card_copied {holes}; a card opened: card_opened {holes}, once', async () => {
    let p = await openPage('#/hole/1');
    addAll(p, '12');
    await p.go('#/hole/3');
    addAll(p, FIXTURES[4]);
    calls = [];
    copyButton(p).click();
    await settle();
    expect(calls).toEqual([['card_copied', { holes: 2 }]]);
    calls = [];
    p = await openPage('#/card/v1/2-12~4-1234132423');
    expect(calls).toEqual([['card_opened', { holes: 2 }]]);
    // A draw of the same card (a storage event), and a network shown, send nothing more.
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    p.button('Show their network (spoils hole 1)')!.click();
    expect(calls).toHaveLength(1);
  });

  it('card_opened waits for DOMContentLoaded when the card is drawn before it', async () => {
    const waiting: (() => void)[] = [];
    const p = await openPage('#/card/v1/2-12', undefined, { afterLoad: (work) => waiting.push(work) });
    expect(p.text('h1')).toBe('Their card');
    expect(calls).toEqual([]);
    waiting.forEach((w) => w());
    expect(calls).toEqual([['card_opened', { holes: 1 }]]);
  });

  it('with no window.hintwise.track nothing breaks; a track that throws does not stop the game', async () => {
    for (const setup of [noTrack, () => ((window as unknown as { hintwise: object }).hintwise = {}), () => ((window as unknown as { hintwise: object }).hintwise = { track: () => { throw new Error('x'); } })]) {
      setup();
      const p = await openPage('#/hole/3');
      addAll(p, '12 34 13 24 12 23');
      removeButtons(p)[4].click();
      expect(p.text('.solved-message')).toBe('Sorted in 5 strokes. Par.');
      copyButton(p).click();
      await settle();
      expect(p.text('.copy-status')).toBe('Link copied.');
      const c = await openPage('#/card/v1/4-1234132423');
      expect(c.text('h1')).toBe('Their card');
    }
    // The app never defines `track` itself.
    noTrack();
    await openPage('#/card/v1/4-1234132423');
    expect((window as unknown as { hintwise?: { track?: unknown } }).hintwise?.track).toBeUndefined();
  });
});

describe('the DOMContentLoaded gate and sendEvent (AC-33)', () => {
  function fakeDocument(readyState: DocumentReadyState) {
    let listener: (() => void) | null = null;
    const doc: DocumentLike = {
      readyState,
      addEventListener: (_type, l) => {
        listener = l;
      },
    };
    return { doc, fire: () => listener?.() };
  }

  it('while the module runs (readyState "interactive" or "loading"), work waits for the event, in order, once', () => {
    for (const state of ['interactive', 'loading'] as const) {
      const { doc, fire } = fakeDocument(state);
      const gate = contentLoadedGate(doc);
      const done: number[] = [];
      gate(() => done.push(1));
      gate(() => done.push(2));
      expect(done).toEqual([]);
      fire();
      expect(done).toEqual([1, 2]);
      gate(() => done.push(3));
      expect(done).toEqual([1, 2, 3]);
    }
  });

  it('after the event ("complete"), work runs at once', () => {
    const { doc } = fakeDocument('complete');
    const done: number[] = [];
    contentLoadedGate(doc)(() => done.push(1));
    expect(done).toEqual([1]);
  });

  it('sendEvent copies the props, so the tracker keeps no reference to the app\'s objects', () => {
    const got: unknown[] = [];
    const win = { hintwise: { track: (_: string, p: unknown) => got.push(p) } } as unknown as Window;
    const props = { wires: 4 };
    sendEvent(win, { name: 'hole_solved', props });
    expect(got).toEqual([{ wires: 4 }]);
    expect(got[0]).not.toBe(props);
  });
});

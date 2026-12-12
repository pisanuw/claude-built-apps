// @vitest-environment jsdom
/**
 * Milestone 7 on the page, under jsdom: "Start from" as one pull-down (CR-5, AC-84) and the turning view's size
 * (CR-4, AC-83 (b), (c)). The turning view's place on the page and its loading are test/m4-app.test.ts's (AC-80 and
 * AC-83 on the page); what a browser lays out is e2e/m7.spec.ts's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../src/core/limits';
import { brickText, tileGreedy } from '../src/core/tiling';
import { parseLayerText } from '../src/core/layer-text';
import type { Model } from '../src/core/model';
import { SAMPLES, sampleNamed } from '../src/samples';
import { mountAboutView } from '../src/ui/about-view';
import { mountApp, UNDO, type AppOptions } from '../src/ui/app';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { isKey, KEY_TABLE, KEYS, keyWords } from '../src/ui/keys';
import { startFromText, STATES } from '../src/ui/states';
import { MAX_WIDTH, MIN_HEIGHT, MIN_WIDTH, sizeCanvas, turnFrame, turnSize } from '../src/ui/turn-frame';
import { fakeCtx, memoryStorage, settle } from './m5-fakes';

const modelOf = (name: string) => (parseLayerText(sampleNamed(name)!.text) as { ok: true; model: Model }).model;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const toggle = () => document.getElementById('start-toggle') as HTMLButtonElement;
const section = () => document.querySelector('section.start') as HTMLElement;
const listEl = () => document.getElementById(toggle().getAttribute('aria-controls')!) as HTMLElement;
const sampleButton = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.samples button')].find((b) => b.textContent === name)!;
const choice = (name: string) => [...listEl().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const isOpen = () => toggle().getAttribute('aria-expanded') === 'true';
const key = (target: Element, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};

let root: HTMLElement;
let storage: ReturnType<typeof memoryStorage>;
let scrolls: number;

function mount(opts: AppOptions = {}) {
  return mountApp(root, {
    download: () => undefined,
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage),
    reducedMotion: () => true,
    track: () => undefined,
    loadTurnView: () => new Promise(() => undefined),
    account: null,
    tabStorage: null,
    ...opts,
  });
}

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  storage = memoryStorage();
  scrolls = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  // The results heading is "out of view" in jsdom (a zero box at 0 is inside; make it below the screen).
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return (this.id === 'results-heading' ? { top: 2000, bottom: 2030, left: 0, right: 10, width: 10, height: 30, x: 0, y: 2000 } : { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }) as DOMRect;
  });
  Element.prototype.scrollIntoView = function (this: Element) {
    if (this.id === 'results-heading') scrolls += 1;
  };
  window.location.hash = '';
  await settle();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-84 (a), (b): "Start from" is one disclosure button over the list of the existing buttons', () => {
  it('a <button aria-expanded aria-controls> labelled "Start from", closed by default; no <select> in the section', () => {
    mount();
    const b = toggle();
    expect(b.tagName).toBe('BUTTON');
    expect(b.type).toBe('button');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(listEl().id).toBe('start-list');
    expect(section().contains(listEl())).toBe(true);
    expect(b.textContent!.startsWith('Start from')).toBe(true);
    // The heading is the button, so the section is named by it.
    expect(section().getAttribute('aria-labelledby')).toBe('start-heading');
    expect(b.parentElement!.id).toBe('start-heading');
    expect(section().classList.contains('open')).toBe(false);
    expect(section().querySelectorAll('select')).toHaveLength(0);
  });

  it('the list holds the six samples, each with its line of description, then "Open a .vox file", "Open a picture" and "Draw", and the drop hint', () => {
    mount();
    const names = [...listEl().querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toEqual([...SAMPLES.map((s) => s.name), 'Open a .vox file', 'Open a picture', 'Draw']);
    for (const s of SAMPLES) {
      const id = sampleButton(s.name).getAttribute('aria-describedby')!;
      expect(document.getElementById(id)!.textContent, s.name).toBe(s.description);
      expect(sampleButton(s.name).getAttribute('aria-pressed')).toBe('false');
    }
    expect(listEl().textContent).toContain('You can also drop a .vox file or a PNG or JPEG picture on the page.');
  });
});

describe('AC-84 (f): Enter or Space (a click) opens and closes it, and Escape closes it and gives the focus back', () => {
  it('a press opens it and another closes it; Escape from inside the list closes it and focuses the button', () => {
    mount();
    toggle().click();
    expect(isOpen()).toBe(true);
    expect(section().classList.contains('open')).toBe(true);
    toggle().click();
    expect(isOpen()).toBe(false);
    toggle().click();
    sampleButton('Mushroom').focus();
    const e = key(sampleButton('Mushroom'), 'Escape');
    expect(e.defaultPrevented).toBe(true);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(toggle());
    // Escape on the button with the list open closes it too.
    toggle().click();
    key(toggle(), 'Escape');
    expect(isOpen()).toBe(false);
  });

  it('closed, Escape does nothing (the key is left to the page), and another key does not close an open list', () => {
    mount();
    expect(key(toggle(), 'Escape').defaultPrevented).toBe(false);
    toggle().click();
    key(choice('Draw'), 'a');
    key(choice('Draw'), 'Enter');
    expect(isOpen()).toBe(true);
  });

  it('Escape is in the one key table, and the About page lists it from there in the same words (AC-75)', () => {
    expect(KEYS.startClose.keys).toEqual(['Escape']);
    expect(isKey('startClose', { key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false })).toBe(true);
    const row = KEY_TABLE.find((r) => r.keys.includes('Escape'))!;
    expect(keyWords(row)).toBe('Escape');
    const about = mountAboutView();
    const rows = [...about.querySelectorAll('table.about-keys tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    expect(rows).toContainEqual([row.where, 'Escape', row.does]);
  });
});

describe('AC-84 (d), (e): what the closed button says, and a pick from the list', () => {
  it('a pick closes the list, does everything AC-81 says, names the sample on the button and leaves the focus there (D-26 amended, D-112)', () => {
    const app = mount();
    expect(text('#start-toggle')).toBe(STATES.startFrom.none);
    toggle().click();
    sampleButton('Arch').focus();
    sampleButton('Arch').click();
    expect(isOpen()).toBe(false);
    expect(text('#start-toggle')).toBe(startFromText('Arch'));
    expect(text('#start-toggle')).toBe('Start from: Arch');
    expect(document.activeElement).toBe(toggle());
    expect(app.state().bricks).toEqual(tileGreedy(modelOf('Arch')));
    expect(text('#results-status')).toBe('Arch: made 10 bricks. Holds together.');
    expect(sampleButton('Arch').getAttribute('aria-pressed')).toBe('true');
    expect(scrolls).toBe(1);
    // One change: one Undo goes back to nothing, and the button to its neutral words.
    expect(app.history().undo).toBe(1);
    [...document.querySelectorAll('button')].find((b) => b.textContent === UNDO)!.click();
    expect(app.state().model).toBeNull();
    expect(text('#start-toggle')).toBe(STATES.startFrom.none);
  });

  it('names the sample exactly while the model is its layer text unchanged: an edit takes the name away, Undo brings it back', () => {
    mount();
    sampleButton('Pyramid').click();
    expect(text('#start-toggle')).toBe('Start from: Pyramid');
    const box = document.getElementById('layer-text') as HTMLTextAreaElement;
    box.value = `${box.value}# a note\n`;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(text('#start-toggle')).toBe(STATES.startFrom.none);
    [...document.querySelectorAll('button')].find((b) => b.textContent === UNDO)!.click();
    expect(text('#start-toggle')).toBe('Start from: Pyramid');
  });

  it('after the route #/sample/<name>', () => {
    window.location.hash = '#/sample/letter-f';
    mount();
    expect(text('#start-toggle')).toBe('Start from: Letter F');
    expect(isOpen()).toBe(false);
  });

  it('after a restored draft of a sample (with its bricks), and not for a draft of another model', () => {
    const m = sampleNamed('Mushroom')!;
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: m.text, bricks: brickText(tileGreedy(modelOf('Mushroom'))), settings: {}, name: 'Mushroom', source: 'sample', sampleId: 'mushroom', row: null, at: 1 }));
    mount();
    expect(text('#start-toggle')).toBe('Start from: Mushroom');
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'layer 0\n11\n', bricks: null, settings: {}, name: 'Mine', source: 'drawn', sampleId: 'mushroom', row: null, at: 1 }));
    mount();
    expect(text('#start-toggle')).toBe(STATES.startFrom.none);
  });

  it('"Open a .vox file" and "Open a picture" close the list and open the file dialog; "Draw" closes it and takes the focus to the grid', () => {
    mount();
    const clicks: string[] = [];
    for (const id of ['open-vox', 'open-picture']) document.getElementById(id)!.addEventListener('click', () => clicks.push(id));
    toggle().click();
    choice('Open a .vox file').click();
    expect(clicks).toEqual(['open-vox']);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(toggle());
    toggle().click();
    choice('Open a picture').click();
    expect(clicks).toEqual(['open-vox', 'open-picture']);
    expect(isOpen()).toBe(false);
    toggle().click();
    choice('Draw').click();
    expect(isOpen()).toBe(false);
    expect(document.activeElement?.id).toBe('draw-grid');
  });

  it('a file dropped on the page closes the list too, and leaves the focus where it is (R7.1-4); a drop with no file leaves it open', async () => {
    const app = mount();
    const drop = (files: unknown[]) => {
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files } });
      document.body.dispatchEvent(e);
    };
    toggle().click();
    sampleButton('Arch').focus();
    drop([]);
    expect(isOpen()).toBe(true);
    drop([{ name: 'x.vox', size: 14, arrayBuffer: async () => new TextEncoder().encode('not a vox file').buffer }]);
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(sampleButton('Arch'));
    await app.settled();
    expect(text('#model-status')).toBe(`This file is not a .vox file, a PNG or a JPEG. ${STATES.workspace.unchanged}`);
  });
});

describe('AC-83 (b), (c): the turning view\'s size (D-111)', () => {
  it('as wide as its box, 0.72 of that high, never above limits.json\'s cap nor half the window', () => {
    expect(LIMITS.turnMaxHeight).toBeLessThanOrEqual(420);
    // 1280 x 800: the right-hand column, about 710 px, is capped by limits.json.
    expect(turnSize(710, 800)).toEqual({ width: 710, height: LIMITS.turnMaxHeight });
    // 375 x 812: about 309 px wide, 0.72 of it, under half the screen (406).
    expect(turnSize(309, 812)).toEqual({ width: 309, height: 222 });
    expect(turnSize(309, 812).height).toBeLessThanOrEqual(406);
    // A phone on its side: half of the window wins.
    expect(turnSize(750, 375)).toEqual({ width: 720, height: 187 });
    // No window height known: the cap alone; narrow boxes keep the least sizes.
    expect(turnSize(500, null)).toEqual({ width: 500, height: 360 });
    expect(turnSize(40, 100)).toEqual({ width: MIN_WIDTH, height: MIN_HEIGHT });
    expect(turnSize(2000, 2000).width).toBe(MAX_WIDTH);
    // The cap is read from where it is given.
    expect(turnSize(710, 800, 300).height).toBe(300);
  });

  it('the frame takes that size at once; sizing it again at the same width changes nothing', () => {
    const f = turnFrame({ w: 8, d: 2, h: 6 }, 10, false);
    expect(sizeCanvas(f.canvas, 710, 800)).toBe(true);
    expect([f.canvas.width, f.canvas.height]).toEqual([710, LIMITS.turnMaxHeight]);
    expect(sizeCanvas(f.canvas, 710, 800)).toBe(false);
    expect(f.pause.textContent).toBe('Pause');
    expect(f.pause.disabled).toBe(true);
    expect(f.desc.textContent).toBe('8 wide, 2 deep, 6 layers, 10 bricks');
    // Canvas first, then "Pause", so they come first in the order of tab stops (AC-70).
    const order = [...f.element.querySelectorAll('canvas, button, p')].map((e) => e.className);
    expect(order).toEqual(['turn-canvas', 'canvas-error', 'turn-pause', 'turn-desc', 'hint']);
    expect(turnFrame({ w: 1, d: 1, h: 1 }, 1, true).pause.textContent).toBe('Turn');
  });
});

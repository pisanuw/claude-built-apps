// @vitest-environment jsdom
/**
 * Milestone 3 on the page, under jsdom: the summary card (AC-44), the flags
 * and their list (AC-36), "Add supports" (AC-37), the tabs and the Steps tab
 * (AC-40, AC-42), the print list (AC-41), and the findings carried from
 * milestone 2's review (R2.1-1, R2.1-2, R2.1-6, R2.1-8, R2.1-9). What needs
 * a real browser (pixels, print styles) is e2e/m3.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLayerText, serializeLayerText } from '../src/core/layer-text';
import { FALLS_COMMENT } from '../src/core/ldraw';
import { LIMITS } from '../src/core/limits';
import { emptyModel, filledCount, type Model } from '../src/core/model';
import { PICTURE_SENTENCES } from '../src/core/picture';
import { brickText, tileGreedy, type Brick } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { flagsOf, LDRAW_BUTTON, MAKE_BRICKS, mountApp, REDO, UNDO, type AppOptions, type DecodedPicture, type FileLike } from '../src/ui/app';
import { FLAG_RED } from '../src/ui/contrast';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { CHECK, flagText, NOTHING_TO_COPY, STATES } from '../src/ui/states';
import { startsLayer } from '../src/ui/steps-view';
import { checkModel } from '../src/core/stability';
import { brick } from './helpers';
import { pngHeader } from './vox-writer';

/** A context that records strokes by colour, per canvas. */
const strokes = new Map<HTMLCanvasElement, string[]>();
function fakeCtx(canvas: HTMLCanvasElement) {
  const noop = () => undefined;
  const list: string[] = [];
  strokes.set(canvas, list);
  const ctx = {
    canvas,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    setTransform: noop,
    fillRect: noop,
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    fill: noop,
    stroke: () => list.push(ctx.strokeStyle),
    ellipse: noop,
    arc: noop,
    save: noop,
    restore: noop,
    rect: noop,
    clip: noop,
    setLineDash: noop,
    fillText: noop,
  };
  return ctx;
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

const modelOf = (name: string) => (parseLayerText(sampleNamed(name)!.text) as { ok: true; model: Model }).model;
const buttons = (scope: ParentNode = document) => [...scope.querySelectorAll('button')];
const button = (name: string, scope: ParentNode = document) => buttons(scope).find((b) => b.textContent === name) as HTMLButtonElement;
const sampleButton = (name: string) => [...document.querySelectorAll('.samples button')].find((b) => b.textContent === name) as HTMLButtonElement;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const tab = (name: string) => [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name) as HTMLButtonElement;
const textBox = () => document.getElementById('layer-text') as HTMLTextAreaElement;
const type = (value: string) => {
  textBox().value = value;
  textBox().dispatchEvent(new Event('input', { bubbles: true }));
};
const key = (target: EventTarget, k: string) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(e);
  return e;
};
const file = (name: string, bytes: Uint8Array, size = bytes.length): FileLike => ({ name, size, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer });
const choose = (inputId: string, f: FileLike) => {
  const input = document.getElementById(inputId) as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [f], configurable: true });
  input.dispatchEvent(new Event('change'));
};
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

let root: HTMLElement;
let storage: Storage;
let downloads: { file: string; text: string }[];

/** The turning view's chunk never arrives: since CR-4 every result loads it, and these steps are not about it (AC-83, e2e/m4.spec.ts). */
const NO_TURN_VIEW = () => new Promise<never>(() => undefined);

function mount(opts: AppOptions = {}) {
  return mountApp(root, {
    download: (f, _t, s) => downloads.push({ file: f, text: s }),
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage),
    reducedMotion: () => true,
    track: () => undefined,
    loadTurnView: NO_TURN_VIEW,
    ...opts,
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  storage = memoryStorage();
  downloads = [];
  strokes.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-44: the summary card', () => {
  it('shows the verdict in words, the numbers and "What this checks" with its exact text; the status names the verdict', () => {
    mount();
    sampleButton('Floating bit').click();
    expect(text('#results-status')).toBe('Floating bit: made 4 bricks. Will fall.');
    const card = document.querySelector('.summary-card') as HTMLElement;
    expect(card.hidden).toBe(false);
    expect(text('.summary-card .verdict')).toBe('Will fall');
    const numbers = [...card.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    const c = checkModel(modelOf('Floating bit'), tileGreedy(modelOf('Floating bit')));
    expect(numbers).toEqual([
      ['Bricks', '4'],
      ['Pieces', '2'],
      ['Floating', '1'],
      ['Hung', '0'],
      ['Weak joins', '0'],
      ['Stacked seams', String(c.alignedSeams)],
    ]);
    expect(text('.what-this-checks summary')).toBe('What this checks');
    expect(text('.what-this-checks p')).toBe('It checks how the bricks connect, stud to stud. It does not know weight, how hard studs grip, or glue. Treat it as a guide, not a guarantee.');
    expect(CHECK.disclosure).toBe(text('.what-this-checks p'));
    // Another model: another verdict, and no "Add supports".
    sampleButton('Pyramid').click();
    expect(text('.summary-card .verdict')).toBe('Holds together');
    expect(button(CHECK.addSupports, card)).toBeUndefined();
    sampleButton('Mushroom').click();
    expect(text('.summary-card .verdict')).toBe('Holds, with notes');
    // No bricks: no card.
    type('layer 0\n1\n');
    expect(card.hidden).toBe(true);
  });
});

describe('AC-36: the flags in both views, with a legend and a list', () => {
  it('lists every flagged brick with a "Show" button that moves the layer view to it and focuses the canvas', () => {
    mount();
    sampleButton('Mushroom').click();
    tab('3D').click();
    const items = [...document.querySelectorAll('.flag-list li span')].map((s) => s.textContent);
    expect(items).toEqual(['Hung: layer 4, x 1 to 2, y 1 to 6, 2x6', 'Hung: layer 4, x 5 to 6, y 1 to 6, 2x6', 'Hung: layer 5, x 2, y 3 to 5, 1x3', 'Hung: layer 5, x 5, y 3 to 5, 1x3']);
    const show = [...document.querySelectorAll<HTMLButtonElement>('.flag-list button')];
    expect(show.map((b) => b.textContent)).toEqual(['Show', 'Show', 'Show', 'Show']);
    expect(document.getElementById(show[2].getAttribute('aria-describedby')!)?.textContent).toBe(items[2]);
    show[2].click();
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    expect((document.getElementById('panel-layers') as HTMLElement).hidden).toBe(false);
    expect(text('.layer-line')).toBe('Layer 5 of 5: 8 bricks');
    expect(document.activeElement).toBe(document.querySelector('.layer-canvas'));
    expect([...document.querySelectorAll('.flag-legend li')].map((li) => li.textContent)).toEqual(['Floating: a red hatch', 'Hung: a dashed outline', 'Weak join: a dot']);
  });

  it('with nothing flagged the list says "Nothing is floating, hanging or weak."; the flag words count from 1', () => {
    mount();
    sampleButton('Pyramid').click();
    expect(text('.checks .flag-none')).toBe('Nothing is floating, hanging or weak.');
    expect(document.querySelector('.flag-list')).toBeNull();
    expect(flagText('Floating', { layer: 3, x: 2, y: 1, w: 3, d: 1, kind: '1x3' })).toBe('Floating: layer 4, x 3 to 5, y 2, 1x3');
    expect(flagText('Weak join', { layer: 0, x: 0, y: 0, w: 1, d: 4, kind: '1x4' })).toBe('Weak join: layer 1, x 1, y 1 to 4, 1x4');
  });

  it('both views draw the flags: the floating brick\'s red hatch in the layer view and the 3D view; flags come from the check, one per brick', () => {
    mount();
    sampleButton('Floating bit').click();
    const layer = document.querySelector('.layer-canvas') as HTMLCanvasElement;
    const iso = document.querySelector('.iso-canvas') as HTMLCanvasElement;
    expect(strokes.get(iso)).toContain(FLAG_RED);
    expect(strokes.get(layer)).not.toContain(FLAG_RED);
    const up = button('Layer up', document.querySelector('.layer-view')!);
    for (let i = 0; i < 4; i += 1) up.click();
    expect(text('.layer-line')).toBe('Layer 5 of 5: 1 brick');
    expect(strokes.get(layer)).toContain(FLAG_RED);
    const bricks = tileGreedy(modelOf('Floating bit'));
    expect(flagsOf(checkModel(modelOf('Floating bit'), bricks))).toEqual([null, null, null, 'floating']);
    expect(flagsOf(checkModel(emptyModel(1, 1, 1), [brick(0, 0, 0, 1, 1), brick(0, 0, 1, 4, 1)]))).toEqual([null, 'weak']);
  });
});

describe('AC-37: "Add supports" on the page', () => {
  it('shows when something floats; adds the columns, says "Added 4 cells under 1 piece.", and Undo restores the model and its bricks', async () => {
    const app = mount();
    sampleButton('Floating bit').click();
    const before = app.page();
    button(CHECK.addSupports, document.querySelector('.summary-card')!).click();
    // The words come first, and the work after the page has painted them (m3's Suggestion 4).
    expect(text('#results-status')).toBe(STATES.results.supporting);
    expect(app.page()).toBe(before);
    await app.settled();
    expect(text('#results-status')).toBe('Added 4 cells under 1 piece. Holds, with notes.');
    const m = app.state().model!;
    expect(filledCount(m)).toBe(20);
    expect(brickText(app.state().bricks!)).toBe(brickText(tileGreedy(m)));
    expect(textBox().value).toBe(serializeLayerText(m));
    // It is no longer the sample, and nothing floats: no button, no warning.
    expect(sampleButton('Floating bit').getAttribute('aria-pressed')).toBe('false');
    expect(button(CHECK.addSupports)).toBeUndefined();
    expect((document.querySelector('.fall-warning') as HTMLElement).hidden).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('results-heading'));
    // One step.
    button(UNDO).click();
    expect(app.page()).toBe(before);
    expect(text('#results-status')).toBe('Floating bit: made 4 bricks. Will fall.');
    button(REDO).click();
    expect(filledCount(app.state().model!)).toBe(20);
  });

  it('after a layout that is not the greedy one ("Improve the layout", M4; here a kept draft) it adds "The bricks were made again from scratch."', async () => {
    // A floating 1x2 on layer 1, beside a 1x1 tower: kept as two 1x1 bricks instead of the greedy 1x2.
    const text0 = 'layer 0\n1...\nlayer 1\n1.22\n';
    const r = parseLayerText(text0);
    if (!r.ok) throw new Error(r.error.message);
    const bricks: Brick[] = [brick(0, 0, 0, 1, 1, 1), brick(0, 0, 1, 1, 1, 1), brick(2, 0, 1, 1, 1, 2), brick(3, 0, 1, 1, 1, 2)];
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: text0, bricks: brickText(bricks), settings: {}, name: 'Kept', source: 'drawn', sampleId: null, at: 1 }));
    const app = mount();
    expect(brickText(app.state().bricks!)).toBe(brickText(bricks));
    button(CHECK.addSupports, document.querySelector('.summary-card')!).click();
    await app.settled();
    expect(text('#results-status')).toBe('Added 1 cell under 1 piece. The bricks were made again from scratch. Holds, with notes.');
    // The greedy layout of the same model gives no such sentence.
    sampleButton('Floating bit').click();
    button(CHECK.addSupports, document.querySelector('.summary-card')!).click();
    await app.settled();
    expect(text('#results-status')).not.toContain(CHECK.fromScratch);
  });

  it('a model whose supports would pass the cell limit is refused with the sentence, and nothing changes', async () => {
    // Three full layers on the ground (6,912 cells) and 1,050 cells floating on layer 48: the first column, 44 cells, passes 8,000.
    const m = emptyModel(48, 48, 48);
    for (let k = 0; k < 3 * 48 * 48; k += 1) m.cells[k] = 3;
    for (let k = 0; k < 1050; k += 1) m.cells[47 * 48 * 48 + k] = 5;
    const app = mount();
    type(serializeLayerText(m));
    button(MAKE_BRICKS).click();
    await app.settled();
    const before = app.page();
    button(CHECK.addSupports, document.querySelector('.summary-card')!).click();
    await app.settled();
    expect(text('#results-status')).toBe('The supports would make the model bigger than the limit.');
    expect(app.page()).toBe(before);
  });
});

describe('AC-40, AC-42: the tabs and the Steps tab', () => {
  it('four tabs; one is selected and its panel shown; Left, Right, Home and End move between them', () => {
    mount();
    sampleButton('Pyramid').click();
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((t) => [t.textContent, t.getAttribute('aria-selected'), t.tabIndex])).toEqual([
      ['Layers', 'true', 0],
      ['3D', 'false', -1],
      ['Steps', 'false', -1],
      ['Parts', 'false', -1],
    ]);
    const list = document.querySelector('[role="tablist"]')!;
    key(list, 'ArrowRight');
    expect(document.activeElement).toBe(tab('3D'));
    expect((document.getElementById('panel-3d') as HTMLElement).hidden).toBe(false);
    expect((document.getElementById('panel-layers') as HTMLElement).hidden).toBe(true);
    key(list, 'End');
    expect(tab('Parts').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('#panel-parts table.parts')).not.toBeNull();
    key(list, 'ArrowRight');
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    key(list, 'ArrowLeft');
    expect(tab('Parts').getAttribute('aria-selected')).toBe('true');
    key(list, 'Home');
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    expect(key(list, 'x').defaultPrevented).toBe(false);
    // The panels are named by their tabs.
    expect(document.getElementById('panel-steps')?.getAttribute('aria-labelledby')).toBe('tab-steps');
  });

  it('"Step 1 of 7", Previous and Next, the keys, the step list and the live region; the views of the step', () => {
    mount();
    sampleButton('Mushroom').click();
    tab('Steps').click();
    const view = document.querySelector('.steps-view') as HTMLElement;
    expect(text('.step-count')).toBe('Step 1 of 7');
    expect(text('.step-live')).toBe('Step 1 of 7: Layer 1. Add 1 x Brick 2 x 2 white.');
    expect(document.querySelector('.step-live')?.getAttribute('aria-live')).toBe('polite');
    expect(text('.step-add')).toBe('Add: 1 x Brick 2 x 2 white');
    expect(button('Previous').disabled).toBe(true);
    button('Next').click();
    expect(text('.step-count')).toBe('Step 2 of 7');
    key(view, 'End');
    expect(text('.step-live')).toBe('Step 7 of 7: Hanging bricks. Add 2 x Brick 1 x 3 red.');
    expect(button('Next').disabled).toBe(true);
    key(view, 'ArrowLeft');
    expect(text('.step-count')).toBe('Step 6 of 7');
    key(view, 'Home');
    expect(text('.step-count')).toBe('Step 1 of 7');
    key(view, 'ArrowRight');
    expect(text('.step-count')).toBe('Step 2 of 7');
    // The step list: seven buttons, the current one marked.
    const items = [...document.querySelectorAll<HTMLButtonElement>('.step-list button')];
    expect(items.map((b) => b.textContent)).toEqual([
      'Step 1 of 7: Layer 1',
      'Step 2 of 7: Layer 2',
      'Step 3 of 7: Layer 3',
      'Step 4 of 7: Layer 4',
      'Step 5 of 7: Layer 5',
      'Step 6 of 7: Hanging bricks',
      'Step 7 of 7: Hanging bricks',
    ]);
    expect(items[1].getAttribute('aria-current')).toBe('step');
    items[4].click();
    expect(text('.step-count')).toBe('Step 5 of 7');
    expect(items.filter((b) => b.hasAttribute('aria-current'))).toEqual([items[4]]);
    // The layer drawing's name and the isometric view of the model built so far (steps 1 to 5: 3 + 1 + 6 bricks).
    expect(document.querySelector('.step-canvas')?.getAttribute('aria-label')).toBe('Step 5 of 7: layer 5 seen from above with north at the top, the new bricks numbered');
    expect(text('.step-iso-desc')).toBe('6 wide, 6 deep, 5 layers, 10 bricks');
    expect(document.querySelector('.step-iso-canvas')?.getAttribute('aria-label')).toBe('The model as built up to step 5, in 3D, seen from the south-west');
    // Left and Right on the step's 3D view turn it and leave the step alone.
    const iso = document.querySelector('.step-iso-canvas') as HTMLCanvasElement;
    key(iso, 'ArrowRight');
    expect(text('.step-count')).toBe('Step 5 of 7');
    expect(iso.getAttribute('aria-label')).toBe('The model as built up to step 5, in 3D, seen from the south-east');
    // Keys in a list box are the list's own.
    key(view.querySelector('select')!, 'ArrowRight');
    expect(text('.step-count')).toBe('Step 5 of 7');
    // Another tab: the Steps view goes; back: it opens at the step the builder was on (R3.1-2).
    tab('Parts').click();
    expect(document.querySelector('.steps-view')).toBeNull();
    tab('Steps').click();
    expect(text('.step-count')).toBe('Step 5 of 7');
  });

  it('R3.1-2: the step is kept across another tab and a flag\'s "Show"; new bricks start at step 1, and so does the first opening', async () => {
    const app = mount();
    sampleButton('Mushroom').click();
    tab('Steps').click();
    // The nearest case the old code got right: the first opening is step 1.
    expect(text('.step-count')).toBe('Step 1 of 7');
    for (let i = 0; i < 4; i += 1) button('Next').click();
    expect(text('.step-count')).toBe('Step 5 of 7');
    tab('Parts').click();
    tab('Steps').click();
    expect(text('.step-count')).toBe('Step 5 of 7');
    expect(text('.step-live')).toBe('Step 5 of 7: Layer 5. Add 1 x Brick 1 x 4 red, 1 x Brick 1 x 2 red, 2 x Brick 1 x 1 red, 2 x Brick 1 x 1 white.');
    // Another form: a flag's "Show" takes the builder to the Layers tab; back to Steps, the same step.
    (document.querySelector('.flag-list button') as HTMLButtonElement).click();
    expect(tab('Layers').getAttribute('aria-selected')).toBe('true');
    tab('Steps').click();
    expect(text('.step-count')).toBe('Step 5 of 7');
    // New bricks (another sample, or Make bricks again): step 1.
    sampleButton('Pyramid').click();
    expect(text('.step-count')).toBe('Step 1 of 4');
    button('Next').click();
    expect(text('.step-count')).toBe('Step 2 of 4');
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('.step-count')).toBe('Step 1 of 4');
  });

  it('R3.1-4, R3.2-1: Previous or Next that disables itself while focused hands the focus to the step drawing; the keys still work', () => {
    mount();
    sampleButton('Mushroom').click();
    tab('Steps').click();
    const view = document.querySelector('.steps-view') as HTMLElement;
    const canvas = document.querySelector('.step-canvas') as HTMLCanvasElement;
    // The nearest case: Next from step 1 stays enabled and keeps the focus.
    button('Next').focus();
    button('Next').click();
    expect(text('.step-count')).toBe('Step 2 of 7');
    expect(document.activeElement).toBe(button('Next'));
    // Previous on step 2: it disables itself; the focus goes to the step drawing, never to the page, and Right still moves on.
    // The drawing already has the new step's name when it takes the focus (declined candidate of round 3, done anyway).
    const named: (string | null)[] = [];
    canvas.addEventListener('focus', () => named.push(canvas.getAttribute('aria-label')));
    button('Previous').focus();
    button('Previous').click();
    expect(text('.step-count')).toBe('Step 1 of 7');
    expect(named).toEqual(['Step 1 of 7: layer 1 seen from above with north at the top, the new bricks numbered']);
    expect(button('Previous').disabled).toBe(true);
    expect(document.activeElement).toBe(canvas);
    key(document.activeElement!, 'ArrowRight');
    expect(text('.step-count')).toBe('Step 2 of 7');
    // The other end: Next on step 6 hands the focus to the drawing; Left goes back.
    key(view, 'End');
    key(view, 'ArrowLeft');
    button('Next').focus();
    button('Next').click();
    expect(text('.step-count')).toBe('Step 7 of 7');
    expect(document.activeElement).toBe(canvas);
    key(document.activeElement!, 'ArrowLeft');
    expect(text('.step-count')).toBe('Step 6 of 7');
    // Another form: End typed while Next has the focus does the same.
    button('Next').focus();
    key(document.activeElement!, 'End');
    expect(text('.step-count')).toBe('Step 7 of 7');
    expect(document.activeElement).toBe(canvas);
  });

  it('R3.2-1: Enter held on Previous from step 4 stops at step 1, and on Next stops at the last step; it never steps back the other way', () => {
    mount();
    sampleButton('Mushroom').click();
    tab('Steps').click();
    /** Enter on the focused element: a button that is enabled is pressed; on anything else Enter does nothing here. */
    const enter = () => {
      const t = document.activeElement as HTMLElement;
      const e = key(t, 'Enter');
      if (!e.defaultPrevented && t instanceof HTMLButtonElement && !t.disabled) t.click();
    };
    for (let i = 0; i < 3; i += 1) button('Next').click();
    expect(text('.step-count')).toBe('Step 4 of 7');
    button('Previous').focus();
    for (let i = 0; i < 13; i += 1) enter();
    expect(text('.step-count')).toBe('Step 1 of 7');
    button('Next').focus();
    for (let i = 0; i < 13; i += 1) enter();
    expect(text('.step-count')).toBe('Step 7 of 7');
    // The keys still move the step afterwards.
    key(document.activeElement!, 'ArrowLeft');
    expect(text('.step-count')).toBe('Step 6 of 7');
    key(document.activeElement!, 'Home');
    expect(text('.step-count')).toBe('Step 1 of 7');
  });

  it('R3.1-4: with one step both buttons are disabled from the start, and a step list button keeps its focus', () => {
    const app = mount();
    type('layer 0\n11\n');
    button(MAKE_BRICKS).click();
    return app.settled().then(() => {
      tab('Steps').click();
      expect(text('.step-count')).toBe('Step 1 of 1');
      expect([button('Previous').disabled, button('Next').disabled]).toEqual([true, true]);
      // A step list click re-shows the step while the list's button has the focus: the focus stays there.
      const item = document.querySelector('.step-list button') as HTMLButtonElement;
      item.focus();
      item.click();
      expect(document.activeElement).toBe(item);
    });
  });

  it('with a floating brick: no steps, the sentence and "Add supports"; the warning above the downloads; the parts list and downloads still work', async () => {
    const app = mount();
    sampleButton('Floating bit').click();
    tab('Steps').click();
    expect(document.querySelector('.steps-view')).toBeNull();
    expect(text('#panel-steps .steps-error')).toBe('This model has floating pieces. Add supports first.');
    const warning = document.querySelector('.fall-warning') as HTMLElement;
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toBe('This model has floating pieces and will fall.');
    expect(warning.compareDocumentPosition(document.querySelector('.downloads')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('table.parts tfoot td')?.textContent).toBe('4');
    button(LDRAW_BUTTON).click();
    expect(downloads[0].text.split('\r\n')[3]).toBe(FALLS_COMMENT);
    // "Add supports" from the Steps tab: the steps appear.
    button(CHECK.addSupports, document.getElementById('panel-steps')!).click();
    await app.settled();
    expect(app.state().model).not.toBeNull();
    expect(text('.step-count')).toMatch(/^Step 1 of \d+$/);
    expect(warning.hidden).toBe(true);
  });

  it('with no bricks made, the Steps tab says "Make bricks first to see the steps."', async () => {
    const app = mount();
    type('layer 0\n11\n');
    tab('Steps').click();
    expect(text('#panel-steps')).toBe(STATES.steps.empty);
    expect((document.getElementById('result') as HTMLElement).hidden).toBe(false);
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('.step-count')).toBe('Step 1 of 1');
  });
});

describe('AC-41: the print list', () => {
  it('lists every step with its number, layer and parts, a new layer marked for a page break, and draws the pictures when the page is about to print', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    const app = mount();
    // A layer of 36 single bricks (three steps of 12) under a layer of one: only the step of layer 2 starts a page.
    const layer0 = Array.from({ length: 5 }, (_, r) => (r % 2 === 0 ? '1.1.1.1.1.1.1.1.1.1.1.1' : '.......................')).join('\n');
    type(`layer 0\n${layer0}\nlayer 1\n1......................\n.......................\n.......................\n.......................\n.......................\n`);
    button(MAKE_BRICKS).click();
    await app.settled();
    {
      tab('Steps').click();
      const steps = [...document.querySelectorAll('.print-step')];
      expect(steps.map((s) => s.querySelector('h3')?.textContent)).toEqual(['Step 1 of 4', 'Step 2 of 4', 'Step 3 of 4', 'Step 4 of 4']);
      expect(steps.map((s) => s.classList.contains('new-layer'))).toEqual([false, false, false, true]);
      expect(steps[3].textContent).toContain('Layer 2');
      expect(steps[0].textContent).toContain('Add: 12 x Brick 1 x 1 black');
      expect(document.querySelectorAll('.print-drawing[src]')).toHaveLength(0);
      window.dispatchEvent(new Event('beforeprint'));
      expect(document.querySelectorAll('.print-drawing[src]')).toHaveLength(4);
      expect(startsLayer([{ layer: 3, hanging: false, bricks: [] }, { layer: 3, hanging: true, bricks: [] }], 1)).toBe(true);
    }
  });
});

describe('R2.1-1 and R2.1-8: a drag is one step, and only a drag that started with a recorded press joins it', () => {
  /** A pointer event on the drawing grid at cell (x, row), rows counted from the north; `w` is the model's width. */
  const ptrAt = (t: string, x: number, row: number, w: number) => {
    const g = document.getElementById('draw-grid') as HTMLCanvasElement;
    g.getBoundingClientRect = () => ({ left: 0, top: 0, width: g.width, height: g.height, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    const cell = (g.width - 4) / w;
    g.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: 2 + x * cell + cell / 2, clientY: 2 + row * cell + cell / 2, bubbles: true }), { pointerId: 1 }));
  };
  const grid = () => document.getElementById('draw-grid') as HTMLCanvasElement;

  it('a press and two moves are one History step (the case R2.1-8 found untested)', () => {
    const app = mount();
    ptrAt('pointerdown', 0, 0, 8);
    ptrAt('pointermove', 1, 0, 8);
    ptrAt('pointermove', 2, 0, 8);
    ptrAt('pointerup', 2, 0, 8);
    expect(filledCount(app.state().model!)).toBe(3);
    expect(app.history().undo).toBe(1);
    button(UNDO).click();
    expect(app.state().model).toBeNull();
  });

  it('a refused press does not start a drag: a later move onto a filled cell is not joined to the step before it', () => {
    const app = mount();
    // Exactly 8,000 cells: layers 1 to 3 full, 1,088 cells of layer 4 from its south row, layer 5 empty.
    const m = emptyModel(48, 48, 5);
    for (let k = 0; k < 8000; k += 1) m.cells[k] = 1;
    type(serializeLayerText(m));
    const typed = app.state().model;
    for (let i = 0; i < 4; i += 1) key(grid(), ']');
    // On layer 5, empty: the press would make 8,001 cells, so it is refused.
    ptrAt('pointerdown', 0, 47, 48);
    expect(app.state().model).toBe(typed);
    // Down to layer 4 and onto a filled black cell, which painting red would recolour without adding a cell.
    key(grid(), '[');
    ptrAt('pointermove', 1, 47, 48);
    expect(app.state().model).toBe(typed);
    // One Undo goes back to before the typing, the step before: nothing was joined to it.
    button(UNDO).click();
    expect(app.state().model).toBeNull();
    // The nearest case: a press that is not refused, then a move onto the next cell, recolours both as one step.
    button(REDO).click();
    ptrAt('pointerdown', 0, 47, 48);
    ptrAt('pointermove', 1, 47, 48);
    expect(app.state().model).not.toBe(typed);
    button(UNDO).click();
    expect(app.state().model).toBe(typed);
  });

  it('an Undo in the middle of a drag: the next move is a step of its own, and the redo list is cleared', () => {
    const app = mount();
    ptrAt('pointerdown', 0, 0, 8);
    expect(filledCount(app.state().model!)).toBe(1);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(app.state().model).toBeNull();
    expect(app.history()).toEqual({ undo: 0, redo: 1 });
    ptrAt('pointermove', 1, 0, 8);
    expect(app.history()).toEqual({ undo: 1, redo: 0 });
    expect(filledCount(app.state().model!)).toBe(1);
    button(UNDO).click();
    expect(app.state().model).toBeNull();
  });
});

describe('R2.1-2: a file refused after another was chosen stops the first one', () => {
  it('a picture still decoding is dropped when a later file is refused; the nearest case, a picture alone, is used', async () => {
    let decoded: (d: DecodedPicture) => void = () => undefined;
    const app = mount({ decodePicture: () => new Promise<DecodedPicture>((r) => (decoded = r)) });
    sampleButton('Pyramid').click();
    choose('open-picture', file('first.png', pngHeader(1, 8)));
    await tick();
    choose('open-vox', file('second.vox', new Uint8Array(4), 3_000_000));
    expect(text('#model-status')).toBe('The file is larger than 2 MB. Your current model is unchanged.');
    decoded({ w: 1, h: 8, rgba: new Uint8Array(32).fill(255) });
    await tick();
    expect(app.state().name).toBe('Pyramid');
    expect(text('#model-status')).toBe('The file is larger than 2 MB. Your current model is unchanged.');
    // Another form: the later file is read and refused (a damaged .vox).
    choose('open-picture', file('third.png', pngHeader(1, 8)));
    await tick();
    choose('open-vox', file('bad.vox', new Uint8Array([86, 79, 88, 32, 150, 0, 0, 0])));
    await tick();
    decoded({ w: 1, h: 8, rgba: new Uint8Array(32).fill(255) });
    await tick();
    expect(app.state().name).toBe('Pyramid');
    // The nearest case the old code got right: one picture, decoded late, is used.
    choose('open-picture', file('alone.png', pngHeader(1, 8)));
    await tick();
    decoded({ w: 1, h: 8, rgba: new Uint8Array(32).fill(255) });
    await app.settled();
    expect(app.state().name).toBe('alone');
  });
});

describe('R2.1-6: a refused picture setting goes back, and its sentence fits the setting', () => {
  it('"Dark is tall" that empties every column is unticked again, and the sentence says to try without it; then another setting works', async () => {
    const app = mount({ decodePicture: async () => ({ w: 2, h: 1, rgba: new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255]) }) });
    choose('open-picture', file('white.png', pngHeader(2, 1)));
    await app.settled();
    const before = app.page();
    const invert = document.getElementById('picture-invert') as HTMLInputElement;
    invert.checked = true;
    invert.dispatchEvent(new Event('change'));
    expect(app.page()).toBe(before);
    expect(invert.checked).toBe(false);
    expect(text('#model-status')).toBe(`${PICTURE_SENTENCES.emptyInverted} ${STATES.workspace.unchanged}`);
    expect(PICTURE_SENTENCES.emptyInverted).toBe('This picture makes no cells: every column is empty. Try without "Dark is tall".');
    // The next change reads the box as it now is, unticked, so it is not refused again.
    const levels = document.getElementById('picture-levels') as HTMLInputElement;
    levels.value = '4';
    levels.dispatchEvent(new Event('change'));
    expect(app.page().picture?.levels).toBe(4);
    expect(app.state().model!.h).toBe(4);
  });

  it('the nearest case: a black picture, not inverted, is refused with "Try "Dark is tall"."', async () => {
    const app = mount({ decodePicture: async () => ({ w: 1, h: 1, rgba: new Uint8Array([0, 0, 0, 255]) }) });
    choose('open-picture', file('black.png', pngHeader(1, 1)));
    await app.settled();
    expect(text('#model-status')).toBe(`${PICTURE_SENTENCES.empty} ${STATES.workspace.unchanged}`);
  });
});

describe('R2.1-9: "Copy as layer text" with no model', () => {
  it('says there is no model to copy and leaves the clipboard alone; with a model it copies', async () => {
    const copied: string[] = [];
    mount({ copyText: async (t) => void copied.push(t) });
    button('Copy as layer text').click();
    await tick();
    expect(copied).toEqual([]);
    expect(text('#editor-live')).toBe(NOTHING_TO_COPY);
    expect(NOTHING_TO_COPY).toBe('There is no model to copy.');
    sampleButton('Arch').click();
    button('Copy as layer text').click();
    await tick();
    expect(copied).toEqual([serializeLayerText(modelOf('Arch'))]);
  });
});

describe('R2.1-8: the draft reader refuses a stored value over its cap before reading it', () => {
  it('a value one character over the cap is not given back; one at the cap is', () => {
    const base = { v: 1, text: 'layer 0\n1\n', bricks: null, settings: {}, name: 'x', source: 'drawn', sampleId: null, at: 1 };
    const padded = (n: number) => {
      const s = JSON.stringify({ ...base, name: '' });
      return JSON.stringify({ ...base, name: 'x'.repeat(n - s.length) });
    };
    const store = new DraftStore(() => storage, () => 1, { ...LIMITS, maxDraftChars: 400 });
    storage.setItem(DRAFT_KEY, padded(400));
    expect(padded(400)).toHaveLength(400);
    expect(store.load(null)?.draft.text).toBe('layer 0\n1\n');
    storage.setItem(DRAFT_KEY, padded(401));
    expect(store.load(null)).toBeNull();
  });
});

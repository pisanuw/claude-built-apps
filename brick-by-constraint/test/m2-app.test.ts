// @vitest-environment jsdom
/**
 * Milestone 2 on the page, under jsdom: a sample is one click (AC-81), files
 * and pictures (AC-26), the draw editor on the page (AC-27), Undo and Redo of
 * the pair (AC-28), the draft (AC-29), the 3D view in the result (AC-30), the
 * limits from every way in (AC-31), and a result that replaces the one before
 * it (R1.1-1). What needs a real browser (the viewport, decoding a picture,
 * touch, the drawn colours) is the Playwright walkthrough's (e2e/m2.spec.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { limitMessage, parseLayerText, serializeLayerText } from '../src/core/layer-text';
import { LIMITS } from '../src/core/limits';
import { cellAt, filledCount, type Model } from '../src/core/model';
import { brickText, tileGreedy } from '../src/core/tiling';
import { SAMPLES, sampleNamed } from '../src/samples';
import {
  APPLY_TEXT,
  COPIED,
  COPY_FAILED,
  CSV_BUTTON,
  LDRAW_BUTTON,
  MAKE_BRICKS,
  mountApp,
  nameFromFile,
  NOT_A_FILE,
  REDO,
  START_OVER,
  START_OVER_NO,
  START_OVER_YES,
  UNDO,
  type AppOptions,
  type DecodedPicture,
  type FileLike,
  isTextField,
} from '../src/ui/app';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { STATES } from '../src/ui/states';
import { pngHeader, voxBytes } from './vox-writer';

function fakeCtx(canvas: HTMLCanvasElement) {
  const noop = () => undefined;
  return { canvas, fillStyle: '', strokeStyle: '', lineWidth: 1, setTransform: noop, fillRect: noop, strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, ellipse: noop, arc: noop, save: noop, restore: noop, rect: noop, clip: noop, setLineDash: noop, fillText: noop };
}

/** A Storage over a Map. */
function memoryStorage(): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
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

const model = (name: string) => (parseLayerText(sampleNamed(name)!.text) as { ok: true; model: Model }).model;
const buttons = () => [...document.querySelectorAll('button')];
const button = (name: string) => buttons().find((b) => b.textContent === name) as HTMLButtonElement;
const sampleButton = (name: string) => [...document.querySelectorAll('.samples button')].find((b) => b.textContent === name) as HTMLButtonElement;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const textBox = () => document.getElementById('layer-text') as HTMLTextAreaElement;
const type = (value: string) => {
  textBox().value = value;
  textBox().dispatchEvent(new Event('input', { bubbles: true }));
};
const pressed = () => [...document.querySelectorAll('.samples button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent);
const key = (k: string, opts: KeyboardEventInit = {}, target: EventTarget = document.body) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts });
  target.dispatchEvent(e);
  return e;
};
const file = (name: string, bytes: Uint8Array, size = bytes.length): FileLike & { reads: number } => {
  const f = {
    name,
    size,
    reads: 0,
    arrayBuffer: async () => {
      f.reads += 1;
      return bytes.slice().buffer as ArrayBuffer;
    },
  };
  return f;
};
const choose = (inputId: string, f: FileLike) => {
  const input = document.getElementById(inputId) as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [f], configurable: true });
  input.dispatchEvent(new Event('change'));
};

let root: HTMLElement;
let scrolls: ScrollIntoViewOptions[];
let headingTop: number;
let tracked: [string, Record<string, string>][];
let storage: ReturnType<typeof memoryStorage>;

/** The turning view's chunk never arrives: since CR-4 every result loads it, and these steps are not about it (AC-83, e2e/m4.spec.ts). */
const NO_TURN_VIEW = () => new Promise<never>(() => undefined);

function mount(opts: AppOptions = {}) {
  return mountApp(root, {
    download: () => undefined,
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage),
    reducedMotion: () => false,
    track: (n, p) => tracked.push([n, p]),
    loadTurnView: NO_TURN_VIEW,
    ...opts,
  });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  scrolls = [];
  tracked = [];
  storage = memoryStorage();
  headingTop = 2000;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  // The results heading's place on the screen, and the scroll the page asks for.
  Element.prototype.scrollIntoView = function (this: Element, o?: boolean | ScrollIntoViewOptions) {
    if (this.id === 'results-heading') scrolls.push(o as ScrollIntoViewOptions);
  };
  const real = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.id === 'results-heading') return { top: headingTop, bottom: headingTop + 30, left: 0, right: 100, width: 100, height: 30, x: 0, y: headingTop, toJSON: () => ({}) };
    return real.call(this);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-81: a sample is one click', () => {
  it('a pick fills the box, shows the size, makes the bricks (equal to tileGreedy), selects the sample, says "<Name>: made <n> bricks." and counts model_made', () => {
    const app = mount();
    expect(pressed()).toEqual([]);
    expect(SAMPLES.map((s) => sampleButton(s.name).getAttribute('aria-pressed'))).toEqual(SAMPLES.map(() => 'false'));
    sampleButton('Arch').click();
    expect(textBox().value).toBe(sampleNamed('Arch')!.text);
    expect(text('#model-status')).toBe('8 wide, 2 deep, 6 layers, 64 cells');
    expect(app.state().bricks).toEqual(tileGreedy(model('Arch')));
    expect(text('#results-status')).toBe('Arch: made 10 bricks. Holds together.');
    expect(document.getElementById('results-status')!.getAttribute('role')).toBe('status');
    expect(document.querySelector('.layer-view canvas')).not.toBeNull();
    expect(document.querySelectorAll('table.parts tbody tr').length).toBeGreaterThan(0);
    expect(button(LDRAW_BUTTON)).toBeDefined();
    expect(button(CSV_BUTTON)).toBeDefined();
    expect(pressed()).toEqual(['Arch']);
    expect(tracked).toEqual([['model_made', { source: 'sample' }]]);
    // Focus goes to the closed "Start from" button, which names the sample (D-26 as CR-5 amends it, D-112).
    sampleButton('Pyramid').focus();
    sampleButton('Pyramid').click();
    expect(document.activeElement).toBe(document.getElementById('start-toggle'));
    expect(text('#start-toggle')).toBe('Start from: Pyramid');
    expect(pressed()).toEqual(['Pyramid']);
    expect(text('#results-status')).toBe('Pyramid: made 10 bricks. Holds together.');
  });

  it('every sample, picked after another, replaces the bricks with its own and never leaves the old ones', () => {
    const app = mount();
    for (const s of SAMPLES) {
      sampleButton(s.name).click();
      const m = model(s.name);
      expect(brickText(app.state().bricks!), s.name).toBe(brickText(tileGreedy(m)));
      expect(text('table.parts tfoot td'), s.name).toBe(String(app.state().bricks!.length));
      expect(pressed()).toEqual([s.name]);
      expect(app.state().name).toBe(s.name);
    }
  });

  it('brings the result into view when its heading is out of view: at once under reduced motion, smoothly otherwise; not when it is in view', () => {
    let reduce = true;
    mount({ reducedMotion: () => reduce });
    sampleButton('Arch').click();
    expect(scrolls).toEqual([{ behavior: 'auto', block: 'start' }]);
    reduce = false;
    sampleButton('Pyramid').click();
    expect(scrolls[1]).toEqual({ behavior: 'smooth', block: 'start' });
    // Above the screen (scrolled past) counts as out of view too.
    headingTop = -400;
    sampleButton('Arch').click();
    expect(scrolls).toHaveLength(3);
    headingTop = 100;
    sampleButton('Mushroom').click();
    expect(scrolls).toHaveLength(3);
  });

  it('the same scroll follows "Make bricks" on a typed model, whose status says "Made <n> bricks."', async () => {
    const app = mount({ reducedMotion: () => true });
    type('layer 0\n1111\n');
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('#results-status')).toBe('Made 1 brick. Holds together.');
    expect(scrolls).toEqual([{ behavior: 'auto', block: 'start' }]);
    expect(tracked).toEqual([['model_made', { source: 'drawn' }]]);
  });

  it('the sample is selected exactly while the model is its text unchanged: typing, painting, "Apply text", a file, the picture\'s settings, resizing and "Start over" each clear it', async () => {
    const app = mount({ decodePicture: async () => ({ w: 2, h: 1, rgba: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]) }) });
    const changes: [string, () => void | Promise<void>][] = [
      ['typing', () => type(`${textBox().value}# note\n`)],
      ['painting', () => void document.getElementById('draw-grid')!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))],
      ['Apply text', () => button(APPLY_TEXT).click()],
      [
        'a file',
        async () => {
          choose('open-vox', file('cube.vox', voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })));
          await app.settled();
        },
      ],
      [
        'resizing',
        () => {
          const w = document.getElementById('draw-width') as HTMLInputElement;
          w.value = '3';
          w.dispatchEvent(new Event('change'));
        },
      ],
      [
        'Start over',
        () => {
          button(START_OVER).click();
          button(START_OVER_YES).click();
        },
      ],
    ];
    for (const [what, change] of changes) {
      sampleButton('Letter F').click();
      expect(pressed(), what).toEqual(['Letter F']);
      await change();
      expect(pressed(), what).toEqual([]);
      expect(app.page().sampleId, what).toBeNull();
    }
    // The picture's settings.
    choose('open-picture', file('dot.png', pngHeader(2, 1)));
    await app.settled();
    expect(app.page().source).toBe('picture');
    sampleButton('Arch').click();
    button(UNDO).click();
    expect(app.page().source).toBe('picture');
    expect(pressed()).toEqual([]);
    sampleButton('Arch').click();
    expect(pressed()).toEqual(['Arch']);
  });

  it('a pick is one change of the pair: one Undo gives back the model and tiling before it, Redo the sample and its bricks', async () => {
    const app = mount();
    type('layer 0\n11\n');
    button(MAKE_BRICKS).click();
    await app.settled();
    const before = app.page();
    sampleButton('Mushroom').click();
    expect(pressed()).toEqual(['Mushroom']);
    button(UNDO).click();
    expect(app.page()).toBe(before);
    expect(textBox().value).toBe('layer 0\n11\n');
    expect(text('#results-status')).toBe('Made 1 brick. Holds together.');
    expect(pressed()).toEqual([]);
    button(REDO).click();
    expect(app.state().name).toBe('Mushroom');
    expect(brickText(app.state().bricks!)).toBe(brickText(tileGreedy(model('Mushroom'))));
    expect(pressed()).toEqual(['Mushroom']);
    expect(text('#results-status')).toBe('Mushroom: made 14 bricks. Holds, with notes.');
  });

  it('a tiler that fails on a pick shows the error, with the sample loaded and no bricks', () => {
    const app = mount({
      tile: () => {
        throw new Error('boom');
      },
    });
    sampleButton('Arch').click();
    expect(text('#results-status')).toBe(STATES.results.error);
    expect(app.state().bricks).toBeNull();
    expect(app.state().model).not.toBeNull();
  });
});

describe('AC-28: Undo and Redo on the page', () => {
  it('painting a cell after "Make bricks" clears the bricks, the parts list and the downloads; Undo brings them back', async () => {
    const app = mount();
    sampleButton('Pyramid').click();
    button(MAKE_BRICKS).click();
    await app.settled();
    const made = app.page();
    document.getElementById('draw-grid')!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(app.state().bricks).toBeNull();
    expect(document.querySelector('table.parts')).toBeNull();
    expect(button(LDRAW_BUTTON)).toBeUndefined();
    expect(text('#results-status')).toBe(STATES.results.empty);
    // The text box shows the painted model.
    expect(textBox().value).toBe(serializeLayerText(app.state().model!));
    button(UNDO).click();
    expect(app.page()).toBe(made);
    expect(document.querySelector('table.parts')).not.toBeNull();
    // Undo also undoes "Make bricks", then the pick.
    expect(app.history().undo).toBe(2);
    button(UNDO).click();
    button(UNDO).click();
    expect(app.state().model).toBeNull();
    expect(textBox().value).toBe('');
    expect(button(UNDO).disabled).toBe(true);
    expect(button(REDO).disabled).toBe(false);
    // A new change clears the redo list.
    sampleButton('Arch').click();
    expect(button(REDO).disabled).toBe(true);
  });

  it('Ctrl+Z and Ctrl+Shift+Z (and the Mac key) work outside text fields; inside the layer text box they stay the box\'s own', () => {
    const app = mount();
    sampleButton('Pyramid').click();
    sampleButton('Arch').click();
    expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(app.state().name).toBe('Pyramid');
    key('z', { ctrlKey: true, shiftKey: true });
    expect(app.state().name).toBe('Arch');
    key('z', { metaKey: true });
    expect(app.state().name).toBe('Pyramid');
    key('Z', { metaKey: true, shiftKey: true });
    expect(app.state().name).toBe('Arch');
    // In the text box or a number field: the field's own.
    for (const target of [textBox(), document.getElementById('draw-width')!]) {
      expect(key('z', { ctrlKey: true }, target).defaultPrevented).toBe(false);
      expect(app.state().name).toBe('Arch');
    }
    // On a list or a box to tick, which have no text undo: the page's.
    expect(key('z', { ctrlKey: true }, document.getElementById('draw-colour')!).defaultPrevented).toBe(true);
    expect(app.state().name).toBe('Pyramid');
    expect(key('z', { ctrlKey: true, shiftKey: true }, document.getElementById('picture-invert')!).defaultPrevented).toBe(true);
    expect(app.state().name).toBe('Arch');
    expect(isTextField(null)).toBe(false);
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    expect(isTextField(editable)).toBe(true);
    // Other keys and Alt combinations are not taken.
    expect(key('z').defaultPrevented).toBe(false);
    expect(key('z', { ctrlKey: true, altKey: true }).defaultPrevented).toBe(false);
    expect(key('y', { ctrlKey: true }).defaultPrevented).toBe(false);
  });

  it('a run of typing is one step, and a drag is one step', () => {
    const app = mount();
    type('layer 0\n1\n');
    type('layer 0\n11\n');
    type('layer 0\n111\n');
    expect(app.history().undo).toBe(1);
    button(UNDO).click();
    expect(app.state().model).toBeNull();
    button(REDO).click();
    // A stroke: one press and its drag.
    const grid = document.getElementById('draw-grid') as HTMLCanvasElement;
    grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: grid.width, height: grid.height, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    const before = app.history().undo;
    const cell = (grid.width - 4) / 3;
    const ptr = (t: string, x: number) => grid.dispatchEvent(Object.assign(new MouseEvent(t, { clientX: 2 + x * cell + cell / 2, clientY: 2 + cell / 2, bubbles: true }), { pointerId: 1 }));
    ptr('pointerdown', 0);
    expect(app.history().undo).toBe(before + 1);
  });

  it('an error typed into the box keeps the model and clears its bricks; the grid shows the kept model and says the text has an error', () => {
    const app = mount();
    sampleButton('Arch').click();
    const m = app.state().model;
    type('layer 0\n1x\n');
    expect(app.state().model).toBe(m);
    expect(app.state().bricks).toBeNull();
    expect(text('#model-status')).toBe('Line 2: "x" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour. Your current model is unchanged.');
    expect((document.querySelector('.grid-note') as HTMLElement).hidden).toBe(false);
    expect(button(MAKE_BRICKS).disabled).toBe(true);
    // "Apply text" shows the same error; a fixed text applies.
    button(APPLY_TEXT).click();
    expect(text('#model-status')).toMatch(/^Line 2: /);
    textBox().value = 'layer 0\n1\n';
    button(APPLY_TEXT).click();
    expect(text('#model-status')).toBe('1 wide, 1 deep, 1 layer, 1 cell');
    expect((document.querySelector('.grid-note') as HTMLElement).hidden).toBe(true);
    // Undo after an error brings the text of that state back into the box.
    button(UNDO).click();
    button(UNDO).click();
    expect(textBox().value).toBe(sampleNamed('Arch')!.text);
  });
});

describe('AC-27: the draw editor on the page', () => {
  it('drawing from nothing makes a model called "Model"; the box shows the same model; erasing the last cell leaves no model', () => {
    const app = mount();
    const grid = document.getElementById('draw-grid')!;
    const k = (key: string) => grid.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    k(' ');
    expect(app.state().name).toBe('Model');
    expect(app.page().source).toBe('drawn');
    expect(textBox().value).toBe(serializeLayerText(app.state().model!));
    expect(text('#model-status')).toBe('8 wide, 8 deep, 4 layers, 1 cell');
    k('ArrowRight');
    k(' ');
    expect(filledCount(app.state().model!)).toBe(2);
    k(' ');
    k('ArrowLeft');
    k(' ');
    expect(app.state().model).toBeNull();
    expect(textBox().value).toBe('');
    expect(text('#model-status')).toBe(STATES.workspace.empty);
    expect(button(MAKE_BRICKS).disabled).toBe(true);
  });

  it('typed text shows in the grid, and resizing a model changes it (one step); without a model it changes the drawing size', () => {
    const app = mount();
    const w = document.getElementById('draw-width') as HTMLInputElement;
    w.value = '5';
    w.dispatchEvent(new Event('change'));
    expect(app.history().undo).toBe(0);
    expect((document.getElementById('draw-grid') as HTMLCanvasElement).getAttribute('aria-label')).toBe('Drawing grid, layer 1 of 4, 5 wide and 8 deep');
    type('layer 0\n12\n34\n');
    expect((document.getElementById('draw-grid') as HTMLCanvasElement).getAttribute('aria-label')).toBe('Drawing grid, layer 1 of 1, 2 wide and 2 deep');
    w.value = '1';
    w.dispatchEvent(new Event('change'));
    expect(textBox().value).toBe('layer 0\n1\n3\n');
    expect(app.history().undo).toBe(2);
  });

  it('an edit over 8,000 cells is refused with the one limits sentence, and the model is unchanged', () => {
    const app = mount();
    type(`layer 0\n${Array.from({ length: 48 }, () => '1'.repeat(48)).join('\n')}\n` + [1, 2, 3].map((z) => `layer ${z}\n${Array.from({ length: 48 }, () => '.'.repeat(48)).join('\n')}`).join('\n'));
    expect(filledCount(app.state().model!)).toBe(2304);
    const grid = document.getElementById('draw-grid')!;
    const k = (key: string) => grid.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    (document.querySelector('button.tool[data-tool="fill"]') as HTMLButtonElement).click();
    k(']');
    k(' ');
    k(']');
    k(' ');
    expect(filledCount(app.state().model!)).toBe(6912);
    const before = app.state().model;
    k(']');
    k(' ');
    expect(app.state().model).toBe(before);
    expect(text('#model-status')).toBe(`${limitMessage('cells', 9216)} ${STATES.workspace.unchanged}`);
    expect(text('#editor-live')).toBe('This model has 9,216 filled cells. The most is 8,000.');
  });

  it('"Copy as layer text" puts the model\'s text on the clipboard, and says if it could not', async () => {
    const copied: string[] = [];
    let fail = false;
    mount({
      copyText: async (t) => {
        if (fail) throw new Error('denied');
        copied.push(t);
      },
    });
    sampleButton('Pyramid').click();
    button('Copy as layer text').click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copied).toEqual([serializeLayerText(model('Pyramid'))]);
    expect(text('#editor-live')).toBe(COPIED);
    fail = true;
    button('Copy as layer text').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(text('#editor-live')).toBe(COPY_FAILED);
  });

  it('"Draw" takes the focus to the grid', () => {
    mount();
    button('Draw').click();
    expect(document.activeElement?.id).toBe('draw-grid');
  });
});

describe('AC-26: files and pictures on the page', () => {
  it('a .vox file: "Reading the file...", then the size and cells, the notes and the layer text; bricks one press away; named after the file', async () => {
    const app = mount();
    const voxels: [number, number, number, number][] = Array.from({ length: 60 }, (_, x) => [x, 0, 0, 1]);
    choose('open-vox', file('long wall.vox', voxBytes({ pack: true, models: [{ size: [60, 1, 1], voxels }, { size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })));
    expect(text('#model-status')).toBe(STATES.workspace.loading);
    await app.settled();
    expect(text('#model-status')).toBe('30 wide, 1 deep, 1 layer, 30 cells');
    expect([...document.querySelectorAll('.notes li')].map((l) => l.textContent)).toEqual(['This file has 2 models. The first one is used.', 'This model is 60 wide. It was scaled down by 2 to fit.']);
    expect(textBox().value).toBe(serializeLayerText(app.state().model!));
    expect(app.state().bricks).toBeNull();
    expect(app.state().name).toBe('long wall');
    expect(app.page().source).toBe('vox');
    expect(button(MAKE_BRICKS).disabled).toBe(false);
    // Typing removes the file's notes.
    type(`${textBox().value}# x\n`);
    expect(document.querySelectorAll('.notes li')).toHaveLength(0);
    expect(app.page().source).toBe('vox');
  });

  it('a refused file leaves the current model unchanged and shows its sentence; a file over 2 MB is refused before it is read', async () => {
    const app = mount();
    sampleButton('Arch').click();
    const before = app.page();
    for (const [f, sentence] of [
      [file('x.vox', voxBytes({ version: 151, models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] })), 'This .vox version (151) is not supported.'],
      [file('notes.txt', new TextEncoder().encode('hello there')), NOT_A_FILE],
      [file('huge.png', pngHeader(5000, 5000)), 'This picture is 5,000 pixels on its longer side. The most is 4,096.'],
    ] as const) {
      choose('open-picture', f);
      await app.settled();
      expect(text('#model-status')).toBe(`${sentence} ${STATES.workspace.unchanged}`);
      expect(app.page()).toBe(before);
    }
    const big = file('big.vox', new Uint8Array(4), LIMITS.maxFileBytes + 1);
    choose('open-vox', big);
    await app.settled();
    expect(big.reads).toBe(0);
    expect(text('#model-status')).toBe(`The file is larger than 2 MB. ${STATES.workspace.unchanged}`);
    expect(app.page()).toBe(before);
    // A file that cannot be read at all.
    choose('open-vox', { name: 'gone.vox', size: 10, arrayBuffer: () => Promise.reject(new Error('gone')) });
    await app.settled();
    expect(text('#model-status')).toBe(`${NOT_A_FILE} ${STATES.workspace.unchanged}`);
  });

  it('a picture: the browser decodes it, the page shows "Height levels", "Colour" and "Invert", and a change of them makes the model again and clears the bricks', async () => {
    const decoded: DecodedPicture = { w: 3, h: 2, rgba: new Uint8Array([255, 255, 255, 255, 128, 128, 128, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]) };
    const seen: string[] = [];
    const app = mount({
      decodePicture: async (_b, t) => {
        seen.push(t);
        return decoded;
      },
    });
    const controls = document.querySelector('.picture-controls') as HTMLElement;
    expect(controls.hidden).toBe(true);
    choose('open-picture', file('hill.png', pngHeader(3, 2)));
    await app.settled();
    expect(seen).toEqual(['png']);
    expect(controls.hidden).toBe(false);
    expect((document.getElementById('picture-levels') as HTMLInputElement).value).toBe('8');
    expect((document.getElementById('picture-colour') as HTMLSelectElement).value).toBe('picture');
    expect((document.getElementById('picture-invert') as HTMLInputElement).checked).toBe(false);
    expect(document.querySelector('label[for="picture-invert"]')?.textContent).toContain('Dark is tall');
    expect(text('#model-status')).toBe('3 wide, 2 deep, 8 layers, 13 cells');
    expect(app.state().name).toBe('hill');
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(app.state().bricks).not.toBeNull();
    const levels = document.getElementById('picture-levels') as HTMLInputElement;
    levels.value = '2';
    levels.dispatchEvent(new Event('change'));
    expect(app.state().bricks).toBeNull();
    // 255 and 128 at 2 levels are 2 cells each.
    expect(text('#model-status')).toBe('3 wide, 2 deep, 2 layers, 4 cells');
    const invert = document.getElementById('picture-invert') as HTMLInputElement;
    invert.checked = true;
    invert.dispatchEvent(new Event('change'));
    expect(text('#model-status')).toBe('3 wide, 2 deep, 2 layers, 9 cells');
    const colour = document.getElementById('picture-colour') as HTMLSelectElement;
    colour.value = '14';
    colour.dispatchEvent(new Event('change'));
    expect(cellAt(app.state().model!, 2, 1, 0)).toBe(14);
    // Out-of-range levels are kept within 1 to 32.
    levels.value = '99';
    levels.dispatchEvent(new Event('change'));
    expect(app.state().model!.h).toBe(32);
    // Undo walks back through the settings, and the controls follow.
    button(UNDO).click();
    expect((document.getElementById('picture-levels') as HTMLInputElement).value).toBe('2');
    expect(colour.value).toBe('14');
    button(UNDO).click();
    button(UNDO).click();
    expect(invert.checked).toBe(false);
    button(UNDO).click();
    button(UNDO).click();
    expect(levels.value).toBe('8');
  });

  it('a picture whose settings make no cell is refused with a sentence, and a picture the browser cannot decode is refused', async () => {
    const app = mount({ decodePicture: async () => ({ w: 1, h: 1, rgba: new Uint8Array([0, 0, 0, 255]) }) });
    choose('open-picture', file('black.png', pngHeader(1, 1)));
    await app.settled();
    expect(text('#model-status')).toBe(`This picture makes no cells: every column is empty. Try "Dark is tall". ${STATES.workspace.unchanged}`);
    expect(app.state().model).toBeNull();
    const app2 = mount({ decodePicture: () => Promise.reject(new Error('bad')) });
    choose('open-picture', file('bad.png', pngHeader(1, 1)));
    await app2.settled();
    expect(text('#model-status')).toBe(`This picture could not be read. ${STATES.workspace.unchanged}`);
  });

  it('a picture setting that leaves every column empty keeps the model and says so', async () => {
    const app = mount({ decodePicture: async () => ({ w: 1, h: 1, rgba: new Uint8Array([255, 255, 255, 255]) }) });
    choose('open-picture', file('white.png', pngHeader(1, 1)));
    await app.settled();
    const before = app.page();
    const invert = document.getElementById('picture-invert') as HTMLInputElement;
    invert.checked = true;
    invert.dispatchEvent(new Event('change'));
    expect(app.page()).toBe(before);
    expect(text('#model-status')).toMatch(/^This picture makes no cells/);
  });

  it('a file dropped on the page is read like a chosen one; a file still being read when the model changes is dropped', async () => {
    const app = mount();
    const drop = (f: FileLike) => {
      const e = new Event('drop', { bubbles: true, cancelable: true }) as DragEvent;
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [f] } });
      document.body.dispatchEvent(e);
      return e;
    };
    const over = new Event('dragover', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(over, 'dataTransfer', { value: { types: ['Files'], files: [] } });
    document.body.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    const textOver = new Event('dragover', { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(textOver, 'dataTransfer', { value: { types: ['text/plain'], files: [] } });
    document.body.dispatchEvent(textOver);
    expect(textOver.defaultPrevented).toBe(false);
    expect(drop(file('cube.vox', voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] }))).defaultPrevented).toBe(true);
    await app.settled();
    expect(app.state().name).toBe('cube');
    const empty = new Event('drop', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(empty);
    expect(empty.defaultPrevented).toBe(false);
    // Slow file, then a pick: the file's model never replaces the sample.
    let release: (b: ArrayBuffer) => void = () => undefined;
    choose('open-vox', { name: 'slow.vox', size: 100, arrayBuffer: () => new Promise<ArrayBuffer>((r) => (release = r)) });
    sampleButton('Arch').click();
    release(voxBytes({ models: [{ size: [1, 1, 1], voxels: [[0, 0, 0, 1]] }] }).buffer as ArrayBuffer);
    await app.settled();
    expect(app.state().name).toBe('Arch');
    // The same for a picture whose decoding is slow.
    let decoded: (d: DecodedPicture) => void = () => undefined;
    const app2 = mount({ decodePicture: () => new Promise<DecodedPicture>((r) => (decoded = r)) });
    choose('open-picture', file('slow.png', pngHeader(1, 1)));
    await Promise.resolve();
    await Promise.resolve();
    sampleButton('Pyramid').click();
    decoded({ w: 1, h: 1, rgba: new Uint8Array([255, 255, 255, 255]) });
    await app2.settled();
    expect(app2.state().name).toBe('Pyramid');
  });

  it('the name from a file: the extension goes, at most 60 characters, "Model" if nothing is left', () => {
    expect(nameFromFile('castle.vox')).toBe('castle');
    expect(nameFromFile('my.big.castle.png')).toBe('my.big.castle');
    expect(nameFromFile('.vox')).toBe('Model');
    expect(nameFromFile('x'.repeat(80) + '.vox')).toHaveLength(60);
  });
});

describe('AC-29: the draft on the page', () => {
  it('a reload brings back the layer text, the tiling and the name; Undo has nothing to undo after it', () => {
    const first = mount();
    sampleButton('Mushroom').click();
    const bricks = first.state().bricks;
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const app = mount();
    expect(textBox().value).toBe(sampleNamed('Mushroom')!.text);
    expect(brickText(app.state().bricks!)).toBe(brickText(bricks!));
    expect(app.state().name).toBe('Mushroom');
    expect(pressed()).toEqual(['Mushroom']);
    expect(text('#results-status')).toBe('Mushroom: made 14 bricks. Holds, with notes.');
    expect(button(UNDO).disabled).toBe(true);
    // A model without bricks comes back without bricks.
    type('layer 0\n1\n');
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const again = mount();
    expect(again.state().bricks).toBeNull();
    expect(again.state().name).toBe('Mushroom');
    expect(text('#results-status')).toBe(STATES.results.empty);
  });

  it('bricks that do not fit the layer text are dropped with "The saved bricks could not be read. Press Make bricks."', () => {
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'layer 0\n11\n', bricks: '0,0,0,1,1,1', settings: {}, name: 'Kept', source: 'drawn', sampleId: null, at: 1 }));
    const app = mount();
    expect(app.state().model).not.toBeNull();
    expect(app.state().bricks).toBeNull();
    expect(text('#results-status')).toBe('The saved bricks could not be read. Press Make bricks.');
    expect(app.state().name).toBe('Kept');
    // A draft whose text is not a model is ignored; a sample id that does not match its text is not shown selected.
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'nonsense', bricks: null, settings: {}, name: 'X', source: 'drawn', sampleId: null, at: 2 }));
    const none = mount();
    expect(none.state().model).toBeNull();
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'layer 0\n1\n', bricks: '0,0,0,1,1,1', settings: {}, name: '', source: 'weird', sampleId: 'arch', at: 3 }));
    const odd = mount();
    expect(odd.page().sampleId).toBeNull();
    expect(odd.page().source).toBe('drawn');
    expect(odd.state().name).toBe('Model');
  });

  it('with storage blocked the page works and says "Your work is not kept in this browser."', () => {
    const app = mount({
      drafts: new DraftStore(() => {
        throw new Error('blocked');
      }),
    });
    expect(text('#draft-status')).toBe(STATES.draft.error);
    sampleButton('Arch').click();
    expect(app.state().bricks).not.toBeNull();
    expect(text('#draft-status')).toBe(STATES.draft.error);
  });

  it('a draft over the size limit is not kept, and the page says so', () => {
    const store = new DraftStore(() => storage, () => 1, { ...LIMITS, maxDraftChars: 400 });
    mount({ drafts: store });
    sampleButton('Arch').click();
    expect(text('#draft-status')).toBe(STATES.draft.tooLarge);
    expect(storage.getItem(DRAFT_KEY)).toBeNull();
    type('layer 0\n1\n');
    expect((document.getElementById('draft-status') as HTMLElement).hidden).toBe(true);
    expect(storage.getItem(DRAFT_KEY)).not.toBeNull();
  });

  it('"Start over" asks first; yes empties the model, the bricks, the draft in use and the History', () => {
    const app = mount();
    sampleButton('Arch').click();
    sampleButton('Pyramid').click();
    button(START_OVER).click();
    const box = document.querySelector('.confirm') as HTMLElement;
    expect(box.hidden).toBe(false);
    expect(box.textContent).toContain('Start over? This empties your model');
    expect(document.activeElement).toBe(button(START_OVER_NO));
    button(START_OVER_NO).click();
    expect(box.hidden).toBe(true);
    expect(app.state().name).toBe('Pyramid');
    expect(storage.getItem(DRAFT_KEY)).not.toBeNull();
    button(START_OVER).click();
    button(START_OVER_YES).click();
    expect(app.state().model).toBeNull();
    expect(app.state().bricks).toBeNull();
    expect(textBox().value).toBe('');
    expect(text('#model-status')).toBe(STATES.workspace.empty);
    expect(text('#results-status')).toBe(STATES.results.empty);
    expect(storage.getItem(DRAFT_KEY)).toBeNull();
    expect(app.history()).toEqual({ undo: 0, redo: 0 });
    expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(app.state().model).toBeNull();
  });

  it('with no draft store, nothing is kept and nothing fails', () => {
    const app = mount({ drafts: null });
    sampleButton('Arch').click();
    expect(app.state().bricks).not.toBeNull();
    expect((document.getElementById('draft-status') as HTMLElement).hidden).toBe(true);
  });
});

describe('AC-30 and R1.1-1: the result', () => {
  it('shows the 3D view with its description under the layer view', () => {
    mount();
    sampleButton('Pyramid').click();
    // From M3 the result is four tabs (D-31, D-38), the flagged bricks and the downloads; from M4 "A better layout" above the tabs; from M7
    // (CR-4) the turning view is above the summary card, outside the tabs, under a heading for screen readers.
    expect([...document.querySelectorAll('#result [role="tab"]')].map((h) => h.textContent)).toEqual(['Layers', '3D', 'Steps', 'Parts']);
    expect([...document.querySelectorAll('#result h3')].map((h) => h.textContent)).toEqual(['A better layout', 'Flagged bricks', 'Downloads']);
    expect([...document.querySelectorAll('.results h3')].map((h) => h.textContent)).toEqual(['Turning view', 'A better layout', 'Flagged bricks', 'Downloads']);
    expect(document.querySelector('#panel-3d .iso-view')).not.toBeNull();
    expect(text('.iso-desc')).toBe('8 wide, 8 deep, 4 layers, 10 bricks');
    expect(document.querySelector('.iso-canvas')?.getAttribute('aria-label')).toBe('The model in 3D, seen from the south-west');
  });

  it('a second "Make bricks" or pick replaces the result, and the views before it stop listening: as many removals as additions', async () => {
    const added: string[] = [];
    const removed: string[] = [];
    const add = document.addEventListener.bind(document);
    const remove = document.removeEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((t: string, f: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      if (t === 'hw-themechange') added.push(t);
      add(t, f, o);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((t: string, f: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => {
      if (t === 'hw-themechange') removed.push(t);
      remove(t, f, o);
    });
    const app = mount();
    // The editor listens for the page's life.
    const base = added.length;
    sampleButton('Pyramid').click();
    for (let i = 0; i < 4; i += 1) {
      button(MAKE_BRICKS).click();
      await app.settled();
    }
    sampleButton('Arch').click();
    type(`${textBox().value}# edit\n`);
    expect(added.length - base).toBe(12);
    expect(removed).toHaveLength(added.length - base);
    expect(document.querySelectorAll('.layer-view')).toHaveLength(0);
  });

  it('the canvas description and the name of the downloads follow the model', () => {
    const downloads: string[] = [];
    mount({ download: (f) => downloads.push(f) });
    sampleButton('Letter F').click();
    button(LDRAW_BUTTON).click();
    button(CSV_BUTTON).click();
    expect(downloads).toEqual(['Letter-F.ldr', 'Letter-F-parts.csv']);
  });
});

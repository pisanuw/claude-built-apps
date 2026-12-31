// @vitest-environment jsdom
/**
 * The page, milestone 1, under jsdom: the first slice (AC-11), the layer
 * view's draw list and controls (AC-12), the words of each state and the
 * pair of model and tiling (AC-13), and the sign-in controls with a fake
 * auth client, including a change of person (AC-14). What needs a real
 * browser (the five-second limit, the theme's drawn colours, the footer, the
 * network) is the Playwright walkthrough's (e2e/).
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';
import { mountSignIn, type AuthClient } from '../src/lib/auth';
import googleG from '../src/lib/google-g-light.svg?raw';
import { CSV_BUTTON, downloadText, LDRAW_BUTTON, MAKE_BRICKS, mountApp, PROMISE, type AppOptions } from '../src/ui/app';
import { layerDrawList, layerLine, mountLayerView, paint, readThemeColours, LAYER_DOWN, LAYER_UP } from '../src/ui/layer-view';
import { STATES } from '../src/ui/states';
import { parseLayerText } from '../src/core/layer-text';
import { partsCsv, partsList } from '../src/core/parts';
import { tileGreedy } from '../src/core/tiling';
import type { Model } from '../src/core/model';
import { toLDraw } from '../src/core/ldraw';
import { SAMPLES, sampleNamed } from '../src/samples';
import { brick } from './helpers';

/** A canvas context that records what it is told, since jsdom draws nothing. */
interface FakeCtx {
  canvas: HTMLCanvasElement;
  calls: string[];
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
}
let contexts: FakeCtx[] = [];
let noCanvas = false;
function fakeContext(canvas: HTMLCanvasElement): FakeCtx {
  const calls: string[] = [];
  const ctx = {
    canvas,
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    setTransform: () => undefined,
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push(`fill ${ctx.fillStyle} ${x},${y},${w},${h}`);
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      calls.push(`stroke ${ctx.strokeStyle} ${x},${y},${w},${h}`);
    },
    beginPath: () => undefined,
    arc: () => calls.push('arc'),
    stroke: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    closePath: () => undefined,
    fill: () => calls.push(`path ${ctx.fillStyle}`),
    ellipse: () => calls.push('ellipse'),
    // Milestone 3: the flags' hatch, dashes and the steps' numbers.
    save: () => undefined,
    restore: () => undefined,
    rect: () => undefined,
    clip: () => undefined,
    setLineDash: () => undefined,
    fillText: (t: string) => calls.push(`text ${ctx.fillStyle} ${t}`),
    font: '',
    textAlign: '',
    textBaseline: '',
  };
  return ctx;
}

const sample = (name: string) => sampleNamed(name)!;
const model = (name: string) => (parseLayerText(sample(name).text) as { ok: true; model: Model }).model;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const textBox = () => document.getElementById('layer-text') as HTMLTextAreaElement;
const type = (value: string) => {
  textBox().value = value;
  textBox().dispatchEvent(new Event('input', { bubbles: true }));
};

let root: HTMLElement;
let downloads: { file: string; type: string; text: string }[];

/** The turning view's chunk never arrives: since CR-4 every result loads it, and these steps are not about it (AC-83, e2e/m4.spec.ts). */
const NO_TURN_VIEW = () => new Promise<never>(() => undefined);

function mount(opts: AppOptions = {}) {
  return mountApp(root, { download: (file, t, s) => downloads.push({ file, type: t, text: s }), yieldToPage: () => Promise.resolve(), drafts: null, loadTurnView: NO_TURN_VIEW, ...opts });
}

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  downloads = [];
  contexts = [];
  noCanvas = false;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (noCanvas) return null;
    const c = fakeContext(this);
    contexts.push(c);
    return c as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

describe('AC-11: the first slice', () => {
  it('signed out: the "Start from" samples, an empty layer text box, a disabled "Make bricks" and a line saying what the page does', () => {
    mount();
    expect(text('h1')).toBe('Brick by Constraint');
    expect(text('.promise')).toBe(PROMISE);
    // CR-5, from M7: one pull-down, closed, labelled "Start from", whose list holds the samples, then the two files and "Draw" (AC-84).
    const toggle = document.getElementById('start-toggle') as HTMLButtonElement;
    expect(toggle.closest('#start-heading')).not.toBeNull();
    expect(text('#start-heading')).toBe(STATES.startFrom.none);
    expect(text('#start-heading').startsWith('Start from')).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect([...list.querySelectorAll('button')].map((b) => b.textContent)).toEqual([...SAMPLES.map((s) => s.name), 'Open a .vox file', 'Open a picture', 'Draw']);
    expect(textBox().value).toBe('');
    expect(button(MAKE_BRICKS).disabled).toBe(true);
    // No sign-in without the Supabase values: the region is there, empty.
    expect(document.getElementById('signin')?.childElementCount).toBe(0);
  });

  it("picking a sample fills the box, shows the model's size and makes its bricks (AC-81); Make bricks makes them again: the count, the layer view, the parts and the two downloads", async () => {
    const app = mount();
    button('Pyramid').click();
    expect(textBox().value).toBe(sample('Pyramid').text);
    expect(text('#model-status')).toBe('8 wide, 8 deep, 4 layers, 120 cells');
    // From M3 the verdict joins the sentence (AC-81, AC-35).
    expect(text('#results-status')).toBe('Pyramid: made 10 bricks. Holds together.');
    expect(button(MAKE_BRICKS).disabled).toBe(false);
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('#results-status')).toBe('Made 10 bricks. Holds together.');
    expect(document.querySelector('.layer-view canvas')).not.toBeNull();
    const rows = [...document.querySelectorAll('table.parts tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    const expected = partsList(tileGreedy((parseLayerText(sample('Pyramid').text) as { ok: true; model: never }).model));
    expect(rows).toEqual(expected.map((r) => [r.part, r.description, r.colour, String(r.colourCode), String(r.count)]));
    expect(text('table.parts tfoot td')).toBe('10');
    button(LDRAW_BUTTON).click();
    button(CSV_BUTTON).click();
    const bricks = app.state().bricks!;
    expect(downloads).toEqual([
      { file: 'Pyramid.ldr', type: 'application/octet-stream', text: toLDraw(bricks, 'Pyramid') },
      { file: 'Pyramid-parts.csv', type: 'text/csv', text: partsCsv(partsList(bricks)) },
    ]);
    expect(downloads[0].text).toBe(fs.readFileSync('test/golden/pyramid.ldr', 'utf8'));
    expect(downloads[1].text).toBe(fs.readFileSync('test/golden/pyramid-parts.csv', 'utf8'));
  });

  it('every sample makes bricks, and the page shows the parts total of the brick count', async () => {
    const app = mount();
    for (const s of SAMPLES) {
      button(s.name).click();
      button(MAKE_BRICKS).click();
      await app.settled();
      expect(text('table.parts tfoot td'), s.name).toBe(String(app.state().bricks!.length));
      expect(app.state().name).toBe(s.name);
    }
  });

  it('a model typed from scratch is called "Model" in its files', async () => {
    const app = mount();
    type('layer 0\n11\n');
    button(MAKE_BRICKS).click();
    await app.settled();
    button(LDRAW_BUTTON).click();
    expect(downloads[0].file).toBe('Model.ldr');
    expect(downloads[0].text.split('\r\n')[0]).toBe('0 Model');
  });

  it('downloadText saves through a temporary link with the file name', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.download} ${this.getAttribute('href')}`);
    });
    vi.useFakeTimers();
    downloadText('a.ldr', 'text/plain', 'x');
    expect(clicked).toEqual(['a.ldr blob:x']);
    expect(document.querySelector('a[download]')).toBeNull();
    vi.runAllTimers();
    vi.useRealTimers();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });
});

describe('AC-12: the layer view', () => {
  it('the draw list puts the north row at the top: "Letter F"\'s first row of the layer text is the top row', () => {
    const m = (parseLayerText(sample('Letter F').text) as { ok: true; model: { w: number; d: number; h: number } }).model;
    const bricks = tileGreedy(m as never);
    const list = layerDrawList(bricks, m, 0);
    // The first row of layer 0 is "eeee": a 1x4 along x drawn on the top row (y = 0 on the screen).
    const top = list.bricks.filter((b) => b.y === 0);
    expect(top).toEqual([expect.objectContaining({ x: 0, y: 0, w: 4, h: 1, kind: '1x4', colour: 14, fill: '#1e5aa8' })]);
    // The stem's 1x4 along y covers rows 1 to 4 on the screen (y = 0 to 3 in the model).
    expect(list.bricks).toContainEqual(expect.objectContaining({ x: 0, y: 1, w: 1, h: 4, kind: '1x4' }));
    expect(list.below).toEqual([]);
  });

  it('checks the rectangles, kinds, colours and studs of a hand-made tiling, and dims the layer below', () => {
    const bricks = [brick(0, 0, 0, 2, 2, 5), brick(2, 0, 0, 1, 1, 2), brick(0, 0, 1, 1, 2, 3), brick(1, 1, 2, 1, 1, 1)];
    const dims = { w: 3, d: 2, h: 3 };
    const l1 = layerDrawList(bricks, dims, 1);
    // From M3 an item also carries its edge colour (AC-82), its flag (AC-36) and its style in a step drawing (AC-40).
    expect(l1.bricks).toEqual([
      { x: 0, y: 0, w: 1, h: 2, kind: '1x2', colour: 3, fill: '#969696', edge: '#1b1d21', studs: [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 1.5 }], flag: null, dot: null, style: 'normal', number: null },
    ]);
    // The layer below is layer 0: its five cells, north row first on the screen.
    expect(l1.below).toHaveLength(5);
    expect(l1.below).toContainEqual({ x: 2, y: 1, w: 1, h: 1 });
    expect(l1.below).toContainEqual({ x: 0, y: 0, w: 1, h: 1 });
    const l0 = layerDrawList(bricks, dims, 0);
    expect(l0.bricks.map((b) => [b.kind, b.colour, b.x, b.y, b.w, b.h])).toEqual([
      ['2x2', 5, 0, 0, 2, 2],
      ['1x1', 2, 2, 1, 1, 1],
    ]);
    expect(l0.bricks[0].studs).toHaveLength(4);
    expect(l0.below).toEqual([]);
    // Layer 2's below is layer 1, not layer 0.
    const l2 = layerDrawList(bricks, dims, 2).below;
    expect(l2).toHaveLength(2);
    expect(l2).toEqual(expect.arrayContaining([{ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 1, w: 1, h: 1 }]));
  });

  it('paints the background, the layer below, each brick in its colour with its outline and studs, in the theme colours', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 100;
    const ctx = fakeContext(canvas);
    paint(ctx as unknown as CanvasRenderingContext2D, layerDrawList([brick(0, 0, 0, 1, 1, 2), brick(0, 0, 1, 2, 1, 5)], { w: 2, d: 1, h: 2 }, 1), { canvas: '#010101', outline: '#020202', below: '#030303' }, 10, 4);
    // The outline is the item's edge colour (AC-82): on Red, the light token reaches only 2.36:1, so it is the light ink.
    expect(ctx.calls).toEqual(['fill #010101 0,0,100,100', 'fill #030303 5,5,8,8', 'fill #b40000 4,4,20,10', 'stroke #ffffff 5,5,18,8', 'arc', 'arc']);
  });

  it('reads its colours from the CSS tokens, and has fallbacks', () => {
    expect(readThemeColours()).toEqual({ canvas: '#ffffff', outline: '#1f2937', below: '#7c8592' });
    document.documentElement.style.setProperty('--canvas-bg', '#0f1114');
    document.documentElement.style.setProperty('--brick-outline', '#f2f3f5');
    document.documentElement.style.setProperty('--layer-below', '#6f7785');
    expect(readThemeColours()).toEqual({ canvas: '#0f1114', outline: '#f2f3f5', below: '#6f7785' });
  });

  it('the slider, "Layer up", "Layer down" and Page Up and Page Down on the view move the layer; the line under it says which and how many bricks', async () => {
    const app = mount();
    button('Pyramid').click();
    button(MAKE_BRICKS).click();
    await app.settled();
    const canvas = document.querySelector('.layer-view canvas') as HTMLCanvasElement;
    const slider = document.querySelector('.layer-view input[type="range"]') as HTMLInputElement;
    // The draw editor has its own "Layer up" and "Layer down": these are the layer view's.
    const viewButton = (name: string) => [...document.querySelectorAll('.layer-view button')].find((b) => b.textContent === name) as HTMLButtonElement;
    expect(text('.layer-line')).toBe('Layer 1 of 4: 4 bricks');
    expect(canvas.getAttribute('aria-label')).toBe('Layer 1 of 4, seen from above with north at the top');
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.tabIndex).toBe(0);
    expect(viewButton(LAYER_DOWN).disabled).toBe(true);
    viewButton(LAYER_UP).click();
    expect(text('.layer-line')).toBe('Layer 2 of 4: 3 bricks');
    expect(slider.value).toBe('2');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    expect(text('.layer-line')).toBe('Layer 3 of 4: 2 bricks');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    expect(text('.layer-line')).toBe('Layer 4 of 4: 1 brick');
    expect(viewButton(LAYER_UP).disabled).toBe(true);
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }));
    expect(text('.layer-line')).toBe('Layer 4 of 4: 1 brick');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
    expect(text('.layer-line')).toBe('Layer 3 of 4: 2 bricks');
    // Another key does nothing.
    const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    canvas.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    slider.value = '1';
    slider.dispatchEvent(new Event('input'));
    expect(text('.layer-line')).toBe('Layer 1 of 4: 4 bricks');
    viewButton(LAYER_DOWN).click();
    expect(text('.layer-line')).toBe('Layer 1 of 4: 4 bricks');
    expect(layerLine(0, 1, 1000)).toBe('Layer 1 of 1: 1,000 bricks');
  });

  it('redraws with the new colours on hw-themechange and on the way into print, and stops listening once the bricks are cleared', async () => {
    const changes: ((e: { matches: boolean }) => void)[] = [];
    const removed: unknown[] = [];
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: (_: string, f: (e: { matches: boolean }) => void) => changes.push(f), removeEventListener: (_: string, f: unknown) => removed.push(f) })) as unknown as typeof window.matchMedia;
    const app = mount();
    button('Arch').click();
    button(MAKE_BRICKS).click();
    await app.settled();
    const last = () => contexts[contexts.length - 1].calls[0];
    expect(last()).toMatch(/^fill #ffffff /);
    document.documentElement.style.setProperty('--canvas-bg', '#0f1114');
    document.dispatchEvent(new CustomEvent('hw-themechange', { detail: { theme: 'dark' } }));
    expect(last()).toMatch(/^fill #0f1114 /);
    document.documentElement.style.setProperty('--canvas-bg', '#fefefe');
    changes[0]({ matches: true });
    expect(last()).toMatch(/^fill #fefefe /);
    // Typing clears the bricks and the views' listeners (the layer view's and the 3D view's): its canvas is not drawn again.
    const canvas = document.querySelector('.layer-view canvas');
    const drawn = () => contexts.filter((c) => c.canvas === canvas).length;
    const n = drawn();
    const added = changes.length;
    type(`${textBox().value}# edit\n`);
    expect(removed).toHaveLength(added);
    document.dispatchEvent(new CustomEvent('hw-themechange'));
    expect(drawn()).toBe(n);
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('says so in words when the canvas cannot be drawn, and the lists still work', async () => {
    noCanvas = true;
    const app = mount();
    button('Arch').click();
    button(MAKE_BRICKS).click();
    await app.settled();
    // The layer view's own sentence (since CR-4 the turning view's frame, with its own, comes first on the page).
    const failed = document.querySelector('#panel-layers .canvas-error') as HTMLElement;
    expect(failed.hidden).toBe(false);
    expect(failed.textContent).toBe(STATES.canvas.error);
    expect(document.querySelectorAll('table.parts tbody tr').length).toBeGreaterThan(0);
  });

  it('fits the canvas to the width it is given', () => {
    const view = mountLayerView([brick(0, 0, 0, 2, 2)], { w: 10, d: 5, h: 1 }, { maxWidth: 208 });
    const canvas = view.element.querySelector('canvas')!;
    // (208 - 8) / 10 = 20 pixels a cell, plus 4 on each side.
    expect(canvas.width).toBe(208);
    expect(canvas.height).toBe(108);
    view.setLayer(5);
    expect(view.layer()).toBe(0);
    view.destroy();
    const big = mountLayerView([brick(0, 0, 0, 1, 1)], { w: 48, d: 48, h: 1 }, { maxWidth: 100 });
    expect(big.element.querySelector('canvas')!.width).toBe(48 * 6 + 8);
  });
});

describe('AC-13: the words of each state, and the pair of model and tiling', () => {
  it('no model: the two sentences; making: "Making bricks..."; then the result', async () => {
    let release: () => void = () => undefined;
    const app = mount({ yieldToPage: () => new Promise<void>((r) => (release = r)) });
    expect(text('#model-status')).toBe('Pick a sample, open a file or draw a shape to start.');
    expect(text('#results-status')).toBe('No bricks yet. Press Make bricks.');
    button('Arch').click();
    button(MAKE_BRICKS).click();
    expect(text('#results-status')).toBe('Making bricks...');
    expect(button(MAKE_BRICKS).disabled).toBe(true);
    release();
    await app.settled();
    expect(text('#results-status')).toMatch(/^Made \d+ bricks\. Holds together\.$/);
    expect(button(MAKE_BRICKS).disabled).toBe(false);
  });

  it('an error from the layer text: the sentence with its line number, "Your current model is unchanged.", and the box keeps what was typed', () => {
    const app = mount();
    button('Pyramid').click();
    const before = app.state().model;
    const typed = 'layer 0\n11\n1x\n';
    type(typed);
    expect(text('#model-status')).toBe('Line 3: "x" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour. Your current model is unchanged.');
    expect(document.getElementById('model-status')!.classList.contains('error')).toBe(true);
    expect(textBox().value).toBe(typed);
    expect(app.state().model).toBe(before);
    // What the box holds is not a model, so there is nothing to make bricks of.
    expect(button(MAKE_BRICKS).disabled).toBe(true);
    // Fixed: the error goes, the new model is the one in the box.
    type('layer 0\n11\n11\n');
    expect(text('#model-status')).toBe('2 wide, 2 deep, 1 layer, 4 cells');
    expect(document.getElementById('model-status')!.classList.contains('error')).toBe(false);
    expect(app.state().model).not.toBe(before);
    // Emptied: back to no model.
    type('  \n');
    expect(text('#model-status')).toBe(STATES.workspace.empty);
    expect(app.state().model).toBeNull();
    expect(button(MAKE_BRICKS).disabled).toBe(true);
  });

  it('after "Make bricks", typing clears the bricks, the parts list and the downloads', async () => {
    const app = mount();
    for (const change of [() => type(`${textBox().value}\n`), () => type('layer 0\n1x\n'), () => type('')]) {
      button('Pyramid').click();
      button(MAKE_BRICKS).click();
      await app.settled();
      expect(document.querySelector('table.parts')).not.toBeNull();
      expect(button(LDRAW_BUTTON)).toBeDefined();
      change();
      expect(document.querySelector('table.parts')).toBeNull();
      expect(button(LDRAW_BUTTON)).toBeUndefined();
      expect(button(CSV_BUTTON)).toBeUndefined();
      expect(document.querySelector('.layer-view')).toBeNull();
      // From M3 the tabs stay while there is a model, each saying there are no bricks (AC-42 for the Steps tab).
      expect((document.getElementById('result') as HTMLElement).hidden).toBe(!app.state().model);
      expect(text('#panel-layers')).toBe('No bricks yet. Press Make bricks.');
      expect(text('#panel-steps')).toBe('Make bricks first to see the steps.');
      expect(text('#results-status')).toBe('No bricks yet. Press Make bricks.');
      expect(app.state().bricks).toBeNull();
    }
  });

  it('a "Make bricks" still on its way when the model changes is dropped, so the bricks never belong to another model', async () => {
    let release: () => void = () => undefined;
    const app = mount({ yieldToPage: () => new Promise<void>((r) => (release = r)) });
    button('Pyramid').click();
    button(MAKE_BRICKS).click();
    button('Arch').click();
    release();
    await app.settled();
    // Arch's own bricks, made by the pick; the Pyramid's late "Make bricks" is dropped.
    expect(app.state().bricks).toEqual(tileGreedy(model('Arch')));
    expect(text('#results-status')).toBe('Arch: made 10 bricks. Holds together.');
    // The same with a typed model: the late result is dropped and nothing is shown.
    type('layer 0\n11\n');
    button(MAKE_BRICKS).click();
    type('layer 0\n111\n');
    release();
    await app.settled();
    expect(app.state().bricks).toBeNull();
    expect(text('#results-status')).toBe('No bricks yet. Press Make bricks.');
    expect(document.querySelector('table.parts')).toBeNull();
  });

  it('a tiler that fails, or gives something that is not a tiling, shows the error and keeps the model', async () => {
    for (const tile of [
      () => {
        throw new Error('boom');
      },
      () => [brick(0, 0, 0, 1, 1)],
    ]) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      const app = mount({ tile });
      button('Arch').click();
      const model = app.state().model;
      button(MAKE_BRICKS).click();
      await app.settled();
      expect(text('#results-status')).toBe('The bricks could not be made. Your model is unchanged.');
      expect(app.state().model).toBe(model);
      expect(app.state().bricks).toBeNull();
    }
  });

  it('"Make bricks" with no model does nothing', async () => {
    const app = mount();
    button(MAKE_BRICKS).disabled = false;
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('#results-status')).toBe(STATES.results.empty);
  });
});

/** A fake of the supabase-js auth surface (as in test/auth.test.ts). */
function fakeAuth(session: Session | null) {
  let listener: ((event: string, s: Session | null) => void) | null = null;
  const auth = {
    signInWithOAuth: vi.fn(async () => ({ data: { provider: 'google', url: 'https://accounts.google.com/o' }, error: null })),
    signOut: vi.fn(async () => {
      listener?.('SIGNED_OUT', null);
      return { error: null };
    }),
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: vi.fn((cb: (event: string, s: Session | null) => void) => {
      listener = cb;
      return { data: { subscription: { id: 's', callback: cb, unsubscribe: vi.fn() } } };
    }),
  };
  return { client: { auth } as unknown as AuthClient, auth, emit: (event: string, s: Session | null) => listener?.(event, s) };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const person = (id: string, email: string) => ({ access_token: `tok-${id}`, user: { id, email } as User }) as Session;

describe('AC-14: sign-in with a fake auth client', () => {
  const withSignIn = (client: AuthClient) =>
    mount({ mountSignIn: (el) => void mountSignIn(el, { client, profileClient: false, storage: null, completeFromUrl: false, redirectTo: 'https://brick-by-constraint.hintwise.org/' }) });

  it('signed out: "Sign in with Google" and "Email code" at the right of the top bar, after the theme switch', async () => {
    withSignIn(fakeAuth(null).client);
    await flush();
    const bar = document.querySelector('header.top-bar')!;
    const order = [...bar.querySelectorAll('h1, hw-theme-toggle, #signin')].map((e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : ''));
    expect(order).toEqual(['h1', 'hw-theme-toggle', 'div#signin']);
    const names = [...document.querySelectorAll('#signin button')].map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(names).toContain('Sign in with Google');
    expect(names).toContain('Email code');
    // The whole conversion works signed out.
    expect(button('Pyramid')).toBeDefined();
  });

  it('signed in: the person and "Sign out", and "Delete my account" in the panel', async () => {
    withSignIn(fakeAuth(person('u-a', 'ann@example.com')).client);
    await flush();
    expect(text('#signin')).toContain('ann@example.com');
    expect([...document.querySelectorAll('#signin button')].some((b) => /Sign out/.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))).toBe(true);
    expect([...document.querySelectorAll('#signin summary')].map((s) => s.textContent)).toContain('Delete my account');
  });

  it("a change of person: A signs out and B signs in; nothing of A's reaches B's view, and the model on the page is the signed-out visitor's work", async () => {
    const fake = fakeAuth(person('u-a', 'ann@example.com'));
    const app = withSignIn(fake.client);
    await flush();
    button('Arch').click();
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(text('#signin')).toContain('ann@example.com');
    fake.emit('SIGNED_OUT', null);
    await flush();
    expect(document.body.textContent).not.toContain('ann@example.com');
    fake.emit('SIGNED_IN', person('u-b', 'bo@example.com'));
    await flush();
    expect(text('#signin')).toContain('bo@example.com');
    expect(document.body.textContent).not.toContain('ann@example.com');
    // Milestone 1 reads nothing from an account: the work on the page was never A's, and stays (SPEC AC-29, M2, keeps it so).
    expect(app.state().name).toBe('Arch');
  });

  it('the Google "G" is the template\'s file, byte for byte', () => {
    const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
    const template = '../platform/templates/app/src/lib/google-g-light.svg';
    const own = fs.readFileSync('src/lib/google-g-light.svg');
    expect(sha(googleG)).toBe(sha(own.toString('utf8')));
    // In this repository, the template's own file; in a mirror without it, the value it had on day 1 (2026-12-11).
    expect(sha(own)).toBe(fs.existsSync(template) ? sha(fs.readFileSync(template)) : '6587b180203a99da15c0a041018e15c94ffd9556c4b9855bdc69806081a93791');
    expect(sha(own)).toBe('6587b180203a99da15c0a041018e15c94ffd9556c4b9855bdc69806081a93791');
  });
});

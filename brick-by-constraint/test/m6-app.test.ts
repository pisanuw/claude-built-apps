// @vitest-environment jsdom
/**
 * Milestone 6 on the page, under jsdom: the About page made from the sources (AC-75) and the one key table the views
 * read; the README for the hobby builder (AC-73); the `#/sample/<name>` route (SPEC section 4, AC-68's measure); and
 * the findings R2.1-5 (the picture's base in the page's state), R3.F-1 (the dot floors on a shrunk canvas) and m4's
 * Suggestion 8 (the parts table's thousands).
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KINDS } from '../src/core/kinds';
import { parseLayerText } from '../src/core/layer-text';
import { LIMITS } from '../src/core/limits';
import { formatCount, type Model } from '../src/core/model';
import { PALETTE } from '../src/core/palette';
import { fitPicture, gridFromRgba } from '../src/core/picture';
import { tileGreedy } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { captions, definitions, limitRows, mountAboutView, WORDS } from '../src/ui/about-view';
import { flagsOf, mountApp, UNDO, type AppOptions, type FileLike } from '../src/ui/app';
import { checkModel } from '../src/core/stability';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { mountIsoView } from '../src/ui/iso';
import { isKey, KEY_TABLE, keyWords, KEYS } from '../src/ui/keys';
import { partsTable } from '../src/ui/result-parts';
import { CHECK } from '../src/ui/states';
import { fakeCtx, memoryStorage, settle } from './m5-fakes';
import { pngHeader } from './vox-writer';

const modelOf = (name: string) => (parseLayerText(sampleNamed(name)!.text) as { ok: true; model: Model }).model;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name && !b.closest('[hidden]')) as HTMLButtonElement;

let root: HTMLElement;
let storage: ReturnType<typeof memoryStorage>;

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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  Element.prototype.scrollIntoView = () => undefined;
  window.location.hash = '';
  await settle();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A table's body rows as lists of cell texts. */
const rowsOf = (scope: Element, cls: string) => [...scope.querySelectorAll(`table.${cls} tbody tr`)].map((tr) => [...tr.children].map((c) => c.textContent));

describe('AC-75: the About page is made from the sources the page uses', () => {
  it('its tables of bricks, colours, limits and keys, its definitions and its words equal kinds.ts, palette.ts, limits.json, the key table and WORDS', () => {
    const about = mountAboutView();
    expect(rowsOf(about, 'about-kinds')).toEqual(KINDS.map((k) => [k.name, k.part, k.description]));
    expect(rowsOf(about, 'about-kinds')).toHaveLength(11);
    expect(rowsOf(about, 'about-colours')).toEqual(PALETTE.map((c) => [c.name, String(c.code), c.char]));
    expect(rowsOf(about, 'about-colours')).toHaveLength(16);
    // R6.1-3: the captions are counted, not typed.
    const cap = (cls: string) => about.querySelector(`table.${cls} caption`)?.textContent;
    expect(cap('about-kinds')).toBe(`The ${KINDS.length} bricks`);
    expect(cap('about-colours')).toBe(`The ${PALETTE.length} colours`);
    expect(captions(12, 17)).toEqual({ kinds: 'The 12 bricks', colours: 'The 17 colours' });
    expect(rowsOf(about, 'about-limits')).toEqual(limitRows().map((r) => [r.what, r.value]));
    expect(rowsOf(about, 'about-keys')).toEqual(KEY_TABLE.map((k) => [k.where, keyWords(k), k.does]));
    const dl = (cls: string) => [...about.querySelectorAll(`dl.${cls} dt`)].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(dl('about-definitions')).toEqual(definitions().map((d) => [d.word, d.meaning]));
    expect(dl('about-glossary')).toEqual(WORDS.map((w) => [w.word, w.meaning]));
  });

  it('the limits come from limits.json: another value there gives another page', () => {
    const rows = limitRows({ ...LIMITS, maxSide: 64, maxCells: 12000, maxFileBytes: 3 * 1024 * 1024 });
    expect(rows.map((r) => r.value).slice(0, 3)).toEqual(['64', '12,000', '3 MB']);
    expect(limitRows().map((r) => r.value).slice(0, 3)).toEqual([formatCount(LIMITS.maxSide), formatCount(LIMITS.maxCells), '2 MB']);
    // R6.1-3: the .vox file's voxel limit, which refuses a file by name, is listed, and follows limits.json.
    const vox = (l = LIMITS) => limitRows(l).find((r) => r.what === 'Filled cells in a .vox file')?.value;
    expect(vox()).toBe(formatCount(LIMITS.maxVoxVoxels));
    expect(vox()).toBe('500,000');
    expect(vox({ ...LIMITS, maxVoxVoxels: 750000 })).toBe('750,000');
    // Every number limits.json gives a person a sentence for is on the page (the search's weights and moves are not limits).
    const shown = limitRows().map((r) => r.value);
    for (const k of ['maxSide', 'maxCells', 'maxPictureSide', 'maxVoxSide', 'maxVoxVoxels', 'maxLevels', 'maxHistory', 'stepSize'] as const) expect(shown, k).toContain(formatCount(LIMITS[k]));
    expect(definitions({ weakMinArea: 6 })[3].meaning).toContain('6 studs or more');
    expect(definitions()[3].meaning).toContain(`${LIMITS.weakMinArea} studs or more`);
    for (const w of ['Grounded', 'Hung', 'Floating', 'Weak join', 'Stacked seam']) expect(definitions().map((d) => d.word)).toContain(w);
  });

  it('the key table is the one the views read: each row\'s keys do what it says, and keys with Ctrl need it', () => {
    expect(keyWords(KEYS.undo)).toBe('Ctrl+Z');
    expect(keyWords(KEYS.redo)).toBe('Ctrl+Shift+Z');
    expect(keyWords(KEYS.layerUp)).toBe('Page Up');
    expect(keyWords(KEYS.drawUse)).toBe('Space or Enter');
    const ev = (key: string, m: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...m });
    expect(isKey('undo', ev('z', { ctrlKey: true }))).toBe(true);
    expect(isKey('undo', ev('Z', { metaKey: true }))).toBe(true);
    expect(isKey('undo', ev('z'))).toBe(false);
    expect(isKey('undo', ev('z', { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isKey('redo', ev('Z', { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isKey('redo', ev('z', { ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false);
    // The views follow the table: the layer view's keys, the 3D view's and Undo on the page.
    const app = mount();
    button('Arch').click();
    const canvas = document.querySelector('.layer-canvas') as HTMLElement;
    const line = () => text('.layer-line');
    const before = line();
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: KEYS.layerUp.keys[0], bubbles: true, cancelable: true }));
    expect(line()).not.toBe(before);
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: KEYS.layerDown.keys[0], bubbles: true, cancelable: true }));
    expect(line()).toBe(before);
    button('Pyramid').click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(app.state().name).toBe('Arch');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    expect(app.state().name).toBe('Pyramid');
  });

  it('the page shows the About tables at #/about, and the brick maker\'s name only in the one disclaimer line', async () => {
    mount();
    window.location.hash = '#/about';
    await settle();
    const about = document.getElementById('about')!;
    expect(about.hidden).toBe(false);
    expect(about.querySelectorAll('table.about-table')).toHaveLength(4);
    expect(about.textContent!.match(/lego/gi)).toHaveLength(1);
    expect(about.querySelectorAll('h1')).toHaveLength(0);
  });
});

describe('AC-73: the README is written for the hobby builder', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  const sections = new Map<string, string>();
  for (const part of readme.split(/^## /m).slice(1)) {
    const nl = part.indexOf('\n');
    sections.set(part.slice(0, nl).trim(), part.slice(nl + 1));
  }
  it('has the five headings, and "Words used"', () => {
    for (const h of ['What it does', 'Who it is for', 'What is stored and where', 'How to delete your data', 'One honest limitation', 'Words used']) expect([...sections.keys()], h).toContain(h);
  });
  it('"One honest limitation" holds AC-44\'s sentence and says the check is about connections, not physics', () => {
    const s = sections.get('One honest limitation')!;
    expect(s.replace(/\s+/g, ' ')).toContain(CHECK.disclosure);
    expect(s).toMatch(/connections/);
    expect(s).toMatch(/not physics/);
  });
  it('shows how to use a MagicaVoxel file (opening "Start from" first) and how to open the LDraw file, with no code block', () => {
    expect(readme).toMatch(/MagicaVoxel/);
    expect(readme).toMatch(/\.vox/);
    expect(readme).toMatch(/LeoCAD|LDView/);
    // CR-5, from M7: the steps open "Start from" first, then press "Open a .vox file".
    const how = sections.get('How to use it')!.replace(/\s+/g, ' ');
    const magica = how.slice(how.indexOf('MagicaVoxel'));
    expect(magica.indexOf('**Start from**')).toBeGreaterThan(-1);
    expect(magica.indexOf('**Start from**')).toBeLessThan(magica.indexOf('**Open a .vox file**'));
    expect(readme).not.toMatch(/```|~~~/);
    // No indented code block either: no line of four spaces after a blank line outside a list.
    expect(readme).not.toMatch(/\n\n {4}\S/);
  });
  it('"Words used" explains LDraw, voxel, stud and stacked seam, with the About page\'s words', () => {
    const s = sections.get('Words used')!.replace(/\s+/g, ' ');
    for (const w of WORDS) {
      expect(s, w.word).toContain(`**${w.word}**`);
      expect(s, w.word).toContain(w.meaning);
    }
  });
  it('says what is stored and how to delete it, as About does', () => {
    expect(sections.get('What is stored and where')).toMatch(/Supabase/);
    expect(sections.get('How to delete your data')).toMatch(/Delete all my data/);
    expect(sections.get('How to delete your data')).toMatch(/Delete my account/);
    expect(readme.toLowerCase()).not.toContain('lego');
  });
});

describe('the #/sample/<name> route (SPEC section 4; AC-68 measures a page load with it)', () => {
  it('picks the sample as a click would, and leaves #/ in the address, so a reload keeps later work', async () => {
    window.location.hash = '#/sample/arch';
    const app = mount();
    expect(app.state().name).toBe('Arch');
    expect(app.state().bricks).toEqual(tileGreedy(modelOf('Arch')));
    expect(window.location.hash).toBe('#/');
    expect(text('#results-status')).toBe('Arch: made 10 bricks. Holds together.');
    expect(button('Arch').getAttribute('aria-pressed')).toBe('true');
    expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(false);
  });

  it('over a kept draft it is one step: Undo brings the draft back', () => {
    storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text: 'layer 0\n11\n', bricks: null, settings: {}, name: 'Mine', source: 'drawn', sampleId: null, row: null, at: 1 }));
    window.location.hash = '#/sample/letter-f';
    const app = mount();
    expect(app.state().name).toBe('Letter F');
    button(UNDO).click();
    expect(app.state().name).toBe('Mine');
  });

  it('an unknown sample, or a name that is not one, leaves the workspace as it was', () => {
    for (const h of ['#/sample/castle', '#/sample/', '#/sample/ARCH']) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      window.location.hash = h;
      const app = mount();
      expect(app.state().model, h).toBeNull();
      expect((document.querySelector('.workspace') as HTMLElement).hidden).toBe(false);
    }
  });
});

describe('R2.1-5: the page keeps a picture as its base, not its full-size pixels', () => {
  const file = (name: string, bytes: Uint8Array): FileLike => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer });
  it('a 2,000 x 1,000 picture: the state holds at most 192 x 96 pixels and the size; its settings make the same models as the full grid', async () => {
    const w = 2000;
    const h = 1000;
    const rgba = new Uint8Array(4 * w * h);
    for (let i = 0; i < w * h; i += 1) rgba.set([(i * 13) % 256, (i * 7) % 256, i % 256, 255], 4 * i);
    const app = mount({ decodePicture: async () => ({ w, h, rgba }) });
    const input = document.getElementById('open-picture') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file('wide.png', pngHeader(w, h))], configurable: true });
    input.dispatchEvent(new Event('change'));
    await app.settled();
    const pic = app.page().picture!;
    expect([pic.grid.srcW, pic.grid.srcH]).toEqual([w, h]);
    expect(pic.grid.base.grey.length).toBeLessThanOrEqual(192 * 96);
    expect(Object.keys(pic.grid).sort()).toEqual(['base', 'srcH', 'srcW']);
    // Nothing in the page's state of the picture holds more than the base's pixels (192 x 96, three bytes each for colour).
    const arrays: number[] = [];
    const walk = (x: unknown, depth: number): void => {
      if (ArrayBuffer.isView(x)) arrays.push((x as Uint8Array).length);
      else if (x && typeof x === 'object' && depth < 6) for (const v of Object.values(x)) walk(v, depth + 1);
    };
    walk(app.page(), 0);
    expect(Math.max(...arrays)).toBeLessThanOrEqual(3 * 192 * 96);
    const full = gridFromRgba(w, h, rgba);
    const levels = document.getElementById('picture-levels') as HTMLInputElement;
    for (const lv of ['3', '20']) {
      levels.value = lv;
      levels.dispatchEvent(new Event('change'));
      const want = fitPicture(full, { levels: Number(lv), invert: false, colour: 'picture' });
      expect(want.ok).toBe(true);
      if (want.ok) expect(Array.from(app.state().model!.cells)).toEqual(Array.from(want.model.cells));
    }
  });
});

describe('R3.F-1: on a canvas that CSS shrinks, the 3D view\'s dot floors are counted in screen pixels', () => {
  /** A model with a weak join: a 1x4 on one stud, `w` wide and `d` deep so the canvas is wide. */
  function weakModel(w: number, d: number): Model {
    const rows = (z: number) =>
      Array.from({ length: d }, (_, r) => {
        const row: string[] = Array.from({ length: w }, () => (z === 0 ? '1' : '.'));
        if (r === 0) {
          if (z === 1) row[w - 1] = '2';
          if (z === 2) for (let x = w - 4; x < w; x += 1) row[x] = '5';
        }
        return row.join('');
      }).join('\n');
    const r = parseLayerText(`layer 0\n${rows(0)}\nlayer 1\n${rows(1)}\nlayer 2\n${rows(2)}\n`);
    if (!r.ok) throw new Error(r.error.message);
    return r.model;
  }
  const ellipses = (maxWidth: number, m: Model) => {
    const seen: number[][] = [];
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(function (this: HTMLCanvasElement) {
      const ctx = fakeCtx(this) as unknown as Record<string, unknown>;
      // The dot is the ellipse that is filled (a stud ring is stroked).
      let last: number[] | null = null;
      ctx.beginPath = () => void (last = null);
      ctx.ellipse = (...a: number[]) => void (last = a);
      ctx.fill = () => void (last && seen.push(last));
      return ctx as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
    const bricks = tileGreedy(m);
    const flags = flagsOf(checkModel(m, bricks));
    expect(flags.filter((f) => f === 'weak')).toHaveLength(1);
    const v = mountIsoView(bricks, m, { maxWidth, flags });
    const width = (v.element.querySelector('canvas') as HTMLCanvasElement).width;
    v.destroy();
    expect(seen).toHaveLength(1);
    const dot = seen[0];
    return { rx: dot[2], ry: dot[3], width };
  };
  it('a 48 x 48 model in a 200 px box: the canvas is wider than its box, and the top dot\'s floor grows by the same ratio', () => {
    const m = weakModel(48, 48);
    const narrow = ellipses(200, m);
    const shrink = narrow.width / 198;
    expect(shrink).toBeGreaterThan(1.5);
    expect(narrow.rx).toBeCloseTo(3 * shrink, 6);
    expect(narrow.ry).toBeCloseTo(1.8 * shrink, 6);
  });
  it('the nearest case: on a desktop the canvas fits its box, and the floor is as before (3 by 1.8 px)', () => {
    const wide = ellipses(1280, weakModel(48, 48));
    expect(wide.width).toBeLessThanOrEqual(1278);
    expect(wide.rx).toBe(3);
    expect(wide.ry).toBe(1.8);
  });
});

describe("m4's Suggestion 8: the parts table writes its counts as the summary does", () => {
  it('"4,840" in a row and in the total; "10" stays "10"', () => {
    const t = partsTable([
      { part: '3001', description: 'Brick 2 x 4', colour: 'Red', colourCode: 4, count: 4840 },
      { part: '3005', description: 'Brick 1 x 1', colour: 'Red', colourCode: 4, count: 10 },
    ]);
    expect([...t.querySelectorAll('tbody td.num')].map((td) => td.textContent)).toEqual(['4', '4,840', '4', '10']);
    expect(t.querySelector('tfoot td')?.textContent).toBe('4,850');
  });
});

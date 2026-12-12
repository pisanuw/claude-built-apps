// @vitest-environment jsdom
/**
 * Milestone 2's pieces on their own: the pure `History` (AC-28, with S3-2's
 * `clear` and `update`), the draft store (AC-29), the isometric view's
 * display list and its controls (AC-30) and the draw editor (AC-27).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { cellAt, emptyModel, filledCount, type Model } from '../src/core/model';
import { tileGreedy, type Brick } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { DraftStore, DRAFT_KEY, MAX_PEOPLE, PEOPLE_KEY, type Draft } from '../src/ui/draft';
import { applyTool, cellText, mountEditor, resizeModel, setCell } from '../src/ui/editor';
import { History } from '../src/ui/history';
import { edgeColour } from '../src/ui/contrast';
import { LIGHT_THEME } from '../src/ui/layer-view';
import { describeModel, isoBounds, isoDisplayList, mountIsoView, paintIso, project, shade, toView, TURN_LEFT, TURN_RIGHT, type IsoCell, type Turn } from '../src/ui/iso';
import { STATES } from '../src/ui/states';
import { brick, randomModel, rng } from './helpers';

const modelOf = (text: string) => (parseLayerText(text) as { ok: true; model: Model }).model;
const sampleModel = (name: string) => modelOf(sampleNamed(name)!.text);

describe('AC-28: History', () => {
  it('undoes and redoes changes, and a new change clears the redo list', () => {
    const h = new History<string>(100);
    expect([h.canUndo(), h.canRedo()]).toEqual([false, false]);
    expect(h.undo('a')).toBeNull();
    expect(h.redo('a')).toBeNull();
    h.record('a'); // a -> b
    h.record('b'); // b -> c
    expect(h.undo('c')).toBe('b');
    expect(h.undo('b')).toBe('a');
    expect(h.canUndo()).toBe(false);
    expect(h.redo('a')).toBe('b');
    expect(h.sizes()).toEqual({ undo: 1, redo: 1 });
    h.record('b'); // b -> d: the redo list ("c") goes
    expect(h.canRedo()).toBe(false);
    expect(h.undo('d')).toBe('b');
  });

  it('keeps at most the limit (100 in limits.json), the oldest going first', () => {
    const h = new History<number>(100);
    for (let i = 0; i < 150; i += 1) h.record(i);
    expect(h.sizes().undo).toBe(100);
    let s: number | null = 150;
    const back: number[] = [];
    while ((s = h.undo(s as number)) !== null) back.push(s);
    expect(back[0]).toBe(149);
    expect(back[back.length - 1]).toBe(50);
    expect(() => new History(0)).toThrow(RangeError);
  });

  it("S3-2's interface: clear() empties both lists; update() rewrites every kept state (the saved row on its model's states)", () => {
    type S = { model: string; lineage: number; row: string | null };
    const h = new History<S>(10);
    h.record({ model: 'sample', lineage: 1, row: null });
    h.record({ model: 'a', lineage: 2, row: null });
    h.record({ model: 'b', lineage: 2, row: null });
    h.undo({ model: 'c', lineage: 2, row: null });
    h.update((s) => (s.lineage === 2 ? { ...s, row: 'row-1' } : s));
    const cur = { model: 'b', lineage: 2, row: 'row-1' };
    expect(h.redo(cur)).toEqual({ model: 'c', lineage: 2, row: 'row-1' });
    expect(h.undo({ model: 'c', lineage: 2, row: 'row-1' })).toEqual(cur);
    expect(h.undo(cur)).toEqual({ model: 'a', lineage: 2, row: 'row-1' });
    expect(h.undo({ model: 'a', lineage: 2, row: 'row-1' })).toEqual({ model: 'sample', lineage: 1, row: null });
    h.clear();
    expect(h.sizes()).toEqual({ undo: 0, redo: 0 });
  });
});

/** A Storage over a Map; `fail` makes every call throw, as a blocked browser does. */
function memoryStorage(): Storage & { map: Map<string, string>; fail: boolean } {
  const map = new Map<string, string>();
  const s = {
    map,
    fail: false,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem(k: string) {
      if (s.fail) throw new Error('blocked');
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      if (s.fail) throw new Error('blocked');
      map.set(k, String(v));
    },
    removeItem(k: string) {
      if (s.fail) throw new Error('blocked');
      map.delete(k);
    },
    clear: () => map.clear(),
  };
  return s;
}

const draft = (text: string, extra: Partial<Draft> = {}): Draft => ({ text, bricks: null, settings: {}, name: 'Model', source: 'drawn', sampleId: null, row: null, ...extra });

describe('AC-29: the draft store', () => {
  it('keeps the signed-out draft and gives it back to anyone, the newer of two drafts first', () => {
    let t = 1;
    const st = memoryStorage();
    const store = new DraftStore(() => st, () => (t += 1));
    expect(store.load(null)).toBeNull();
    expect(store.save(draft('layer 0\n1\n', { bricks: '0,0,0,1,1,1', name: 'Pyramid', source: 'sample', sampleId: 'pyramid', settings: { seed: 1 } }), null)).toBe('saved');
    expect(store.load(null)).toEqual({ draft: draft('layer 0\n1\n', { bricks: '0,0,0,1,1,1', name: 'Pyramid', source: 'sample', sampleId: 'pyramid', settings: { seed: 1 } }), owner: null });
    expect(store.load('u-a')?.draft.text).toBe('layer 0\n1\n');
    expect(store.blocked()).toBe(false);
    expect(store.save(null, null)).toBe('cleared');
    expect(store.load(null)).toBeNull();
  });

  it("keeps a model from an account under its person's id: shown only while that id is signed in, hidden (not deleted) when nobody is, never shown to another person", () => {
    let t = 1;
    const st = memoryStorage();
    const store = new DraftStore(() => st, () => (t += 1));
    store.save(draft('open work'), null);
    store.save(draft('A castle'), 'u-a');
    expect(store.load('u-a')?.draft.text).toBe('A castle');
    // A failed session refresh reports nobody: A's draft is hidden, not deleted.
    expect(store.load(null)?.draft.text).toBe('open work');
    expect(store.load('u-b')?.draft.text).toBe('open work');
    expect(store.load('u-a')).toEqual({ draft: draft('A castle'), owner: 'u-a' });
    // Newer signed-out work wins over an older account draft for that same person.
    store.save(draft('newer open work'), null);
    expect(store.load('u-a')?.draft.text).toBe('newer open work');
    // Clearing A's draft removes it and its place in the list.
    store.save(null, 'u-a');
    expect(st.map.has(`${DRAFT_KEY}.u-a`)).toBe(false);
    expect(JSON.parse(st.map.get(PEOPLE_KEY) ?? '[]')).toEqual([]);
  });

  it('keeps the drafts of at most 3 person ids, the one used longest ago going first', () => {
    let t = 1;
    const st = memoryStorage();
    const store = new DraftStore(() => st, () => (t += 1));
    for (const p of ['p1', 'p2', 'p3']) store.save(draft(`by ${p}`), p);
    store.save(draft('by p1 again'), 'p1');
    store.save(draft('by p4'), 'p4');
    expect(MAX_PEOPLE).toBe(3);
    expect(JSON.parse(st.map.get(PEOPLE_KEY)!)).toEqual(['p3', 'p1', 'p4']);
    expect(store.load('p2')).toBeNull();
    expect(store.load('p1')?.draft.text).toBe('by p1 again');
    expect(store.load('p4')?.draft.text).toBe('by p4');
  });

  it('a draft over 500,000 characters is not stored, and the one it replaces goes; a damaged or foreign value is ignored', () => {
    const st = memoryStorage();
    const store = new DraftStore(() => st);
    store.save(draft('small'), null);
    expect(store.save(draft('x'.repeat(500_001)), null)).toBe('too-large');
    expect(store.load(null)).toBeNull();
    for (const v of ['not json', '[]', '{"v":2}', JSON.stringify({ v: 1, text: 1 }), JSON.stringify({ v: 1, text: '', bricks: 3, settings: {}, name: '', source: '', sampleId: null, at: 1 }), JSON.stringify({ v: 1, text: '', bricks: null, settings: [], name: '', source: '', sampleId: null, at: 1 })]) {
      st.map.set(DRAFT_KEY, v);
      expect(store.load(null), v).toBeNull();
    }
    st.map.set(PEOPLE_KEY, 'not json');
    store.save(draft('a'), 'u-x');
    expect(JSON.parse(st.map.get(PEOPLE_KEY)!)).toEqual(['u-x']);
    st.map.set(PEOPLE_KEY, '{"a":1}');
    store.save(draft('a'), 'u-y');
    expect(JSON.parse(st.map.get(PEOPLE_KEY)!)).toEqual(['u-y']);
  });

  it('with storage blocked (the accessor throws, or every call throws) nothing fails and the store says so', () => {
    const throwing = new DraftStore(() => {
      throw new Error('SecurityError');
    });
    expect(throwing.blocked()).toBe(true);
    expect(throwing.save(draft('a'), null)).toBe('blocked');
    expect(throwing.load(null)).toBeNull();
    const st = memoryStorage();
    st.fail = true;
    const failing = new DraftStore(() => st);
    expect(failing.blocked()).toBe(true);
    expect(failing.save(draft('a'), null)).toBe('blocked');
    expect(failing.load('u-a')).toBeNull();
    expect(new DraftStore(() => null).blocked()).toBe(true);
    // The default is the browser's own local storage.
    expect(new DraftStore().blocked()).toBe(false);
  });
});

/**
 * The exact-order check: along each sampled view ray, the cube the painter
 * draws last must be the cube the ray meets first. A ray through the screen
 * point (X, Y) is B + t (1, 1, -1); t grows away from the viewer.
 */
function paintedEqualsNearest(cells: readonly IsoCell[]): { checked: number; wrong: number } {
  const c = Math.sqrt(3) / 2;
  const b = isoBounds(cells);
  let checked = 0;
  let wrong = 0;
  for (let X = b.x0 + 0.0137; X < b.x1; X += 0.0931) {
    for (let Y = b.y0 + 0.0071; Y < b.y1; Y += 0.0877) {
      const u0 = X / c;
      const base = [u0, 0, -Y - u0 / 2];
      const dir = [1, 1, -1];
      let painted = -1;
      let nearest = -1;
      let nearestT = Infinity;
      cells.forEach((cell, i) => {
        const lo = [cell.u, cell.v, cell.z];
        let t0 = -Infinity;
        let t1 = Infinity;
        for (let k = 0; k < 3; k += 1) {
          const a = (lo[k] - base[k]) / dir[k];
          const z = (lo[k] + 1 - base[k]) / dir[k];
          t0 = Math.max(t0, Math.min(a, z));
          t1 = Math.min(t1, Math.max(a, z));
        }
        if (t0 < t1) {
          painted = i;
          if (t0 < nearestT) {
            nearestT = t0;
            nearest = i;
          }
        }
      });
      if (painted >= 0) {
        checked += 1;
        if (painted !== nearest) wrong += 1;
      }
    }
  }
  return { checked, wrong };
}

describe('AC-30: the isometric display list', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return fakeCtx(this) as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
  });
  afterEach(() => vi.restoreAllMocks());
  const crossing: Brick[] = [brick(0, 3, 0, 8, 1, 5), brick(3, 0, 1, 1, 8, 14)];
  const crossDims = { w: 8, d: 8, h: 2 };
  const under: Brick[] = [brick(0, 0, 0, 8, 2, 2), brick(4, 1, 1, 1, 1, 5)];
  const underDims = { w: 8, d: 2, h: 2 };

  it('orders the cells back to front, exactly: two crossing 1x8 bricks in adjacent layers, and a 2x8 under a 1x1, at all four turns', () => {
    for (const [bricks, dims] of [
      [crossing, crossDims],
      [under, underDims],
    ] as const) {
      for (const turn of [0, 1, 2, 3] as Turn[]) {
        const list = isoDisplayList(bricks, dims, { turn, maxLayer: dims.h - 1 });
        const r = paintedEqualsNearest(list);
        expect(r.checked, `turn ${turn}`).toBeGreaterThan(100);
        expect(r.wrong, `turn ${turn}`).toBe(0);
      }
    }
  });

  it('the check itself fails for an order that is not back to front', () => {
    const list = isoDisplayList(crossing, crossDims, { turn: 0, maxLayer: 1 });
    expect(paintedEqualsNearest([...list].reverse()).wrong).toBeGreaterThan(0);
  });

  it('on random tilings, every cell appears once, and the order is exact', () => {
    const r = rng(30);
    for (let i = 0; i < 12; i += 1) {
      const m = randomModel(r, { w: 6, d: 6, h: 4 });
      const bricks = tileGreedy(m);
      const turn = (i % 4) as Turn;
      const list = isoDisplayList(bricks, m, { turn, maxLayer: m.h - 1 });
      expect(list).toHaveLength(filledCount(m));
      expect(new Set(list.map((c) => `${c.x},${c.y},${c.z}`)).size).toBe(list.length);
      expect(paintedEqualsNearest(list).wrong).toBe(0);
    }
  });

  it('outlines brick edges only, and puts studs on top faces that show', () => {
    const list = isoDisplayList(under, underDims, { turn: 0, maxLayer: 1 });
    const at = (x: number, y: number, z: number) => list.find((c) => c.x === x && c.y === y && c.z === z)!;
    // The 2x8's cell (1, 0, 0): its top's -u and +u edges are inside the brick; -v is the brick's edge, +v inside.
    expect(at(1, 0, 0).faces.find((f) => f.kind === 'top')!.edges).toEqual([false, false, true, false]);
    // Its south side (-v, "right"): top and bottom always, its two ends inside the brick.
    expect(at(1, 0, 0).faces.find((f) => f.kind === 'right')!.edges).toEqual([true, true, false, false]);
    // The corner cell (0, 0, 0) shows its west side with an outlined end.
    expect(at(0, 0, 0).faces.find((f) => f.kind === 'left')!.edges).toEqual([true, true, true, false]);
    // Under the 1x1: no top face and no stud; the 1x1 itself has every top edge outlined.
    expect(at(4, 1, 0).faces.some((f) => f.kind === 'top')).toBe(false);
    expect(at(4, 1, 0).stud).toBe(false);
    expect(at(4, 1, 1).faces.find((f) => f.kind === 'top')!.edges).toEqual([true, true, true, true]);
    expect(at(4, 1, 1).stud).toBe(true);
    // Hidden sides are not drawn: (1, 1, 0) has a cell west and south of it.
    expect(at(1, 1, 0).faces.map((f) => f.kind)).toEqual(['top']);
  });

  it('four turns return the first list, "Show up to layer N" drops the layers above it, and toView turns without mirroring', () => {
    const m = sampleModel('Letter F');
    const bricks = tileGreedy(m);
    const base = isoDisplayList(bricks, m, { turn: 0, maxLayer: m.h - 1 });
    const view = mountIsoView(bricks, m, { maxWidth: 400 });
    for (let i = 0; i < 4; i += 1) view.setTurn(view.turn() + 1);
    expect(view.turn()).toBe(0);
    expect(view.list()).toEqual(base);
    view.setTurn(-1);
    expect(view.turn()).toBe(3);
    view.destroy();
    const low = isoDisplayList(bricks, m, { turn: 0, maxLayer: 0 });
    expect(low.every((c) => c.z === 0)).toBe(true);
    expect(low).toHaveLength(bricks.filter((b) => b.z === 0).reduce((n, b) => n + b.w * b.d, 0));
    // The layer-0 tops are visible again once the layers above are dropped.
    expect(low.filter((c) => c.stud)).toHaveLength(low.length);
    for (const t of [0, 1, 2, 3] as Turn[]) {
      // Each turn is a rotation: the determinant of the (x, y) -> (u, v) map is +1.
      const o = toView(0, 0, m, t);
      const ex = toView(1, 0, m, t);
      const ey = toView(0, 1, m, t);
      expect((ex.u - o.u) * (ey.v - o.v) - (ex.v - o.v) * (ey.u - o.u)).toBe(1);
    }
  });

  it('at turn 0, the projected +x axis turns counter-clockwise to the projected +y axis, as on a map seen from above ("Letter F")', () => {
    const m = sampleModel('Letter F');
    const list = isoDisplayList(tileGreedy(m), m, { turn: 0, maxLayer: m.h - 1 });
    const scr = (x: number, y: number) => {
      const c = list.find((k) => k.x === x && k.y === y && k.z === 0)!;
      return project(c.u + 0.5, c.v + 0.5, 0);
    };
    // The F's top bar runs east along y = 4; its stem runs south along x = 0.
    const west = scr(0, 4);
    const east = scr(3, 4);
    const south = scr(0, 0);
    const ax = [east[0] - west[0], east[1] - west[1]];
    const ay = [west[0] - south[0], west[1] - south[1]];
    // On a screen whose y points down, a negative cross product is a counter-clockwise turn.
    expect(ax[0] * ay[1] - ax[1] * ay[0]).toBeLessThan(0);
    // And east is to the right, north is up.
    expect(east[0]).toBeGreaterThan(west[0]);
    expect(south[1]).toBeGreaterThan(west[1]);
    // A mirror image (x and y swapped) turns the other way.
    const mirrored = [ay[0] * -1, ay[1]];
    expect(ax[0] * mirrored[1] - ax[1] * mirrored[0]).not.toBeLessThan(0);
  });

  it('describes the model in words, and shades the sides', () => {
    expect(describeModel({ w: 12, d: 10, h: 8 }, 148)).toBe('12 wide, 10 deep, 8 layers, 148 bricks');
    expect(describeModel({ w: 1, d: 1, h: 1 }, 1)).toBe('1 wide, 1 deep, 1 layer, 1 brick');
    expect(shade('#ffffff', 0.5)).toBe('rgb(128, 128, 128)');
    expect(isoBounds([])).toEqual({ x0: 0, y0: 0, x1: 1, y1: 1 });
  });
});

/** A canvas context that records what it is told. */
function fakeCtx(canvas: HTMLCanvasElement) {
  const calls: string[] = [];
  const ctx = {
    canvas,
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    setTransform: () => undefined,
    fillRect: (x: number, y: number, w: number, h: number) => calls.push(`fillRect ${ctx.fillStyle} ${x},${y},${w},${h}`),
    strokeRect: () => calls.push(`strokeRect ${ctx.strokeStyle}`),
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    closePath: () => undefined,
    fill: () => calls.push(`fill ${ctx.fillStyle}`),
    stroke: () => calls.push(`stroke ${ctx.strokeStyle}`),
    ellipse: () => calls.push('ellipse'),
    arc: () => calls.push('arc'),
    save: () => undefined,
    restore: () => undefined,
    rect: () => undefined,
    clip: () => undefined,
    setLineDash: (d: number[]) => calls.push(`dash ${d.length}`),
  };
  return ctx;
}

describe('AC-30: the isometric view on the page', () => {
  let noCanvas = false;
  let ctxs: ReturnType<typeof fakeCtx>[] = [];
  beforeEach(() => {
    noCanvas = false;
    ctxs = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      if (noCanvas) return null;
      const c = fakeCtx(this);
      ctxs.push(c);
      return c as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('style');
  });

  it('paints the background, then each face in its colour (the sides shaded), its brick edges and its studs', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 50;
    canvas.height = 50;
    const ctx = fakeCtx(canvas);
    paintIso(ctx as unknown as CanvasRenderingContext2D, isoDisplayList([brick(0, 0, 0, 1, 1, 5)], { w: 1, d: 1, h: 1 }, { turn: 0, maxLayer: 0 }), { canvas: '#010101' }, 10, 2);
    expect(ctx.calls[0]).toBe('fillRect #010101 0,0,50,50');
    expect(ctx.calls.filter((c) => c.startsWith('fill '))).toEqual(['fill #b40000', `fill ${shade('#b40000', 0.25)}`, `fill ${shade('#b40000', 0.45)}`]);
    // From M3 each face's edges and the stud take edgeColour of that face's own fill (AC-82): on Red and its shades, the light ink.
    const edges = [edgeColour('#b40000', LIGHT_THEME), edgeColour(shade('#b40000', 0.25), LIGHT_THEME), edgeColour(shade('#b40000', 0.45), LIGHT_THEME)];
    expect(edges).toEqual(['#ffffff', '#ffffff', '#ffffff']);
    expect(ctx.calls.filter((c) => c === 'stroke #ffffff')).toHaveLength(4 + 4 + 4 + 1);
    expect(ctx.calls.filter((c) => c === 'ellipse')).toHaveLength(1);
  });

  it('turns by its buttons and by Left and Right on the view, limits the layers, names itself, and redraws on hw-themechange', () => {
    const m = sampleModel('Pyramid');
    const bricks = tileGreedy(m);
    const view = mountIsoView(bricks, m);
    document.body.append(view.element);
    const canvas = view.element.querySelector('canvas')!;
    const click = (name: string) => [...view.element.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe('The model in 3D, seen from the south-west');
    expect(view.element.querySelector(`#${canvas.getAttribute('aria-describedby')}`)?.textContent).toBe('8 wide, 8 deep, 4 layers, 10 bricks');
    click(TURN_RIGHT);
    expect(view.turn()).toBe(1);
    expect(canvas.getAttribute('aria-label')).toBe('The model in 3D, seen from the south-east');
    click(TURN_LEFT);
    click(TURN_LEFT);
    expect(view.turn()).toBe(3);
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(view.turn()).toBe(0);
    const left = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    canvas.dispatchEvent(left);
    expect(left.defaultPrevented).toBe(true);
    expect(view.turn()).toBe(3);
    const other = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    canvas.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    const select = view.element.querySelector('select')!;
    expect(select.value).toBe('4');
    expect([...select.options].map((o) => o.textContent)).toEqual(['Layer 1', 'Layer 2', 'Layer 3', 'Layer 4']);
    select.value = '2';
    select.dispatchEvent(new Event('change'));
    expect(view.maxLayer()).toBe(1);
    expect(view.list().every((c) => c.z <= 1)).toBe(true);
    expect(canvas.getAttribute('aria-label')).toBe('The model in 3D, seen from the north-west, layers 1 to 2');
    view.setMaxLayer(99);
    expect(view.maxLayer()).toBe(3);
    // The theme: the background is drawn again in the new token.
    const drawn = () => ctxs.filter((c) => c.canvas === canvas).length;
    const n = drawn();
    document.documentElement.style.setProperty('--canvas-bg', '#0f1114');
    document.dispatchEvent(new CustomEvent('hw-themechange'));
    expect(drawn()).toBe(n + 1);
    expect(ctxs[ctxs.length - 1].calls[0]).toMatch(/^fillRect #0f1114 /);
    view.destroy();
    document.dispatchEvent(new CustomEvent('hw-themechange'));
    expect(drawn()).toBe(n + 1);
  });

  it('says so in words when the canvas cannot be drawn', () => {
    noCanvas = true;
    const view = mountIsoView([brick(0, 0, 0, 1, 1)], { w: 1, d: 1, h: 1 });
    const failed = view.element.querySelector('.canvas-error') as HTMLElement;
    expect(failed.hidden).toBe(false);
    expect(failed.textContent).toBe(STATES.canvas.error);
  });
});

describe('AC-27: the draw editor', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return fakeCtx(this) as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
  });
  afterEach(() => vi.restoreAllMocks());

  it('the tools: paint (Space toggles a cell of that colour), erase, fill layer; a drag only paints', () => {
    const m = emptyModel(3, 2, 2);
    const p = applyTool(m, 'paint', 1, 0, 1, 5);
    expect(cellAt(p, 1, 0, 1)).toBe(5);
    expect(cellAt(m, 1, 0, 1)).toBe(0);
    expect(cellAt(applyTool(p, 'paint', 1, 0, 1, 5), 1, 0, 1)).toBe(0);
    expect(cellAt(applyTool(p, 'paint', 1, 0, 1, 5, true), 1, 0, 1)).toBe(5);
    expect(cellAt(applyTool(p, 'paint', 1, 0, 1, 7), 1, 0, 1)).toBe(7);
    expect(cellAt(applyTool(p, 'erase', 1, 0, 1, 5), 1, 0, 1)).toBe(0);
    const f = applyTool(p, 'fill', 0, 0, 0, 2);
    expect(filledCount(f)).toBe(7);
    expect(cellAt(f, 1, 0, 1)).toBe(5);
    expect(cellAt(setCell(m, 2, 1, 1, 3), 2, 1, 1)).toBe(3);
  });

  it('resizes from the south-west corner, keeping the cells inside both boxes', () => {
    const m = setCell(setCell(emptyModel(3, 3, 2), 0, 0, 0, 1), 2, 2, 1, 4);
    const small = resizeModel(m, 2, 2, 1);
    expect([small.w, small.d, small.h]).toEqual([2, 2, 1]);
    expect(filledCount(small)).toBe(1);
    const big = resizeModel(m, 5, 4, 3);
    expect(cellAt(big, 2, 2, 1)).toBe(4);
    expect(filledCount(big)).toBe(2);
  });

  it('says where the cursor is and what is there, counting from 1: "Layer 2, x 3, y 4: red" or "empty"', () => {
    const m = setCell(emptyModel(4, 4, 2), 2, 3, 1, 5);
    expect(cellText(m, 2, 3, 1)).toBe('Layer 2, x 3, y 4: red');
    expect(cellText(m, 0, 0, 0)).toBe('Layer 1, x 1, y 1: empty');
    expect(cellText(setCell(m, 0, 0, 0, 3), 0, 0, 0)).toBe('Layer 1, x 1, y 1: light bluish gray');
  });

  it('works by keyboard: arrows move the cursor (up is north), Space and Enter use the tool, ] and [ change the layer; the live region says each', () => {
    let grid = emptyModel(4, 3, 2);
    const edits: Model[] = [];
    const ed = mountEditor({
      onEdit: (next) => {
        edits.push(next);
        grid = next;
        ed.show(next);
        return true;
      },
      onResize: () => undefined,
      onCopy: () => undefined,
      maxWidth: 200,
    });
    document.body.replaceChildren(ed.element);
    ed.show(grid);
    const canvas = ed.element.querySelector('canvas')!;
    const live = ed.element.querySelector('[aria-live="polite"]')!;
    const key = (k: string, target: Element = canvas) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    expect(canvas.getAttribute('aria-label')).toBe('Drawing grid, layer 1 of 2, 4 wide and 3 deep');
    key('ArrowRight');
    key('ArrowUp');
    expect(ed.cursor()).toEqual({ x: 1, y: 1 });
    expect(live.textContent).toBe('Layer 1, x 2, y 2: empty');
    key(' ');
    expect(cellAt(grid, 1, 1, 0)).toBe(5);
    expect(live.textContent).toBe('Layer 1, x 2, y 2: red');
    key('Enter');
    expect(cellAt(grid, 1, 1, 0)).toBe(0);
    key(']');
    expect(ed.layer()).toBe(1);
    expect(live.textContent).toBe('Layer 2, x 2, y 2: empty');
    key(']');
    expect(ed.layer()).toBe(1);
    key('[');
    expect(ed.layer()).toBe(0);
    // Keys inside a field stay the field's.
    const select = ed.element.querySelector('select')!;
    key(']', select);
    expect(ed.layer()).toBe(0);
    // Edges stop the cursor.
    for (let i = 0; i < 6; i += 1) key('ArrowLeft');
    for (let i = 0; i < 6; i += 1) key('ArrowDown');
    expect(ed.cursor()).toEqual({ x: 0, y: 0 });
    const other = new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true });
    canvas.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    // The tool and colour lists.
    const tools = [...ed.element.querySelectorAll('button.tool')];
    expect(tools.map((b) => b.textContent)).toEqual(['Paint', 'Erase', 'Fill layer']);
    expect(tools.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
    (tools[2] as HTMLButtonElement).click();
    expect(ed.tool()).toBe('fill');
    expect(tools.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    expect([...select.options].map((o) => o.textContent)).toHaveLength(16);
    select.value = '14';
    key(' ');
    expect(filledCount(grid)).toBe(12);
    expect(cellAt(grid, 3, 2, 0)).toBe(14);
    ed.setTool('erase');
    expect(ed.colour()).toBe(14);
    key(' ');
    expect(cellAt(grid, 0, 0, 0)).toBe(0);
    // Layer up and Layer down buttons.
    const btn = (name: string) => [...ed.element.querySelectorAll('button')].find((b) => b.textContent === name)!;
    btn('Layer up').click();
    expect(ed.layer()).toBe(1);
    expect(btn('Layer up').disabled).toBe(true);
    btn('Layer down').click();
    expect(ed.layer()).toBe(0);
    ed.destroy();
  });

  it('works by pointer: a press paints a cell (north at the top), a drag paints one stroke, the fill tool does not drag', () => {
    let grid = emptyModel(4, 4, 1);
    const calls: boolean[] = [];
    const ed = mountEditor({
      onEdit: (next, continues) => {
        calls.push(continues);
        grid = next;
        ed.show(next);
        return true;
      },
      onResize: () => undefined,
      onCopy: () => undefined,
      maxWidth: 4 * 40 + 4,
    });
    document.body.replaceChildren(ed.element);
    ed.show(grid);
    const canvas = ed.element.querySelector('canvas')!;
    // jsdom has no layout: a rectangle at the canvas's own size.
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height, right: canvas.width, bottom: canvas.height, x: 0, y: 0, toJSON: () => ({}) });
    const ptr = (type: string, x: number, y: number) => canvas.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }), { pointerId: 1 }));
    // 40 pixels a cell and 2 of padding: (2 + 20, 2 + 20) is the top-left cell, which is the north-west cell (0, 3).
    ptr('pointerdown', 22, 22);
    expect(cellAt(grid, 0, 3, 0)).toBe(5);
    ptr('pointermove', 62, 22);
    ptr('pointermove', 63, 23);
    ptr('pointermove', 102, 22);
    ptr('pointerup', 102, 22);
    expect([cellAt(grid, 1, 3, 0), cellAt(grid, 2, 3, 0)]).toEqual([5, 5]);
    expect(calls).toEqual([false, true, true]);
    ptr('pointermove', 142, 22);
    expect(cellAt(grid, 3, 3, 0)).toBe(0);
    // Outside the grid nothing happens.
    ptr('pointerdown', 500, 500);
    ptr('pointercancel', 0, 0);
    expect(calls).toHaveLength(3);
    // The fill tool fills on a press and does not paint on a drag.
    ed.setTool('fill');
    ptr('pointerdown', 22, 142);
    ptr('pointermove', 62, 142);
    expect(filledCount(grid)).toBe(16);
    expect(calls).toHaveLength(4);
    ed.destroy();
  });

  it('a refused edit says nothing; the size fields and "Copy as layer text" reach the page', () => {
    const resized: number[][] = [];
    let copied = 0;
    const ed = mountEditor({ onEdit: () => false, onResize: (w, d, h) => resized.push([w, d, h]), onCopy: () => (copied += 1), maxWidth: 200 });
    document.body.replaceChildren(ed.element);
    const live = ed.element.querySelector('[aria-live="polite"]')!;
    ed.element.querySelector('canvas')!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(live.textContent).toBe('');
    const w = ed.element.querySelector('#draw-width') as HTMLInputElement;
    const h = ed.element.querySelector('#draw-height') as HTMLInputElement;
    expect([w.value, h.value]).toEqual(['8', '4']);
    w.value = '60';
    w.dispatchEvent(new Event('change'));
    h.value = 'x';
    h.dispatchEvent(new Event('change'));
    expect(resized).toEqual([
      [48, 8, 4],
      [48, 8, 1],
    ]);
    [...ed.element.querySelectorAll('button')].find((b) => b.textContent === 'Copy as layer text')!.click();
    expect(copied).toBe(1);
    ed.say('hello');
    expect(live.textContent).toBe('hello');
  });
});

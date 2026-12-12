// @vitest-environment jsdom
/**
 * Milestone 4 on the page, under jsdom: "Improve the layout" with its worker
 * (AC-49), the card of what changed and Undo (AC-50), "Show stacked seams"
 * (AC-52), the new layout everywhere and "Make bricks" after it (AC-53),
 * the layout's settings in the draft, and the turning 3D view on the page
 * (AC-80 (a), (b), (d), (e), (f)). The worker here is a fake that runs the
 * real runner (src/worker/runner.ts) in the page's thread; Chromium runs the
 * real worker (e2e/m4.spec.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { improve } from '../src/core/improve';
import { parseLayerText } from '../src/core/layer-text';
import { metrics, stackedSeamEdges } from '../src/core/metrics';
import type { Model } from '../src/core/model';
import { checkModel } from '../src/core/stability';
import { brickText, readBrickText, tileGreedy, type Brick } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { MAKE_BRICKS, mountApp, readSettings, REDO, UNDO, type AppOptions, type TurnViewModule, type WorkerLike } from '../src/ui/app';
import { DraftStore, DRAFT_KEY } from '../src/ui/draft';
import { layerDrawList, seamLine, seamSegments, SEAM_LINE, SHOW_SEAMS } from '../src/ui/layer-view';
import { changeText, improvingText, STATES } from '../src/ui/states';
import * as turnModule from '../src/ui/turn-view';
import type { FromWorker, ToWorker } from '../src/worker/protocol';
import { createRunner } from '../src/worker/runner';
import { brick, modelOf as modelFromRows, rng } from './helpers';

/** A context that records what is drawn (the layer view's seam lines, the turning view's paint). */
const calls = new Map<HTMLCanvasElement, { op: string; style?: string; width?: number }[]>();
function fakeCtx(canvas: HTMLCanvasElement) {
  const noop = () => undefined;
  const list: { op: string; style?: string; width?: number }[] = [];
  calls.set(canvas, list);
  const ctx = {
    canvas,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    setTransform: noop,
    transform: noop,
    fillRect: (..._a: number[]) => list.push({ op: 'fillRect', style: ctx.fillStyle }),
    strokeRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    fill: () => list.push({ op: 'fill', style: ctx.fillStyle }),
    stroke: () => list.push({ op: 'stroke', style: ctx.strokeStyle, width: ctx.lineWidth }),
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

/**
 * A fake worker that runs the real runner. `hold` keeps it paused after each
 * run of moves until `next()` lets it go on, so a test can act while it runs.
 */
class FakeWorker implements WorkerLike {
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  sent: ToWorker[] = [];
  private waiting: (() => void) | null = null;
  done: Promise<void> = Promise.resolve();
  constructor(private readonly hold: boolean) {}
  private readonly runner = createRunner(
    (m) => {
      if (!this.terminated) this.onmessage?.({ data: m } as MessageEvent<FromWorker>);
    },
    () =>
      new Promise<void>((r) => {
        if (this.hold) this.waiting = r;
        else r();
      }),
  );
  postMessage(m: ToWorker): void {
    this.sent.push(m);
    const p = this.runner.onMessage(m);
    if (m.type === 'start') this.done = p;
  }
  terminate(): void {
    this.terminated = true;
  }
  /** Lets a held worker make its next run of moves. */
  async next(): Promise<void> {
    const w = this.waiting;
    this.waiting = null;
    w?.();
    await Promise.resolve();
    await Promise.resolve();
  }
  /** Lets a held worker run to its end. */
  async finish(): Promise<void> {
    while (this.waiting) await this.next();
    await this.done;
  }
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
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

let root: HTMLElement;
let storage: Storage;
let downloads: { file: string; text: string }[];
let workers: FakeWorker[];
let hold: boolean;
let tracked: [string, Record<string, string>][];

function mount(opts: AppOptions = {}) {
  return mountApp(root, {
    download: (f, _t, s) => downloads.push({ file: f, text: s }),
    yieldToPage: () => Promise.resolve(),
    drafts: new DraftStore(() => storage),
    reducedMotion: () => true,
    track: (n, p) => tracked.push([n, p]),
    createWorker: () => {
      const w = new FakeWorker(hold);
      workers.push(w);
      return w;
    },
    loadTurnView: async () => turnModule,
    ...opts,
  });
}

/** The wall of AC-48 as a draft: 10 x 1 cells, 4 layers, twenty aligned 1x2 bricks. */
const WALL_TEXT = 'layer 0\n1111111111\nlayer 1\n1111111111\nlayer 2\n1111111111\nlayer 3\n1111111111\n';
const WALL_BRICKS: Brick[] = [];
for (let z = 0; z < 4; z += 1) for (let x = 0; x < 10; x += 2) WALL_BRICKS.push(brick(x, 0, z, 2, 1));
const keepDraft = (text: string, bricks: Brick[], settings: Record<string, unknown> = {}) =>
  storage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, text, bricks: brickText(bricks), settings, name: 'Wall', source: 'drawn', sampleId: null, at: 1 }));

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  storage = memoryStorage();
  downloads = [];
  workers = [];
  hold = false;
  tracked = [];
  calls.clear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return fakeCtx(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-49: "Improve the layout" runs in a Web Worker', () => {
  it('has an effort list (Quick, Normal, Thorough; Normal at first), a seed box (1 at first), the buttons, and shows only with bricks', () => {
    mount();
    const box = document.querySelector('section.improve') as HTMLElement;
    expect(box.hidden).toBe(true);
    sampleButton('Arch').click();
    expect(box.hidden).toBe(false);
    const effort = document.getElementById('improve-effort') as HTMLSelectElement;
    expect([...effort.options].map((o) => [o.value, o.textContent])).toEqual([
      ['quick', 'Quick'],
      ['normal', 'Normal'],
      ['thorough', 'Thorough'],
    ]);
    expect(effort.value).toBe('normal');
    expect((document.getElementById('improve-seed') as HTMLInputElement).value).toBe('1');
    expect(button('Improve the layout')).toBeTruthy();
    expect(button('Try another layout')).toBeTruthy();
    expect(button('Cancel').hidden).toBe(true);
    expect(text('section.improve .hint')).toBe('The search tries other bricks for the same shape. It never adds a floating, hung or weak brick or a piece. Then it lowers a score of 10 for each brick and 3 for each stacked seam, so it may add a brick to take away 4 stacked seams.');
    type('layer 0\n11\n');
    expect(box.hidden).toBe(true);
  });

  it('sends the model, its bricks, the seed and the effort; shows a progress bar with a value and the words, at least every 1,000 moves', async () => {
    hold = true;
    mount();
    sampleButton('Arch').click();
    (document.getElementById('improve-effort') as HTMLSelectElement).value = 'thorough';
    button('Improve the layout').click();
    expect(workers).toHaveLength(1);
    const w = workers[0];
    const startMsg = w.sent[0];
    expect(startMsg.type).toBe('start');
    if (startMsg.type !== 'start') return;
    const m = modelOf('Arch');
    expect([startMsg.w, startMsg.d, startMsg.h, startMsg.seed, startMsg.effort]).toEqual([m.w, m.d, m.h, 1, 'thorough']);
    expect(startMsg.bricks).toBe(brickText(tileGreedy(m)));
    const bar = document.querySelector('[role="progressbar"]') as HTMLElement;
    expect((bar.parentElement as HTMLElement).hidden).toBe(false);
    // The first run of 1,000 moves is made: 1,000 of 4,000 (Arch has 10 bricks: 400 x 10).
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(text('.improve-text')).toBe(improvingText(25));
    expect(text('.improve-text')).toBe('Improving the layout... 25%');
    // The results status (the live region) has no number, which would stand still there (R4.1-5).
    expect(text('#results-status')).toBe('Improving the layout...');
    expect(button('Improve the layout').disabled).toBe(true);
    expect(button('Cancel').hidden).toBe(false);
    await w.next();
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    await w.finish();
    await flush();
    expect(w.terminated).toBe(true);
    expect((bar.parentElement as HTMLElement).hidden).toBe(true);
    expect(button('Cancel').hidden).toBe(true);
  });

  it('"Cancel" keeps the best valid layout found so far and says so; the worker is ended', async () => {
    hold = true;
    mount();
    keepDraft(WALL_TEXT, WALL_BRICKS);
    root.replaceChildren();
    mount();
    (document.getElementById('improve-effort') as HTMLSelectElement).value = 'thorough';
    button('Improve the layout').click();
    const w = workers[0];
    button('Cancel').focus();
    button('Cancel').click();
    expect(w.sent.map((m) => m.type)).toEqual(['start', 'cancel']);
    expect(text('.improve-text')).toBe('Improving the layout... 12% Stopping...');
    // The worker reads the cancel only after its next run of moves: the progress it sends first keeps "Stopping..." (R4.1-5).
    w.onmessage?.({ data: { type: 'progress', done: 2000, total: 8000 } } as MessageEvent<FromWorker>);
    expect(text('.improve-text')).toBe('Improving the layout... 25% Stopping...');
    await w.next();
    await w.done;
    await flush();
    expect(text('#results-status').startsWith(STATES.improve.stopped)).toBe(true);
    expect(text('#results-status')).toBe('Stopped early. Kept the best layout found so far.' + text('#results-status').slice(STATES.improve.stopped.length));
    expect(w.terminated).toBe(true);
    // The focus moves from the hidden Cancel to "Improve the layout".
    expect(document.activeElement).toBe(button('Improve the layout'));
  });

  it("m4's observation 1: pressed with the focus on it, \"Improve the layout\" (or \"Try another layout\") hands the focus to Cancel, not to the page; at the end it comes back", async () => {
    for (const name of ['Improve the layout', 'Try another layout']) {
      hold = true;
      workers.length = 0;
      root.replaceChildren();
      mount();
      sampleButton('Arch').click();
      // Thorough: 4,000 moves, so the held worker is still running after its first 1,000.
      (document.getElementById('improve-effort') as HTMLSelectElement).value = 'thorough';
      button(name).focus();
      button(name).click();
      expect(document.activeElement).toBe(button('Cancel'));
      await workers[0].finish();
      await flush();
      expect(document.activeElement).toBe(button('Improve the layout'));
    }
    // The nearest case: pressed by a click with the focus elsewhere, the focus is not taken.
    hold = true;
    workers.length = 0;
    root.replaceChildren();
    mount();
    sampleButton('Arch').click();
    (document.getElementById('layer-text') as HTMLElement).focus();
    button('Improve the layout').click();
    expect(document.activeElement).toBe(document.getElementById('layer-text'));
  });

  it('"Try another layout" runs with the seed plus 1, and the seed box says so', async () => {
    mount();
    sampleButton('Mushroom').click();
    button('Try another layout').click();
    await workers[0].done;
    await flush();
    const s = workers[0].sent[0];
    expect(s.type === 'start' && s.seed).toBe(2);
    expect((document.getElementById('improve-seed') as HTMLInputElement).value).toBe('2');
    // A seed box holding something else runs with 1, and says so: an empty box or spaces too, not 0 (R4.1-4).
    const seedBox = document.getElementById('improve-seed') as HTMLInputElement;
    for (const [value, k] of [['-4', 1], ['', 2], ['  ', 3]] as const) {
      seedBox.value = value;
      button('Improve the layout').click();
      await workers[k].done;
      await flush();
      const s2 = workers[k].sent[0];
      expect(s2.type === 'start' && s2.seed).toBe(1);
      expect(seedBox.value).toBe('1');
    }
    // 0 is a seed of its own.
    seedBox.value = '0';
    button('Improve the layout').click();
    await workers[4].done;
    const s3 = workers[4].sent[0];
    expect(s3.type === 'start' && s3.seed).toBe(0);
  });

  it('a change to the model while it runs ends the worker and drops its result: typing, a pick, Undo, "Start over"', async () => {
    hold = true;
    const changes: (() => void)[] = [() => type('layer 0\n11\n'), () => sampleButton('Pyramid').click(), () => button(UNDO).click(), () => (button('Start over').click(), button('Yes, start over').click())];
    for (const change of changes) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      workers = [];
      const app = mount();
      sampleButton('Pyramid').click();
      sampleButton('Arch').click();
      // Thorough: 4,000 moves, so the held worker pauses after its first 1,000.
      (document.getElementById('improve-effort') as HTMLSelectElement).value = 'thorough';
      button('Improve the layout').click();
      expect(app.improving()).toBe(true);
      const w = workers[0];
      change();
      expect(w.terminated).toBe(true);
      expect(app.improving()).toBe(false);
      const after = app.page();
      await w.finish();
      await flush();
      // Nothing it found reaches the page.
      expect(app.page()).toBe(after);
      expect(text('#results-status').includes('Bricks')).toBe(false);
    }
  });

  it('leaving the page ends the worker', () => {
    hold = true;
    mount();
    // The wall of AC-48: 2,000 moves, so the held worker is still running after its first 1,000 (R4.1-3).
    keepDraft(WALL_TEXT, WALL_BRICKS);
    root.replaceChildren();
    const app = mount();
    button('Improve the layout').click();
    expect(workers[0].terminated).toBe(false);
    expect(app.improving()).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(workers[0].terminated).toBe(true);
    expect(app.improving()).toBe(false);
  });

  it('an error in the worker, a worker that cannot start, or a result that is not a tiling: "The search could not run. Your layout is unchanged."', async () => {
    const app = mount();
    sampleButton('Arch').click();
    const before = app.page();
    // An error event, while it runs.
    hold = true;
    (document.getElementById('improve-effort') as HTMLSelectElement).value = 'thorough';
    button('Improve the layout').click();
    workers[0].onerror?.(new Event('error'));
    expect(text('#results-status')).toBe('The search could not run. Your layout is unchanged.');
    expect(workers[0].terminated).toBe(true);
    expect(app.page()).toBe(before);
    expect(button('Improve the layout').disabled).toBe(false);
    // A worker that cannot start.
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    const app2 = mount({
      createWorker: () => {
        throw new Error('no workers');
      },
    });
    sampleButton('Arch').click();
    button('Improve the layout').click();
    expect(text('#results-status')).toBe(STATES.improve.error);
    expect(app2.improving()).toBe(false);
    // A worker whose answer is not a tiling of the model, and one that says "error".
    for (const answer of [{ type: 'done', bricks: '0,0,0,1,1,1', stopped: false } as FromWorker, { type: 'error' } as FromWorker]) {
      document.body.innerHTML = '<div id="app"></div>';
      root = document.getElementById('app')!;
      let fake: WorkerLike | null = null;
      const app3 = mount({
        createWorker: () => {
          fake = { onmessage: null, onerror: null, postMessage: () => undefined, terminate: () => undefined };
          return fake;
        },
      });
      sampleButton('Arch').click();
      const was = app3.page();
      button('Improve the layout').click();
      (fake as unknown as WorkerLike).onmessage?.({ data: answer } as MessageEvent<FromWorker>);
      expect(text('#results-status')).toBe(STATES.improve.error);
      expect(app3.page()).toBe(was);
    }
  });

  it('a worker that throws on the start message, or on cancel, is an error too', () => {
    const bad: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage: () => {
        throw new Error('cannot clone');
      },
      terminate: () => {
        throw new Error('gone');
      },
    };
    mount({ createWorker: () => bad });
    sampleButton('Arch').click();
    button('Improve the layout').click();
    expect(text('#results-status')).toBe(STATES.improve.error);
    // Cancel with nothing running does nothing.
    button('Cancel').click();
    expect(text('#results-status')).toBe(STATES.improve.error);
    let posts = 0;
    const cancelFails: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage: (m) => {
        posts += 1;
        if (m.type === 'cancel') throw new Error('gone');
      },
      terminate: () => undefined,
    };
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app')!;
    mount({ createWorker: () => cancelFails });
    sampleButton('Arch').click();
    button('Improve the layout').click();
    button('Cancel').click();
    expect(posts).toBe(2);
    expect(text('#results-status')).toBe(STATES.improve.error);
  });
});

describe('AC-50: the card says what changed, Undo brings back the layout before', () => {
  it("the wall of AC-48: 'Bricks 20 to 8. Stacked seams 12 to 0. Verdict: Holds together.', equal to metrics and checkModel of the two layouts", async () => {
    keepDraft(WALL_TEXT, WALL_BRICKS);
    const app = mount();
    const m = app.page().model!;
    expect(app.page().bricks).toHaveLength(20);
    button('Improve the layout').click();
    await workers[0].done;
    await flush();
    const after = app.page().bricks!;
    const expected = improve(m, WALL_BRICKS, 1, 'normal').bricks;
    expect(brickText(after)).toBe(brickText(expected));
    const card = changeText({ bricks: 20, seams: metrics(WALL_BRICKS).alignedSeams }, { bricks: metrics(after).brickCount, seams: metrics(after).alignedSeams, verdict: checkModel(m, after).verdict }, String);
    expect(card).toBe('Bricks 20 to 8. Stacked seams 12 to 0. Verdict: Holds together.');
    expect(text('.improve-result')).toBe(card);
    expect(text('#results-status')).toBe(card);
    expect(app.page().settings).toEqual({ seed: 1, effort: 'normal', engine: 1 });
    expect(tracked).toContainEqual(['improved', { effort: 'normal' }]);
    // Undo: the layout before, and no card; Redo: the improved layout and its card again.
    button(UNDO).click();
    expect(brickText(app.page().bricks!)).toBe(brickText(WALL_BRICKS));
    expect((document.querySelector('.improve-result') as HTMLElement).hidden).toBe(true);
    expect(app.page().settings).toEqual({});
    button(REDO).click();
    expect(brickText(app.page().bricks!)).toBe(brickText(expected));
    expect(text('.improve-result')).toBe(card);
  });

  it('a search that finds nothing better leaves the layout and says so', async () => {
    // A checkerboard of two colours: only 1x1 bricks, no move helps.
    const app = mount();
    type('layer 0\n1212\n2121\n');
    button(MAKE_BRICKS).click();
    await app.settled();
    const before = app.page();
    button('Improve the layout').click();
    await workers[0].done;
    await flush();
    expect(text('#results-status')).toBe('No better layout was found. Your layout is unchanged.');
    expect(app.page()).toBe(before);
    expect(app.history().undo).toBe(2);
  });

  it('the verdict after "Improve the layout" is never worse than before, on the six samples', async () => {
    const rank = (v: string) => ['Holds together', 'Holds, with notes', 'Will fall'].indexOf(v);
    const app = mount();
    for (const name of ['Pyramid', 'Arch', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F']) {
      sampleButton(name).click();
      const before = checkModel(app.page().model!, app.page().bricks!).verdict;
      button('Improve the layout').click();
      await workers.at(-1)!.done;
      await flush();
      const after = checkModel(app.page().model!, app.page().bricks!).verdict;
      expect(rank(after), name).toBeLessThanOrEqual(rank(before));
      expect(text('.summary-card .verdict')).toBe(after);
    }
  });
});

describe('AC-53: the new layout everywhere, and "Make bricks" starts again from the greedy tiling', () => {
  it('the summary, the parts total, the steps and the LDraw file are of the improved layout', async () => {
    keepDraft(WALL_TEXT, WALL_BRICKS);
    const app = mount();
    button('Improve the layout').click();
    await workers[0].done;
    await flush();
    const after = app.page().bricks!;
    expect(after).toHaveLength(8);
    const numbers = [...document.querySelectorAll('.summary-card dt')].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(numbers[0]).toEqual(['Bricks', '8']);
    expect(text('table.parts tfoot td')).toBe('8');
    button('LDraw file').click();
    const ldr = downloads.at(-1)!.text;
    expect(ldr.split('\r\n').filter((l) => l.startsWith('1 '))).toHaveLength(8);
    tab('Steps').click();
    expect(text('.step-count')).toMatch(/^Step 1 of 4$/);
    // The draft keeps the improved layout with its settings.
    const draft = JSON.parse(storage.getItem(DRAFT_KEY)!);
    expect(draft.bricks).toBe(brickText(after));
    expect(draft.settings).toEqual({ seed: 1, effort: 'normal', engine: 1 });
    // "Make bricks" afterwards: the greedy tiling, no settings.
    button(MAKE_BRICKS).click();
    await app.settled();
    expect(brickText(app.page().bricks!)).toBe(brickText(tileGreedy(app.page().model!)));
    expect(app.page().settings).toEqual({});
    expect((document.querySelector('.improve-result') as HTMLElement).hidden).toBe(true);
  });

  it('a reload brings back the improved layout and its settings; settings that are not an improved layout are dropped', async () => {
    keepDraft(WALL_TEXT, improve(modelFromRows(Array.from({ length: 4 }, () => ['1111111111'])), WALL_BRICKS, 3, 'quick').bricks, { seed: 3, effort: 'quick', engine: 1 });
    const app = mount();
    expect(app.page().bricks).toHaveLength(8);
    expect(app.page().settings).toEqual({ seed: 3, effort: 'quick', engine: 1 });
    expect(readSettings({ seed: 3, effort: 'slow', engine: 1 })).toEqual({});
    expect(readSettings({ seed: -1, effort: 'quick', engine: 1 })).toEqual({});
    expect(readSettings({ seed: 1.5, effort: 'quick', engine: 1 })).toEqual({});
    expect(readSettings({ seed: 1, effort: 'quick', engine: '1' })).toEqual({});
    expect(readSettings(null)).toEqual({});
    expect(readSettings({ seed: 4294967295, effort: 'thorough', engine: 1, extra: 'x' })).toEqual({ seed: 4294967295, effort: 'thorough', engine: 1 });
  });

  it('"Add supports" after an improved layout makes the bricks again from scratch and says so', async () => {
    // The wall of AC-48 with one cell floating two layers above it.
    const text6 = `${WALL_TEXT}layer 4\n..........\nlayer 5\n1.........\n`;
    keepDraft(text6, [...WALL_BRICKS, brick(0, 0, 5, 1, 1)]);
    const app = mount();
    expect(text('.summary-card .verdict')).toBe('Will fall');
    button('Improve the layout').click();
    await workers[0].done;
    await flush();
    expect(app.page().bricks).toHaveLength(9);
    expect(app.page().settings).toEqual({ seed: 1, effort: 'normal', engine: 1 });
    button('Add supports').click();
    await app.settled();
    expect(text('#results-status')).toBe('Added 1 cell under 1 piece. The bricks were made again from scratch. Holds together.');
    expect(brickText(app.page().bricks!)).toBe(brickText(tileGreedy(app.page().model!)));
    expect(app.page().settings).toEqual({});
  });
});

describe('AC-52: "Show stacked seams"', () => {
  const wall = (rows: number[][]) => {
    // A wall 12 x 1 cells, one row of bricks per layer, lengths as given.
    const bricks: Brick[] = [];
    rows.forEach((lengths, z) => {
      let x = 0;
      for (const l of lengths) {
        bricks.push(brick(x, 0, z, l, 1));
        x += l;
      }
    });
    return bricks;
  };

  it("the display list has the edges, checked on AC-7's walls", () => {
    const aligned = wall([
      [4, 4, 4],
      [4, 4, 4],
    ]);
    const dims = { w: 12, d: 1, h: 2 };
    expect(stackedSeamEdges(aligned, 0)).toEqual([
      { x: 3, y: 0, side: 'east' },
      { x: 7, y: 0, side: 'east' },
    ]);
    expect(stackedSeamEdges(aligned, 1)).toEqual([]);
    // Upright lines at x = 4 and 8 on the screen, the row's full height.
    expect(layerDrawList(aligned, dims, 0, { seams: true }).stacked).toEqual([
      { x1: 4, y1: 0, x2: 4, y2: 1 },
      { x1: 8, y1: 0, x2: 8, y2: 1 },
    ]);
    expect(layerDrawList(aligned, dims, 0).stacked).toEqual([]);
    const staggered = wall([
      [4, 4, 4],
      [2, 4, 4, 2],
    ]);
    expect(layerDrawList(staggered, dims, 0, { seams: true }).stacked).toEqual([]);
    // Two 1x1 side by side with nothing above: a seam but not a stacked one.
    expect(stackedSeamEdges([brick(0, 0, 0, 1, 1), brick(1, 0, 0, 1, 1)], 0)).toEqual([]);
    // A north edge: two 1x2 along x, one over the other in y, twice.
    const north = [brick(0, 0, 0, 2, 1), brick(0, 1, 0, 2, 1), brick(0, 0, 1, 2, 1), brick(0, 1, 1, 2, 1)];
    expect(stackedSeamEdges(north, 0)).toEqual([
      { x: 0, y: 0, side: 'north' },
      { x: 1, y: 0, side: 'north' },
    ]);
    // Level lines at the top of row 1 (y = 0 is the south row, drawn at row 1 of 2).
    expect(seamSegments(north, { w: 2, d: 2, h: 2 }, 0)).toEqual([
      { x1: 0, y1: 1, x2: 1, y2: 1 },
      { x1: 1, y1: 1, x2: 2, y2: 1 },
    ]);
    // Over every layer they add up to alignedSeams.
    const sum = [0, 1].map((z) => stackedSeamEdges(aligned, z).length).reduce((a, b) => a + b, 0);
    expect(sum).toBe(metrics(aligned).alignedSeams);
  });

  it('the layer view draws them as a thick two-tone line and says "2 stacked seams in this layer, 2 in all"; the choice is kept for the next result', () => {
    keepDraft('layer 0\n111111111111\nlayer 1\n111111111111\n', wall([
      [4, 4, 4],
      [4, 4, 4],
    ]));
    mount();
    const toggle = [...document.querySelectorAll('.layer-view label')].find((l) => l.textContent === SHOW_SEAMS) as HTMLLabelElement;
    const box = document.getElementById(toggle.htmlFor) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect((document.querySelector('.seam-line') as HTMLElement).hidden).toBe(true);
    const canvas = document.querySelector('.layer-canvas') as HTMLCanvasElement;
    const thick = () => (calls.get(canvas) ?? []).filter((c) => c.op === 'stroke' && c.width === SEAM_LINE.outer).length;
    expect(thick()).toBe(0);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(text('.seam-line')).toBe('2 stacked seams in this layer, 2 in all');
    expect(seamLine(37, 112)).toBe('37 stacked seams in this layer, 112 in all');
    expect(seamLine(1, 1)).toBe('1 stacked seam in this layer, 1 in all');
    const strokes = calls.get(canvas)!.filter((c) => c.op === 'stroke');
    expect(strokes.filter((c) => c.width === SEAM_LINE.outer && c.style === SEAM_LINE.outerInk)).toHaveLength(2);
    expect(strokes.filter((c) => c.width === SEAM_LINE.inner && c.style === SEAM_LINE.innerInk)).toHaveLength(2);
    expect(canvas.getAttribute('aria-describedby')).toContain('seams-line');
    // Layer 2 has none above it.
    button('Layer up', document.querySelector('.layer-view')!).click();
    expect(text('.seam-line')).toBe('0 stacked seams in this layer, 2 in all');
    // A new result keeps the box ticked.
    button(MAKE_BRICKS).click();
    return Promise.resolve().then(() => {
      const again = document.querySelector('.seams-toggle') as HTMLInputElement;
      expect(again.checked).toBe(true);
      again.checked = false;
      again.dispatchEvent(new Event('change'));
      expect((document.querySelector('.seam-line') as HTMLElement).hidden).toBe(true);
    });
  });
});

describe('AC-80 and AC-83 on the page: the turning view above the tabs (CR-4)', () => {
  /** A frame clock the test moves by hand. */
  function frames() {
    let next = 1;
    const queue = new Map<number, (t: number) => void>();
    return {
      request: (cb: (t: number) => void) => {
        const id = next++;
        queue.set(id, cb);
        return id;
      },
      cancel: (id: number) => void queue.delete(id),
      run(t: number) {
        const cbs = [...queue.values()];
        queue.clear();
        for (const cb of cbs) cb(t);
      },
      pending: () => queue.size,
    };
  }

  it('is loaded when bricks are first shown, once (CR-4, AC-83 (d)); its frame is there at once, above the summary card and outside the tabs; each tab keeps it', async () => {
    const load = vi.fn(async () => turnModule as TurnViewModule);
    const app = mount({ loadTurnView: load });
    const box = document.querySelector('.turn-box') as HTMLElement;
    // (e) No model: the view's place is empty. A model with no bricks: "No bricks yet. Press Make bricks.", and nothing loaded.
    expect(box.hidden).toBe(true);
    type('layer 0\n11\n');
    expect(box.hidden).toBe(false);
    expect(text('.turn-slot')).toBe('No bricks yet. Press Make bricks.');
    expect(load).not.toHaveBeenCalled();
    sampleButton('Arch').click();
    expect(load).toHaveBeenCalledTimes(1);
    // The frame is on the page before the chunk arrives, at its size, its button waiting.
    const canvas = document.querySelector('.turn-canvas') as HTMLCanvasElement;
    const size = [canvas.width, canvas.height];
    expect(size[1]).toBeGreaterThan(0);
    expect((document.querySelector('.turn-pause') as HTMLButtonElement).disabled).toBe(true);
    await app.turnSettled();
    expect(app.turnView()).not.toBeNull();
    expect(document.querySelector('.turn-canvas')).toBe(canvas);
    expect([canvas.width, canvas.height]).toEqual(size);
    expect((document.querySelector('.turn-pause') as HTMLButtonElement).disabled).toBe(false);
    // (a) Above the summary card and the tabs, outside #result; the "3D" tab holds the isometric view alone.
    expect(box.closest('#result')).toBeNull();
    expect(box.compareDocumentPosition(document.querySelector('.summary-card')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById('results-status')!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const panel = document.getElementById('panel-3d')!;
    expect([...panel.children].map((c) => c.className)).toEqual(['iso-view']);
    expect(panel.querySelector('.turn-view')).toBeNull();
    expect(text('.turn-box h3')).toBe('Turning view');
    // (e): its name and AC-30's description.
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toMatch(/^The whole model in 3D/);
    expect(text('.turn-desc')).toBe(text('.iso-desc'));
    // Each tab: the same one view, the same handle, nothing loaded again.
    const handle = app.turnView();
    for (const name of ['3D', 'Steps', 'Parts', 'Layers']) {
      tab(name).click();
      expect(document.querySelectorAll('.turn-canvas'), name).toHaveLength(1);
      expect(document.querySelector('.turn-canvas'), name).toBe(canvas);
      expect(app.turnView(), name).toBe(handle);
    }
    // Another sample: the view is made again for its bricks, without loading again.
    sampleButton('Pyramid').click();
    await app.turnSettled();
    expect(load).toHaveBeenCalledTimes(1);
    expect(app.turnView()!.scene().boxes).toHaveLength(app.page().bricks!.length);
  });

  it('(d) a draft restored with its bricks loads it at once; an Undo that brings bricks back shows it again', async () => {
    keepDraft(WALL_TEXT, WALL_BRICKS);
    const load = vi.fn(async () => turnModule as TurnViewModule);
    const app = mount({ loadTurnView: load });
    expect(load).toHaveBeenCalledTimes(1);
    await app.turnSettled();
    expect(app.turnView()!.scene().boxes).toHaveLength(WALL_BRICKS.length);
    type('layer 0\n11\n');
    expect(app.turnView()).toBeNull();
    expect(text('.turn-slot')).toBe('No bricks yet. Press Make bricks.');
    button(UNDO).click();
    await app.turnSettled();
    expect(app.turnView()!.scene().boxes).toHaveLength(WALL_BRICKS.length);
  });

  it('(a), (f) it turns on every tab while on screen; Pause holds while the tabs change (AC-83; R4.1-3 no longer stops it on another tab)', async () => {
    const clock = frames();
    // The page's own view, on a frame clock the test owns, turning (not reduced motion).
    const mod: TurnViewModule = { ...turnModule, mountTurnView: (b, d, o) => turnModule.mountTurnView(b, d, { ...o, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel }) };
    const app = mount({ loadTurnView: async () => mod, reducedMotion: () => false });
    sampleButton('Arch').click();
    await app.turnSettled();
    const canvas = document.querySelector('.turn-canvas') as HTMLCanvasElement;
    expect(clock.pending()).toBe(1);
    let t = 1000;
    let was = Number(canvas.dataset.angle);
    for (const name of ['Layers', '3D', 'Steps', 'Parts']) {
      tab(name).click();
      expect(clock.pending(), name).toBe(1);
      for (let k = 0; k < 3; k += 1, t += 250) clock.run(t);
      expect(Number(canvas.dataset.angle), name).toBeGreaterThan(was);
      was = Number(canvas.dataset.angle);
    }
    button('Pause').click();
    expect(clock.pending()).toBe(0);
    const paused = canvas.dataset.angle;
    for (const name of ['Layers', '3D', 'Steps', 'Parts']) {
      tab(name).click();
      for (let k = 0; k < 3; k += 1, t += 250) clock.run(t);
      expect(canvas.dataset.angle, name).toBe(paused);
      expect(text('.turn-pause'), name).toBe('Turn');
      expect(clock.pending(), name).toBe(0);
    }
  });

  it('(f) under reduced motion its frame says "Turn" before the chunk arrives, and it starts paused', async () => {
    const app = mount({ reducedMotion: () => true });
    sampleButton('Arch').click();
    expect(text('.turn-pause')).toBe('Turn');
    await app.turnSettled();
    expect(app.turnView()!.paused()).toBe(true);
    expect(text('.turn-pause')).toBe('Turn');
  });

  it('new bricks keep the view\'s Pause, angle and tilt, so it does not jump or start again (D-111)', async () => {
    const app = mount({ reducedMotion: () => false });
    sampleButton('Arch').click();
    await app.turnSettled();
    app.turnView()!.setPaused(true);
    app.turnView()!.setView(90, 50);
    sampleButton('Pyramid').click();
    expect(text('.turn-pause')).toBe('Turn');
    await app.turnSettled();
    const v = app.turnView()!;
    expect([v.paused(), v.angle(), v.tilt()]).toEqual([true, 90, 50]);
    expect(v.scene().boxes).toHaveLength(app.page().bricks!.length);
  });

  it('(b) about 12 degrees a second whatever the screen draws: 60, 144, 165, 240 and 360 frames a second, steady or uneven (R4.1-2)', () => {
    for (const hz of [60, 144, 165, 240, 360]) {
      for (const uneven of [false, true]) {
        const clock = frames();
        const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel });
        const r = rng(hz);
        let t = 1000;
        // 5 seconds of frames, each within 15% of 1 / hz when uneven.
        while (t < 6000) {
          clock.run(t);
          t += (1000 / hz) * (uneven ? 0.85 + 0.3 * r() : 1);
        }
        clock.run(6000);
        expect(Math.abs(v.angle() - 60), `${hz} Hz${uneven ? ', uneven' : ''}: ${v.angle()} degrees in 5 seconds`).toBeLessThanOrEqual(0.2);
        v.destroy();
      }
    }
  });

  it('R4.1-6: a drawing that costs 40 ms is made at most every 80 ms (half the time), while the angle still moves 12 degrees a second; a cheap one draws every frame', () => {
    for (const cost of [40, 2]) {
      const clock = frames();
      let ms = 0;
      let drawn = 0;
      const ctxSpy = vi.mocked(HTMLCanvasElement.prototype.getContext);
      const before = ctxSpy.mock.calls.length;
      const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), {
        maxWidth: 400,
        reducedMotion: () => false,
        requestFrame: clock.request,
        cancelFrame: clock.cancel,
        // Each reading of the clock moves it by the cost, so a drawing (two readings) costs that much.
        now: () => (ms += cost),
      });
      const start = ctxSpy.mock.calls.length;
      for (let t = 1000; t <= 3000; t += 16) clock.run(t);
      drawn = ctxSpy.mock.calls.length - start;
      // 2 seconds at 60 frames a second: 126 frames.
      if (cost === 40) {
        expect(drawn).toBeGreaterThanOrEqual(2000 / 96 - 1);
        expect(drawn).toBeLessThanOrEqual(2000 / 80 + 1);
      } else expect(drawn).toBe(126);
      expect(Math.abs(v.angle() - 24)).toBeLessThanOrEqual(0.3);
      expect(before).toBeLessThan(start);
      v.destroy();
    }
  });

  it("R4.1-6: a drawing whose painting makes the next frame come 160 ms late counts that time: the next waits about 286 ms, and the frames between are free", () => {
    const clock = frames();
    const ctxSpy = vi.mocked(HTMLCanvasElement.prototype.getContext);
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel, now: () => 0 });
    const start = ctxSpy.mock.calls.length;
    const drawnAt: number[] = [];
    let t = 1000;
    let drawsBefore = start;
    while (t < 3000) {
      clock.run(t);
      const drew = ctxSpy.mock.calls.length > drawsBefore;
      drawsBefore = ctxSpy.mock.calls.length;
      if (drew) drawnAt.push(t);
      // The browser paints a drawn frame for 160 ms before the next frame; a frame with no drawing comes 16 ms later.
      t += drew ? 160 : 16;
    }
    const gaps = drawnAt.slice(2).map((x, i) => x - drawnAt[i + 1]);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(2 * (160 - 17));
    expect(Math.abs(v.angle() - 24)).toBeLessThanOrEqual(0.5);
    v.destroy();
  });

  it('R4.1-6: scrolled out of view it stops turning and asks for no frame; back in view it goes on', () => {
    const clock = frames();
    let tell: (inView: boolean) => void = () => undefined;
    let stopped = false;
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), {
      maxWidth: 400,
      reducedMotion: () => false,
      requestFrame: clock.request,
      cancelFrame: clock.cancel,
      observe: (_el, cb) => {
        tell = cb;
        return () => (stopped = true);
      },
    });
    for (const t of [1000, 1250, 1500]) clock.run(t);
    expect(v.angle()).toBe(6);
    tell(false);
    expect(clock.pending()).toBe(0);
    clock.run(2000);
    expect(v.angle()).toBe(6);
    // "Turn" pressed while it is out of view: still no frame.
    v.setPaused(true);
    v.setPaused(false);
    expect(clock.pending()).toBe(0);
    tell(true);
    expect(clock.pending()).toBe(1);
    for (const t of [3000, 3250, 3500]) clock.run(t);
    expect(v.angle()).toBe(12);
    // In view but paused: still nothing asked (the nearest case, unchanged).
    v.setPaused(true);
    tell(true);
    expect(clock.pending()).toBe(0);
    v.destroy();
    expect(stopped).toBe(true);
  });

  it('(b) a frame counts at most 250 ms, so the view does not jump after the page was busy', () => {
    const clock = frames();
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel });
    clock.run(1000);
    clock.run(11_000);
    expect(v.angle()).toBe(3);
    v.destroy();
  });

  it('with no bricks the "3D" tab and the view\'s box say "No bricks yet. Press Make bricks."', () => {
    mount();
    type('layer 0\n11\n');
    tab('3D').click();
    expect(text('#panel-3d')).toBe('No bricks yet. Press Make bricks.');
    expect(text('.turn-slot')).toBe('No bricks yet. Press Make bricks.');
  });

  it('a chunk that cannot load says the canvas sentence, and the next bricks shown try again', async () => {
    let fail = true;
    const app = mount({ loadTurnView: async () => (fail ? Promise.reject(new Error('offline')) : turnModule) });
    sampleButton('Arch').click();
    await app.turnSettled();
    await flush();
    // R7.1-3: the frame stays, with the description; the canvas, "Pause" and the hint give way to the sentence.
    const failed = document.querySelector('.turn-box .canvas-error') as HTMLElement;
    expect(failed.hidden).toBe(false);
    expect(failed.textContent).toBe('Your browser could not draw the model. The lists below still work.');
    expect((document.querySelector('.turn-canvas') as HTMLElement).hidden).toBe(true);
    expect((document.querySelector('.turn-pause') as HTMLElement).hidden).toBe(true);
    expect((document.querySelector('#turn-hint') as HTMLElement).hidden).toBe(true);
    expect(text('#turn-desc')).toBe(text('.iso-desc'));
    expect(app.turnView()).toBeNull();
    // A tab no longer loads it.
    fail = false;
    tab('3D').click();
    tab('Layers').click();
    await app.turnSettled();
    expect(app.turnView()).toBeNull();
    expect((document.querySelector('.turn-canvas') as HTMLElement).hidden).toBe(true);
    sampleButton('Pyramid').click();
    await app.turnSettled();
    expect((document.querySelector('.turn-canvas') as HTMLElement).hidden).toBe(false);
    expect((document.querySelector('.turn-box .canvas-error') as HTMLElement).hidden).toBe(true);
    expect(app.turnView()).not.toBeNull();
  });

  it('R7.1-2: when new bricks replace the view, the focus on its canvas or on "Pause" goes to the new one\'s; focus elsewhere stays', async () => {
    const app = mount({ reducedMotion: () => false });
    const ctrlZ = (target: Element, shiftKey = false) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey, bubbles: true, cancelable: true }));
    sampleButton('Arch').click();
    sampleButton('Pyramid').click();
    await app.turnSettled();
    // On the canvas, Ctrl+Z (the page's Undo) brings Arch's bricks back, and the new canvas has the focus.
    const old = document.querySelector('.turn-canvas') as HTMLCanvasElement;
    old.focus();
    ctrlZ(old);
    const fresh = document.querySelector('.turn-canvas') as HTMLCanvasElement;
    expect(fresh).not.toBe(old);
    expect(document.activeElement).toBe(fresh);
    await app.turnSettled();
    expect(app.turnView()!.scene().boxes).toHaveLength(tileGreedy(modelOf('Arch')).length);
    // On "Pause": Ctrl+Shift+Z (Redo) brings Pyramid's back, and the new "Pause" has it once the view has taken the frame over.
    const pause = document.querySelector('.turn-pause') as HTMLButtonElement;
    pause.focus();
    ctrlZ(pause, true);
    expect(app.state().name).toBe('Pyramid');
    await app.turnSettled();
    expect(document.activeElement).toBe(document.querySelector('.turn-pause'));
    expect(document.activeElement).not.toBe(pause);
    // The nearest case: the focus elsewhere (Undo) stays there when the view is replaced.
    button(UNDO).focus();
    button(UNDO).click();
    await app.turnSettled();
    expect(document.activeElement).toBe(button(UNDO));
    // Bricks gone with the focus on the view, then bricks again: the later view does not take the focus.
    (document.querySelector('.turn-canvas') as HTMLElement).focus();
    type('layer 0\n11\n');
    textBox().blur();
    button(UNDO).focus();
    button(UNDO).click();
    await app.turnSettled();
    expect(document.activeElement).toBe(button(UNDO));
  });

  it('R7.1-1: the canvas keeps its size when only the window\'s height changes (a phone\'s address bar), and takes it again on a new width, paused too', () => {
    const was = { h: window.innerHeight, w: window.innerWidth };
    const set = (w: number, h: number) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
    };
    try {
      set(812, 375);
      const clock = frames();
      const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 750, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel });
      const canvas = v.element.querySelector('.turn-canvas') as HTMLCanvasElement;
      expect([canvas.width, canvas.height]).toEqual([720, 187]);
      // The address bar shows: the height drops while it turns, and the canvas does not follow.
      set(812, 319);
      window.dispatchEvent(new Event('resize'));
      for (const t of [1000, 1250, 1500]) clock.run(t);
      expect(canvas.height).toBe(187);
      // Paused, the phone turned: a new width, and it is sized again at once.
      v.setPaused(true);
      set(375, 812);
      window.dispatchEvent(new Event('resize'));
      expect(canvas.height).toBe(Math.min(Math.round(720 * 0.72), 380, 406));
      // A turn of the phone with the same width (orientationchange) takes the height again too.
      set(375, 500);
      window.dispatchEvent(new Event('orientationchange'));
      expect(canvas.height).toBe(250);
      v.destroy();
      // Destroyed, it listens no more.
      set(500, 300);
      window.dispatchEvent(new Event('resize'));
      expect(canvas.height).toBe(250);
    } finally {
      set(was.w, was.h);
    }
  });

  it('(b) turns by itself, stops on "Pause" and starts on "Turn"; keys turn and tilt it; a drag turns it', () => {
    const clock = frames();
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => false, requestFrame: clock.request, cancelFrame: clock.cancel });
    document.body.append(v.element);
    const canvas = v.element.querySelector('.turn-canvas') as HTMLCanvasElement;
    expect(v.paused()).toBe(false);
    expect(button('Pause', v.element)).toBeTruthy();
    expect(canvas.dataset.angle).toBe('0');
    // 12 degrees a second (a frame counts at most 250 ms, so a long pause does not jump).
    for (const t of [1000, 1250, 1500, 1750, 2000]) clock.run(t);
    expect(canvas.dataset.angle).toBe('12');
    button('Pause', v.element).click();
    expect(v.paused()).toBe(true);
    expect(clock.pending()).toBe(0);
    expect(button('Turn', v.element).getAttribute('aria-label')).toBe('Turn the model by itself');
    expect(canvas.getAttribute('aria-label')).toBe('The whole model in 3D, seen from the south, 30 degrees above level');
    // Keys on the focused view: Right and Left turn by 15 degrees, Up and Down tilt by 10, between 0 and 90.
    expect(key(canvas, 'ArrowRight').defaultPrevented).toBe(true);
    expect(canvas.dataset.angle).toBe('27');
    key(canvas, 'ArrowLeft');
    key(canvas, 'ArrowLeft');
    expect(canvas.dataset.angle).toBe('357');
    for (let i = 0; i < 10; i += 1) key(canvas, 'ArrowUp');
    expect(canvas.dataset.tilt).toBe('90');
    for (let i = 0; i < 12; i += 1) key(canvas, 'ArrowDown');
    expect(canvas.dataset.tilt).toBe('0');
    expect(key(canvas, 'a').defaultPrevented).toBe(false);
    // A drag: 40 pixels to the right and 25 down.
    const pointer = (type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
      Object.defineProperty(e, 'pointerId', { value: 7 });
      canvas.dispatchEvent(e);
    };
    pointer('pointerdown', 100, 100);
    pointer('pointermove', 140, 125);
    expect(canvas.dataset.angle).toBe('337');
    expect(canvas.dataset.tilt).toBe('10');
    pointer('pointerup', 140, 125);
    pointer('pointermove', 200, 200);
    expect(canvas.dataset.angle).toBe('337');
    // "Turn" starts it again.
    button('Turn', v.element).click();
    expect(clock.pending()).toBe(1);
    clock.run(5000);
    clock.run(5250);
    clock.run(5500);
    expect(canvas.dataset.angle).toBe('343');
    v.destroy();
    expect(clock.pending()).toBe(0);
  });

  it('(b) under reduced motion it starts paused, with "Turn" showing', () => {
    const clock = frames();
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => true, requestFrame: clock.request, cancelFrame: clock.cancel });
    expect(v.paused()).toBe(true);
    expect(button('Turn', v.element)).toBeTruthy();
    expect(clock.pending()).toBe(0);
  });

  it('(d) its background and outlines come from the tokens, and it draws again on hw-themechange', () => {
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { maxWidth: 400, reducedMotion: () => true });
    document.body.append(v.element);
    const canvas = v.element.querySelector('.turn-canvas') as HTMLCanvasElement;
    document.documentElement.style.setProperty('--canvas-bg', '#ffffff');
    document.documentElement.style.setProperty('--brick-outline', '#1b1d21');
    document.dispatchEvent(new Event('hw-themechange'));
    expect(v.background()).toBe('#ffffff');
    expect(calls.get(canvas)![0]).toEqual({ op: 'fillRect', style: '#ffffff' });
    const white = PALETTE_WHITE();
    const light = v.scene().boxes.map((b) => b.top.edge);
    document.documentElement.style.setProperty('--canvas-bg', '#0f1114');
    document.documentElement.style.setProperty('--brick-outline', '#f2f3f5');
    document.dispatchEvent(new Event('hw-themechange'));
    expect(v.background()).toBe('#0f1114');
    expect(canvas.dataset.bg).toBe('#0f1114');
    expect(calls.get(canvas)![0]).toEqual({ op: 'fillRect', style: '#0f1114' });
    expect(v.scene().boxes.map((b) => b.top.edge)).not.toEqual(light);
    expect(white).toBe('#f4f4f4');
    v.destroy();
    document.documentElement.style.removeProperty('--canvas-bg');
    document.documentElement.style.removeProperty('--brick-outline');
  });

  it('(a), (h) it paints every brick: a fill per visible face, outlines and studs in the face edge colour', () => {
    const bricks = [brick(0, 0, 0, 2, 1, 2), brick(2, 0, 0, 2, 1, 2)];
    const v = turnModule.mountTurnView(bricks, { w: 4, d: 1, h: 1 }, { maxWidth: 400, reducedMotion: () => true });
    const canvas = v.element.querySelector('.turn-canvas') as HTMLCanvasElement;
    const ops = calls.get(canvas)!;
    const scene = v.scene();
    // From the south (angle 0) a little above: the tops and the south sides show, the east and west sides do not.
    const fills = new Set(ops.filter((o) => o.op === 'fill').map((o) => o.style));
    expect(fills).toEqual(new Set([scene.boxes[0].top.fill, scene.boxes[0].sideY.fill]));
    const edges = new Set(ops.filter((o) => o.op === 'stroke' && o.style !== undefined && !fills.has(o.style)).map((o) => o.style));
    expect(edges).toEqual(new Set([scene.boxes[0].top.edge, scene.boxes[0].sideY.edge]));
    // Turned a quarter, the west sides show instead of the south ones.
    calls.get(canvas)!.length = 0;
    v.setView(90, 30);
    expect(new Set(calls.get(canvas)!.filter((o) => o.op === 'fill').map((o) => o.style))).toEqual(new Set([scene.boxes[0].top.fill, scene.boxes[0].sideX.fill]));
  });

  it('(e) a canvas that gives no context says the canvas sentence', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext']);
    const v = turnModule.mountTurnView(tileGreedy(modelOf('Arch')), modelOf('Arch'), { reducedMotion: () => true });
    expect((v.element.querySelector('.canvas-error') as HTMLElement).hidden).toBe(false);
    expect(text('.canvas-error') || v.element.querySelector('.canvas-error')!.textContent).toBe('Your browser could not draw the model. The lists below still work.');
    expect((v.element.querySelector('.turn-canvas') as HTMLElement).hidden).toBe(true);
  });
});

const PALETTE_WHITE = () => '#f4f4f4';

describe('readBrickText reads what the worker sends', () => {
  it('the improved layout of the wall is read back as a tiling of the model', () => {
    const m = modelFromRows(Array.from({ length: 4 }, () => ['1111111111']));
    const res = improve(m, WALL_BRICKS, 1, 'normal');
    expect(readBrickText(brickText(res.bricks), m).ok).toBe(true);
  });
});

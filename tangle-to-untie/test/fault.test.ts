// @vitest-environment jsdom
/**
 * AC-28: when the drawing code throws, the page says "The loop could not be drawn. Undo the last move, or reload."
 * with "Undo", and Undo brings back a position that draws. The fault is injected into the board module's `onBoard`.
 * Milestone 3: in a replay the box offers no Undo (R2.1-1); a fault in the move's outline leaves the move made, drawn,
 * said and kept (R2.1-2, faults injected into `moveMark` and into `strandCurveData`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fault = vi.hoisted(() => ({ on: false, mark: false, curve: false }));
vi.mock('../src/draw/board', async (original) => {
  const real = await original<typeof import('../src/draw/board')>();
  return {
    ...real,
    onBoard: (...args: Parameters<typeof real.onBoard>) => {
      if (fault.on) throw new Error('injected fault');
      return real.onBoard(...args);
    },
    strandCurveData: (...args: Parameters<typeof real.strandCurveData>) => {
      if (fault.curve) throw new Error('injected curve fault');
      return real.strandCurveData(...args);
    },
  };
});
vi.mock('../src/draw/marks', async (original) => {
  const real = await original<typeof import('../src/draw/marks')>();
  return {
    ...real,
    moveMark: (...args: Parameters<typeof real.moveMark>) => {
      if (fault.mark) throw new Error('injected mark');
      return real.moveMark(...args);
    },
  };
});

import { FAULT, FAULT_REPLAY, mount, type App } from '../src/ui/app';
import type { Hinter } from '../src/ui/hints';
import { WAY } from '../src/engine/engine';
import { KEY } from '../src/ui/store';

let root: HTMLElement;
let app: App;
const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const btn = (sel: string) => $(sel) as HTMLButtonElement;

function start(hash = '', storage: Storage | null = null, hinter?: Hinter) {
  history.replaceState(null, '', `/${hash}`);
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, storage, reducedMotion: true, ...(hinter ? { hinter } : {}) });
}

beforeEach(() => {
  fault.on = false;
  fault.mark = false;
  fault.curve = false;
  localStorage.clear();
});
afterEach(() => {
  fault.on = false;
  fault.mark = false;
  fault.curve = false;
});

describe('AC-28 the drawing code throws', () => {
  it('after a move: the message with Undo, focus on it; Undo brings back the drawing', () => {
    start();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    fault.on = true;
    (root.querySelector('.choice') as HTMLButtonElement).click();
    expect(app.game.moves).toBe(1);
    expect($('.fault').hidden).toBe(false);
    expect($('.fault p').textContent).toBe(FAULT);
    expect(FAULT).toBe('The loop could not be drawn. Undo the last move, or reload.');
    expect($('.fault').getAttribute('role')).toBe('alert');
    const undo = btn('.fault [data-action="undo"]');
    expect(undo.textContent).toBe('Undo');
    expect(undo.disabled).toBe(false);
    expect(document.activeElement).toBe(undo);
    expect(root.querySelector('svg.board-svg')).toBeNull();
    // the side still tells the truth, from the engine
    expect($('.count').textContent).toBe('12');
    expect($('.status').textContent).toMatch(/^Twisted a strand: 12 crossings/);
    // nothing on the board to tap, and no twist offered
    app.tap([100, 100]);
    expect(app.game.moves).toBe(1);
    expect(btn('[data-action="twist"]').disabled).toBe(true);
    btn('[data-action="twist"]').click();
    expect($('.strands').hidden).toBe(true);
    fault.on = false;
    undo.click();
    expect(app.game.moves).toBe(0);
    expect($('.fault').hidden).toBe(true);
    expect(root.querySelectorAll('[data-crossing]')).toHaveLength(11);
    expect(document.activeElement).toBe($('.status')); // Undo is disabled at the start
  });

  it('at the first drawing: the message shows, and a reload (a new mount) without the fault draws again', () => {
    fault.on = true;
    start();
    expect($('.fault').hidden).toBe(false);
    expect(btn('.fault [data-action="undo"]').disabled).toBe(true);
    fault.on = false;
    start();
    expect($('.fault').hidden).toBe(true);
    expect(root.querySelectorAll('[data-crossing]')).toHaveLength(11);
  });

  it('Undo from the fault, with moves left, puts the focus on the main Undo', () => {
    start();
    (root.querySelector('.move') as HTMLButtonElement | null)?.click();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    (root.querySelector('.choice') as HTMLButtonElement).click();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    fault.on = true;
    (root.querySelector('.choice') as HTMLButtonElement).click();
    expect($('.fault').hidden).toBe(false);
    fault.on = false;
    btn('.fault [data-action="undo"]').click();
    expect(app.game.moves).toBe(1);
    expect(document.activeElement).toBe(btn('.count-row [data-action="undo"]'));
  });
});

describe('AC-28 in milestone 3', () => {
  it('acceptance m2 note 2: while the drawing has failed, the move list is hidden (it agrees with the box)', () => {
    start();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    fault.on = true;
    (root.querySelector('.choice') as HTMLButtonElement).click();
    expect($('.fault').hidden).toBe(false);
    expect($('.moves').hidden).toBe(true);
    expect(btn('[data-action="hint"]').disabled).toBe(true);
    expect(btn('[data-action="push"]').disabled).toBe(true);
    fault.on = false;
    btn('.fault [data-action="undo"]').click();
    expect($('.moves').hidden).toBe(false);
  });

  it('R2.1-1: in a replay the box says to step back and has no Undo; Back draws again; Undo cannot touch the replay', () => {
    start('#r=1:tr.2-sq-sk-pk-sk');
    for (let i = 0; i < 4; i++) btn('[data-action="next"]').click();
    fault.on = true;
    btn('[data-action="next"]').click();
    expect($('.fault').hidden).toBe(false);
    expect($('.fault p').textContent).toBe(FAULT_REPLAY);
    expect(FAULT_REPLAY).toBe('The loop could not be drawn. Step back, or reload.');
    const undo = btn('.fault [data-action="undo"]');
    expect(undo.hidden).toBe(true);
    // even pressed (by a script), it changes nothing and throws nothing
    expect(() => undo.click()).not.toThrow();
    expect(app.mode).toBe('replay');
    expect(app.game.moves).toBe(5);
    expect($('.replay-step').textContent).toBe('Step 5 of 5');
    fault.on = false;
    btn('[data-action="back"]').click();
    expect($('.fault').hidden).toBe(true);
    expect($('.replay-step').textContent).toBe('Step 4 of 5');
    expect(root.querySelectorAll('[data-crossing]')).toHaveLength(10);
  });

  it('R2.1-1, the nearest case: in play the box keeps its Undo and its sentence', () => {
    start();
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    fault.on = true;
    (root.querySelector('.choice') as HTMLButtonElement).click();
    expect($('.fault p').textContent).toBe(FAULT);
    expect(btn('.fault [data-action="undo"]').hidden).toBe(false);
  });

  it('R2.1-2: when the outline of a move throws, the move is still drawn, said and kept, with no outline', () => {
    start('', localStorage);
    btn('[data-action="twist"]').click();
    btn('.strand-pick').click();
    fault.mark = true;
    (root.querySelector('.choice') as HTMLButtonElement).click();
    expect(app.game.moves).toBe(1);
    expect($('.count').textContent).toBe('12');
    expect(root.querySelectorAll('[data-crossing]')).toHaveLength(12);
    expect($('.status').textContent).toMatch(/^Twisted a strand: 12 crossings/);
    expect($('.fault').hidden).toBe(true);
    expect(root.querySelectorAll('.move-mark')).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay).toBe(app.game.tokens.join('-'));
    // the nearest case the old code got right: without the fault, the outline is drawn
    fault.mark = false;
    (root.querySelector('.move') as HTMLButtonElement).click();
    expect(root.querySelectorAll('.move-mark').length).toBeGreaterThan(0);
  });

  it('R2.1-2: when drawing an outline throws (an untwist\'s strands), the move is drawn, said and kept; the board stays', () => {
    start('#r=1:tr.2', localStorage);
    btn('[data-action="next"]').click();
    btn('[data-action="from-here"]').click();
    const untwist = [...root.querySelectorAll<HTMLButtonElement>('.move')].find((b) => b.textContent?.startsWith('Untwist')) as HTMLButtonElement;
    fault.curve = true;
    untwist.click();
    expect(app.game.moves).toBe(2);
    expect($('.count').textContent).toBe('11');
    expect(root.querySelectorAll('[data-crossing]')).toHaveLength(11);
    expect($('.status').textContent).toMatch(/^Untwisted loop \d: 11 crossings/);
    expect($('.fault').hidden).toBe(true);
    expect(root.querySelectorAll('.move-mark')).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY) as string).replay.split('-')).toHaveLength(2);
  });

  it('R3.2-1: a hint from the kept way whose redraw fails shows the fault box; no error, no hint shown or counted', async () => {
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error ?? e.message);
    window.addEventListener('error', onError);
    try {
      for (const faulty of [false, true]) {
        localStorage.clear();
        localStorage.setItem(KEY, JSON.stringify({ puzzle: 'goeritz', replay: 'tr.2', hints: 0 }));
        const hinter: Hinter = { ask: () => ({ answer: Promise.resolve({ back: 0, way: WAY.split('-').slice(1) }), cancel: () => undefined }) };
        start('', localStorage, hinter);
        btn('[data-action="hint"]').click();
        await new Promise((r) => setTimeout(r, 0));
        expect(app.hints).toBe(1);
        btn('[data-action="push"]').click();
        (root.querySelector('.push-pick') as HTMLButtonElement).click();
        fault.on = faulty;
        btn('[data-action="hint"]').click();
        if (faulty) {
          expect($('.fault').hidden).toBe(false);
          expect(app.hints).toBe(1);
          expect(JSON.parse(localStorage.getItem(KEY) as string).hints).toBe(1);
          expect($('.status').textContent).not.toMatch(/^Hint: /);
          expect(btn('[data-action="hint"]').disabled).toBe(true);
          // the drawing comes back, and Hint works again
          fault.on = false;
          btn('.fault [data-action="undo"]').click();
          expect($('.fault').hidden).toBe(true);
        } else {
          // the nearest case the old code got right: the hint is shown and counted
          expect($('.status').textContent).toMatch(/^Hint: slide across region/);
          expect(app.hints).toBe(2);
        }
      }
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });
});

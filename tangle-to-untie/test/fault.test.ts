// @vitest-environment jsdom
/**
 * AC-28: when the drawing code throws, the page says "The loop could not be drawn. Undo the last move, or reload."
 * with "Undo", and Undo brings back a position that draws. The fault is injected into the board module's `onBoard`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fault = vi.hoisted(() => ({ on: false }));
vi.mock('../src/draw/board', async (original) => {
  const real = await original<typeof import('../src/draw/board')>();
  return {
    ...real,
    onBoard: (...args: Parameters<typeof real.onBoard>) => {
      if (fault.on) throw new Error('injected fault');
      return real.onBoard(...args);
    },
  };
});

import { FAULT, mount, type App } from '../src/ui/app';

let root: HTMLElement;
let app: App;
const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
const btn = (sel: string) => $(sel) as HTMLButtonElement;

function start() {
  history.replaceState(null, '', '/');
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, storage: null, reducedMotion: true });
}

beforeEach(() => {
  fault.on = false;
});
afterEach(() => {
  fault.on = false;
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

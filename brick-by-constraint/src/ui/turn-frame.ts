/**
 * The turning view's frame (AC-80, AC-83; CR-4): the canvas, the "Pause" button, the text description and the hint,
 * with the canvas's size. It is in the page's own bundle, so the frame is on the page at the size the view will have
 * the moment bricks are shown, while the view's chunk (`turn-view.ts`, loaded on demand) is still on its way: the
 * box keeps its height when the chunk arrives and takes the frame over (AC-83 (d)).
 */
import { LIMITS } from '../core/limits';
import type { Dims } from './turn-scene';
import { el } from './dom';
import { describeModel } from './iso';
import { STATES } from './states';

export const PAUSE = 'Pause';
export const TURN = 'Turn';
export const PAUSE_LABEL = 'Pause the turning';
export const TURN_LABEL = 'Turn the model by itself';
export const HINT = 'Drag it to turn it, or use the arrow keys on it: Left and Right turn, Up and Down tilt.';
/** The visually hidden heading of the view's box, for heading navigation (D-111). */
export const TURN_HEADING = 'Turning view';

/** The widest the canvas is drawn, in CSS pixels, and the narrowest. */
export const MAX_WIDTH = 720;
export const MIN_WIDTH = 160;
/** Its height is this share of its width, unless a cap below is lower. */
export const ASPECT = 0.72;
/** The lowest it is drawn, in CSS pixels, whatever the caps. */
export const MIN_HEIGHT = 120;

/**
 * The canvas's size for the width it may take (CR-4, D-111): as wide as its box (160 to 720 px) and 0.72 of that
 * high, but never higher than `limits.json`'s `turnMaxHeight` (so that at 1280 x 800 the status line, the canvas and
 * "Pause" are in the first screen after a pick) nor than half of the window's height (so that on a phone a thumb can
 * still scroll the page past it, AC-71: 406 px at 812).
 */
export function turnSize(avail: number, viewportHeight: number | null, cap: number = LIMITS.turnMaxHeight): { width: number; height: number } {
  const width = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(avail)));
  const half = viewportHeight && viewportHeight > 0 ? Math.floor(viewportHeight / 2) : Number.POSITIVE_INFINITY;
  const height = Math.max(MIN_HEIGHT, Math.min(Math.round(width * ASPECT), cap, half));
  return { width, height };
}

export interface TurnFrame {
  readonly element: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly failed: HTMLElement;
  readonly pause: HTMLButtonElement;
  readonly desc: HTMLElement;
  readonly hint: HTMLElement;
}

/** The words and the label of the Pause button: "Turn" while paused. */
export function pauseWords(button: HTMLButtonElement, paused: boolean): void {
  button.textContent = paused ? TURN : PAUSE;
  button.setAttribute('aria-label', paused ? TURN_LABEL : PAUSE_LABEL);
}

/**
 * The frame for a model with `bricks` bricks: the canvas first, "Pause" right under it, then the description and the
 * hint, so that the canvas and its button come first in the order of tab stops (AC-70). The button is disabled until
 * the view takes the frame over.
 */
export function turnFrame(dims: Dims, bricks: number, paused: boolean): TurnFrame {
  const canvas = el('canvas', { class: 'turn-canvas', tabindex: 0, role: 'img', 'aria-describedby': 'turn-desc turn-hint', 'aria-label': 'The whole model in 3D' });
  const failed = el('p', { class: 'canvas-error', hidden: true, text: STATES.canvas.error });
  const pause = el('button', { type: 'button', class: 'turn-pause', disabled: true });
  pauseWords(pause, paused);
  const desc = el('p', { id: 'turn-desc', class: 'turn-desc', text: describeModel(dims, bricks) });
  const hint = el('p', { id: 'turn-hint', class: 'hint', text: HINT });
  const element = el('div', { class: 'turn-view' }, canvas, failed, el('div', { class: 'turn-controls' }, pause), desc, hint);
  return { element, canvas, failed, pause, desc, hint };
}

/** Gives the canvas its size for the width it may take; true when the size changed. */
export function sizeCanvas(canvas: HTMLCanvasElement, avail: number, viewportHeight: number | null): boolean {
  const { width, height } = turnSize(avail, viewportHeight);
  if (canvas.width === width && canvas.height === height) return false;
  canvas.width = width;
  canvas.height = height;
  return true;
}

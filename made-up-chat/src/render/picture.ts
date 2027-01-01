// The whole picture: the sketch's draw(), with the size rules of AC-11 and AC-12.
import type { Chat } from '../chat';
import { W, font, type G } from './common';
import { drawCode, layCode, type CodeLayout } from './code';
import { P } from './palettes';
import { drawWa, layWa, type WaLayout } from './whatsapp';
import { drawWeb, layWeb, type WebLayout } from './web';

/** The screen's height in points, and the strip that holds the "Made-up chat" line. */
export const SCREEN_H = 852;
export const MARK_H = 26;
/** The room each look keeps above and below the messages when the whole chat is shown (the sketch's CH). */
export const CHROME_H = { code: 274, web: 359, whatsapp: 193 } as const;

/** The iPhone's canvas limit in pixels (width x height). */
export const MAX_PIXELS = 16_777_216;
/** The tallest picture, line included, that fits the limit at 3x (1179 px wide) and at 2x (786 px wide). */
export const MAX_H_3X = 4743;
export const MAX_H_2X = 10672;

export type Layout = { k: 'code'; lay: CodeLayout } | { k: 'web'; lay: WebLayout } | { k: 'whatsapp'; lay: WaLayout };

export interface Plan {
  layout: Layout;
  /** The height of the drawn screen in points, and of the line's strip below it. */
  H: number;
  M: number;
  /** Pixels per point: 3, or 2 for a picture taller than MAX_H_3X. */
  scale: 2 | 3;
  /** "Show the whole chat" asked for more than MAX_H_2X points, so the screen-size picture is drawn instead. */
  tooLong: boolean;
}

export function layout(g: G, st: Chat): Layout {
  switch (st.skin) {
    case 'code':
      return { k: 'code', lay: layCode(g, st) };
    case 'web':
      return { k: 'web', lay: layWeb(g, st) };
    default:
      return { k: 'whatsapp', lay: layWa(g, st) };
  }
}

/** Measure the chat and decide the picture's size. `g.x` only measures here; nothing is drawn. */
export function plan(g: G, st: Chat): Plan {
  const l = layout(g, st);
  const whole = Math.max(SCREEN_H, Math.ceil(l.lay.h) + CHROME_H[l.k]);
  const M = st.mark ? MARK_H : 0;
  const tooLong = st.full && whole + M > MAX_H_2X;
  const H = st.full && !tooLong ? whole : SCREEN_H;
  return { layout: l, H, M, scale: H + M > MAX_H_3X ? 2 : 3, tooLong };
}

/** The canvas size in pixels a plan asks for. */
export const pixelSize = (p: Plan): { width: number; height: number } => ({ width: W * p.scale, height: (p.H + p.M) * p.scale });

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const x = canvas.getContext('2d');
  if (!x) throw new Error('This browser gives no 2D canvas.');
  return x;
}

/** Size the canvas and draw the planned picture on it, as the sketch's draw() does. */
export function paint(canvas: HTMLCanvasElement, st: Chat, p: Plan, apple: boolean): void {
  const S = p.scale,
    { H, M } = p;
  const size = pixelSize(p);
  // Width 0 first: setting the new width while the old height stands could ask, for a moment, for a canvas over the
  // iPhone's limit (1179 x 21,344 on the way from a tall 2x picture to a 3x one). AC-12; DECISIONS D-6.
  canvas.width = 0;
  canvas.height = size.height;
  canvas.width = size.width;
  const x = context(canvas);
  const g: G = { x, apple };
  x.scale(S, S);
  x.save();
  x.beginPath();
  x.rect(0, 0, W, H);
  x.clip();
  const d = st.dark ? 'd' : 'l';
  const l = p.layout;
  if (l.k == 'code') drawCode(g, st, H, l.lay, P.code[d]);
  else if (l.k == 'web') drawWeb(g, st, H, l.lay, P.web[d]);
  else drawWa(g, st, H, l.lay, P.whatsapp[d]);
  x.restore();
  if (M) {
    x.fillStyle = st.dark ? '#000' : '#fff';
    x.fillRect(0, H, W, M);
    font(g, 11.5);
    x.fillStyle = st.dark ? '#aaa' : '#666';
    x.textAlign = 'center';
    x.fillText('Made-up chat', W / 2, H + 17);
    x.textAlign = 'left';
  }
}

/** Measure, plan and draw in one step. */
export function drawPicture(canvas: HTMLCanvasElement, st: Chat, apple: boolean): Plan {
  const p = plan({ x: context(canvas), apple }, st);
  paint(canvas, st, p, apple);
  return p;
}

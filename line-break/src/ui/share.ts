/**
 * "Share" and "Save picture" (AC-72, AC-73), under a reveal and under a submitted World 4 result.
 *
 * - "Share" opens the device's share sheet (`navigator.share`) with the share text of src/core/share.ts; where there
 *   is none, or it fails, the text is copied to the clipboard and the page says "Copied"; where that fails too, the
 *   text is shown, selected, to copy by hand. No share script of any other site is loaded.
 * - "Save picture" draws a 1200 x 630 PNG in the page, on a canvas, with the same facts: one bar per line showing only
 *   how full it was, the histogram with the player's bin marked, and the address. It is made from the page's own fonts
 *   and makes no request to another host; the file is downloaded from a local `blob:` address.
 */
import { pictureBins, pictureName, shareText, type ShareFacts } from '../core/share';
import { APP_ORIGIN } from '../core/hosts';
import { h } from './dom';

export const SHARE_TEXT = {
  share: 'Share',
  save: 'Save picture',
  copied: 'Copied',
  shared: 'Shared.',
  copyBy: 'Copy this text to share it:',
  saved: 'Picture saved.',
  noPicture: 'This browser could not draw the picture.',
} as const;

export const PICTURE_WIDTH = 1200;
export const PICTURE_HEIGHT = 630;

/** The part of a canvas's 2D context the picture uses (tests pass a recorder). */
export interface Paint {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
}

const INK = '#1d2433';
const PAPER = '#f4efe3';
const MUTED = '#5b6273';
const TRACK = '#e2dccd';
const ACCENT = '#c8402b';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const num = (n: number) => n.toLocaleString('en-US');

/** Draws the picture: the name, the facts, a bar for each line, the histogram and the address. */
export function drawPicture(c: Paint, f: ShareFacts): void {
  c.fillStyle = PAPER;
  c.fillRect(0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);
  c.fillStyle = ACCENT;
  c.fillRect(0, 0, 16, PICTURE_HEIGHT);
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = INK;
  c.font = `600 56px ${MONO}`;
  c.fillText('Line Break', 60, 100);
  c.font = `400 30px ${MONO}`;
  c.fillStyle = MUTED;
  c.fillText(f.what, 60, 148);
  const unit = f.unit ? ` ${f.unit}` : '';
  c.fillStyle = INK;
  c.font = `600 34px ${MONO}`;
  c.fillText(`Score ${num(f.score)}${unit}`, 60, 222, 540);
  c.font = `400 28px ${MONO}`;
  c.fillText(`Best possible ${num(f.optimum)}`, 60, 266, 540);
  let y = 266;
  if (f.steps !== undefined) c.fillText(`${num(f.steps)} steps`, 60, (y += 40), 540);
  if (f.score === f.optimum) {
    c.fillStyle = ACCENT;
    c.font = `600 28px ${MONO}`;
    c.fillText('★ Optimal', 60, (y += 44), 540);
  }
  if (f.histogram) {
    c.fillStyle = INK;
    c.font = `600 28px ${MONO}`;
    c.fillText(`Better than ${f.histogram.betterThan}% of players`, 60, (y += 44), 540);
  }
  drawLines(c, f.fullness, 60, 400, 500, 160);
  drawHistogram(c, f, 660, 170, 480, 360);
  c.fillStyle = MUTED;
  c.font = `400 24px ${MONO}`;
  c.fillText(APP_ORIGIN.replace('https://', ''), 60, 604);
}

/** One bar per line, its length how full the line was, against the column's edge; side by side for World 4. */
function drawLines(c: Paint, paragraphs: readonly (readonly number[])[], x: number, y: number, w: number, hgt: number): void {
  if (!paragraphs.length) return;
  const gap = paragraphs.length > 1 ? 8 : 0;
  const colW = (w - gap * (paragraphs.length - 1)) / paragraphs.length;
  const most = Math.max(1, ...paragraphs.map((p) => p.length));
  const pitch = Math.min(26, hgt / most);
  const bar = Math.max(2, pitch * 0.62);
  paragraphs.forEach((lines, i) => {
    const x0 = x + i * (colW + gap);
    lines.forEach((full, j) => {
      const y0 = y + j * pitch;
      c.fillStyle = TRACK;
      c.fillRect(x0, y0, colW, bar);
      c.fillStyle = INK;
      c.fillRect(x0, y0, Math.max(1, colW * full), bar);
    });
    // The column's edge.
    c.fillStyle = ACCENT;
    c.fillRect(x0 + colW, y - 4, 2, lines.length * pitch + 4);
  });
}

/** The histogram: ten bars, lowest (best) totals first, the player's bin in the accent colour and labelled "You". */
function drawHistogram(c: Paint, f: ShareFacts, x: number, y: number, w: number, hgt: number): void {
  c.fillStyle = INK;
  c.font = `600 26px ${MONO}`;
  c.fillText('Other players', x, y);
  if (!f.histogram) {
    c.fillStyle = MUTED;
    c.font = `400 22px ${MONO}`;
    c.fillText('No histogram yet', x, y + 44);
    return;
  }
  const { bins, you } = pictureBins(f.histogram);
  const top = Math.max(1, ...bins.map((b) => b.count));
  const base = y + hgt;
  const slot = w / bins.length;
  const barW = slot * 0.7;
  bins.forEach((b, i) => {
    const bh = Math.round(((hgt - 90) * b.count) / top);
    const bx = x + i * slot;
    c.fillStyle = b.index === you ? ACCENT : INK;
    c.fillRect(bx, base - bh, barW, Math.max(bh, 2));
    if (b.index === you) {
      c.font = `600 22px ${MONO}`;
      c.fillText('You', bx, base - bh - 10);
    }
  });
  c.fillStyle = MUTED;
  c.font = `400 18px ${MONO}`;
  c.fillText('best', x, base + 26);
  c.textAlign = 'right';
  c.fillText('worse', x + w - slot * 0.3, base + 26);
  c.textAlign = 'left';
}

export interface ShareDeps {
  readonly nav?: Pick<Navigator, 'clipboard'> & { share?: (data: ShareData) => Promise<void> };
  readonly doc?: Document;
  /** Makes the canvas (tests pass one with a recording context). */
  readonly canvas?: () => HTMLCanvasElement;
  /** Gives the canvas's picture as a file (tests replace it: jsdom has no canvas). */
  readonly toBlob?: (canvas: HTMLCanvasElement) => Promise<Blob | null>;
  readonly url?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
  /** Runs a function later (tests pass their own, so no test waits on the clock). */
  readonly later?: (f: () => void, ms: number) => void;
}

/** How long the picture's address stays valid after the click: WebKit and older Firefox fetch it after `click()` returns (R6.1-4), as `me.ts` and `teach.ts` wait. */
export const REVOKE_MS = 10_000;

const canvasBlob = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));

/** The two buttons and their status line. `facts` is read at each press, so it is the result shown then. */
export function renderShare(facts: () => ShareFacts, deps: ShareDeps = {}): HTMLElement {
  const nav = deps.nav ?? navigator;
  const doc = deps.doc ?? document;
  const status = h('p', { class: 'share-status small', role: 'status' });
  const shareBtn = h('button', { type: 'button', class: 'button' }, SHARE_TEXT.share);
  const saveBtn = h('button', { type: 'button', class: 'button' }, SHARE_TEXT.save);
  const box = h('div', { class: 'share' }, h('div', { class: 'buttons' }, shareBtn, saveBtn), status);

  const showText = (text: string) => {
    const area = h('textarea', { class: 'share-text', readonly: '', rows: '3', 'aria-label': SHARE_TEXT.copyBy });
    area.value = text;
    status.replaceChildren(SHARE_TEXT.copyBy);
    box.querySelector('.share-text')?.remove();
    box.append(area);
    area.focus();
    area.select();
  };

  shareBtn.addEventListener('click', async () => {
    const text = shareText(facts());
    status.textContent = '';
    if (typeof nav.share === 'function') {
      try {
        await nav.share({ text });
        status.textContent = SHARE_TEXT.shared;
        return;
      } catch (e) {
        // The player closed the sheet: nothing more to do. Any other failure falls back to copying.
        if ((e as { name?: string })?.name === 'AbortError') return;
      }
    }
    try {
      if (!nav.clipboard?.writeText) throw new Error('no clipboard');
      await nav.clipboard.writeText(text);
      status.textContent = SHARE_TEXT.copied;
    } catch {
      showText(text);
    }
  });

  saveBtn.addEventListener('click', async () => {
    const f = facts();
    status.textContent = '';
    const canvas = deps.canvas ? deps.canvas() : doc.createElement('canvas');
    canvas.width = PICTURE_WIDTH;
    canvas.height = PICTURE_HEIGHT;
    const paint = canvas.getContext('2d') as Paint | null;
    if (!paint) {
      status.textContent = SHARE_TEXT.noPicture;
      return;
    }
    // The page's own fonts (same origin); the picture is drawn with whatever has loaded.
    await doc.fonts?.load?.(`600 56px "IBM Plex Mono"`).catch(() => undefined);
    drawPicture(paint, f);
    const blob = await (deps.toBlob ?? canvasBlob)(canvas);
    if (!blob) {
      status.textContent = SHARE_TEXT.noPicture;
      return;
    }
    const url = deps.url ?? URL;
    const href = url.createObjectURL(blob);
    const a = h('a', { href, download: pictureName(f), hidden: '' });
    doc.body.append(a);
    a.click();
    a.remove();
    (deps.later ?? ((f, ms) => void setTimeout(f, ms)))(() => url.revokeObjectURL(href), REVOKE_MS);
    status.textContent = SHARE_TEXT.saved;
  });
  return box;
}

// Making the PNG, and the three ways to hand it over: the share menu, a download, or the picture to press and hold.

export const FILE_NAME = 'made-up-chat.png';

/** Chunks that can carry text, a time or camera data; none is kept in a saved picture (AC-13). */
export const DROPPED_CHUNKS: readonly string[] = ['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf'];

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** The chunk types of a PNG, in order. Throws when the bytes are not a whole PNG. Linear in the size. */
export function pngChunks(bytes: Uint8Array): { type: string; start: number; end: number }[] {
  if (bytes.length < 8 || SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error('Not a PNG.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: { type: string; start: number; end: number }[] = [];
  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new Error('A PNG chunk is cut short.');
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > bytes.length) throw new Error('A PNG chunk is cut short.');
    out.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), start: at, end });
    at = end;
  }
  if (out.at(-1)?.type !== 'IEND') throw new Error('The PNG has no end.');
  return out;
}

/** The same PNG without the chunks in DROPPED_CHUNKS. The pixels are untouched. */
export function stripPng(bytes: Uint8Array): Uint8Array {
  const keep = pngChunks(bytes).filter((c) => !DROPPED_CHUNKS.includes(c.type));
  const out = new Uint8Array(8 + keep.reduce((n, c) => n + c.end - c.start, 0));
  out.set(bytes.subarray(0, 8));
  let at = 8;
  for (const c of keep) {
    out.set(bytes.subarray(c.start, c.end), at);
    at += c.end - c.start;
  }
  return out;
}

/** The bytes of a `data:image/png;base64,` address. Throws for anything else (a canvas too big gives "data:,"). */
export function pngFromDataUrl(url: string): Uint8Array {
  const head = 'data:image/png;base64,';
  if (!url.startsWith(head) || url.length === head.length) throw new Error('The canvas gave no PNG.');
  const bin = atob(url.slice(head.length));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * The picture as PNG bytes, made synchronously, so that a press can hand it to `navigator.share` with nothing
 * awaited first (AC-14).
 */
export function makePng(canvas: HTMLCanvasElement): Uint8Array {
  return stripPng(pngFromDataUrl(canvas.toDataURL('image/png')));
}

/** The main button's way: share on a touch-first device that can share files; else download, or, on a touch-first
 * device that cannot share files, show the picture to press and hold (S2-6). */
export type SaveWay = 'share' | 'hold' | 'download';

export interface Device {
  touchFirst: boolean;
  canShareFiles: boolean;
}

export const TOUCH_FIRST = '(hover: none) and (pointer: coarse)';

interface ShareNavigator {
  canShare?: (data: { files: File[] }) => boolean;
}

/** What this device can do, read once when the page starts. */
export function detectDevice(win: { matchMedia?: (q: string) => { matches: boolean }; navigator: ShareNavigator }): Device {
  const touchFirst = !!win.matchMedia?.(TOUCH_FIRST).matches;
  let canShareFiles = false;
  try {
    const probe = new File([new Uint8Array(8)], FILE_NAME, { type: 'image/png' });
    canShareFiles = typeof win.navigator.canShare === 'function' && win.navigator.canShare({ files: [probe] }) === true;
  } catch {
    canShareFiles = false;
  }
  return { touchFirst, canShareFiles };
}

export function saveWay(d: Device): SaveWay {
  if (!d.touchFirst) return 'download';
  return d.canShareFiles ? 'share' : 'hold';
}

/** The copy of the bytes as their own ArrayBuffer, which Blob and File take in every TypeScript lib. */
export const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer;

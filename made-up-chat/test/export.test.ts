// Making the PNG and choosing the way to hand it over (AC-13, AC-14, S2-6).
import { describe, expect, it } from 'vitest';
import { DROPPED_CHUNKS, bufferOf, detectDevice, makePng, pngChunks, pngFromDataUrl, saveWay, stripPng } from '../src/export';
import { FakeCanvas, asCanvas, dataUrlOf, pngBytes } from './fake-canvas';

describe('the PNG', () => {
  it('AC-13: drops tEXt, zTXt, iTXt, tIME and eXIf and keeps the rest in order', () => {
    const src = pngBytes(['tEXt', 'sRGB', 'zTXt', 'iTXt', 'tIME', 'eXIf', 'pHYs']);
    expect(pngChunks(src).map((c) => c.type)).toEqual(['IHDR', 'tEXt', 'sRGB', 'zTXt', 'iTXt', 'tIME', 'eXIf', 'pHYs', 'IDAT', 'IEND']);
    const out = stripPng(src);
    expect(pngChunks(out).map((c) => c.type)).toEqual(['IHDR', 'sRGB', 'pHYs', 'IDAT', 'IEND']);
    expect(DROPPED_CHUNKS).toEqual(['tEXt', 'zTXt', 'iTXt', 'tIME', 'eXIf']);
  });

  it('leaves a PNG without those chunks byte for byte the same', () => {
    const src = pngBytes(['sRGB']);
    expect([...stripPng(src)]).toEqual([...src]);
  });

  it('refuses what is not a whole PNG', () => {
    expect(() => pngChunks(new Uint8Array([1, 2, 3]))).toThrow(/Not a PNG/);
    const good = pngBytes();
    expect(() => pngChunks(good.slice(0, good.length - 5))).toThrow(/cut short/);
    expect(() => pngChunks(good.slice(0, good.length - 12))).toThrow(/no end/);
    const lying = good.slice();
    lying[8 + 3] = 200; // IHDR claims 200 bytes
    expect(() => pngChunks(lying)).toThrow(/cut short/);
  });

  it('reads a PNG data address, and refuses an empty one (a canvas too large gives "data:,")', () => {
    const b = pngBytes();
    expect([...pngFromDataUrl(dataUrlOf(b))]).toEqual([...b]);
    expect(() => pngFromDataUrl('data:,')).toThrow();
    expect(() => pngFromDataUrl('data:image/png;base64,')).toThrow();
    expect(() => pngFromDataUrl('data:image/jpeg;base64,AAAA')).toThrow();
  });

  it('makes the file synchronously from the canvas, stripped', () => {
    const c = new FakeCanvas();
    c.dataUrl = dataUrlOf(pngBytes(['tEXt']));
    const out = makePng(asCanvas(c));
    expect(pngChunks(out).map((k) => k.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('copies bytes into a buffer of their own', () => {
    const b = new Uint8Array([1, 2, 3]).subarray(1);
    expect([...new Uint8Array(bufferOf(b))]).toEqual([2, 3]);
  });
});

describe('the way to save', () => {
  const win = (touch: boolean, canShare?: (d: { files: File[] }) => boolean) => ({
    matchMedia: (q: string) => ({ matches: touch && q == '(hover: none) and (pointer: coarse)' }),
    navigator: { canShare },
  });

  it('AC-14: a touch-first device that can share files shares', () => {
    const d = detectDevice(win(true, (data) => data.files[0].type == 'image/png' && data.files[0].name == 'made-up-chat.png'));
    expect(d).toEqual({ touchFirst: true, canShareFiles: true });
    expect(saveWay(d)).toBe('share');
  });

  it('AC-13: a device that is not touch-first downloads, whatever it can share', () => {
    expect(saveWay(detectDevice(win(false, () => true)))).toBe('download');
    expect(saveWay(detectDevice({ navigator: {} }))).toBe('download');
  });

  it('S2-6: a touch-first device whose canShare refuses files, is missing or throws shows the picture to hold', () => {
    expect(saveWay(detectDevice(win(true, () => false)))).toBe('hold');
    expect(saveWay(detectDevice(win(true)))).toBe('hold');
    expect(
      saveWay(
        detectDevice(
          win(true, () => {
            throw new TypeError('no');
          }),
        ),
      ),
    ).toBe('hold');
  });
});

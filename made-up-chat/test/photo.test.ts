// @vitest-environment jsdom
// R1.1-4: decoding the photo, with a second way when createImageBitmap refuses, and a small copy kept.
import { describe, expect, it, vi } from 'vitest';
import type { Photo } from '../src/chat';
import { PHOTO_LONG, PHOTO_SHORT, browserPhotoDeps, copySize, decodePhoto, type PhotoDeps } from '../src/photo';
import { FakeContext } from './fake-canvas';

const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
const source = (width: number, height: number) => ({ width, height, close: vi.fn() }) as unknown as Photo & { close: ReturnType<typeof vi.fn> };

function deps(over: Partial<PhotoDeps> = {}): PhotoDeps & { ctx: FakeContext } {
  const ctx = new FakeContext();
  return {
    ctx,
    bitmap: vi.fn(() => Promise.resolve(source(5712, 4284))),
    image: vi.fn(() => Promise.reject(new Error('unused'))),
    canvas: () => ({ width: 0, height: 0, getContext: () => ctx }) as unknown as HTMLCanvasElement,
    ...over,
  };
}

describe('the photo', () => {
  it('keeps a copy 240 pixels on its shorter side, and at most 2,048 on its longer', () => {
    expect(copySize(5712, 4284)).toEqual({ width: 320, height: 240 });
    expect(copySize(4284, 5712)).toEqual({ width: 240, height: 320 });
    expect(copySize(100, 50)).toEqual({ width: 100, height: 50 });
    expect(copySize(100000, 300)).toEqual({ width: PHOTO_LONG, height: 6 });
    expect(PHOTO_SHORT).toBe(240);
  });

  it('decodes with createImageBitmap, draws the small copy and closes the full-size bitmap', async () => {
    const big = source(5712, 4284);
    const d = deps({ bitmap: () => Promise.resolve(big) });
    const p = await decodePhoto(file, d);
    expect([p.width, p.height]).toEqual([320, 240]);
    expect(d.ctx.calls.find((c) => c.op == 'drawImage')?.args).toEqual([big, 0, 0, 320, 240]);
    expect(big.close).toHaveBeenCalled();
  });

  it('tries an Image when createImageBitmap refuses the file', async () => {
    const d = deps({ bitmap: () => Promise.reject(new Error('too large')), image: vi.fn(() => Promise.resolve(source(48, 64))) });
    const p = await decodePhoto(file, d);
    expect(d.image).toHaveBeenCalledWith(file);
    expect([p.width, p.height]).toEqual([48, 64]);
  });

  it('rejects when neither way reads the file, or the picture has no size, or there is no canvas', async () => {
    await expect(decodePhoto(file, deps({ bitmap: () => Promise.reject(new Error('a')), image: () => Promise.reject(new Error('b')) }))).rejects.toThrow('b');
    await expect(decodePhoto(file, deps({ bitmap: () => Promise.resolve(source(0, 10)) }))).rejects.toThrow(/no size/);
    await expect(
      decodePhoto(file, deps({ canvas: () => ({ getContext: () => null }) as unknown as HTMLCanvasElement })),
    ).rejects.toThrow(/2D canvas/);
  });

  it('R1.2-2: refuses a picture that taints the canvas (an SVG with a foreignObject), so saving keeps working', async () => {
    const d = deps();
    d.ctx.tainted = true;
    await expect(decodePhoto(file, d)).rejects.toThrow(/cannot be drawn/);
    const ok = deps();
    await expect(decodePhoto(file, ok)).resolves.toBeTruthy();
    expect(ok.ctx.calls.some((c) => c.op == 'getImageData')).toBe(true);
  });

  it('in a browser, the Image way revokes its blob: address whether it loads or not', async () => {
    const revoke = vi.fn();
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = revoke;
    const real = browserPhotoDeps(window);
    expect(real.canvas().tagName).toBe('CANVAS');
    let img: HTMLImageElement | null = null;
    const Orig = window.Image;
    window.Image = class extends Orig {
      constructor() {
        super();
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        img = this;
      }
    };
    const ok = real.image(file);
    img!.onload!(new Event('load'));
    await expect(ok).resolves.toBe(img);
    const bad = real.image(file);
    img!.onerror!(new Event('error'));
    await expect(bad).rejects.toThrow(/Not a picture/);
    expect(revoke).toHaveBeenCalledTimes(2);
    window.Image = Orig;
    const bitmap = vi.fn(() => Promise.resolve(source(1, 1)));
    await browserPhotoDeps({ createImageBitmap: bitmap, document } as unknown as Window).bitmap(file);
    expect(bitmap).toHaveBeenCalledWith(file);
  });
});

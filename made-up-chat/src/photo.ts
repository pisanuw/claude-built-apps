// Decoding the chosen photo (AC-9). It is drawn as a 40-point circle (120 pixels at 3x), so a small copy is kept:
// a recent phone's photo decoded at full size holds about 100 MB for as long as the page is open (R1.1-4).
import type { Photo } from './chat';

/** The copy's shorter side, in pixels (twice what the circle draws), and a cap on its longer side. */
export const PHOTO_SHORT = 240;
export const PHOTO_LONG = 2048;

type Source = Photo & { close?(): void };

export interface PhotoDeps {
  /** `createImageBitmap`: no address and no request. */
  bitmap(file: File): Promise<Source>;
  /** An `Image` from a `blob:` address (not a request): the way the sketch decoded it, for a browser whose
   * createImageBitmap refuses the file. */
  image(file: File): Promise<Source>;
  canvas(): HTMLCanvasElement;
}

/** The size of the kept copy. */
export function copySize(w: number, h: number): { width: number; height: number } {
  const k = Math.min(1, PHOTO_SHORT / Math.min(w, h), PHOTO_LONG / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Decodes the file, or rejects when neither way can read it as a picture. */
export async function decodePhoto(file: File, deps: PhotoDeps): Promise<Photo> {
  let src: Source;
  try {
    src = await deps.bitmap(file);
  } catch {
    src = await deps.image(file);
  }
  try {
    if (!(src.width > 0 && src.height > 0)) throw new Error('The picture has no size.');
    const c = deps.canvas();
    const size = copySize(src.width, src.height);
    c.width = size.width;
    c.height = size.height;
    const x = c.getContext('2d');
    if (!x) throw new Error('This browser gives no 2D canvas.');
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, size.width, size.height);
    // A source that taints the canvas (an SVG holding a foreignObject, say) would make every later save fail: refuse
    // it here, so the person sees "not a picture" instead (R1.2-2).
    try {
      x.getImageData(0, 0, 1, 1);
    } catch {
      throw new Error('The picture cannot be drawn into a picture that can be saved.');
    }
    return c;
  } finally {
    src.close?.();
  }
}

export function browserPhotoDeps(win: Window): PhotoDeps {
  return {
    bitmap: (file) => win.createImageBitmap(file),
    image: (file) =>
      new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Not a picture this browser can read.'));
        };
        img.src = url;
      }),
    canvas: () => win.document.createElement('canvas'),
  };
}

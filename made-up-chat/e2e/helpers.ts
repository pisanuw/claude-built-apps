// Shared steps for the walkthrough.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Page } from '@playwright/test';

/** Opens the page and waits until the fonts have loaded (the main button is enabled). */
export async function open(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('button.pri')).toBeEnabled();
}

/** A fingerprint of every pixel of the picture, with its size. */
export function pixels(page: Page): Promise<string> {
  return page.evaluate(() => {
    const c = document.querySelector('.pv canvas') as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let a = 1,
      b = 0;
    for (let i = 0; i < d.length; i++) {
      a = (a + d[i]) % 65521;
      b = (b + a) % 65521;
    }
    return `${c.width}x${c.height}:${b * 65536 + a}`;
  });
}

/** The number of pixels that differ between the preview and a PNG given as base64, decoded in the page; -1 when the
 * sizes differ. */
export function differsFromPreview(page: Page, base64: string): Promise<number> {
  return page.evaluate(async (b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.querySelector('.pv canvas') as HTMLCanvasElement;
    if (bmp.width !== c.width || bmp.height !== c.height) return -1;
    const o = new OffscreenCanvas(bmp.width, bmp.height);
    const ox = o.getContext('2d')!;
    ox.drawImage(bmp, 0, 0);
    const a = ox.getImageData(0, 0, o.width, o.height).data;
    const p = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] !== p[i] || a[i + 1] !== p[i + 1] || a[i + 2] !== p[i + 2] || a[i + 3] !== p[i + 3]) n++;
    return n;
  }, base64);
}

/** The PNG's chunk types and its size. */
export function pngInfo(buf: Buffer): { chunks: string[]; width: number; height: number } {
  const chunks: string[] = [];
  let at = 8;
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    chunks.push(buf.subarray(at + 4, at + 8).toString('latin1'));
    at += 12 + len;
  }
  return { chunks, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Serves the built page with the deploy's footer injected, as the Deploy workflow does. */
export async function withFooter(page: Page): Promise<void> {
  const footer = (await import(pathToFileURL(path.resolve('../scripts/site-footer.mjs')).href)) as { injectFooter: (html: string, app: string) => string };
  await page.route(
    (url) => url.pathname === '/' || url.pathname === '/index.html',
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: footer.injectFooter(await res.text(), 'made-up-chat') });
    },
  );
}

/** Stubs the share menu before the page starts: `canShare` accepts files and `share` records what it got. */
export const SHARE_STUB = (mode: string) => {
  const w = window as unknown as { __shared: { files: File[]; atReturn?: boolean }[] };
  w.__shared = [];
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: mode === 'no-files' ? undefined : () => true });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: (d: { files: File[] }) => {
      w.__shared.push(d);
      if (mode === 'abort') return Promise.reject(new DOMException('Share canceled', 'AbortError'));
      if (mode === 'fail') return Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
      // Held: the test rejects it later through window.__failShare (CR-5).
      if (mode === 'held') return new Promise<void>((_, reject) => ((w as unknown as { __failShare: () => void }).__failShare = () => reject(new DOMException('Permission denied', 'NotAllowedError'))));
      return Promise.resolve();
    },
  });
};

/**
 * A copy of the live build shaped as Deploy shapes it: the footer and the analytics script added by the monorepo's own
 * `scripts/site-footer.mjs` and `scripts/site-analytics.mjs` (the real `hw-events.js`), served on this machine with
 * brotli, as Netlify serves text. Used by AC-44's Lighthouse step and L-1's events step (e2e/m5-live.spec.ts). Where the
 * monorepo's scripts are not beside the app (the pisan-labs mirror), the copy is the build as it is, and `shaped` is
 * false.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

export interface ShapedSite {
  base: string;
  dir: string;
  shaped: boolean;
  close(): Promise<void>;
}

const SCRIPTS = path.resolve('..', 'scripts'); // Playwright runs from this app's folder

export function canShape(): boolean {
  return fs.existsSync(path.join(SCRIPTS, 'site-footer.mjs')) && fs.existsSync(path.join(SCRIPTS, 'site-analytics.mjs'));
}

export async function shapedSite(built = path.resolve('dist-live')): Promise<ShapedSite> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tangle-shaped-'));
  fs.cpSync(built, dir, { recursive: true });
  const shaped = canShape();
  if (shaped) {
    const footer = (await import(pathToFileURL(path.join(SCRIPTS, 'site-footer.mjs')).href)) as { injectFooterIntoDir: (d: string, app: string) => void };
    const analytics = (await import(pathToFileURL(path.join(SCRIPTS, 'site-analytics.mjs')).href)) as { injectAnalyticsIntoDir: (d: string, app: string) => void };
    footer.injectFooterIntoDir(dir, 'tangle-to-untie');
    analytics.injectAnalyticsIntoDir(dir, 'tangle-to-untie');
  }
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(dir, p);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    const body = fs.readFileSync(file);
    const br = /\bbr\b/.test(String(req.headers['accept-encoding'] ?? '')) && path.extname(file) !== '.png';
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', ...(br ? { 'content-encoding': 'br' } : {}) });
    res.end(br ? zlib.brotliCompressSync(body) : body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    dir,
    shaped,
    close: async () => {
      await new Promise((ok) => server.close(ok));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

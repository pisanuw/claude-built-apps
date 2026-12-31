/**
 * A copy of the live build shaped as Deploy shapes it: the footer and the analytics script added by the monorepo's own
 * `scripts/site-footer.mjs` and `scripts/site-analytics.mjs` (the real `hw-events.js`, as a deferred tag after the
 * page's module script), served on this machine. Used by L-1's events step (e2e/m6-live.spec.ts; D-82), as Tangle to
 * Untie's `e2e/shaped.ts`. Where the monorepo's scripts are not beside the app (the mirror), `canShape()` is false and
 * the step is skipped.
 */
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface ShapedSite {
  base: string;
  dir: string;
  close(): Promise<void>;
}

const SCRIPTS = path.resolve('..', 'scripts'); // Playwright runs from this app's folder
/** The "live-build" project's build (playwright.config.ts, LIVE_DIR). */
const LIVE_DIR = path.resolve('node_modules/.tlg-live');

export function canShape(): boolean {
  return fs.existsSync(path.join(SCRIPTS, 'site-footer.mjs')) && fs.existsSync(path.join(SCRIPTS, 'site-analytics.mjs'));
}

export async function shapedSite(built = LIVE_DIR): Promise<ShapedSite> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlg-shaped-'));
  fs.cpSync(built, dir, { recursive: true });
  const footer = (await import(pathToFileURL(path.join(SCRIPTS, 'site-footer.mjs')).href)) as { injectFooterIntoDir: (d: string, app: string) => void };
  const analytics = (await import(pathToFileURL(path.join(SCRIPTS, 'site-analytics.mjs')).href)) as { injectAnalyticsIntoDir: (d: string, app: string) => void };
  footer.injectFooterIntoDir(dir, 'two-losing-games');
  analytics.injectAnalyticsIntoDir(dir, 'two-losing-games');
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(dir, p);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  // On localhost: the live-build project's browser resolves no other host.
  await new Promise<void>((ok) => server.listen(0, 'localhost', ok));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://localhost:${port}`,
    dir,
    close: async () => {
      await new Promise((ok) => server.close(ok));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

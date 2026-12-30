import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

/**
 * AC-41: Lighthouse with its default mobile profile (a phone's screen, simulated slow 4G and a slower processor) on the
 * home page of the production build: a performance score of at least 90, a largest contentful paint under 2.5 seconds
 * and a layout shift of 0.1 or less. The build is the one `vite preview` serves for this project (built without
 * Supabase env, so nothing reaches the network), copied with the deploy's footer injected by the deploy's own script
 * and served by a small static server here, compressed as Netlify serves the live one. Each run three times; the median of each
 * figure counts, since one lab run varies with the machine. Adapted from term-puzzle-season's e2e/m6-lighthouse.spec.ts.
 */
const FOOTER_SCRIPT = path.resolve('../scripts/site-footer.mjs');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json' };
let server: http.Server;
let base = '';
let dir = '';

test.beforeAll(async () => {
  test.skip(!fs.existsSync(FOOTER_SCRIPT), "the deploy's footer script is in the monorepo only");
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nst-lighthouse-'));
  fs.cpSync('dist', dir, { recursive: true });
  const { injectFooterIntoDir } = (await import(pathToFileURL(FOOTER_SCRIPT).href)) as { injectFooterIntoDir: (d: string, app: string) => unknown };
  injectFooterIntoDir(dir, 'nobody-said-that');
  server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = path.join(dir, p.endsWith('/') ? `${p}index.html` : p);
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return void res.writeHead(404).end();
    const headers: Record<string, string> = { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' };
    // Compressed, as Netlify sends text files to a browser that accepts it.
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) && path.extname(file) in TYPES) {
      res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' });
      return void res.end(zlib.gzipSync(fs.readFileSync(file)));
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  if (server) await new Promise((ok) => server.close(ok));
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('AC-41: Lighthouse, mobile, on the home page: performance 90 or more, LCP under 2.5 s, CLS 0.1 or less', async () => {
  test.setTimeout(300_000);
  expect(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')).toContain('data-site-footer');
  const executable = (test.info().project.use.launchOptions?.executablePath as string | undefined) ?? chromium.executablePath();
  type Result = { score: number; lcp: number; cls: number };
  const runs: Result[] = [];
  for (let i = 0; i < 3; i++) {
    const chrome = await chromeLauncher.launch({ chromePath: executable, chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server'] });
    try {
      const run = await lighthouse(`${base}/`, { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'] });
      if (!run) throw new Error('Lighthouse gave no result');
      const lhr = run.lhr;
      runs.push({
        score: Math.round((lhr.categories.performance.score ?? 0) * 100),
        lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue ?? Infinity),
        cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
      });
    } finally {
      chrome.kill();
    }
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[1];
  const result = { score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)), runs };
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify(result) });
  console.log(`Lighthouse: ${JSON.stringify(result)}`);
  expect(result.score, JSON.stringify(result)).toBeGreaterThanOrEqual(90);
  expect(result.lcp, JSON.stringify(result)).toBeLessThan(2500);
  expect(result.cls, JSON.stringify(result)).toBeLessThanOrEqual(0.1);
});

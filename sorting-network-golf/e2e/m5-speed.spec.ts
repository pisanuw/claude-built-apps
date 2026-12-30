// AC-36: the built app at `#/` with the deploy's footer and analytics tag, as the Deploy workflow adds them
// (`injectFooterIntoDir` and `injectAnalyticsIntoDir` on a copy of `dist/`), with nothing reaching a live host:
// Lighthouse with its mobile settings (performance 90 or more, largest contentful paint under 2.5 s), and a
// layout-shift step that holds the app's script until the first paint. These steps read `../../scripts/`, so
// they are skipped where it is absent (the mirrored copy of the app).
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const APP = 'sorting-network-golf';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(HERE, '../../scripts');
const DIST = path.resolve(HERE, '../dist');
const hasScripts = existsSync(path.join(SCRIPTS, 'site-footer.mjs')) && existsSync(path.join(SCRIPTS, 'site-analytics.mjs'));

test.skip(!hasScripts, 'the deploy scripts are not here (the mirrored copy of the app)');
// One step at a time: Lighthouse measures time, and two runs at once would slow each other.
test.describe.configure({ mode: 'serial' });

let dir = '';
let server: http.Server;
let base = '';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json' };

test.beforeAll(async () => {
  // `npm run e2e` builds dist/ before the steps run (playwright.config.ts).
  dir = mkdtempSync(path.join(os.tmpdir(), 'sng-deploy-'));
  cpSync(DIST, dir, { recursive: true });
  const footer = (await import(path.join(SCRIPTS, 'site-footer.mjs'))) as { injectFooterIntoDir: (d: string, app: string) => boolean };
  const analytics = (await import(path.join(SCRIPTS, 'site-analytics.mjs'))) as { injectAnalyticsIntoDir: (d: string, app: string) => string[] };
  footer.injectFooterIntoDir(dir, APP);
  analytics.injectAnalyticsIntoDir(dir, APP);
  // A plain static server, as Netlify serves the site: compressed as Netlify does (gzip), cached files under /assets/.
  const zlib = await import('node:zlib');
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const file = path.join(dir, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
    if (!file.startsWith(dir) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const body = zlib.gzipSync(readFileSync(file));
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'content-encoding': 'gzip',
      'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
    });
    res.end(body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise((ok) => server?.close(ok));
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('the deploy-shaped copy has the footer and the analytics tag, after the module tag', () => {
  const html = readFileSync(path.join(dir, 'index.html'), 'utf8');
  expect(html).toContain('data-site-footer');
  expect(html).toMatch(/<script defer src="\/hw-events\.js" data-app="sorting-network-golf"><\/script>\s*<\/head>/);
  expect(html.indexOf('/hw-events.js')).toBeGreaterThan(html.indexOf('type="module"'));
  expect(existsSync(path.join(dir, 'hw-events.js'))).toBe(true);
});

test('Lighthouse, mobile settings, at #/: performance 90 or more and LCP under 2.5 s; no request leaves the machine', async () => {
  test.setTimeout(300_000);
  const executable = chromium.executablePath();
  /** Three runs, and the median of each figure: one lab run varies with the machine. */
  const RUNS = 3;
  const runs: { score: number; lcp: number; cls: number; hosts: string[] }[] = [];
  for (let i = 0; i < RUNS; i++) {
    const chrome = await chromeLauncher.launch({
      chromePath: executable,
      // Every host but this machine resolves to nothing, so the analytics beacon (auth.hintwise.org) cannot leave.
      chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    try {
      const result = await lighthouse(`${base}/#/`, { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'] });
      if (!result) throw new Error('Lighthouse gave no result');
      const lhr = result.lhr;
      expect(lhr.configSettings.formFactor).toBe('mobile');
      expect(lhr.configSettings.screenEmulation.mobile).toBe(true);
      const requests = (lhr.audits['network-requests'].details as unknown as { items: { url: string; statusCode: number }[] }).items;
      runs.push({
        score: Math.round((lhr.categories.performance.score ?? 0) * 100),
        lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue ?? Infinity),
        cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
        // Hosts that answered: only this machine.
        hosts: [...new Set(requests.filter((r) => r.statusCode > 0).map((r) => new URL(r.url).host))],
      });
    } finally {
      chrome.kill();
    }
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const result = { score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)) };
  console.log(`Lighthouse (mobile), runs ${JSON.stringify(runs)}, median ${JSON.stringify(result)}`);
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify({ runs, median: result }) });
  expect(result.score).toBeGreaterThanOrEqual(90);
  expect(result.lcp).toBeLessThan(2500);
  for (const r of runs) expect(r.hosts).toEqual([new URL(base).host]);
});

for (const size of [
  { name: 'a phone', viewport: { width: 375, height: 667 }, isMobile: true },
  { name: 'a desktop', viewport: { width: 1280, height: 800 }, isMobile: false },
]) {
  test(`${size.name}: with the app's script held until the first paint, the layout shift is under 0.1`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.isMobile });
    const page = await context.newPage();
    const outside: string[] = [];
    await page.route('**/*', (route) => {
      const host = new URL(route.request().url()).host;
      if (host !== new URL(base).host) {
        outside.push(route.request().url());
        return route.abort();
      }
      return route.continue();
    });
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/assets/*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.addInitScript(() => {
      const w = window as unknown as { __shift: number };
      w.__shift = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__shift += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(`${base}/#/`, { waitUntil: 'commit' });
    // The static page (the name, the sentence, "Loading the course...", the footer) is painted first.
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    await expect(page.getByText('Loading the course...', { exact: true })).toBeVisible();
    await expect(page.locator('[data-site-footer]')).toHaveCount(1);
    release();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 3: 4 wires');
    // Two frames after the draw, so any shift it caused is reported.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
    console.log(`${size.name}: layout shift ${shift}`);
    expect(shift).toBeLessThan(0.1);
    expect(outside).toEqual([]);
    await context.close();
  });
}

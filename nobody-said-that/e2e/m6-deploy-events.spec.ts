/**
 * AC-39 on the page as the deploy ships it (R6.1-1; acceptance/m6.md, AC-39): a copy of the build with the production
 * values (the stand-in project's `dist-stand-in`), into which the deploy's own `scripts/site-analytics.mjs` copies the
 * real `hw-events.js` and adds its `<script defer>` before `</head>`, after the page's module script, as the Deploy
 * workflow does; the footer is injected too, by `scripts/site-footer.mjs`. Each page is a fresh load, as a friend opens
 * a link. `navigator.webdriver` is hidden (the script is silent when it is true) and `navigator.sendBeacon` is replaced
 * by a recorder; every host but the page's is aborted. AC-39's step in m6.spec.ts keeps its fake tracker for the
 * events that follow a press. Waits on conditions only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { encodeNotebook } from '../src/core/link';

const ROOT = path.resolve('..');
const ANALYTICS = path.join(ROOT, 'scripts/site-analytics.mjs');
const FOOTER = path.join(ROOT, 'scripts/site-footer.mjs');
const BUILD = path.resolve('dist-stand-in');
const FRIEND = encodeNotebook('Penguins are', ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.']);
const GAME = new Set(['case_opened', 'retrained', 'solved', 'shared', 'link_made', 'link_opened']);
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

test.skip(!fs.existsSync(ANALYTICS) || !fs.existsSync(FOOTER), 'the deploy scripts sit beside the package in the monorepo only');

/** A copy of the build shaped by the deploy's own scripts; `analytics: false` leaves the tag out. */
async function deployCopy(dir: string, analytics: boolean): Promise<string> {
  fs.cpSync(BUILD, dir, { recursive: true });
  const { injectFooterIntoDir } = (await import(pathToFileURL(FOOTER).href)) as { injectFooterIntoDir: (d: string, app: string) => unknown };
  injectFooterIntoDir(dir, 'nobody-said-that');
  if (analytics) {
    const { injectAnalyticsIntoDir } = (await import(pathToFileURL(ANALYTICS).href)) as { injectAnalyticsIntoDir: (d: string, app: string) => string[] };
    expect(injectAnalyticsIntoDir(dir, 'nobody-said-that')).toEqual(['index.html']);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
    // The deploy's order: the page's module first, the analytics tag after it.
    expect(html.indexOf('<script defer src="/hw-events.js" data-app="nobody-said-that">')).toBeGreaterThan(html.indexOf('<script type="module"'));
  }
  return dir;
}

async function serve(context: BrowserContext, dir: string, origin: string): Promise<void> {
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    const w = window as unknown as { __beacons: Blob[] };
    w.__beacons = [];
    navigator.sendBeacon = (_url: string | URL, body?: BodyInit | null) => (w.__beacons.push(body as Blob), true);
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const file = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(dir) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) });
  });
}

/** What the beacons carried, flushed as the page is left: "name {props}" for the page views and the game's events. */
async function sent(page: Page): Promise<string[]> {
  await page.waitForFunction(() => document.readyState === 'complete');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const bodies = await page.evaluate(() => Promise.all((window as unknown as { __beacons: Blob[] }).__beacons.map((b) => b.text())));
  return bodies
    .flatMap((b) => (JSON.parse(b) as { e: { n: string; p: string; x?: unknown }[] }).e)
    .filter((e) => e.n === 'pageview' || GAME.has(e.n))
    .map((e) => `${e.n}${e.x ? ` ${JSON.stringify(e.x)}` : ''} p=${e.p}`);
}

async function load(context: BrowserContext, origin: string, hash: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${origin}/${hash}`);
  await page.locator('main#app h1').first().waitFor();
  return page;
}

test.describe('AC-39 on the deploy-shaped page, with the real hw-events.js loaded after the page\'s script', () => {
  let dir = '';
  test.beforeAll(async ({}, info) => {
    dir = await deployCopy(info.outputPath('deploy'), true);
  });

  for (const [what, hash, event] of [
    ['the home page', '', 'case_opened {"case":"01"}'],
    ['a case opened from its address, as "Send to a friend" sends it', '#/case/07', 'case_opened {"case":"07"}'],
    ['a friend\'s link', `#/p/${FRIEND}`, 'link_opened {"case":"own"}'],
  ] as const) {
    test(`a fresh load of ${what} sends its event once, after the page view, with only the case`, async ({ browser, baseURL }) => {
      const context = await browser.newContext();
      const origin = new URL(baseURL!).origin;
      await serve(context, dir, origin);
      const page = await load(context, origin, hash);
      expect(await page.evaluate(() => typeof (window as unknown as { hintwise?: { track?: unknown } }).hintwise?.track)).toBe('function');
      expect(await sent(page)).toEqual(['pageview p=/', `${event} p=/`]);
      await context.close();
    });
  }

  test('a broken link sends no game event; a case opened inside the visit is sent once', async ({ browser, baseURL }) => {
    const context = await browser.newContext();
    const origin = new URL(baseURL!).origin;
    await serve(context, dir, origin);
    const broken = await load(context, origin, '#/p/broken');
    expect(await sent(broken)).toEqual(['pageview p=/']);
    const page = await load(context, origin, '#/case/01');
    await page.waitForFunction(() => document.readyState === 'complete');
    await page.evaluate(() => (location.hash = '#/case/02'));
    await expect(page.locator('main#app .case-label')).toHaveText('Case 2');
    expect(await sent(page)).toEqual(['pageview p=/', 'case_opened {"case":"01"} p=/', 'case_opened {"case":"02"} p=/']);
    await context.close();
  });
});

test('without the analytics tag, nothing made during the load is kept for a tracker that comes later', async ({ browser, baseURL }, info) => {
  const dir = await deployCopy(info.outputPath('no-analytics'), false);
  const context = await browser.newContext();
  const origin = new URL(baseURL!).origin;
  await serve(context, dir, origin);
  const page = await load(context, origin, '#/case/07');
  await page.waitForFunction(() => document.readyState === 'complete');
  // A tracker that appears only once the page has loaded: the first case's event must not reach it.
  await page.evaluate(() => {
    const w = window as unknown as { __calls: string[]; hintwise?: unknown };
    w.__calls = [];
    w.hintwise = { track: (n: string, p: unknown) => w.__calls.push(`${n} ${JSON.stringify(p)}`) };
    location.hash = '#/case/03';
  });
  await page.waitForFunction(() => (window as unknown as { __calls: string[] }).__calls.length > 0);
  expect(await page.evaluate(() => (window as unknown as { __calls: string[] }).__calls)).toEqual(['case_opened {"case":"03"}']);
  await context.close();
});

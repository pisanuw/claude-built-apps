/**
 * Milestone 6 on the build as the Deploy workflow makes it (the "deploy-build" project: the Supabase values, then the
 * footer of scripts/site-footer.mjs and the analytics script of scripts/site-analytics.mjs; monorepo only):
 * - AC-38: Lighthouse's mobile preset (a phone's screen, a slow 4G network and a slowed processor) on `/`: a
 *   performance score of at least 90, largest contentful paint under 2.5 s, layout shift under 0.1; three runs, the
 *   median of each figure (one lab run varies with the machine);
 * - the layout shift a person sees when the page's script, or the account's module with the sign-in, arrives late
 *   (acceptance/m5.md, walk F; knowledge, 2026-11-25), at 375 and 1280 px, with the footer in place;
 * - AC-40: the deploy's analytics script sends the page's events with no property, and no beacon holds an arrangement.
 */
import { chromium, expect, test, type Page } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import puppeteer from 'puppeteer-core';

test('AC-38 Lighthouse, mobile preset, on /: performance 90 or more, LCP under 2.5 s, CLS under 0.1 (the median of three runs)', async () => {
  test.setTimeout(300_000);
  const url = `${String(test.info().project.use.baseURL)}/`;
  const runs: { score: number; lcp: number; cls: number }[] = [];
  for (let i = 0; i < 3; i++) {
    // auth.hintwise.org (the analytics endpoint; nothing else is asked for on a first visit) goes to a closed port, so
    // the run asks nothing of the internet.
    const chrome = await chromeLauncher.launch({
      chromePath: chromium.executablePath(),
      chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP auth.hintwise.org 127.0.0.1:9, MAP challenges.cloudflare.com 127.0.0.1:9'],
    });
    try {
      const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
      const page = await browser.newPage();
      const run = await lighthouse(url, { logLevel: 'error', onlyCategories: ['performance'] }, undefined, page);
      if (!run) throw new Error('Lighthouse gave no result');
      const a = run.lhr.audits;
      runs.push({
        score: Math.round((run.lhr.categories.performance.score ?? 0) * 100),
        lcp: Math.round(a['largest-contentful-paint'].numericValue ?? Infinity),
        cls: Number((a['cumulative-layout-shift'].numericValue ?? Infinity).toFixed(4)),
      });
      await browser.disconnect();
    } finally {
      chrome.kill();
    }
  }
  const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[1];
  const result = { score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)), runs };
  console.log(`Lighthouse (mobile) on /: ${JSON.stringify(result)}`);
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify(result) });
  expect(result.score).toBeGreaterThanOrEqual(90);
  expect(result.lcp).toBeLessThan(2500);
  expect(result.cls).toBeLessThan(0.1);
});

/** The layout shift the page has had, from the browser's own entries (inputs' own shifts excluded). */
const shift = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let sum = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) sum += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => resolve(sum), 0);
      }),
  );

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`layout shift at ${size.width} px with the footer, when the page's script and then the account's module with the sign-in arrive after the first paint: under 0.01`, async ({ page }) => {
    await page.setViewportSize(size);
    let releaseMain!: () => void;
    let releaseAccount!: () => void;
    const mainHeld = new Promise<void>((r) => (releaseMain = r));
    const accountHeld = new Promise<void>((r) => (releaseAccount = r));
    await page.route('**/assets/index-*.js', async (route) => {
      await mainHeld;
      await route.fallback();
    });
    await page.route('**/assets/account-boot-*.js', async (route) => {
      await accountHeld;
      await route.fallback();
    });
    await page.route('https://auth.hintwise.org/**', (route) => route.abort('internetdisconnected'));
    await page.goto('/', { waitUntil: 'commit' });
    // The static page is painted (the header, the sentence, the footer below the first screen) before the script runs.
    await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
    expect(await page.locator('.card').count()).toBe(0);
    releaseMain();
    await expect(page.locator('.card')).toHaveCount(20);
    await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    releaseAccount();
    await expect(page.locator('#signin').getByRole('button', { name: 'Email code', exact: true })).toBeVisible();
    await page.waitForFunction(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await page.locator('site-footer, [data-site-footer]').count()).toBeGreaterThan(0);
    const cls = await shift(page);
    test.info().annotations.push({ type: 'layout shift', description: `${size.width} px: ${cls}` });
    expect(cls).toBeLessThan(0.01);
  });
}

test('AC-40 with the deploy\'s analytics script: the events go with no property, and no beacon holds an arrangement', async ({ page }) => {
  const bodies: string[] = [];
  await page.route('https://auth.hintwise.org/functions/v1/app-events', async (route) => {
    bodies.push(route.request().postData() ?? '');
    await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.route('https://auth.hintwise.org/**', (route) => route.fallback());
  // The script sends nothing to a browser that says it is automated; this step speaks for a person's browser.
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install();
  const AC3 = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
  const near = [...AC3];
  [near[0], near[1]] = [near[1], near[0]];
  await page.goto(`/#/c/${near.join('.')}`);
  await expect(page.locator('#note')).toHaveText('Opened from a link: 103 comparisons. Can you beat it?');
  // Par (the swap back to the adversary's cards), then 127 (places 1 and 19), then the link copied.
  await page.locator('.card[data-place="0"]').click();
  await page.locator('.card[data-place="1"]').click();
  await expect(page.locator('#count')).toHaveText('118 comparisons');
  await page.locator('.card[data-place="0"]').click();
  await page.locator('.card[data-place="18"]').click();
  await expect(page.locator('#count')).toHaveText('127 comparisons');
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  await expect(page.locator('#copy-status')).toHaveText('Link copied');
  await page.goto('/#/adversary');
  await page.getByRole('button', { name: 'Skip to the end', exact: true }).click();
  await page.goto('/#/about');
  await page.locator('#spoiler summary').click();
  await page.clock.runFor(4000);
  await expect.poll(() => bodies.join('\n')).toContain('spoiler_opened');
  const events = bodies.flatMap((b) => (JSON.parse(b) as { a: string; e: { n: string; p: string; x?: unknown }[] }).e.map((e) => ({ ...e, a: JSON.parse(b).a as string })));
  const ours = events.filter((e) => ['par_reached', 'max_reached', 'adversary_watched', 'link_copied', 'spoiler_opened'].includes(e.n));
  expect(ours.map((e) => e.n)).toEqual(['par_reached', 'max_reached', 'link_copied', 'adversary_watched', 'spoiler_opened']);
  for (const e of ours) expect(e.x, e.n).toBeUndefined();
  expect(new Set(events.map((e) => e.a))).toEqual(new Set(['worst-case-workshop']));
  // No beacon holds an arrangement: not the link's, not the adversary's, not the cards on screen, in any form.
  for (const b of bodies) {
    expect(b).not.toContain('#/c');
    for (const cards of [near, AC3]) for (const sep of ['.', ',', ' ', '%2E']) expect(b).not.toContain(cards.slice(0, 6).join(sep));
  }
  expect(events.every((e) => e.p === '/')).toBe(true);
});

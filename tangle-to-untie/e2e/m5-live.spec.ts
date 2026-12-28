/**
 * Milestone 5 on the build with the production values ("live-build" in playwright.config.ts), as the deploy builds it,
 * with every request to auth.hintwise.org answered by the stand-in (e2e/stand-in.ts).
 *
 * AC-44: the sign-in library is fetched only after the first drawing; Lighthouse (its mobile preset: a phone's screen,
 * simulated slow 4G and a slower processor) on `/` and `about.html` of a copy of that build shaped as the deploy shapes
 * it (the footer and the analytics script added, as scripts/site-footer.mjs and site-analytics.mjs add them, where the
 * monorepo's scripts are beside the app), served compressed as Netlify serves it: performance 90 or more and LCP under
 * 2.5 s (D-71).
 * AC-45: accessibility-lens's analyzer on `/`, `about.html` and `admin.html` in both themes, signed out and signed in,
 * with the sign-in panels and My solves open: no serious or critical issue (D-70).
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { WAY } from '../src/engine/engine';
import { ADA, ANN, GOOD_CODE, Hub } from '../test/hub';
import { lens, lensMissing, type LensReport } from './lens';
import { canShape, shapedSite } from './shaped';
import { keepLine, serve, storeSession } from './stand-in';

let hub: Hub;
test.beforeEach(async () => {
  hub = await Hub.start();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('AC-44: the sign-in library is fetched only after the first drawing, and the static drawing is the first paint', async ({ page }) => {
  await serve(page, hub);
  const order: string[] = [];
  let drawnWhenAsked: boolean | null = null;
  // the chunk that holds the sign-in library (supabase-js) waits until the test has looked at the page
  await page.route(/\/assets\/(solves|account)-[^/]+\.js$/, async (route) => {
    order.push(new URL(route.request().url()).pathname);
    if (drawnWhenAsked === null) drawnWhenAsked = await page.evaluate(() => Boolean(document.querySelector('.controls') && document.querySelector('[data-board] svg.board-svg path.strand')));
    await route.continue();
  });
  const html = await (await page.request.get('/')).text();
  // the first paint: the static start drawing is in the page as sent, and no sign-in code is preloaded
  expect(html).toContain('class="board-svg"');
  expect(html).not.toMatch(/modulepreload[^>]+(solves|account)-/);
  await page.goto('/');
  await expect(page.locator('.signin-slot > button').first()).toBeVisible();
  expect(order.length).toBeGreaterThan(0);
  expect(drawnWhenAsked).toBe(true); // the page had drawn the puzzle, with its controls, before the library was asked for
});

test('the polish list: the Google button against the branding rules (BUILD_ROUTINE.md, "The usual architecture")', async ({ page }) => {
  await serve(page, hub);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const google = button(page, 'Sign in with Google');
  const email = button(page, 'Email code');
  await expect(google).toBeVisible();
  const measure = (b: ReturnType<Page['locator']>) =>
    b.evaluate((el) => {
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const g = [...el.querySelectorAll('svg')].map((x) => x.getBoundingClientRect()).find((x) => x.width > 0);
      const leaf = [...el.querySelectorAll('*')].find((n) => n.children.length === 0 && (n.textContent ?? '').trim().length > 3) ?? el;
      const range = document.createRange();
      range.selectNodeContents(leaf);
      const t = range.getBoundingClientRect();
      return { text: (el.textContent ?? '').trim(), font: `${s.fontSize}/${s.lineHeight} ${s.fontWeight}`, h: box.height, radius: parseFloat(s.borderTopLeftRadius), before: g ? g.left - box.left : -1, gap: g ? t.left - g.right : -1, after: box.right - t.right, logo: g ? [g.width, g.height] : null };
    });
  const g = await measure(google);
  const e = await measure(email);
  expect(g.text).toBe('Sign in with Google');
  expect(g.font).toBe('14px/20px 500');
  // 12 px before the logo, 10 px after it, 12 px after the text, inside the 1 px stroke
  expect([g.before, g.gap, g.after]).toEqual([13, 10, 13]);
  expect(g.logo).toEqual([20, 20]);
  expect(g.radius).toBeGreaterThanOrEqual(g.h / 2); // a pill
  // about the same size and weight as "Email code", side by side at the right of the bar
  expect(e.h).toBe(g.h);
  expect(e.font).toBe(g.font);
  const [gb, eb] = [await google.boundingBox(), await email.boundingBox()];
  expect((gb?.x ?? 0) < (eb?.x ?? 0)).toBe(true);
  const barRight = await page.locator('.top-bar').evaluate((el) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
  expect(Math.abs((eb?.x ?? 0) + (eb?.width ?? 0) - barRight)).toBeLessThanOrEqual(1);
  // below 640 px: round, bordered icon buttons with their full names
  await page.setViewportSize({ width: 375, height: 667 });
  for (const b of [google, email]) {
    const box = await b.boundingBox();
    expect([box?.width, box?.height]).toEqual([44, 44]);
    expect(await b.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius) >= 22 && getComputedStyle(el).borderTopStyle === 'solid')).toBe(true);
  }
  await expect(google.locator('svg:visible')).toHaveCount(1);
});

test.describe('L-1 (M5-D1, AC-43): events on a deploy-shaped copy, with the real hw-events.js', () => {
  test.skip(() => !canShape(), "the monorepo's scripts/ (and its hw-events.js) are not beside the app");

  /**
   * A fresh page on the shaped copy that records what the deploy's script would send. The script is silent when
   * `navigator.webdriver` is true, so that is hidden; `navigator.sendBeacon` is replaced by a recorder, so nothing
   * leaves; auth.hintwise.org is the stand-in. `sent()` makes the script flush (a `pagehide`) and lists the events.
   */
  async function recorder(browser: import('@playwright/test').Browser, url: string) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await serve(ctx, hub);
    await ctx.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      const w = window as unknown as { __sent: Promise<string>[] };
      w.__sent = [];
      navigator.sendBeacon = (_u: string | URL, data?: BodyInit | null) => {
        w.__sent.push(new Response(data ?? '').text());
        return true;
      };
    });
    const page = await ctx.newPage();
    await page.goto(url);
    const sent = async () =>
      page.evaluate(async () => {
        window.dispatchEvent(new Event('pagehide'));
        const bodies = await Promise.all((window as unknown as { __sent: Promise<string>[] }).__sent);
        return bodies.flatMap((b) => (JSON.parse(b).e as { n: string; x?: Record<string, number> }[]).map((e) => `${e.n}${e.x ? JSON.stringify(e.x) : ''}`));
      });
    return { ctx, page, sent };
  }

  test('a replay link opened as a fresh page sends replay_open; the first twist and Watch a solution still do; no move text', async ({ browser }) => {
    const site = await shapedSite();
    try {
      const html = fs.readFileSync(path.join(site.dir, 'index.html'), 'utf8');
      expect(html.indexOf('/hw-events.js')).toBeGreaterThan(html.indexOf('type="module"')); // the deploy's order
      // the case named: a friend's replay link, opened as a fresh page
      let r = await recorder(browser, `${site.base}/#r=1:${WAY}`);
      await expect(r.page.locator('.replay-step')).toHaveText('Step 0 of 18');
      let ev = await r.sent();
      expect(ev).toContain('replay_open{"moves":18}');
      expect(ev.indexOf('pageview')).toBeLessThan(ev.indexOf('replay_open{"moves":18}'));
      await r.ctx.close();
      // the nearest cases: an event made after the page has loaded (a first twist; Watch a solution)
      r = await recorder(browser, `${site.base}/`);
      await expect(r.page.locator('.controls')).toBeVisible();
      const spot = await r.page.locator('svg.board-svg [data-strand-spot="27"]').evaluate((el) => {
        const svg = (el as SVGCircleElement).ownerSVGElement as SVGSVGElement;
        const b = svg.getBoundingClientRect();
        const k = b.width / svg.viewBox.baseVal.width;
        const c = el as SVGCircleElement;
        return [b.left + c.cx.baseVal.value * k, b.top + c.cy.baseVal.value * k];
      });
      await r.page.mouse.click(spot[0], spot[1]);
      await r.page.locator('.choice[data-token="tr.2"]').click();
      await r.page.getByRole('button', { name: 'Undo' }).click();
      await r.page.getByRole('button', { name: 'Watch a solution' }).click();
      await r.page.getByRole('button', { name: 'Show the solution' }).click();
      await expect(r.page.locator('.replay-step')).toHaveText('Step 0 of 18');
      ev = await r.sent();
      expect(ev.some((e) => e.startsWith('first_twist'))).toBe(true);
      expect(ev).toContain('replay_open{"moves":18}');
      expect(ev.filter((e) => /tr\.2|@|[0-9a-f]{8}-/.test(e))).toEqual([]);
      await r.ctx.close();
    } finally {
      await site.close();
    }
  });
});

/** The pages Lighthouse measures, and its figures. */
type Figures = { page: string; score: number; lcp: number; cls: number };

test('AC-44: Lighthouse mobile on / and about.html: performance 90 or more, LCP under 2.5 s', async () => {
  test.setTimeout(600_000);
  const site = await shapedSite();
  if (site.shaped) expect(fs.readFileSync(path.join(site.dir, 'index.html'), 'utf8')).toContain('data-site-footer');
  test.info().annotations.push({ type: 'deploy-shaped', description: site.shaped ? 'footer and analytics added' : 'the monorepo scripts are not beside the app: the build as it is' });
  const executable = (test.info().project.use.launchOptions?.executablePath as string | undefined) ?? chromium.executablePath();
  /** One run of one page, in a Chromium of its own; auth.hintwise.org and Turnstile lead nowhere (a signed-out visit). */
  async function measure(page: string): Promise<Figures> {
    const chrome = await chromeLauncher.launch({
      chromePath: executable,
      chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP auth.hintwise.org 127.0.0.1:9, MAP challenges.cloudflare.com 127.0.0.1:9'],
    });
    try {
      const run = await lighthouse(`${site.base}${page}`, { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'] });
      if (!run) throw new Error('Lighthouse gave no result');
      const a = run.lhr.audits;
      return { page, score: Math.round((run.lhr.categories.performance.score ?? 0) * 100), lcp: Math.round(a['largest-contentful-paint'].numericValue ?? Infinity), cls: a['cumulative-layout-shift'].numericValue ?? Infinity };
    } finally {
      chrome.kill();
    }
  }
  const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)];
  const results: Figures[] = [];
  try {
    for (const page of ['/', '/about.html']) {
      // three runs, and the median of each figure: one lab run varies with the machine
      const runs: Figures[] = [];
      for (let i = 0; i < 3; i++) runs.push(await measure(page));
      console.log(`Lighthouse runs ${page}: ${JSON.stringify(runs)}`);
      results.push({ page, score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)) });
    }
  } finally {
    await site.close();
  }
  console.log(`Lighthouse medians: ${JSON.stringify(results)}`);
  for (const r of results) {
    expect(r.score, JSON.stringify(r)).toBeGreaterThanOrEqual(90);
    expect(r.lcp, JSON.stringify(r)).toBeLessThan(2500);
  }
});

test.describe('AC-45 accessibility-lens on the live build, both themes', () => {
  test.skip(() => lensMissing() !== null, lensMissing() ?? '');

  for (const theme of ['light', 'dark'] as const) {
    test(`/, about.html and admin.html, signed out and signed in, in the ${theme} theme: no serious issue`, async ({ page }) => {
      test.setTimeout(120_000);
      const analyze = await lens();
      const reports: { state: string; report: LensReport }[] = [];
      const scan = async (state: string) => {
        expect(await page.evaluate(() => document.documentElement.dataset.theme), state).toBe(theme);
        reports.push({ state, report: analyze(await page.content(), page.url(), new Date().toISOString()) });
      };
      await hub.rest.makeAdmin(ADA.id);
      await hub.rest.db.query(`insert into app_tangle_to_untie.solves (user_id, puzzle, replay, moves, peak, hints) values ($1, 'goeritz', $2, 18, 12, 0)`, [ANN.id, WAY]);
      await serve(page, hub);
      await page.emulateMedia({ colorScheme: theme });
      await page.goto('/');
      await expect(page.locator('.signin-slot > button').first()).toBeVisible();
      await scan('/ signed out');
      await button(page, 'Email code').click();
      await page.getByLabel('Email for a sign-in code', { exact: true }).fill(ANN.email);
      await scan('/ the email box');
      await button(page, 'Email me a sign-in code').click();
      await expect(page.getByLabel('Sign-in code', { exact: true })).toBeVisible();
      await scan('/ the code box');
      await page.getByLabel('Sign-in code', { exact: true }).fill(GOOD_CODE);
      await button(page, 'Sign in').click();
      await expect(page.locator('.hw-signin-person')).toContainText(ANN.email);
      await page.locator('.hw-signin-person').click();
      await expect(button(page, 'My solves')).toBeVisible();
      await scan("/ the person's panel");
      await button(page, 'My solves').click();
      await expect(page.locator('.solves-list li')).toHaveCount(1);
      await scan('/ My solves');
      await keepLine(page, WAY);
      await page.reload();
      await expect(button(page, 'Save to my solves')).toBeVisible();
      await scan('/ the winning panel, signed in');
      await page.goto('/about.html');
      await scan('about.html');
      await page.goto('/admin.html');
      await expect(page.locator('.admin-status')).toHaveText('This page is for HintWise admins.');
      await scan('admin.html, not an admin');
      await storeSession(page, ADA);
      await page.reload();
      await expect(page.locator('.admin-table')).toBeVisible();
      await scan('admin.html, an admin');
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await expect(page.locator('.admin-status')).toHaveText('Sign in with the buttons above to see who signed in.');
      await scan('admin.html signed out');
      const found = reports.map(({ state, report }) => ({ state, summary: report.summary, serious: report.issues.filter((i) => i.severity === 'serious' || i.severity === 'critical').map((i) => `${i.ruleId}: ${i.snippet ?? i.title}`) }));
      console.log(`accessibility-lens, ${theme}: ${JSON.stringify(found.map((f) => [f.state, f.summary]))}`);
      for (const f of found) expect(f.serious, f.state).toEqual([]);
    });
  }
});

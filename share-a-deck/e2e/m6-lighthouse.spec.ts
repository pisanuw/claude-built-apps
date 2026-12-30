/**
 * AC-79: Lighthouse (its mobile preset: a phone's screen, simulated slow 4G and a slower processor) on the production
 * build without Supabase env that `vite preview` serves, on the home page and on the shared deck page of the fixture
 * `#/d/ember777cake` (section 4): a performance score of at least 90 and a largest contentful paint under 2.5 seconds on
 * each. Each page is measured three times and the median of each figure is kept, because one lab run varies with the
 * machine (term-puzzle-season's D-115). The layout shift with the scripts held until after first paint, and the chunks,
 * are e2e/m6.spec.ts's. Lighthouse drives its own Chromium (the one Playwright uses) through puppeteer.
 * Adapted from term-puzzle-season's e2e/m6-lighthouse.spec.ts.
 */
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import puppeteer from 'puppeteer-core';

test('AC-79: Lighthouse, mobile preset, on the home page and the fixture’s shared page: score 90 or more, LCP under 2.5 s', async () => {
  test.setTimeout(600_000);
  const base = String(test.info().project.use.baseURL);
  const executable = (test.info().project.use.launchOptions?.executablePath as string | undefined) ?? chromium.executablePath();
  const pages = [
    { name: 'home', url: '/#/', ready: '.deck-list' },
    { name: 'shared deck', url: '/#/d/ember777cake', ready: '.shared-page' },
  ];
  type Result = { name: string; score: number; lcp: number; cls: number };
  const results: Result[] = [];
  const RUNS = 3;
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  async function measure(p: (typeof pages)[number]): Promise<Result> {
    const chrome = await chromeLauncher.launch({ chromePath: executable, chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server'] });
    try {
      const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
      const page = await browser.newPage();
      const run = await lighthouse(`${base}${p.url}`, { logLevel: 'error', onlyCategories: ['performance'] }, undefined, page);
      if (!run) throw new Error('Lighthouse gave no result');
      const lhr = run.lhr;
      // The run drew the page it was meant to (not "That page is not here").
      expect(await page.$(p.ready), `${p.name}: ${p.ready}`).not.toBeNull();
      const result = { name: p.name, score: Math.round((lhr.categories.performance.score ?? 0) * 100), lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue ?? Infinity), cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity };
      await browser.disconnect();
      return result;
    } finally {
      chrome.kill();
    }
  }
  for (const p of pages) {
    const runs: Result[] = [];
    for (let i = 0; i < RUNS; i++) runs.push(await measure(p));
    results.push({ name: p.name, score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)) });
  }
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify(results) });
  console.log(`Lighthouse: ${JSON.stringify(results)}`);
  for (const r of results) {
    expect(r.score, `${r.name}: ${JSON.stringify(r)}`).toBeGreaterThanOrEqual(90);
    expect(r.lcp, `${r.name}: ${JSON.stringify(r)}`).toBeLessThan(2500);
    expect(r.cls, `${r.name}: ${JSON.stringify(r)}`).toBeLessThanOrEqual(0.1);
  }
});

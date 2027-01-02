/**
 * AC-31: Lighthouse, its mobile preset (a phone's screen, simulated slow 4G and a slower processor), on the built page
 * with the deploy's footer injected, served with the built `_headers` applied (scripts/serve.mjs, as Netlify serves
 * them): a performance score of at least 90 and a largest contentful paint under 2.5 s, as the median of three runs.
 * Every run is printed and attached, not only the median: one lab run varies with the machine, and Lighthouse's
 * simulated LCP has been seen to read the first paint (shared knowledge, 2026-12-28). Never run against production: the
 * copy is served from this machine, and Chromium maps every live host to a closed port.
 * Adapted from share-a-deck's e2e/m6-lighthouse.spec.ts.
 */
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Server } from 'node:http';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import puppeteer from 'puppeteer-core';

const LIVE_HOSTS = ['api.anthropic.com', 'auth.hintwise.org', 'made-up-chat.hintwise.org', 'challenges.cloudflare.com', '*.challenges.cloudflare.com'];
const RUNS = 3;

interface Run {
  score: number;
  lcp: number;
  fcp: number;
  tbt: number;
  cls: number;
  lcpElement: string;
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test('AC-31: Lighthouse mobile on the built page with the footer: median score 90 or more, LCP under 2.5 s', async () => {
  test.setTimeout(300_000);
  // The build Playwright serves (dist), copied so that the footer goes into the copy only, as the Deploy workflow
  // injects it into the folder it publishes.
  const dir = mkdtempSync(path.join(tmpdir(), 'made-up-chat-lh-'));
  cpSync('dist', dir, { recursive: true });
  const footer = (await import(pathToFileURL(path.resolve('../scripts/site-footer.mjs')).href)) as { injectFooterIntoDir: (dir: string, app: string) => boolean };
  expect(footer.injectFooterIntoDir(dir, 'made-up-chat')).toBe(true);
  const port = Number(process.env.PW_PORT ?? 4263) + 2;
  const { serve } = (await import(pathToFileURL(path.resolve('scripts/serve.mjs')).href)) as { serve: (dir: string, port: number) => Server };
  const server = serve(dir, port);
  const executable = (test.info().project.use.launchOptions?.executablePath as string | undefined) ?? chromium.executablePath();
  const runs: Run[] = [];
  try {
    for (let i = 0; i < RUNS; i++) {
      const chrome = await chromeLauncher.launch({
        chromePath: executable,
        chromeFlags: ['--headless=new', '--no-sandbox', '--no-proxy-server', `--host-resolver-rules=${LIVE_HOSTS.map((h) => `MAP ${h} 127.0.0.1:9`).join(', ')}`],
      });
      try {
        const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
        const page = await browser.newPage();
        const result = await lighthouse(`http://localhost:${port}/`, { logLevel: 'error', onlyCategories: ['performance'] }, undefined, page);
        if (!result) throw new Error('Lighthouse gave no result');
        const lhr = result.lhr;
        // The run drew the page it was meant to: the picture and the footer are there.
        expect(await page.$('.pv canvas')).not.toBeNull();
        expect(await page.$('site-footer[data-site-footer]')).not.toBeNull();
        // The element Lighthouse took as the largest paint (a node item in its LCP breakdown).
        const lcpItems = (lhr.audits['lcp-breakdown-insight']?.details as { items?: { type?: string; selector?: string }[] } | undefined)?.items;
        runs.push({
          score: Math.round((lhr.categories.performance.score ?? 0) * 100),
          lcp: Math.round(lhr.audits['largest-contentful-paint'].numericValue ?? Infinity),
          fcp: Math.round(lhr.audits['first-contentful-paint'].numericValue ?? Infinity),
          tbt: Math.round(lhr.audits['total-blocking-time'].numericValue ?? Infinity),
          cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
          lcpElement: lcpItems?.find((i) => i.type == 'node')?.selector ?? '(not given)',
        });
        await browser.disconnect();
      } finally {
        chrome.kill();
      }
    }
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
  const summary = { runs, median: { score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)) } };
  test.info().annotations.push({ type: 'lighthouse', description: JSON.stringify(summary) });
  console.log(`Lighthouse (AC-31): ${JSON.stringify(summary, null, 1)}`);
  expect(summary.median.score, JSON.stringify(summary)).toBeGreaterThanOrEqual(90);
  expect(summary.median.lcp, JSON.stringify(summary)).toBeLessThan(2500);
});

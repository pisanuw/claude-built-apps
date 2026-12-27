/**
 * AC-47: Lighthouse, its default mobile preset (a phone's screen, simulated slow 4G and a slower processor), on the
 * production build with the public Supabase values set (the "live-build" project), signed out: the home screen and
 * `#/p/ABB`. Each needs a performance score of at least 90, a largest contentful paint under 2.5 seconds and a layout
 * shift of 0.1 or less. Each page runs three times and the median of each figure counts, as one lab run varies with the
 * machine. Lighthouse drives its own Chromium (the one Playwright uses), which resolves no host but localhost, so a
 * request to anywhere else fails instead of reaching a real host.
 */
import fs from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

test('AC-47: Lighthouse on the phone preset, signed out, home and #/p/ABB: score 90 or more, LCP under 2.5 s, CLS 0.1 or less', async () => {
  test.setTimeout(600_000);
  const base = String(test.info().project.use.baseURL);
  const pages = [
    { name: 'home', url: `${base}/` },
    { name: '#/p/ABB', url: `${base}/#/p/ABB` },
  ];
  type Result = { name: string; score: number; lcp: number; cls: number };
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const results: Result[] = [];
  for (const p of pages) {
    const runs: Result[] = [];
    for (let i = 0; i < 3; i++) {
      const chrome = await chromeLauncher.launch({
        chromePath: chromium.executablePath(),
        chromeFlags: ['--headless=new', '--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
      });
      try {
        const run = await lighthouse(p.url, { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'], output: 'json' });
        const lhr = run!.lhr;
        runs.push({
          name: p.name,
          score: Math.round((lhr.categories.performance.score ?? 0) * 100),
          lcp: lhr.audits['largest-contentful-paint'].numericValue ?? Infinity,
          cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
        });
      } finally {
        await chrome.kill();
      }
    }
    results.push({ name: p.name, score: median(runs.map((r) => r.score)), lcp: median(runs.map((r) => r.lcp)), cls: median(runs.map((r) => r.cls)) });
  }
  const line = results.map((r) => `${r.name}: score ${r.score}, LCP ${(r.lcp / 1000).toFixed(2)} s, CLS ${r.cls.toFixed(3)}`).join('; ');
  test.info().annotations.push({ type: 'lighthouse', description: line });
  if (process.env.TLG_LH_OUT) fs.writeFileSync(process.env.TLG_LH_OUT, `${line}\n`);
  for (const r of results) {
    expect(r.score, line).toBeGreaterThanOrEqual(90);
    expect(r.lcp, line).toBeLessThan(2500);
    expect(r.cls, line).toBeLessThanOrEqual(0.1);
  }
});

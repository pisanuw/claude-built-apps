/**
 * AC-47: Lighthouse, its default mobile preset (a phone's screen, simulated slow 4G and a slower processor), on the
 * production build with the public Supabase values set (the "live-build" project), signed out: the home screen and
 * `#/p/ABB`. Each needs a performance score of at least 90, a largest contentful paint under 2.5 seconds and a layout
 * shift of 0.1 or less.
 *
 * Each page runs three times on the preset, AC-47's "phone profile": the score and LCP are the median of those three,
 * Lighthouse's own advice for a lab figure that moves with the machine's load (D-72, D-80). Then once more with
 * Chromium's processor slowed six times for real (devtools throttling), which is there for the layout shift only: the
 * simulated preset cannot see a shift that happens only when the device is slower than the run (R6.1-1, D-74). That run
 * asks more than a phone profile, and its blocking time (the 1,000 players' run, one task of about 0.4 s at six times)
 * is not judged, so it gives no score bar (R6.2-1, D-80). The layout shift is the worst of all four runs.
 * Lighthouse drives its own Chromium (the one Playwright uses), which resolves no host but localhost, so a request to
 * anywhere else fails instead of reaching a real host.
 */
import fs from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

test('AC-47: Lighthouse, signed out, home and #/p/ABB: on the phone preset the median scores 90 or more with LCP under 2.5 s, and no run, the processor slowed six times included, shifts more than 0.1', async () => {
  test.setTimeout(600_000);
  const base = String(test.info().project.use.baseURL);
  const pages = [
    { name: 'home', url: `${base}/` },
    { name: '#/p/ABB', url: `${base}/#/p/ABB` },
  ];
  type Run = { score: number; lcp: number; cls: number };
  type Result = { name: string; score: number; lcp: number; cls: number; runs: string };
  const results: Result[] = [];
  /** The fourth run: the processor slowed six times for real, no network throttling. Judged on its layout shift only. */
  const SLOW = { throttlingMethod: 'devtools' as const, throttling: { cpuSlowdownMultiplier: 6, requestLatencyMs: 0, downloadThroughputKbps: 0, uploadThroughputKbps: 0 } };
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  for (const p of pages) {
    const runs: Run[] = [];
    for (let i = 0; i < 4; i++) {
      const chrome = await chromeLauncher.launch({
        chromePath: chromium.executablePath(),
        chromeFlags: ['--headless=new', '--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
      });
      try {
        const run = await lighthouse(p.url, { port: chrome.port, logLevel: 'error', onlyCategories: ['performance'], output: 'json', ...(i === 3 ? SLOW : {}) });
        const lhr = run!.lhr;
        runs.push({
          score: Math.round((lhr.categories.performance.score ?? 0) * 100),
          lcp: lhr.audits['largest-contentful-paint'].numericValue ?? Infinity,
          cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
        });
      } finally {
        await chrome.kill();
      }
    }
    const preset = runs.slice(0, 3);
    results.push({
      name: p.name,
      score: median(preset.map((r) => r.score)),
      lcp: median(preset.map((r) => r.lcp)),
      cls: Math.max(...runs.map((r) => r.cls)),
      runs: runs.map((r, i) => `${i === 3 ? 'slowed ' : ''}${r.score}/${(r.lcp / 1000).toFixed(2)}/${r.cls.toFixed(3)}`).join(' '),
    });
  }
  const line = results.map((r) => `${r.name}: score ${r.score}, LCP ${(r.lcp / 1000).toFixed(2)} s, CLS ${r.cls.toFixed(3)} (runs: ${r.runs})`).join('; ');
  test.info().annotations.push({ type: 'lighthouse', description: line });
  if (process.env.TLG_LH_OUT) fs.appendFileSync(process.env.TLG_LH_OUT, `${line}\n`);
  for (const r of results) {
    expect(r.score, line).toBeGreaterThanOrEqual(90);
    expect(r.lcp, line).toBeLessThan(2500);
    expect(r.cls, line).toBeLessThanOrEqual(0.1);
  }
});

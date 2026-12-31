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
 * The preset's processor is a phone's as seen from a fast desktop: Lighthouse records the page at the machine's own
 * speed, then models it 4 times slower. A slow or busy machine has already slowed the recording, so `slowdown` lowers
 * the 4 by the speed Lighthouse measured (its benchmark index), and the same recordings are modelled again with that.
 * The limits are AC-47's.
 * Lighthouse drives its own Chromium (the one Playwright uses), which resolves no host but localhost, so a request to
 * anywhere else fails instead of reaching a real host.
 */
import fs from 'node:fs';
import { chromium, expect, test } from '@playwright/test';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse, { auditFlowArtifacts } from 'lighthouse';

/**
 * How many times slower than this machine the phone's processor is. Lighthouse's docs/throttling.md gives 4 for a
 * high-end desktop, benchmark index 1500 to 2000, for one "somewhere in the middle" of that range, and less below it.
 * So: 4 at 1750 and above (never more, the preset's own), in proportion below, never under 1. That is no lower than the
 * docs' table at the middle of each slower class: 2.9 for its 2 (low-end desktop, 1250), 2.3 for its 2 (high-end
 * mobile, 1000).
 */
const PRESET_SLOWDOWN = 4;
const PRESET_BENCHMARK = 1750;
const slowdown = (benchmark: number) => Math.max(1, PRESET_SLOWDOWN * Math.min(1, benchmark / PRESET_BENCHMARK));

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
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
  };
  const record = async (url: string, slowed: boolean) => {
    const chrome = await chromeLauncher.launch({
      chromePath: chromium.executablePath(),
      chromeFlags: ['--headless=new', '--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
    });
    try {
      const flags = { port: chrome.port, logLevel: 'error' as const, onlyCategories: ['performance'], output: 'json' as const, ...(slowed ? SLOW : {}) };
      const { lhr, artifacts } = (await lighthouse(url, flags))!;
      return { flags, lhr, artifacts };
    } finally {
      await chrome.kill();
    }
  };
  type Recording = Awaited<ReturnType<typeof record>>;
  const recordings: Recording[][] = [];
  for (const p of pages) {
    const four: Recording[] = [];
    for (let i = 0; i < 4; i++) four.push(await record(p.url, i === 3));
    recordings.push(four);
  }
  // The machine's speed is the median over all eight recordings: one benchmark (a second of work before each page
  // load) now and then reads a busy machine as a free one, or a free one as busy.
  const benchmarks = recordings.flat().map((r) => r.lhr.environment.benchmarkIndex);
  expect(Math.min(...benchmarks)).toBeGreaterThan(0);
  const cpuSlowdownMultiplier = slowdown(median(benchmarks));
  /** A preset recording modelled again, with the slowdown that fits this machine in place of the preset's 4. */
  const remodel = async ({ flags, lhr, artifacts }: Recording) => {
    expect(lhr.configSettings).toMatchObject({ throttlingMethod: 'simulate', throttling: { cpuSlowdownMultiplier: PRESET_SLOWDOWN } });
    const throttling = { ...artifacts.settings.throttling, cpuSlowdownMultiplier };
    const flow = await auditFlowArtifacts({ gatherSteps: [{ artifacts: { ...artifacts, settings: { ...artifacts.settings, throttling } }, flags: { ...flags, throttling } }] });
    expect(flow.steps[0].lhr.configSettings.throttling).toEqual(throttling);
    return flow.steps[0].lhr;
  };
  const figures = (lhr: Recording['lhr']): Run => ({
    score: Math.round((lhr.categories.performance.score ?? 0) * 100),
    lcp: lhr.audits['largest-contentful-paint'].numericValue ?? Infinity,
    cls: lhr.audits['cumulative-layout-shift'].numericValue ?? Infinity,
  });
  for (const [n, p] of pages.entries()) {
    const preset: Run[] = [];
    for (const r of recordings[n].slice(0, 3)) preset.push(figures(await remodel(r)));
    const runs = [...preset, figures(recordings[n][3].lhr)];
    results.push({
      name: p.name,
      score: median(preset.map((r) => r.score)),
      lcp: median(preset.map((r) => r.lcp)),
      cls: Math.max(...runs.map((r) => r.cls)),
      runs: `${runs.map((r, i) => `${i === 3 ? 'slowed ' : ''}${r.score}/${(r.lcp / 1000).toFixed(2)}/${r.cls.toFixed(3)}`).join(' ')}; scores at ${PRESET_SLOWDOWN} times: ${recordings[n].slice(0, 3).map((r) => figures(r.lhr).score).join(' ')}`,
    });
  }
  const line = `processor ${cpuSlowdownMultiplier.toFixed(2)} times slower (benchmarks ${benchmarks.join(' ')}); ${results.map((r) => `${r.name}: score ${r.score}, LCP ${(r.lcp / 1000).toFixed(2)} s, CLS ${r.cls.toFixed(3)} (runs: ${r.runs})`).join('; ')}`;
  console.log(line);
  test.info().annotations.push({ type: 'lighthouse', description: line });
  if (process.env.TLG_LH_OUT) fs.appendFileSync(process.env.TLG_LH_OUT, `${line}\n`);
  for (const r of results) {
    expect(r.score, line).toBeGreaterThanOrEqual(90);
    expect(r.lcp, line).toBeLessThan(2500);
    expect(r.cls, line).toBeLessThanOrEqual(0.1);
  }
});

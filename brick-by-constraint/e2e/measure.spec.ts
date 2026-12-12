import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';

/**
 * AC-51's one-time go or no-go measure (D-61), not a CI step: run with
 * BBC_MEASURE=1 (playwright.config.ts). In Chromium with the CPU throttled 4
 * times (CDP `Emulation.setCPUThrottlingRate`), on fixtures of 8,000 filled
 * cells, "Normal" must finish within 30 seconds and "Quick" within 10; the
 * time of "Thorough" on the largest model is recorded as a measure.
 *
 * Chromium throttles a page's main thread, not its Web Workers ("Operation
 * is only supported for pages, not workers", build 1243), so the throttled
 * times run the worker's search code, in its 1,000-move steps, on the page's
 * thread (e2e/measure-entry.ts). The real worker is timed too, unthrottled,
 * from the press of "Improve the layout" until the page ends it on its
 * result, as a cross-check.
 */

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHARS = '123456789abcdefg';
/** Layer text of a W x D x H model from a cell function (0 empty, 1 to 16 a colour). */
function text(w: number, d: number, h: number, cell: (x: number, y: number, z: number) => number): string {
  let out = '';
  for (let z = 0; z < h; z += 1) {
    out += `layer ${z}\n`;
    for (let y = d - 1; y >= 0; y -= 1) {
      for (let x = 0; x < w; x += 1) {
        const c = cell(x, y, z);
        out += c === 0 ? '.' : CHARS[c - 1];
      }
      out += '\n';
    }
  }
  return out;
}

function fixtures(): { name: string; text: string }[] {
  const r = seeded(51);
  const noise = text(20, 20, 20, () => 1 + Math.floor(r() * 3));
  const sparse = new Uint8Array(48 * 48 * 12);
  let n = 0;
  while (n < 8000) {
    const k = Math.floor(r() * sparse.length);
    if (sparse[k] === 0) {
      sparse[k] = 1 + Math.floor(r() * 2);
      n += 1;
    }
  }
  return [
    { name: 'a solid cube 20 x 20 x 20, one colour', text: text(20, 20, 20, () => 5) },
    { name: 'a solid cube 20 x 20 x 20, diagonal stripes of 4 colours', text: text(20, 20, 20, (x, y, z) => 1 + (((x + 2 * y + 3 * z) >> 2) % 4)) },
    { name: 'a solid cube 20 x 20 x 20, 3 colours at random', text: noise },
    { name: '8,000 cells scattered at random in 48 x 48 x 12, 2 colours', text: text(48, 48, 12, (x, y, z) => sparse[x + 48 * (y + 48 * z)]) },
    // R4.1-1: a slab of two colours at random starts in several pieces, so its moves are counted, and many walk the pieces.
    ...[7, 8].map((seed) => {
      const s = seeded(seed);
      return { name: `a slab 48 x 42 x 4 less 64 cells, 2 colours at random (seed ${seed})`, text: text(48, 42, 4, (x, y, z) => (z === 3 && (y === 0 || (y === 1 && x < 16)) ? 0 : 1 + Math.floor(s() * 2))) };
    }),
  ];
}

/**
 * The real worker, unthrottled: from its first progress message to its last
 * (the progress bar's value going from 0 to 100), read on the page, so
 * neither Playwright's click nor the page's drawing of the result counts.
 */
async function timeWorker(page: Page, effort: string): Promise<number> {
  await page.locator('#improve-effort').selectOption(effort);
  await page.evaluate(() => {
    const w = window as unknown as { marks: [number, string | null][] };
    w.marks = [];
    const bar = document.querySelector('[role="progressbar"]')!;
    new MutationObserver(() => w.marks.push([performance.now(), bar.getAttribute('aria-valuenow')])).observe(bar, { attributes: true, attributeFilter: ['aria-valuenow'] });
  });
  await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
  await expect(page.locator('#results-status')).not.toHaveText(/^Improving/, { timeout: 600_000 });
  const marks = await page.evaluate(() => (window as unknown as { marks: [number, string | null][] }).marks);
  const last = marks.filter((m) => m[1] === '100').at(-1)!;
  return (last[0] - marks[0][0]) / 1000;
}

test('AC-51: on a CPU throttled 4 times, Normal within 30 seconds and Quick within 10, on 8,000 filled cells', async ({ page }) => {
  const out = path.join(os.tmpdir(), 'bbc-measure');
  await build({ logLevel: 'silent', configFile: false, build: { outDir: out, emptyOutDir: true, minify: true, lib: { entry: path.resolve('e2e/measure-entry.ts'), name: 'BBC', formats: ['iife'], fileName: () => 'measure.js' } } });
  const rows: string[] = [];
  await page.goto('/');
  await page.addScriptTag({ path: path.join(out, 'measure.js') });
  const cdp = await page.context().newCDPSession(page);
  for (const f of fixtures()) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const times: Record<string, { bricks: number; moves: number; ms: number }> = {};
    for (const effort of ['quick', 'normal', 'thorough']) {
      times[effort] = await page.evaluate(([t, e]) => (window as unknown as { BBC: { timeSearch: (t: string, e: string) => { bricks: number; moves: number; ms: number } } }).BBC.timeSearch(t, e), [f.text, effort] as [string, string]);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    // The real worker, unthrottled, through the page.
    await page.goto('/');
    await page.locator('#layer-text').fill(f.text);
    await expect(page.locator('#model-status')).toHaveText(/8,000 cells$/);
    await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
    await expect(page.locator('#results-status')).toHaveText(/^Made /, { timeout: 60_000 });
    const worker = await timeWorker(page, 'normal');
    await page.addScriptTag({ path: path.join(out, 'measure.js') });
    const s = (k: string) => (times[k].ms / 1000).toFixed(1);
    rows.push(`${f.name}: ${times.quick.bricks} bricks; throttled 4 times: Quick ${s('quick')} s (${times.quick.moves} moves), Normal ${s('normal')} s (${times.normal.moves}), Thorough ${s('thorough')} s (${times.thorough.moves}); the Web Worker unthrottled, Normal: ${worker.toFixed(1)} s`);
    console.log(rows.at(-1));
    expect(times.normal.ms, `${f.name}, Normal`).toBeLessThanOrEqual(30_000);
    expect(times.quick.ms, `${f.name}, Quick`).toBeLessThanOrEqual(10_000);
  }
  console.log(rows.join('\n'));
});

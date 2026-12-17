import fs from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { LIMITS } from '../src/core/limits';
import { camera, fitScale, projectPoint, type Dims, type Vec } from '../src/ui/turn-scene';
import { pickSample } from './start-from';

/**
 * Milestone 4 on `vite preview`, in Chromium: "Improve the layout" in its Web
 * Worker with progress, Cancel and a page that stays responsive (AC-49); the
 * card, Undo and the verdict never worse (AC-50); "Show stacked seams"
 * (AC-52); the new layout everywhere and "Make bricks" after it (AC-53); and
 * the turning 3D view (AC-80 (b) to (f), (h)). AC-47's same-result step is
 * e2e/engines.spec.ts.
 *
 * Two steps wait on the clock, because AC-80 (b) asks for it in seconds: the
 * angle must change "within 3 seconds" (a poll that stops as soon as it has)
 * and must "not change in 3 seconds" under reduced motion (D-62).
 */

const status = (page: Page) => page.locator('#results-status');
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const improveButton = (page: Page) => page.getByRole('button', { name: 'Improve the layout', exact: true });
const summaryBricks = (page: Page) => page.locator('.summary-card dd').first();

/** Keeps a draft in the browser before the page loads: a model and its bricks, as AC-29 brings them back. */
async function withDraft(page: Page, text: string, bricks: string): Promise<void> {
  await page.addInitScript(
    ([t, b]) => {
      try {
        localStorage.setItem('brick-by-constraint.draft', JSON.stringify({ v: 1, text: t, bricks: b, settings: {}, name: 'Wall', source: 'drawn', sampleId: null, at: 1 }));
      } catch {
        // A test without storage has no draft.
      }
    },
    [text, bricks] as [string, string],
  );
}

const WALL_TEXT = 'layer 0\n1111111111\nlayer 1\n1111111111\nlayer 2\n1111111111\nlayer 3\n1111111111\n';
const WALL_BRICKS = [0, 1, 2, 3].flatMap((z) => [0, 2, 4, 6, 8].map((x) => `${x},0,${z},2,1,1`)).join(';');
const SHORT_TEXT = 'layer 0\n1111\nlayer 1\n1111\n';
const SHORT_BRICKS = '0,0,0,2,1,1;2,0,0,2,1,1;0,0,1,2,1,1;2,0,1,2,1,1';
const CUBE_TEXT = [0, 1, 2, 3, 4, 5].map((z) => `layer ${z}\n${'111111\n'.repeat(6)}`).join('');

/** A seeded generator (mulberry32), so the big model is the same on every run. */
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

/** A solid cube of n x n x n cells in three colours at random: about 4,800 small bricks at n = 20. */
export function noiseCube(n: number, seed: number): string {
  const r = seeded(seed);
  let out = '';
  for (let z = 0; z < n; z += 1) {
    out += `layer ${z}\n`;
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) out += String(1 + Math.floor(r() * 3));
      out += '\n';
    }
  }
  return out;
}

/** Waits for the search to end: the status no longer says "Improving". */
async function improveDone(page: Page): Promise<string> {
  await expect(status(page)).not.toHaveText(/^Improving/, { timeout: 60_000 });
  await expect(page.locator('.improve-running')).toBeHidden();
  return (await status(page).textContent()) ?? '';
}

/**
 * Holds the search open until the page sends "cancel" (releases/m4.md: Chromium does not throttle a worker, so an
 * unthrottled search could end before the test reached Cancel). Put in front of the real worker script, it watches
 * the worker's own progress messages and holds the runner's pause before its last run of moves, the one after which
 * the search would end; the "cancel" message releases it, and the runner then reads its cancel flag as it always
 * does. Everything else is the real worker: the same moves, the same messages, the same end.
 */
export function holdBeforeLastRun(every: number): string {
  return `(() => {
  let last = null;
  let held = null;
  let cancelled = false;
  const post = self.postMessage.bind(self);
  self.postMessage = (m, ...rest) => {
    if (m && m.type === 'progress') last = m;
    return post(m, ...rest);
  };
  const portPost = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (m, ...rest) {
    if (!cancelled && last && last.done + ${every} >= last.total) {
      held = () => portPost.call(this, m, ...rest);
      return;
    }
    return portPost.call(this, m, ...rest);
  };
  self.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'cancel') return;
    cancelled = true;
    const h = held;
    held = null;
    if (h) h();
  });
})();
`;
}

const rank = (v: string) => ['Holds together', 'Holds, with notes', 'Will fall'].indexOf(v);

test.describe('AC-49: "Improve the layout" in a Web Worker', () => {
  test('progress with a value and words; the page stays responsive (tabs, then Cancel) on a CPU throttled 4 times; Cancel keeps the best layout so far; the worker ends', async ({ page }) => {
    test.setTimeout(120_000);
    // The search cannot end before Cancel: its last run of moves waits for the "cancel" message (holdBeforeLastRun).
    await page.route('**/improve.worker-*.js', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: holdBeforeLastRun(LIMITS.progressEvery) + (await response.text()) });
    });
    await page.goto('/');
    await page.locator('#layer-text').fill(noiseCube(20, 49));
    await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
    await expect(status(page)).toHaveText(/^Made [\d,]+ bricks\./, { timeout: 20_000 });
    const before = Number((await summaryBricks(page).textContent())!.replace(/,/g, ''));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.locator('#improve-effort').selectOption('thorough');
    const started = page.waitForEvent('worker');
    await improveButton(page).click();
    const worker = await started;
    const closed = new Promise<void>((r) => worker.once('close', () => r()));
    const bar = page.getByRole('progressbar', { name: 'Search progress' });
    await expect(bar).toBeVisible();
    await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow')), { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(page.locator('.improve-text')).toHaveText(/^Improving the layout\.\.\. \d+%$/);
    // The page answers while the search runs: tabs switch.
    await tab(page, 'Parts').click();
    await expect(tab(page, 'Parts')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('table.parts')).toBeVisible();
    await tab(page, 'Layers').click();
    await expect(tab(page, 'Layers')).toHaveAttribute('aria-selected', 'true');
    expect(Number(await bar.getAttribute('aria-valuenow'))).toBeLessThan(100);
    await expect(bar).toBeVisible();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(status(page)).toHaveText(/^Stopped early\. Kept the best layout found so far\./, { timeout: 30_000 });
    await closed;
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    // The layout kept is whole: the summary and the parts total agree. When the search had found a better layout by then, the card names
    // the numbers before and after; when it had not, the layout is the one it started from.
    const after = Number((await summaryBricks(page).textContent())!.replace(/,/g, ''));
    const words = (await status(page).textContent())!;
    if (words === 'Stopped early. Kept the best layout found so far.') expect(after).toBe(before);
    else expect(words).toContain(`Bricks ${before.toLocaleString('en-US')} to ${after.toLocaleString('en-US')}.`);
    await expect(page.locator('.summary-card .verdict')).toHaveText('Holds together');
    await tab(page, 'Parts').click();
    // The parts table writes its total as the summary does, "4,771" (m4's Suggestion 8, in M6).
    await expect(page.locator('table.parts tfoot td')).toHaveText(after.toLocaleString('en-US'));
  });

  test('the worker is ended when it finishes', async ({ page }) => {
    await page.goto('/');
    await pickSample(page, 'Arch');
    const started = page.waitForEvent('worker');
    await improveButton(page).click();
    const worker = await started;
    await new Promise<void>((r) => worker.once('close', () => r()));
    await improveDone(page);
  });

  test('a worker that fails: "The search could not run. Your layout is unchanged."', async ({ page }) => {
    await page.route('**/improve.worker-*.js', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("broken on purpose");' }));
    await page.goto('/');
    await pickSample(page, 'Arch');
    await improveButton(page).click();
    await expect(status(page)).toHaveText('The search could not run. Your layout is unchanged.');
    await expect(summaryBricks(page)).toHaveText('10');
    await expect(improveButton(page)).toBeEnabled();
  });
});

test.describe('AC-50 and AC-53: what changed, Undo, the new layout everywhere', () => {
  test("the wall of AC-48: 'Bricks 20 to 8. Stacked seams 12 to 0. Verdict: Holds together.'; Undo brings back the layout before", async ({ page }) => {
    await withDraft(page, WALL_TEXT, WALL_BRICKS);
    await page.goto('/');
    await expect(summaryBricks(page)).toHaveText('20');
    await expect(page.locator('.summary-card .verdict')).toHaveText('Holds, with notes');
    await improveButton(page).click();
    expect(await improveDone(page)).toBe('Bricks 20 to 8. Stacked seams 12 to 0. Verdict: Holds together.');
    await expect(page.locator('.improve-result')).toHaveText('Bricks 20 to 8. Stacked seams 12 to 0. Verdict: Holds together.');
    await expect(summaryBricks(page)).toHaveText('8');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(summaryBricks(page)).toHaveText('20');
    await expect(page.locator('.improve-result')).toBeHidden();
  });

  test("the verdict is never worse after it: AC-48's other two fixtures and the six samples", async ({ page }) => {
    test.setTimeout(120_000);
    for (const [text, bricks] of [
      [SHORT_TEXT, SHORT_BRICKS],
      [CUBE_TEXT, ''],
    ]) {
      await page.goto('/');
      await page.evaluate(
        ([t, b]) => {
          if (b) localStorage.setItem('brick-by-constraint.draft', JSON.stringify({ v: 1, text: t, bricks: b, settings: {}, name: 'Fixture', source: 'drawn', sampleId: null, at: 1 }));
          else localStorage.removeItem('brick-by-constraint.draft');
        },
        [text, bricks],
      );
      await page.reload();
      if (!bricks) {
        await page.locator('#layer-text').fill(text);
        await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
        await expect(summaryBricks(page)).toHaveText('18');
      }
      const verdict = (await page.locator('.summary-card .verdict').textContent())!;
      await improveButton(page).click();
      await improveDone(page);
      expect(rank((await page.locator('.summary-card .verdict').textContent())!)).toBeLessThanOrEqual(rank(verdict));
      if (bricks) await expect(page.locator('.summary-card dt', { hasText: 'Pieces' }).locator('xpath=following-sibling::dd[1]')).toHaveText('1');
      else await expect(summaryBricks(page)).toHaveText('18');
    }
    for (const name of ['Pyramid', 'Arch', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F']) {
      await pickSample(page, name);
      const verdict = (await page.locator('.summary-card .verdict').textContent())!;
      await improveButton(page).click();
      await improveDone(page);
      expect(rank((await page.locator('.summary-card .verdict').textContent())!), name).toBeLessThanOrEqual(rank(verdict));
    }
  });

  test('the summary, the parts total, the steps and the LDraw file are of the improved layout; "Make bricks" afterwards is the greedy tiling again', async ({ page }) => {
    const ldraw = async () => {
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'LDraw file', exact: true }).click()]);
      return fs.readFileSync(await d.path(), 'utf8');
    };
    const seams = (p: Page) => p.locator('.summary-card dt', { hasText: 'Stacked seams' }).locator('xpath=following-sibling::dd[1]');
    await page.goto('/');
    await pickSample(page, 'Tower with a window');
    await expect(status(page)).toHaveText('Tower with a window: made 30 bricks. Holds, with notes.');
    await expect(seams(page)).toHaveText('7');
    const greedy = await ldraw();
    await improveButton(page).click();
    expect(await improveDone(page)).toBe('Bricks 30 to 30. Stacked seams 7 to 3. Verdict: Holds together.');
    await expect(summaryBricks(page)).toHaveText('30');
    await expect(seams(page)).toHaveText('3');
    await tab(page, 'Parts').click();
    await expect(page.locator('table.parts tfoot td')).toHaveText('30');
    const improved = await ldraw();
    expect(improved).not.toBe(greedy);
    expect(improved.split('\r\n').filter((l) => l.startsWith('1 '))).toHaveLength(30);
    await tab(page, 'Steps').click();
    const steps = await page.locator('.step-list button').count();
    expect(improved.split('\r\n').filter((l) => l === '0 STEP')).toHaveLength(steps);
    // The flags follow the new layout: nothing hangs any more.
    await expect(page.locator('.flag-none')).toHaveText('Nothing is floating, hanging or weak.');
    await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
    await expect(status(page)).toHaveText('Made 30 bricks. Holds, with notes.');
    await expect(seams(page)).toHaveText('7');
    expect(await ldraw()).toBe(greedy);
  });
});

type RGB = [number, number, number];
const pixels = (canvas: Locator, x: number, y: number, w = 1, h = 1): Promise<RGB[]> =>
  canvas.evaluate(
    (c: HTMLCanvasElement, [px, py, pw, ph]) => {
      const d = c.getContext('2d')!.getImageData(px, py, pw, ph).data;
      const out: [number, number, number][] = [];
      for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
      return out;
    },
    [Math.round(x), Math.round(y), w, h] as [number, number, number, number],
  );
const hex = (s: string): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;
const far = (a: RGB, b: RGB) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

test('AC-52: "Show stacked seams" draws a thick two-tone line on each stacked seam of the layer and counts them', async ({ page }) => {
  await withDraft(page, WALL_TEXT, WALL_BRICKS);
  await page.goto('/');
  const canvas = page.locator('.layer-canvas');
  await expect(canvas).toBeVisible();
  const { w } = await canvas.evaluate((c: HTMLCanvasElement) => ({ w: c.width }));
  const cell = (w - 8) / 10;
  // Across the seam at x = 2, a strip 9 pixels wide.
  const strip = () => pixels(canvas, 4 + 2 * cell - 4, 4 + 0.25 * cell, 9, 1);
  const off = await strip();
  await page.getByLabel('Show stacked seams').check();
  await expect(page.locator('.seam-line')).toHaveText('4 stacked seams in this layer, 12 in all');
  const on = await strip();
  // The line's dark outer tone and light core are both there, and the strip changed.
  expect(on.some((p) => far(p, hex('#111111')) <= 8)).toBe(true);
  expect(on.some((p) => far(p, hex('#ffffff')) <= 8)).toBe(true);
  expect(on.some((p, i) => far(p, off[i]) > 60)).toBe(true);
  // The top layer has no layer above it.
  await page.locator('.layer-view').getByRole('button', { name: 'Layer up', exact: true }).click();
  await page.locator('.layer-view').getByRole('button', { name: 'Layer up', exact: true }).click();
  await page.locator('.layer-view').getByRole('button', { name: 'Layer up', exact: true }).click();
  await expect(page.locator('.seam-line')).toHaveText('0 stacked seams in this layer, 12 in all');
});

test.describe('AC-80: the turning 3D view (since CR-4 above the tabs, so no step opens the "3D" tab first, AC-83 (h))', () => {
  const angle = (page: Page) => page.locator('.turn-canvas').getAttribute('data-angle');

  test('(f) the home page does not request its chunk; a pick loads it (CR-4: no tab is opened), and it shows its name and description', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(requests.filter((u) => /turn-view/.test(u))).toEqual([]);
    await pickSample(page, 'Arch');
    const canvas = page.locator('.turn-canvas');
    await expect(canvas).toBeVisible();
    await expect.poll(() => requests.filter((u) => /turn-view-[\w-]+\.js$/.test(u)).length).toBe(1);
    await expect(canvas).toHaveAttribute('aria-label', /^The whole model in 3D, /);
    await expect(page.locator('.turn-desc')).toHaveText(await page.locator('.iso-desc').innerText());
    // Opening the tabs requests nothing more.
    for (const name of ['3D', 'Steps', 'Parts', 'Layers']) await tab(page, name).click();
    expect(requests.filter((u) => /turn-view/.test(u))).toHaveLength(1);
  });

  test('(b) it turns by itself within 3 seconds; Pause stops it; a drag and the keys turn it; Turn starts it again', async ({ page }) => {
    await page.goto('/');
    await pickSample(page, 'Arch');
    const canvas = page.locator('.turn-canvas');
    await expect(canvas).toBeVisible();
    // The frame is on the page before the view's chunk takes it over (turn-frame.ts): Pause is enabled once it has.
    await expect(page.locator('.turn-pause')).toBeEnabled();
    // It turns while it is on the screen (R4.1-6: scrolled out of view it stops).
    await canvas.scrollIntoViewIfNeeded();
    const first = await angle(page);
    await expect.poll(() => angle(page), { timeout: 3000 }).not.toBe(first);
    await page.getByRole('button', { name: 'Pause the turning' }).click();
    await expect(page.locator('.turn-pause')).toHaveText('Turn');
    const paused = await angle(page);
    // Paused: a frame later the angle is the same (the view draws only on a change).
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await angle(page)).toBe(paused);
    // A mouse drag to the left turns it.
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    const dragged = await angle(page);
    expect(dragged).not.toBe(paused);
    expect(Number(dragged)).toBeCloseTo((Number(paused) + 30) % 360, 0);
    // Keys on the focused view.
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    expect(Number(await angle(page))).toBeCloseTo((Number(dragged) + 15) % 360, 0);
    await page.keyboard.press('ArrowUp');
    await expect(canvas).toHaveAttribute('data-tilt', '40');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(canvas).toHaveAttribute('data-tilt', '20');
    await page.getByRole('button', { name: 'Turn the model by itself' }).click();
    const again = await angle(page);
    await expect.poll(() => angle(page), { timeout: 3000 }).not.toBe(again);
  });

  test('(b) under reduced motion it starts paused, and the angle does not change in 3 seconds', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(page.locator('.turn-pause')).toHaveText('Turn');
    // The frame shows "Turn" before the view's chunk arrives and sets the angle (turn-frame.ts): wait for the angle.
    await expect(page.locator('.turn-canvas')).toHaveAttribute('data-angle', '0');
    const first = await angle(page);
    await page.waitForTimeout(3000);
    expect(await angle(page)).toBe(first);
  });

  test.describe('(b) by touch at 375 px', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

    test('a touch drag turns it, and the view fits the width', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      await pickSample(page, 'Arch');
      const canvas = page.locator('.turn-canvas');
      // The drag must reach the view, not the frame before its chunk arrives (turn-frame.ts).
      await expect(page.locator('.turn-pause')).toBeEnabled();
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      const cdp = await page.context().newCDPSession(page);
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let k = 1; k <= 4; k += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 15 * k, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(canvas).not.toHaveAttribute('data-angle', '0');
      expect(Number(await angle(page))).toBeCloseTo(330, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });

  test('(d) the colours come from the tokens: switching the theme changes the background it is drawn on', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto('/');
    await pickSample(page, 'Arch');
    const canvas = page.locator('.turn-canvas');
    await expect(canvas).toHaveAttribute('data-bg', '#ffffff');
    const [light] = await pixels(canvas, 1, 1);
    expect(far(light, hex('#ffffff'))).toBeLessThanOrEqual(2);
    await page.locator('header hw-theme-toggle').locator('button').click();
    await expect(canvas).toHaveAttribute('data-bg', '#0f1114');
    const [dark] = await pixels(canvas, 1, 1);
    expect(far(dark, hex('#0f1114'))).toBeLessThanOrEqual(2);
  });

  test('(e) when the canvas gives no context it says so', async ({ page }) => {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(page.locator('.turn-view .canvas-error')).toHaveText('Your browser could not draw the model. The lists below still work.');
    await expect(page.locator('.turn-view .canvas-error')).toBeVisible();
  });

  const ROWS = [
    { name: 'White', fill: '#f4f4f4', scheme: 'dark' as const, char: '2', colour: 2 },
    { name: 'Black', fill: '#1b2a34', scheme: 'light' as const, char: '1', colour: 1 },
  ];
  for (const row of ROWS) {
    test(`(h) a row of ${row.name} 1 x 2 bricks in ${row.scheme} mode: a pixel on the seam and one on a stud differ from the fill`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: row.scheme, reducedMotion: 'reduce' });
      await withDraft(page, `layer 0\n${row.char.repeat(4)}\n`, `0,0,0,2,1,${row.colour};2,0,0,2,1,${row.colour}`);
      await page.goto('/');
      await expect(status(page)).toHaveText('Made 2 bricks. Holds, with notes.');
      const canvas = page.locator('.turn-canvas');
      await expect(canvas).toBeVisible();
      await expect(canvas).toHaveAttribute('data-angle', '0');
      await expect(canvas).toHaveAttribute('data-tilt', '30');
      // The view's own projection (src/ui/turn-scene.ts): the camera at the start, the fitted scale, the canvas's centre.
      const { width, height } = await canvas.evaluate((c: HTMLCanvasElement) => ({ width: c.width, height: c.height }));
      const dims: Dims = { w: 4, d: 1, h: 1 };
      const cam = camera(0, 30);
      const s = fitScale(dims, width, height);
      const at = (p: Vec): [number, number] => {
        const [x, y] = projectPoint(cam, dims, p);
        return [width / 2 + x * s, height / 2 + y * s];
      };
      const fill = hex(row.fill);
      // Inside the first brick's top, away from its stud and edges: the fill.
      const [fx, fy] = at([0.5, 0.12, 1]);
      const [inside] = await pixels(canvas, fx, fy);
      expect(far(inside, fill), `fill ${inside}`).toBeLessThanOrEqual(2);
      // The seam between the two bricks on their tops, at (2, 0.5, 1): a 3 x 3 window round it.
      const [sx, sy] = at([2, 0.5, 1]);
      const seam = await pixels(canvas, sx - 1, sy - 1, 3, 3);
      expect(Math.max(...seam.map((p) => far(p, fill))), 'seam').toBeGreaterThan(60);
      // A stud: from the top face's centre to the right, the ring.
      const [cx, cy] = at([0.5, 0.5, 1]);
      const ring = await pixels(canvas, cx, cy, Math.ceil(0.45 * s), 1);
      expect(far(ring[0], fill)).toBeLessThanOrEqual(2);
      expect(Math.max(...ring.map((p) => far(p, fill))), 'stud').toBeGreaterThan(60);
    });
  }
});

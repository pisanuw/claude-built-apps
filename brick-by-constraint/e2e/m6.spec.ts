import { expect, test, type Page, type Route } from '@playwright/test';
import { startFromText, STATES } from '../src/ui/states';
import { axe, brokenWords, serious, sideways, smallControls, wideCanvases } from './a11y';
import { MONOREPO, NOT_IN_MIRROR } from './monorepo';
import { chooseStart, openStartFrom, pickSample } from './start-from';

/**
 * Milestone 6 on `vite preview` (the build without the Supabase values, so no sign-in): the screens a visitor
 * reaches, in both themes and at two widths. AC-68's layout shift with the deploy's footer and the script held until
 * the first paint; AC-69's axe; AC-70's keyboard walk through the main flow with its accessibility snapshot; AC-71 at
 * 375 x 812; AC-72's workspace states; AC-76's failures, each blocked in turn. The screens behind sign-in are
 * e2e/m6-account.spec.ts's.
 */
const status = (page: Page) => page.locator('#results-status');
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });

async function theme(page: Page, t: 'light' | 'dark'): Promise<void> {
  await page.addInitScript((v) => {
    try {
      localStorage.setItem('hw-theme', v);
    } catch {
      // A step that blocks storage sets the theme another way.
    }
  }, t);
}

/** Records page errors and console errors (AC-76: none that is not caught); a failed load of a blocked file is the browser's. */
function watchErrors(page: Page): () => string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return () => errors;
}

/** Every screen a visitor reaches without an account, drawn as a visitor gets to it. */
const SCREENS: { name: string; go: (page: Page) => Promise<void> }[] = [
  { name: 'home, empty', go: async (page) => void (await page.goto('/')) },
  {
    // CR-5, from M7: the "Start from" list open, as well as closed (AC-69, AC-71).
    name: 'home, the "Start from" list open',
    go: async (page) => {
      await page.goto('/');
      await openStartFrom(page);
    },
  },
  {
    name: 'home, a result (Layers)',
    go: async (page) => {
      await page.goto('/#/sample/mushroom');
      await expect(status(page)).toContainText('Mushroom: made');
    },
  },
  {
    // CR-4, from M7: the turning view is on every screen with a result; here it is paused, with the 3D tab open.
    name: 'the 3D tab, and the turning view paused',
    go: async (page) => {
      await page.goto('/#/sample/arch');
      await tab(page, '3D').click();
      await expect(page.locator('.iso-canvas')).toBeVisible();
      await page.getByRole('button', { name: 'Pause the turning' }).click();
    },
  },
  {
    name: 'the Steps tab',
    go: async (page) => {
      await page.goto('/#/sample/tower-with-a-window');
      await tab(page, 'Steps').click();
      await expect(page.locator('.step-count')).toHaveText(/^Step 1 of/);
    },
  },
  {
    name: 'the Parts tab',
    go: async (page) => {
      await page.goto('/#/sample/letter-f');
      await tab(page, 'Parts').click();
      await expect(page.locator('table.parts')).toBeVisible();
    },
  },
  {
    name: 'a floating model, with "Add supports"',
    go: async (page) => {
      await page.goto('/#/sample/floating-bit');
      await expect(page.locator('.fall-warning')).toBeVisible();
    },
  },
  {
    name: 'the draw editor and a picture\'s settings',
    go: async (page) => {
      await page.goto('/');
      await chooseStart(page, 'Draw');
      await expect(page.locator('.draw-grid')).toBeFocused();
    },
  },
  { name: 'About', go: async (page) => void (await page.goto('/#/about')) },
  { name: 'My models, signed out', go: async (page) => void (await page.goto('/#/models')) },
  { name: 'Admin, signed out', go: async (page) => void (await page.goto('/#/admin')) },
  { name: 'a link that is not a code', go: async (page) => void (await page.goto('/#/s/abc')) },
];

for (const t of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-69: axe finds no serious or critical issue on any screen, ${t} theme, ${width} px`, async ({ browser, baseURL }) => {
      const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 600 ? 812 : 800 }, colorScheme: t });
      try {
        const found: string[] = [];
        for (const s of SCREENS) {
          const page = await ctx.newPage();
          await theme(page, t);
          await s.go(page);
          await expect(page.locator('html')).toHaveAttribute('data-theme', t);
          for (const v of serious(await axe(page))) found.push(`${s.name}: ${v.id} ${v.nodes.join(' | ')}`);
          await page.close();
        }
        expect(found).toEqual([]);
      } finally {
        await ctx.close();
      }
    });
  }
}

test.describe('AC-71 at 375 x 812', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  for (const s of SCREENS) {
    test(`${s.name}: no sideways scroll, controls of 44 x 44 px, canvases within the width, tables and the layer text scroll in their own box`, async ({ page }) => {
      await s.go(page);
      expect(await sideways(page)).toBe(0);
      expect(await smallControls(page)).toEqual([]);
      expect(await wideCanvases(page)).toEqual([]);
      expect(await brokenWords(page)).toEqual([]);
      for (const box of await page.locator('.table-wrap').all()) {
        if (!(await box.isVisible())) continue;
        expect(await box.evaluate((e) => getComputedStyle(e).overflowX)).toBe('auto');
      }
      const text = page.locator('#layer-text');
      if (await text.isVisible()) {
        expect(await text.evaluate((e) => [getComputedStyle(e).overflowX, getComputedStyle(e).whiteSpace])).toEqual(['auto', 'pre']);
        expect((await text.boundingBox())!.width).toBeLessThanOrEqual(375);
      }
    });
  }

  test('the widest model (48 x 48) fits: the layer text scrolls inside its box, the canvases shrink to the width, the page does not move sideways', async ({ page }) => {
    const row = '1'.repeat(48);
    await page.goto('/');
    await page.locator('#layer-text').fill(`layer 0\n${Array(48).fill(row).join('\n')}\n`);
    await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
    await expect(status(page)).toContainText('Made');
    for (const name of ['Layers', '3D', 'Steps', 'Parts']) {
      await tab(page, name).click();
      expect(await sideways(page), name).toBe(0);
      expect(await wideCanvases(page), name).toEqual([]);
    }
    const text = page.locator('#layer-text');
    expect(await text.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    expect(await smallControls(page)).toEqual([]);
  });

  test("m4's observation 2: the Seed label sits with its box", async ({ page }) => {
    await page.goto('/#/sample/arch');
    const [label, box] = await Promise.all([page.locator('label[for="improve-seed"]').boundingBox(), page.locator('#improve-seed').boundingBox()]);
    // On one line: the label's middle within the box's height.
    expect(Math.abs(label!.y + label!.height / 2 - (box!.y + box!.height / 2))).toBeLessThan(box!.height / 2);
  });
});

test.describe('AC-70: the main flow by keyboard alone', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  /** Presses Tab until `target` has the focus, checking each stop: a visible focus ring, in the page's order. */
  async function tabTo(page: Page, target: string, stops: string[], back = false): Promise<void> {
    for (let i = 0; i < 80; i += 1) {
      await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
      const stop = await page.evaluate((backwards) => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        // The theme switch draws its ring on the button inside it (its shadow root).
        const inner = (e.shadowRoot?.activeElement as HTMLElement | null) ?? e;
        const s = getComputedStyle(inner);
        const order = (window as unknown as { __last?: Element }).__last;
        const after = !order || !!(order.compareDocumentPosition(e) & (backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING)) || order.contains(e) || e.contains(order);
        (window as unknown as { __last?: Element }).__last = e;
        const name = e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 30) || e.id || e.tagName;
        return { name, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2, after, matches: false };
      }, back);
      if (!stop) continue;
      expect(stop.ring, `a focus ring on "${stop.name}"`).toBe(true);
      expect(stop.after, `"${stop.name}" comes after the stop before it`).toBe(true);
      stops.push(stop.name);
      if (await page.locator(target).evaluate((e) => e === document.activeElement)) return;
    }
    throw new Error(`Tab never reached ${target}`);
  }

  test('pick a sample, change layer, improve, go through three steps and download the LDraw file; the results are announced; the tree is the golden file', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => ((window as unknown as { __last?: Element }).__last = undefined));
    const stops: string[] = [];
    // CR-5, from M7: "Start from" is opened by keyboard first, one more stop; the pick closes it and leaves the focus on
    // it (D-112), and the page goes on from there.
    await tabTo(page, '#start-toggle', stops);
    await page.keyboard.press('Enter');
    await expect(page.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'true');
    await tabTo(page, '.samples button[data-sample="arch"]', stops);
    await page.keyboard.press('Enter');
    await expect(page.locator('#start-toggle')).toBeFocused();
    await expect(page.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'false');
    const live = page.locator('#results-status');
    await expect(live).toHaveAttribute('role', 'status');
    await expect(live).toHaveText('Arch: made 10 bricks. Holds together.');
    // After "Make bricks" on a typed model the same region says "Made n bricks. <verdict>." (checked below).
    // CR-4, from M7: the turning view's canvas and its button come before the summary card and the tabs, and the
    // focused canvas takes the keys of AC-80 (b).
    await tabTo(page, '.turn-canvas', stops);
    const turnAngle = await page.locator('.turn-canvas').getAttribute('data-tilt');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.turn-canvas')).not.toHaveAttribute('data-tilt', turnAngle ?? '');
    await tabTo(page, '.turn-pause', stops);
    await tabTo(page, '.layer-canvas', stops);
    const line = page.locator('.layer-line');
    const before = await line.textContent();
    await page.keyboard.press('PageUp');
    await expect(line).not.toHaveText(before ?? '');
    // "Improve the layout" is above the tabs: Shift+Tab goes back to it, in the page's order the other way.
    await tabTo(page, '#improve', stops, true);
    await page.keyboard.press('Enter');
    await expect(live).toHaveText(/Bricks \d+ to \d+\.|No better layout was found/);
    await tabTo(page, '[role="tab"][aria-selected="true"]', stops);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(tab(page, 'Steps')).toHaveAttribute('aria-selected', 'true');
    await tabTo(page, '.step-nav button:has-text("Next")', stops);
    for (let k = 0; k < 3; k += 1) await page.keyboard.press('Enter');
    await expect(page.locator('.step-count')).toHaveText(/^Step 4 of \d+$/);
    await expect(page.locator('.step-live')).toHaveText(/^Step 4 of \d+/);
    const download = page.waitForEvent('download');
    await tabTo(page, '.downloads button:has-text("LDraw file")', stops);
    await page.keyboard.press('Enter');
    expect((await download).suggestedFilename()).toBe('Arch.ldr');
    expect(stops.length).toBeGreaterThan(8);
    // One h1, every canvas named and described in text.
    await expect(page.locator('h1')).toHaveCount(1);
    for (const c of await page.locator('canvas:visible').all()) {
      expect(await c.getAttribute('aria-label')).toBeTruthy();
      const described = await c.evaluate((e) => (e.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim());
      expect(described.length + ((await c.getAttribute('aria-label')) ?? '').length).toBeGreaterThan(20);
    }
    await expect(page.locator('.results')).toMatchAriaSnapshot({ name: 'main-flow.aria.yml' });
  });

  test('"Make bricks" on a typed model, by keyboard: "Made n bricks. <verdict>." in the polite region; each screen has one h1', async ({ page }) => {
    await page.goto('/');
    await page.locator('#layer-text').focus();
    await page.keyboard.insertText('layer 0\n11\nlayer 1\n11\n');
    await page.locator('#make').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#results-status')).toHaveText('Made 2 bricks. Holds together.');
    for (const h of ['#/about', '#/models', '#/admin', '#/s/abc', '#/']) {
      await page.goto(`/${h}`);
      await expect(page.locator('h1'), h).toHaveCount(1);
    }
  });
});

test.describe('AC-72: the workspace\'s words are the table\'s', () => {
  test('empty, loading and error of the workspace, the results, the steps and the canvas, from src/ui/states.ts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#model-status')).toHaveText(STATES.workspace.empty);
    await expect(status(page)).toHaveText(STATES.results.empty);
    // CR-5, from M7: the closed "Start from" button's words, nothing chosen (AC-84 (d)); with a sample, below.
    await expect(page.locator('#start-toggle')).toHaveText(STATES.startFrom.none);
    // Reading a file: held until the words are seen.
    let release: () => void = () => undefined;
    await page.evaluate(() => {
      const orig = Blob.prototype.arrayBuffer;
      (window as unknown as { __hold: Promise<void> }).__hold = new Promise((r) => ((window as unknown as { __go: () => void }).__go = r));
      File.prototype.arrayBuffer = async function (this: File) {
        await (window as unknown as { __hold: Promise<void> }).__hold;
        return orig.call(this);
      };
    });
    release = () => void page.evaluate(() => (window as unknown as { __go: () => void }).__go());
    await page.locator('#open-vox').setInputFiles({ name: 'x.vox', mimeType: 'application/octet-stream', buffer: Buffer.from('not a vox file') });
    await expect(page.locator('#model-status')).toHaveText(STATES.workspace.loading);
    release();
    await expect(page.locator('#model-status')).toHaveText(`This file is not a .vox file, a PNG or a JPEG. ${STATES.workspace.unchanged}`);
    // The steps' empty and error.
    await page.locator('#layer-text').fill('layer 0\n11\n');
    await tab(page, 'Steps').click();
    await expect(page.locator('#panel-steps')).toHaveText(STATES.steps.empty);
    await pickSample(page, 'Floating bit');
    await expect(page.locator('#start-toggle')).toHaveText(startFromText('Floating bit'));
    await tab(page, 'Steps').click();
    await expect(page.locator('#panel-steps .steps-error')).toHaveText(STATES.steps.error);
    // "Making bricks..." while it works: held by a slow tiling (the page yields once before it starts).
    await page.locator('#layer-text').fill('layer 0\n11\n');
    await page.evaluate(() => {
      const raf = window.setTimeout;
      (window as unknown as { setTimeout: typeof setTimeout }).setTimeout = ((f: () => void, ms?: number) => raf(f, ms === 0 ? 300 : ms)) as typeof setTimeout;
    });
    await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
    await expect(status(page)).toHaveText(STATES.results.loading);
    await expect(status(page)).toHaveText('Made 1 brick. Holds together.');
    // "Adding supports..." the same way (m3's Suggestion 4).
    await pickSample(page, 'Floating bit');
    await page.locator('.summary-card').getByRole('button', { name: 'Add supports', exact: true }).click();
    await expect(status(page)).toHaveText(STATES.results.supporting);
    await expect(status(page)).toHaveText(/^Added \d+ cells? under 1 piece\./);
  });
});

test.describe('AC-76: the page keeps working when a piece of the browser fails', () => {
  test('storage that throws: the page works and says "Your work is not kept in this browser."', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      for (const k of ['localStorage', 'sessionStorage'] as const)
        Object.defineProperty(window, k, {
          configurable: true,
          get() {
            throw new DOMException('blocked', 'SecurityError');
          },
        });
    });
    await page.goto('/');
    await expect(page.locator('#draft-status')).toHaveText(STATES.draft.error);
    await pickSample(page, 'Arch');
    await expect(status(page)).toHaveText('Arch: made 10 bricks. Holds together.');
    await page.getByRole('button', { name: 'Switch to dark theme' }).or(page.locator('hw-theme-toggle')).first().click();
    expect(errors()).toEqual([]);
  });

  test('a Web Worker that fails to start: "The search could not run. Your layout is unchanged."', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      (window as unknown as { Worker: unknown }).Worker = function () {
        throw new Error('no workers here');
      };
    });
    await page.goto('/#/sample/arch');
    await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
    await expect(status(page)).toHaveText(STATES.improve.error);
    await expect(page.locator('table.parts tfoot td')).toHaveText('10');
    expect(errors()).toEqual([]);
  });

  test("the worker's script that fails to load (the network): the same sentence", async ({ page }) => {
    const errors = watchErrors(page);
    await page.route('**/improve.worker-*.js', (r: Route) => r.abort());
    await page.goto('/#/sample/arch');
    await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
    await expect(status(page)).toHaveText(STATES.improve.error);
    expect(errors()).toEqual([]);
  });

  test('a canvas that gives no context: every view says the canvas sentence, and the lists work', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.goto('/#/sample/arch');
    await expect(page.locator('#panel-layers .canvas-error')).toHaveText(STATES.canvas.error);
    // CR-4, from M7: the turning view says it where it now is, above the tabs, with no tab opened (AC-83 (e)).
    await expect(page.locator('.turn-box .canvas-error')).toHaveText(STATES.canvas.error);
    await expect(page.locator('.turn-box .canvas-error')).toBeVisible();
    await tab(page, '3D').click();
    await expect(page.locator('#panel-3d .canvas-error').first()).toHaveText(STATES.canvas.error);
    await tab(page, 'Parts').click();
    await expect(page.locator('table.parts tfoot td')).toHaveText('10');
    expect(errors()).toEqual([]);
  });

  test("the turning view's file that fails to load (the network): the canvas sentence, and the next bricks shown try again", async ({ page }) => {
    const errors = watchErrors(page);
    let block = true;
    await page.route('**/turn-view-*.js', (r: Route) => (block ? r.abort() : r.continue()));
    await page.goto('/#/sample/arch');
    const failed = page.locator('.turn-box .canvas-error');
    await expect(failed).toBeVisible();
    await expect(failed).toHaveText(STATES.canvas.error);
    block = false;
    // CR-4, from M7: a tab no longer loads it (AC-83 (d)); the next bricks shown do.
    await tab(page, '3D').click();
    await expect(failed).toBeVisible();
    await pickSample(page, 'Pyramid');
    await expect(page.locator('.turn-canvas')).toBeVisible();
    expect(errors().filter((e) => !/turn-view|dynamically imported module/i.test(e))).toEqual([]);
  });
});

test.describe('printing (R5b.1-2 in e2e/m6-account.spec.ts; here m3\'s observation 1)', () => {
  test('"What this checks" prints open, so the disclaimer is on paper; on screen it stays closed', async ({ page }) => {
    await page.goto('/#/sample/arch');
    const p = page.locator('.summary-card .what-this-checks p');
    await expect(p).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(p).toBeVisible();
    await page.emulateMedia({ media: 'screen' });
    await expect(p).toBeHidden();
  });
});

test.describe('R3.F-1: on a phone the 3D view\'s dot shows as large on the screen as on a canvas at its own size', () => {
  /** A Red 1x4 on one White stud (weak) or on two (not weak, the second stud in a closed pit), 48 x 48 wide. */
  const model = (weak: boolean): string => {
    const w = 48;
    const d = 48;
    const row = (r: number, end: string, fill: string) => (r === 0 ? `${fill.repeat(w - 4)}${end}` : fill.repeat(w));
    return [
      Array.from({ length: d }, (_, r) => row(r, '1111', '1')),
      Array.from({ length: d }, (_, r) => row(r, weak ? '...2' : '..32', '1')),
      Array.from({ length: d }, (_, r) => row(r, '5555', '.')),
    ]
      .map((rows, z) => `layer ${z}\n${rows.join('\n')}\n`)
      .join('');
  };
  for (const width of [320, 360, 375]) {
    test(`at ${width} px a 48 x 48 model's canvas is shrunk by CSS, and the dot still changes at least 8 screen pixels by more than 40`, async ({ browser, baseURL }) => {
      const shot = async (weak: boolean) => {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: 812 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
        try {
          const page = await ctx.newPage();
          await page.goto('/');
          await page.locator('#layer-text').fill(model(weak));
          await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
          await expect(status(page)).toContainText('Made');
          await tab(page, '3D').click();
          const c = page.locator('.iso-canvas');
          const sizes = await c.evaluate((e: HTMLCanvasElement) => [e.width, e.clientWidth]);
          return { sizes, png: await c.screenshot() };
        } finally {
          await ctx.close();
        }
      };
      const a = await shot(true);
      const b = await shot(false);
      // The canvas is wider than it is shown: CSS shrinks it.
      expect(a.sizes[0]).toBeGreaterThan(a.sizes[1]);
      expect(a.sizes).toEqual(b.sizes);
      // The two screenshots, decoded by the browser, compared pixel by pixel.
      const ctx = await browser.newContext();
      try {
        const page = await ctx.newPage();
        const n = await page.evaluate(
          async ([x, y]) => {
            const read = async (b64: string) => {
              const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
              const c = new OffscreenCanvas(bmp.width, bmp.height);
              const g = c.getContext('2d')!;
              g.drawImage(bmp, 0, 0);
              return g.getImageData(0, 0, bmp.width, bmp.height).data;
            };
            const [p, q] = [await read(x), await read(y)];
            let k = 0;
            for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 40) k += 1;
            return k;
          },
          [a.png.toString('base64'), b.png.toString('base64')],
        );
        // D-53's measure at 375 px and cell 4 on a canvas at its own size gave at least 8; before R3.F-1, 320 px gave 6.
        expect(n).toBeGreaterThanOrEqual(8);
      } finally {
        await ctx.close();
      }
    });
  }
});

test('R4.1-6: the turning view stops while it is scrolled out of view, and goes on when it is back', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/sample/arch');
  const canvas = page.locator('.turn-canvas');
  // The frame is on the page before the view's chunk takes it over (turn-frame.ts): Pause is enabled once it has.
  await expect(page.locator('.turn-pause')).toBeEnabled();
  await canvas.scrollIntoViewIfNeeded();
  const angle = () => canvas.getAttribute('data-angle');
  const a0 = await angle();
  await expect.poll(angle, { timeout: 3000 }).not.toBe(a0);
  // CR-4, from M7: it is at the top of the results, so the page is scrolled down past it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => canvas.evaluate((c) => c.getBoundingClientRect().bottom < 0)).toBe(true);
  // Once the observer has reported it, 60 of the page's own frames go by and the angle stands still: turning, it moves
  // 0.2 degree a frame and shows a change within 3 (a count of frames, not of time).
  const frames = (n: number) => page.evaluate((k) => new Promise<void>((r) => { const f = (i: number) => (i <= 0 ? r() : requestAnimationFrame(() => f(i - 1))); f(k); }), n);
  await frames(10);
  const stillB = await angle();
  await frames(60);
  expect(await angle()).toBe(stillB);
  await canvas.scrollIntoViewIfNeeded();
  await expect.poll(angle, { timeout: 3000 }).not.toBe(stillB);
});

test('AC-68: the layout does not shift while the script arrives after the first paint, with the deploy\'s footer (375 and 1280 px; home and #/sample/arch)', async ({ browser, baseURL }) => {
  test.skip(!MONOREPO, NOT_IN_MIRROR);
  const { footerHtml } = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { footerHtml: (app: string) => string };
  const results: string[] = [];
  for (const width of [375, 1280]) {
    for (const route of ['/', '/#/sample/arch']) {
      const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 600 ? 812 : 800 } });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        const w = window as unknown as { __cls: number };
        w.__cls = 0;
        new PerformanceObserver((l) => {
          for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.route(`${baseURL}/`, async (r) => {
        const res = await r.fetch();
        await r.fulfill({ response: res, body: (await res.text()).replace('</body>', `${footerHtml('brick-by-constraint')}</body>`) });
      });
      const held: Route[] = [];
      let open = false;
      await page.route('**/assets/*.js', (r) => (open ? r.continue() : void held.push(r)));
      await page.goto(route, { waitUntil: 'commit' });
      await page.waitForFunction(() => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint'));
      const footerTop = await page.evaluate(() => document.querySelector('site-footer')?.getBoundingClientRect().top ?? 0);
      expect(footerTop, 'the footer starts below the first screen').toBeGreaterThanOrEqual(width < 600 ? 812 : 800);
      open = true;
      for (const r of held.splice(0)) await r.continue();
      await expect(page.locator('#start-toggle')).toBeVisible();
      if (route.includes('sample')) await expect(status(page)).toHaveText('Arch: made 10 bricks. Holds together.');
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      results.push(`${width} ${route}: ${cls.toFixed(4)}`);
      expect(cls, `${width} px, ${route}`).toBeLessThanOrEqual(0.1);
      await ctx.close();
    }
  }
  test.info().annotations.push({ type: 'cls', description: results.join('; ') });
});

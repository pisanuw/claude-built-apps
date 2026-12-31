import { expect, test, type Page, type Route } from '@playwright/test';
import { LIMITS } from '../src/core/limits';
import { startFromText, STATES } from '../src/ui/states';
import { sideways, smallControls } from './a11y';
import { chooseStart, inViewport, openStartFrom, pickSample, sampleButton, startToggle } from './start-from';

/**
 * Milestone 7 on `vite preview`: the owner's layout. AC-83 (CR-4): the turning view is the first block of the
 * results, on every tab, in the first screen after a pick at 1280 x 800 and at 375 x 812, its chunk loaded with the
 * bricks while its box keeps its height. AC-84 (CR-5): "Start from" is one pull-down, one row closed, with its keys,
 * its words and its 44 px targets. The same checks with Save shown (the live build) are in e2e/m6-account.spec.ts.
 *
 * Two steps wait on the clock, because AC-83 (a) asks for it in seconds, as AC-80 (b) does (D-62): the angle must
 * change "within 3 seconds" on each tab (a poll that stops as soon as it has) and, paused, must "not change in 3
 * seconds" on any of them.
 */
const status = (page: Page) => page.locator('#results-status');
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const canvas = (page: Page) => page.locator('.turn-canvas');
const angle = (page: Page) => canvas(page).getAttribute('data-angle');
const TABS = ['Layers', '3D', 'Steps', 'Parts'];
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };

test.describe('AC-83 (a): one turning view, in the same place, on each of the four tabs', () => {
  test.use({ viewport: DESKTOP });

  test('each tab in turn: exactly one canvas, in the same place, turning by itself within 3 seconds; after Pause, still for 3 seconds on every tab', async ({ page }) => {
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(page.locator('.turn-pause')).toBeEnabled();
    let place: string | null = null;
    for (const name of TABS) {
      await tab(page, name).click();
      await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
      // A tab lower on the page may scroll it into view; the view is looked at from the top of the page.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(canvas(page)).toHaveCount(1);
      const box = (await canvas(page).boundingBox())!;
      const here = [box.x, box.y, box.width, box.height].map(Math.round).join(',');
      place ??= here;
      expect(here, name).toBe(place);
      // The 3D tab holds the isometric view alone; the turning view is not inside any tab's panel.
      expect(await page.locator('[role="tabpanel"] .turn-canvas').count(), name).toBe(0);
      const a = await angle(page);
      await expect.poll(() => angle(page), { timeout: 3000, message: name }).not.toBe(a);
    }
    await page.getByRole('button', { name: 'Pause the turning' }).click();
    for (const name of TABS) {
      await tab(page, name).click();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator('.turn-pause'), name).toHaveText('Turn');
      const a = await angle(page);
      await page.waitForTimeout(3000);
      expect(await angle(page), name).toBe(a);
    }
    await expect(page.locator('#panel-3d .iso-canvas')).toHaveCount(1);
  });

  test('(f) under reduced motion it starts paused, with "Turn" showing, on every tab', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await pickSample(page, 'Arch');
    for (const name of TABS) {
      await tab(page, name).click();
      await expect(page.locator('.turn-pause'), name).toHaveText('Turn');
      await expect(canvas(page), name).toHaveAttribute('data-angle', '0');
    }
  });
});

test.describe('AC-83 (b) at 1280 x 800', () => {
  test.use({ viewport: DESKTOP });

  test('after a pick of Arch, with the page at the top and no tab opened, the status line, the whole canvas and "Pause" are inside the viewport; the canvas is at most the cap in limits.json', async ({ page }) => {
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(status(page)).toHaveText('Arch: made 10 bricks. Holds together.');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('.turn-pause')).toBeEnabled();
    for (const [what, sel] of [['status', '#results-status'], ['canvas', '.turn-canvas'], ['Pause', '.turn-pause']]) expect(await inViewport(page, page.locator(sel)), what).toBe(true);
    const box = (await canvas(page).boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(LIMITS.turnMaxHeight + 2);
    expect(LIMITS.turnMaxHeight).toBeLessThanOrEqual(420);
    // In the right-hand column, above the summary card and the tabs; never fixed on the screen (g).
    const [summary, tabs, results] = await Promise.all([page.locator('.summary-card').boundingBox(), page.locator('[role="tablist"]').boundingBox(), page.locator('section.results').boundingBox()]);
    expect(box.y + box.height).toBeLessThan(summary!.y);
    expect(box.y + box.height).toBeLessThan(tabs!.y);
    expect(box.x).toBeGreaterThanOrEqual(results!.x);
    expect(await page.locator('.turn-box').evaluate((e) => getComputedStyle(e).position)).toBe('static');
  });

  test('(g) print hides the turning view', async ({ page }) => {
    await page.goto('/#/sample/arch');
    await expect(canvas(page)).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.turn-box')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await expect(page.locator('.turn-box')).toBeVisible();
  });
});

test.describe('AC-83 (c) at 375 x 812', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('after a pick, the scroll to the results leaves the status line, the whole canvas and "Pause" in view; the canvas fits the width, at most half the screen high, with touch-action none', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(status(page)).toHaveText('Arch: made 10 bricks. Holds together.');
    await expect(page.locator('.turn-pause')).toBeEnabled();
    await expect.poll(() => inViewport(page, status(page)), { timeout: 5000 }).toBe(true);
    for (const [what, sel] of [['canvas', '.turn-canvas'], ['Pause', '.turn-pause']]) expect(await inViewport(page, page.locator(sel)), what).toBe(true);
    const box = (await canvas(page).boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(406);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(await sideways(page)).toBe(0);
    expect(await canvas(page).evaluate((c) => getComputedStyle(c).touchAction)).toBe('none');
  });

  test('a touch drag on the canvas turns it; outside it, every box from the touch up to the page lets the browser pan', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await pickSample(page, 'Arch');
    await expect(page.locator('.turn-pause')).toBeEnabled();
    await expect.poll(() => inViewport(page, canvas(page)), { timeout: 5000 }).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    const box = (await canvas(page).boundingBox())!;
    await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), xDistance: 0, yDistance: -120, gestureSourceType: 'touch', speed: 400 });
    await expect(canvas(page)).not.toHaveAttribute('data-tilt', '30');
    // Outside it, the page scrolls by a drag: no box from the element under the thumb up to the page takes the
    // touch for itself. (This headless Chromium pans no page for a synthesized touch drag, D-113, so the browser's
    // own rule, touch-action, is read instead.) Beside the canvas, the section's 16 px edges; under it, the rest.
    const blocked = (x: number, y: number) =>
      page.evaluate(([px, py]) => {
        const out: string[] = [];
        for (let e = document.elementFromPoint(px, py); e; e = e.parentElement) if (getComputedStyle(e).touchAction !== 'auto') out.push(`${e.tagName}.${e.className}: ${getComputedStyle(e).touchAction}`);
        return out;
      }, [x, y] as [number, number]);
    expect(await blocked(box.x + box.width / 2, Math.min(box.y + box.height + 60, 800))).toEqual([]);
    expect(await blocked(Math.max(box.x - 8, 1), box.y + box.height / 2)).toEqual([]);
    expect(box.height).toBeLessThanOrEqual(812 / 2);
  });
});

for (const size of [DESKTOP, PHONE]) {
  test.describe(`AC-83 (d) at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('the empty home page requests no chunk; a pick requests it once; while it is held, the box keeps its height (within 1 px) when it arrives', async ({ page }) => {
      const requests: string[] = [];
      page.on('request', (r) => requests.push(r.url()));
      const held: Route[] = [];
      await page.route('**/turn-view-*.js', (r) => void held.push(r));
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      expect(requests.filter((u) => /turn-view/.test(u))).toEqual([]);
      // (e) With no model the view's place is empty.
      await expect(page.locator('.turn-box')).toBeHidden();
      await pickSample(page, 'Arch');
      await expect.poll(() => held.length).toBe(1);
      const frame = page.locator('.turn-box');
      await expect(frame).toBeVisible();
      await expect(page.locator('.turn-pause')).toBeDisabled();
      const before = (await frame.boundingBox())!.height;
      for (const r of held.splice(0)) await r.continue();
      await expect(page.locator('.turn-pause')).toBeEnabled();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const after = (await frame.boundingBox())!.height;
      expect(Math.abs(after - before), `${before} then ${after}`).toBeLessThanOrEqual(1);
      expect(requests.filter((u) => /turn-view-[\w-]+\.js$/.test(u))).toHaveLength(1);
    });
  });
}

test('R7.1-3: a chunk that fails to load keeps the box at its height, with the description, and says the canvas sentence', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const held: Route[] = [];
  await page.route('**/turn-view-*.js', (r) => void held.push(r));
  await page.goto('/');
  await pickSample(page, 'Arch');
  await expect.poll(() => held.length).toBe(1);
  const box = page.locator('.turn-box');
  const before = (await box.boundingBox())!.height;
  const summaryBefore = (await page.locator('.summary-card').boundingBox())!.y;
  for (const r of held.splice(0)) await r.abort();
  await expect(page.locator('.turn-box .canvas-error')).toBeVisible();
  await expect(page.locator('.turn-box .canvas-error')).toHaveText(STATES.canvas.error);
  await expect(page.locator('.turn-canvas')).toBeHidden();
  await expect(page.locator('.turn-pause')).toBeHidden();
  await expect(page.locator('#turn-desc')).toHaveText(await page.locator('.iso-desc').innerText());
  expect(Math.abs((await box.boundingBox())!.height - before)).toBeLessThanOrEqual(1);
  expect(Math.abs((await page.locator('.summary-card').boundingBox())!.y - summaryBefore)).toBeLessThanOrEqual(1);
});

test('AC-83 (e): a model with no bricks shows "No bricks yet. Press Make bricks." in the view\'s box', async ({ page }) => {
  await page.goto('/');
  await page.locator('#layer-text').fill('layer 0\n11\n');
  await expect(page.locator('.turn-slot')).toHaveText(STATES.results.empty);
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await expect(canvas(page)).toBeVisible();
});

for (const size of [DESKTOP, PHONE]) {
  test.describe(`AC-84 at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('(c) closed it is one row, at most 100 px, whatever sample it names; the editor comes into the first screen', async ({ page }) => {
      await page.goto('/');
      const section = page.locator('section.start');
      await expect(startToggle(page)).toHaveAttribute('aria-expanded', 'false');
      expect((await section.boundingBox())!.height).toBeLessThanOrEqual(100);
      if (size.width > 900) {
        // The layer text box starts in the first screen (it began near y 1247 before CR-5).
        const t = (await page.locator('#layer-text').boundingBox())!;
        expect(t.y).toBeGreaterThanOrEqual(0);
        expect(t.y).toBeLessThan(size.height);
      } else expect(await inViewport(page, page.locator('#model-heading'))).toBe(true);
      // The longest name on the button still takes one row.
      for (const name of ['Tower with a window', 'Floating bit', 'Arch']) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await pickSample(page, name);
        await expect(startToggle(page)).toHaveText(startFromText(name));
        expect((await section.boundingBox())!.height, name).toBeLessThanOrEqual(100);
      }
    });

    test('(f), (g) Enter opens it and Space closes it; Tab goes through the list in page order; Escape closes it and gives the focus back; 44 px targets; no sideways scroll open', async ({ page }) => {
      await page.goto('/');
      await startToggle(page).focus();
      await page.keyboard.press('Enter');
      await expect(startToggle(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#start-list')).toBeVisible();
      expect(await sideways(page)).toBe(0);
      expect(await smallControls(page)).toEqual([]);
      for (const b of await page.locator('#start-list button').all()) {
        const box = (await b.boundingBox())!;
        expect(box.height, await b.textContent() ?? '').toBeGreaterThanOrEqual(44);
        expect(box.width, await b.textContent() ?? '').toBeGreaterThanOrEqual(44);
      }
      const toggleBox = (await startToggle(page).boundingBox())!;
      expect(Math.min(toggleBox.width, toggleBox.height)).toBeGreaterThanOrEqual(44);
      // Tab: the six samples, then the two files and "Draw", in the page's order.
      const order: string[] = [];
      for (let k = 0; k < 9; k += 1) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
      }
      expect(order).toEqual(['Pyramid', 'Arch', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F', 'Open a .vox file', 'Open a picture', 'Draw']);
      await page.keyboard.press('Escape');
      await expect(startToggle(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(startToggle(page)).toBeFocused();
      await expect(page.locator('#start-list')).toBeHidden();
      await page.keyboard.press('Enter');
      await expect(page.locator('#start-list')).toBeVisible();
      await page.keyboard.press('Space');
      await expect(page.locator('#start-list')).toBeHidden();
    });

    test('(e) a pick from the list by keyboard closes it, makes the bricks, names the sample on the button and leaves the focus there', async ({ page }) => {
      await page.goto('/');
      await expect(startToggle(page)).toHaveText(STATES.startFrom.none);
      await openStartFrom(page);
      await sampleButton(page, 'Mushroom').focus();
      await page.keyboard.press('Enter');
      await expect(status(page)).toHaveText(/^Mushroom: made \d+ bricks\./);
      await expect(page.locator('#start-list')).toBeHidden();
      await expect(startToggle(page)).toHaveText('Start from: Mushroom');
      await expect(startToggle(page)).toBeFocused();
      await expect(sampleButton(page, 'Mushroom')).toHaveAttribute('aria-pressed', 'true');
      // At 375 px the page went to the result and stays there: the focus on the button did not scroll it back.
      if (size.width < 900) await expect.poll(() => inViewport(page, status(page)), { timeout: 5000 }).toBe(true);
    });
  });
}

test('AC-84 (d): the button names the sample after the route #/sample/<name> and after a restored draft of a sample, and its neutral words otherwise', async ({ page }) => {
  await page.goto('/#/sample/letter-f');
  await expect(startToggle(page)).toHaveText('Start from: Letter F');
  // The draft of the sample comes back on a reload, with the name on the button.
  await page.reload();
  await expect(status(page)).toHaveText(/^Letter F: made \d+ bricks\./);
  await expect(startToggle(page)).toHaveText('Start from: Letter F');
  // An edit makes it another model: the neutral words.
  await page.locator('#layer-text').press('End');
  await page.locator('#layer-text').pressSequentially('\n# mine');
  await expect(startToggle(page)).toHaveText(STATES.startFrom.none);
  await page.reload();
  await expect(startToggle(page)).toHaveText(STATES.startFrom.none);
});

test('AC-84 (b): "Open a .vox file" in the list opens the file dialog; "Draw" takes the focus to the grid; a dropped file still works', async ({ page }) => {
  await page.goto('/');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), chooseStart(page, 'Open a .vox file')]);
  expect(chooser.isMultiple()).toBe(false);
  await expect(page.locator('#start-list')).toBeHidden();
  const [pic] = await Promise.all([page.waitForEvent('filechooser'), chooseStart(page, 'Open a picture')]);
  expect(pic.isMultiple()).toBe(false);
  await chooseStart(page, 'Draw');
  await expect(page.locator('.draw-grid')).toBeFocused();
  await expect(page.locator('#start-list')).toBeHidden();
  // Dropping a file anywhere on the page, with the list closed (AC-26).
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['not a vox file'], 'x.vox'));
    return d;
  });
  await page.dispatchEvent('main', 'drop', { dataTransfer: dt });
  await expect(page.locator('#model-status')).toHaveText(`This file is not a .vox file, a PNG or a JPEG. ${STATES.workspace.unchanged}`);
});

/**
 * Milestone 1 in Chromium: AC-10 (a move's drawing within T ms along the 18-move way), AC-11 (the first view at
 * 375 x 667 and 1280 x 720 without scrolling), AC-22 (the theme switch changes page and drawing, and is kept),
 * and the main flow: start, the 18-move way by taps, the winning panel, copy link, the replay. No console error (AC-47: this
 * runs on `vite preview` built without Supabase env, playwright.config.ts project "preview").
 */
import { expect, test, type Page } from '@playwright/test';

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
/**
 * AC-10's T, in ms. DEVIATION D-21 (accepted by Reviewer and Manager): 42 ms, the slowest of a 4x-throttled run plus
 * half, not the spec's "slowest on CI plus half" (CI's slowest: 7.2 ms on 8eb60bf, 4.4 and 4.6 ms on 3b1b02c). D-14
 * describes the measure.
 */
export const T = 42;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** Taps the strand of a dart at its number spot, in page px. */
async function tapStrand(page: Page, dart: number) {
  const [x, y] = await page.locator(`[data-strand-spot="${dart}"]`).evaluate((el) => {
    const svg = (el as SVGCircleElement).ownerSVGElement as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const s = svg.viewBox.baseVal.width;
    const c = el as SVGCircleElement;
    return [r.left + (c.cx.baseVal.value * r.width) / s, r.top + (c.cy.baseVal.value * r.height) / s];
  });
  await page.mouse.click(x, y);
}

/** Activates the control that makes the move and returns the ms until the new drawing is on the page. */
async function timed(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => {
    const board = document.querySelector('[data-board]') as HTMLElement;
    const before = board.innerHTML;
    const t0 = performance.now();
    (el as HTMLElement).click();
    const t = performance.now() - t0;
    if (board.innerHTML === before) throw new Error('the drawing did not change');
    return t;
  });
}

async function playWay(page: Page): Promise<number[]> {
  const times: number[] = [];
  for (const token of WAY.split('-')) {
    if (token[0] === 't') {
      await tapStrand(page, parseInt(token.slice(1, token.indexOf('.')), 36));
      times.push(await timed(page, `.choice[data-token="${token}"]`));
    } else {
      times.push(await timed(page, `.move[data-token="${token}"]`));
    }
  }
  return times;
}

for (const [width, height] of [
  [375, 667],
  [1280, 720],
]) {
  test(`AC-11 the first view at ${width} x ${height} shows the drawing, the count and the two sentences without scrolling`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const locator of [
      page.locator('svg.board-svg'),
      page.locator('.count'),
      page.getByText('This loop is not really knotted. Get it to 0 crossings.'),
      page.getByText('No move makes it smaller yet. Make it bigger first: tap a strand to twist it.'),
    ]) {
      await expect(locator).toBeInViewport({ ratio: 1 });
    }
    await expect(page.locator('.count')).toHaveText('11');
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('AC-47 and AC-10: start, the 18-move way (each move drawn within T ms), the winning panel, copy link and the replay, with no console error', async ({ page, context, baseURL }) => {
  const errors = watchErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // E2E_THROTTLE slows the CPU (Chromium's DevTools protocol) to see what a slower runner measures (D-14).
  if (process.env.E2E_THROTTLE) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.E2E_THROTTLE) });
  }
  await page.goto('/');
  const times = await playWay(page);
  console.log(`AC-10 measures (ms): ${times.map((t) => t.toFixed(1)).join(' ')}; slowest ${Math.max(...times).toFixed(1)}`);
  for (const t of times) expect(t).toBeLessThanOrEqual(T);

  // AC-18
  await expect(page.locator('.win')).toBeVisible();
  await expect(page.locator('#win-title')).toHaveText('Untied. It was never knotted.');
  await expect(page.locator('.win-facts')).toHaveText('18 moves, peak 12 crossings, 0 hints used.');
  await expect(page.locator('.count')).toHaveText('0');

  // AC-19
  await page.getByRole('button', { name: 'Copy replay link' }).click();
  await expect(page.locator('.status')).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`${baseURL}/#r=1:${WAY}`);

  // AC-20
  await page.goto(link);
  await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
  await expect(page.locator('.count')).toHaveText('11');
  for (let k = 0; k < 4; k++) await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('.count')).toHaveText('10');
  await page.getByRole('button', { name: 'Play from here' }).click();
  await expect(page.locator('.controls')).toBeVisible();
  await expect(page.locator('.move').first()).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');

  // AC-21
  await page.goto('/#r=1:u0');
  await expect(page.locator('.damaged-text')).toHaveText('This replay link is damaged or too long.');
  await page.getByRole('button', { name: 'Play the puzzle' }).click();
  // the game played on from step 4 is kept: a damaged link does not throw it away (AC-27, D-29)
  await expect(page.locator('.count')).toHaveText('10');
  expect(errors).toEqual([]);
});

test('AC-22 the theme switch changes the page and the drawing at once, and the choice is kept after a reload', async ({ page }) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const colours = () =>
    page.evaluate(() => {
      const css = (sel: string, prop: string) => getComputedStyle(document.querySelector(sel) as Element).getPropertyValue(prop);
      return { page: css('body', 'background-color'), strand: css('path.strand', 'stroke'), board: css('rect.board-bg', 'fill') };
    });
  const light = await colours();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const dark = await colours();
  expect(dark.page).not.toBe(light.page);
  expect(dark.strand).not.toBe(light.strand);
  expect(dark.board).not.toBe(light.board);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  expect(await colours()).toEqual(dark);
  expect(errors).toEqual([]);
});

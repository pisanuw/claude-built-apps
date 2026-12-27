/**
 * M1-D1 (acceptance/m1.md): real taps on the board right after a move. The 18-move way is played by board taps only
 * (a lit region's spot, a strand's spot, then a picture), with the mouse at 375 x 667 and 1280 x 720 and with touch
 * at 375 x 667; and right after each of the first moves, while a move button has focus, a tap on a strand opens the
 * picker. Before the fix, a focus change rebuilt the board between the press and the release, and the tap was lost.
 */
import { expect, test, type Page } from '@playwright/test';

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
type Tap = (page: Page, x: number, y: number) => Promise<void>;
const mouse: Tap = (page, x, y) => page.mouse.click(x, y);
const touch: Tap = (page, x, y) => page.touchscreen.tap(x, y);

/** A board point (in the SVG's own px) on the page. */
async function onPage(page: Page, selector: string, attr: 'spot' | 'circle'): Promise<[number, number]> {
  return page.locator(selector).evaluate((el, attr) => {
    const svg = (el as SVGElement).ownerSVGElement as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const s = svg.viewBox.baseVal.width;
    const [x, y] =
      attr === 'spot'
        ? ((el as SVGElement).getAttribute('data-spot') as string).split(',').map(Number)
        : [(el as SVGCircleElement).cx.baseVal.value, (el as SVGCircleElement).cy.baseVal.value];
    return [r.left + (x * r.width) / s, r.top + (y * r.height) / s] as [number, number];
  }, attr);
}

async function tapOnBoard(page: Page, tap: Tap, selector: string, attr: 'spot' | 'circle') {
  const loc = page.locator(selector);
  await loc.scrollIntoViewIfNeeded();
  const [x, y] = await onPage(page, selector, attr);
  await tap(page, x, y);
}

async function playByTaps(page: Page, tap: Tap) {
  let moves = 0;
  for (const token of WAY.split('-')) {
    if (token[0] === 't') {
      const dart = parseInt(token.slice(1, token.indexOf('.')), 36);
      await tapOnBoard(page, tap, `[data-strand-spot="${dart}"]`, 'circle');
      await expect(page.locator('.sheet')).toBeVisible();
      await page.locator(`.choice[data-token="${token}"]`).click();
    } else {
      await tapOnBoard(page, tap, `.tint[data-token="${token}"]`, 'spot');
    }
    moves++;
    // each tap is taken at once: the line grows by one
    await expect(page.locator('.chart-point')).toHaveCount(moves + 1);
  }
  await expect(page.locator('.win')).toBeVisible();
  await expect(page.locator('.win-facts')).toHaveText('18 moves, peak 12 crossings, 0 hints used.');
}

for (const [name, width, height, how] of [
  ['mouse at 375 x 667', 375, 667, 'mouse'],
  ['mouse at 1280 x 720', 1280, 720, 'mouse'],
  ['touch at 375 x 667', 375, 667, 'touch'],
  ['touch at 1280 x 720', 1280, 720, 'touch'],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: how === 'touch' });
    const tap = how === 'touch' ? touch : mouse;

    test('the 18-move way is played by board taps alone, each taken at the first try', async ({ page }) => {
      await page.goto('/');
      await playByTaps(page, tap);
    });

    test('right after a move, with a move button focused, a tap on a strand opens the picker', async ({ page }) => {
      await page.goto('/');
      const line = WAY.split('-').slice(0, 5);
      for (let i = 0; i < line.length; i++) {
        const token = line[i];
        if (token[0] === 't') {
          await tapOnBoard(page, tap, `[data-strand-spot="${parseInt(token.slice(1, token.indexOf('.')), 36)}"]`, 'circle');
          await page.locator(`.choice[data-token="${token}"]`).click();
        } else {
          await tapOnBoard(page, tap, `.tint[data-token="${token}"]`, 'spot');
        }
        await expect(page.locator('.chart-point')).toHaveCount(i + 2);
        if (!(await page.locator('.move').count())) continue;
        await expect(page.locator('.move').first()).toBeFocused();
        // every strand in view, each straight after the move (Escape puts the focus back on the first button)
        const darts = await page.locator('[data-strand-spot]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-strand-spot'))));
        for (const dart of darts) {
          await page.locator('.move').first().focus();
          await tapOnBoard(page, tap, `[data-strand-spot="${dart}"]`, 'circle');
          await expect(page.locator('.sheet'), `strand ${dart} after ${line.slice(0, i + 1).join('-')}`).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(page.locator('.sheet')).toBeHidden();
        }
      }
    });
  });
}

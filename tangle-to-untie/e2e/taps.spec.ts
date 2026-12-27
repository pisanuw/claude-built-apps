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

/**
 * M1-D2 (acceptance/m1.md, Re-check): at 1 crossing the grid unit is 160 px (375) or 228 px (1280). Right after the
 * move that leaves it, a tap on the drawn strand at a bend's middle opens the picker, and a tap inside a loop's tint
 * 30 px from the curve (between 12 px and a quarter unit, the band that took nothing) takes the loop's move.
 */
const SIXTEEN = WAY.split('-').slice(0, 16).join('-');

/** A page point for a board point. */
async function toPage(page: Page, x: number, y: number): Promise<[number, number]> {
  return page.locator('svg.board-svg').evaluate(
    (svg, [bx, by]) => {
      const r = svg.getBoundingClientRect();
      const s = (svg as SVGSVGElement).viewBox.baseVal.width;
      return [r.left + (bx * r.width) / s, r.top + (by * r.height) / s] as [number, number];
    },
    [x, y],
  );
}

for (const [name, width, height, how] of [
  ['mouse at 375 x 667', 375, 667, 'mouse'],
  ['mouse at 1280 x 720', 1280, 720, 'mouse'],
  ['touch at 375 x 667', 375, 667, 'touch'],
  ['touch at 1280 x 720', 1280, 720, 'touch'],
] as const) {
  test.describe(`M1-D2, ${name}`, () => {
    test.use({ viewport: { width, height }, hasTouch: how === 'touch' });
    const tap = how === 'touch' ? touch : mouse;

    test('at 1 crossing, right after a move: a tap at a bend opens the picker; a tap 30 px inside a loop takes it', async ({ page }) => {
      await page.goto(`/#r=1:${SIXTEEN}`);
      for (let k = 0; k < 16; k++) await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Play from here' }).click();
      await expect(page.locator('.count')).toHaveText('3');
      // the 17th move by a real tap on its region
      await tapOnBoard(page, tap, '.tint[data-token="p5"]', 'spot');
      await expect(page.locator('.count')).toHaveText('1');
      await expect(page.locator('.move').first()).toBeFocused();

      // a bend's middle: the drawn quadratic "L s Q p e" at t = 1/2
      const bend = await page.locator('path.strand').evaluate((el) => {
        const t = (el.getAttribute('d') as string).trim().split(/\s+/);
        const i = t.indexOf('Q');
        const [sx, sy, px, py, ex, ey] = [t[i - 2], t[i - 1], t[i + 1], t[i + 2], t[i + 3], t[i + 4]].map(Number);
        return [0.25 * sx + 0.5 * px + 0.25 * ex, 0.25 * sy + 0.5 * py + 0.25 * ey];
      });
      await page.locator('svg.board-svg').scrollIntoViewIfNeeded();
      const [bx, by] = await toPage(page, bend[0], bend[1]);
      await tap(page, bx, by);
      await expect(page.locator('.sheet')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.sheet')).toBeHidden();
      await page.locator('.move').first().focus();

      // 30 px from the curve inside the first loop, on the way from its number to the nearest point of the curve
      const inBand = await page.locator('.tint').first().evaluate((tint) => {
        const strand = document.querySelector('path.strand') as SVGPathElement;
        const [sx, sy] = (tint.getAttribute('data-spot') as string).split(',').map(Number);
        const total = strand.getTotalLength();
        let best = { x: 0, y: 0, d: Infinity };
        for (let l = 0; l <= total; l += 0.5) {
          const q = strand.getPointAtLength(l);
          const d = Math.hypot(q.x - sx, q.y - sy);
          if (d < best.d) best = { x: q.x, y: q.y, d };
        }
        const f = 30 / best.d;
        return { x: best.x + (sx - best.x) * f, y: best.y + (sy - best.y) * f, token: tint.getAttribute('data-token'), spot: best.d };
      });
      expect(inBand.spot).toBeGreaterThan(40);
      const [ix, iy] = await toPage(page, inBand.x, inBand.y);
      await tap(page, ix, iy);
      await expect(page.locator('.count')).toHaveText('0');
      await expect(page.locator('.win')).toBeVisible();
    });
  });
}

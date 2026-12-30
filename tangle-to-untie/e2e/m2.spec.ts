/**
 * Milestone 2 in Chromium: AC-23 (a 375 px phone: no sideways scroll, 44 px buttons, body not a row flexbox, the way by
 * taps, the count and the move's outline in view after each press, the picker not covering the tapped strand), AC-24
 * (the 18-move way with Tab, Enter and Escape only), AC-25 (the live region), AC-26 (a cross-fade of opacity only, at
 * most 400 ms, none with reduced motion; the move's outline), AC-27 (a reload keeps the game; blocked storage starts
 * fresh) and AC-28 (without JavaScript the start drawing and a note). No console error anywhere.
 */
import { expect, test, type Page } from '@playwright/test';

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';
const dartOf = (token: string) => parseInt(token.slice(1, token.indexOf('.')), 36);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** A strand's spot on the page, in CSS px. */
async function strandSpot(page: Page, dart: number): Promise<[number, number]> {
  return page.locator(`svg.board-svg [data-strand-spot="${dart}"]`).evaluate((el) => {
    const svg = (el as SVGCircleElement).ownerSVGElement as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const s = svg.viewBox.baseVal.width;
    const c = el as SVGCircleElement;
    return [r.left + (c.cx.baseVal.value * r.width) / s, r.top + (c.cy.baseVal.value * r.height) / s] as [number, number];
  });
}

/** AC-23's checks of one state: nothing scrolls sideways, every shown button is at least 44 x 44, body is no row flexbox. */
async function phoneChecks(page: Page, state: string) {
  const r = await page.evaluate(() => {
    const small = [...document.querySelectorAll('button, hw-theme-toggle')]
      .filter((b) => (b as HTMLElement).getClientRects().length > 0)
      .map((b) => {
        const box = b.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? b.textContent?.trim() ?? b.tagName, w: box.width, h: box.height };
      })
      .filter((b) => b.w < 44 || b.h < 44);
    const body = getComputedStyle(document.body);
    return {
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      scrollX: window.scrollX,
      small,
      rowFlex: /flex/.test(body.display) && !body.flexDirection.startsWith('column'),
      buttons: document.querySelectorAll('button').length,
    };
  });
  expect(r.sideways, state).toBeLessThanOrEqual(0);
  expect(r.scrollX, state).toBe(0);
  expect(r.small, state).toEqual([]);
  expect(r.rowFlex, state).toBe(false);
  expect(r.buttons, state).toBeGreaterThan(3);
}

/** True when the element's box is wholly inside the viewport. */
async function inView(page: Page, selector: string): Promise<boolean> {
  return page.locator(selector).first().evaluate((el) => {
    const b = el.getBoundingClientRect();
    return b.height > 0 && b.top >= -0.5 && b.left >= -0.5 && b.bottom <= window.innerHeight + 0.5 && b.right <= window.innerWidth + 0.5;
  });
}

test.describe('AC-23 a 375 x 667 phone, by touch', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('the puzzle, the strand list, the picker, the winning panel and the replay: no sideways scroll, 44 px buttons, body a block', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await phoneChecks(page, 'puzzle');
    await page.getByRole('button', { name: 'Add a twist' }).tap();
    await expect(page.locator('.strand-pick')).toHaveCount(22);
    await phoneChecks(page, 'strand list');
    await page.keyboard.press('Escape');
    const [x, y] = await strandSpot(page, 27);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.sheet')).toBeVisible();
    await phoneChecks(page, 'picker');
    await page.keyboard.press('Escape');
    await page.goto(`/#r=1:${WAY}`);
    await expect(page.locator('.replay-step')).toHaveText('Step 0 of 18');
    await phoneChecks(page, 'replay');
    for (let k = 0; k < 18; k++) await page.getByRole('button', { name: 'Next' }).tap();
    await page.getByRole('button', { name: 'Play from here' }).tap();
    await expect(page.locator('.win')).toBeVisible();
    await phoneChecks(page, 'winning panel');
    expect(errors).toEqual([]);
  });

  test('the 18-move way by taps: after each press the count and the outlined place of the move are in view, and the page does not jump', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    let moves = 0;
    for (const token of WAY.split('-')) {
      if (token[0] === 't') {
        await page.locator('.board-col').scrollIntoViewIfNeeded();
        const [x, y] = await strandSpot(page, dartOf(token));
        await page.touchscreen.tap(x, y);
        await expect(page.locator('.sheet')).toBeVisible();
        // the picker does not cover the tapped strand (Manager's note 2)
        const cover = await page.evaluate(() => {
          const s = (document.querySelector('.sheet') as HTMLElement).getBoundingClientRect();
          const h = (document.querySelector('polyline.highlight') as SVGElement).getBoundingClientRect();
          return { strandTop: h.top, strandBottom: h.bottom, sheetTop: s.top };
        });
        expect(cover.strandTop).toBeGreaterThanOrEqual(0);
        expect(cover.strandBottom).toBeLessThanOrEqual(cover.sheetTop);
        const before = await page.evaluate(() => window.scrollY);
        const choice = page.locator(`.choice[data-token="${token}"]`);
        expect(await inView(page, `.choice[data-token="${token}"]`)).toBe(true);
        await choice.tap();
        await expect(page.locator('.chart-point')).toHaveCount(++moves + 1);
        expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(before);
      } else {
        const button = page.locator(`.move[data-token="${token}"]`);
        await button.scrollIntoViewIfNeeded();
        expect(await inView(page, `.move[data-token="${token}"]`)).toBe(true);
        const colInView = await inView(page, '.board-col');
        const before = await page.evaluate(() => window.scrollY);
        await button.tap();
        await expect(page.locator('.chart-point')).toHaveCount(++moves + 1);
        // no jump when the board was in view (Manager's note 1: 23 to 36 px after most moves, 404 px after the last)
        if (colInView) expect(await page.evaluate(() => window.scrollY), `after ${token}`).toBe(before);
      }
      await expect(page.locator('.move-mark').first()).toBeAttached();
      expect(await inView(page, '.count'), `count after ${token}`).toBe(true);
      expect(await inView(page, '.move-mark'), `outline after ${token}`).toBe(true);
    }
    await expect(page.locator('.win')).toBeVisible();
    expect(await inView(page, '.count')).toBe(true);
    await expect(page.locator('.count')).toHaveText('0');
    expect(errors).toEqual([]);
  });

  test('the picker never covers the tapped strand: every strand at the start', async ({ page }) => {
    await page.goto('/');
    const darts = await page.locator('svg.board-svg [data-strand-spot]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-strand-spot'))));
    expect(darts).toHaveLength(22);
    for (const d of darts) {
      await page.evaluate(() => window.scrollTo(0, 0));
      const [x, y] = await strandSpot(page, d);
      await page.touchscreen.tap(x, y);
      await expect(page.locator('.sheet')).toBeVisible();
      const c = await page.evaluate(() => {
        const s = (document.querySelector('.sheet') as HTMLElement).getBoundingClientRect();
        const h = (document.querySelector('polyline.highlight') as SVGElement).getBoundingClientRect();
        return { top: h.top, bottom: h.bottom, sheet: s.top, dart: (document.querySelector('polyline.highlight') as SVGElement).dataset.strand };
      });
      expect(c.dart).toBe(String(d));
      expect(c.top, `strand ${d}`).toBeGreaterThanOrEqual(0);
      expect(c.bottom, `strand ${d}`).toBeLessThanOrEqual(c.sheet);
      await page.keyboard.press('Escape');
      await expect(page.locator('.sheet')).toBeHidden();
    }
  });
});

/** Presses Tab until the focus is on an element matching the selector (at most 150 presses). */
async function tabTo(page: Page, selector: string) {
  for (let i = 0; i < 150; i++) {
    if (await page.evaluate((s) => !!document.activeElement?.matches(s), selector)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${selector}`);
}

for (const [width, height] of [
  [1280, 720],
  [375, 667],
]) {
  test(`AC-24 the 18-move way with Tab, Enter and Escape only, at ${width} x ${height}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height });
    await page.goto('/');
    let first = true;
    for (const token of WAY.split('-')) {
      if (token[0] === 't') {
        await tabTo(page, '[data-action="twist"]');
        await page.keyboard.press('Enter');
        await expect(page.locator('.strand-pick').first()).toBeFocused();
        // the strands are numbered on the drawing, and the focused one is highlighted
        const n = await page.locator('.strand-pick').count();
        await expect(page.locator('svg.board-svg .strand-disc')).toHaveCount(n);
        await expect(page.locator('svg.board-svg path.highlight')).toHaveCount(1);
        const pick = `.strand-pick[data-dart="${dartOf(token)}"]`;
        await tabTo(page, pick);
        await expect(page.locator('svg.board-svg path.highlight')).toHaveAttribute('data-strand', String(dartOf(token)));
        await page.keyboard.press('Enter');
        await expect(page.locator('.sheet')).toBeVisible();
        if (first) {
          // Escape goes back to the strand's number, with nothing changed
          await page.keyboard.press('Escape');
          await expect(page.locator('.sheet')).toBeHidden();
          await expect(page.locator(pick)).toBeFocused();
          await page.keyboard.press('Enter');
          first = false;
        }
        await tabTo(page, `.choice[data-token="${token}"]`);
        await page.keyboard.press('Enter');
      } else {
        await tabTo(page, `.move[data-token="${token}"]`);
        await page.keyboard.press('Enter');
      }
      // AC-25: the live region says the move, the count and the lit moves
      await expect(page.locator('.status')).toContainText(/crossings?/);
    }
    await expect(page.locator('.win')).toBeVisible();
    await expect(page.locator('.win-facts')).toHaveText('18 moves, peak 12 crossings, 0 hints used.');
    await expect(page.locator('.status')).toHaveText('Untwisted loop 1: 0 crossings. Untied. It was never knotted.');
    expect(errors).toEqual([]);
  });
}

test.describe('AC-26 the change of drawing', () => {
  test('a move cross-fades by opacity only, in at most 400 ms, and outlines its place until it goes', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await page.locator('svg.board-svg').waitFor();
    const [x, y] = await strandSpot(page, 27);
    await page.mouse.click(x, y);
    const anims = await page.locator('.choice[data-token="tr.2"]').evaluate((el) => {
      (el as HTMLElement).click();
      return document.getAnimations().map((a) => {
        const effect = a.effect as KeyframeEffect;
        const props = new Set(effect.getKeyframes().flatMap((k) => Object.keys(k)));
        for (const p of ['offset', 'computedOffset', 'easing', 'composite']) props.delete(p);
        return { duration: Number(effect.getTiming().duration), props: [...props], target: (effect.target as Element).getAttribute('class') };
      });
    });
    expect(anims.map((a) => a.target).sort()).toEqual(['board-old', 'board-svg fade-in']);
    for (const a of anims) {
      expect(a.duration).toBeGreaterThan(0);
      expect(a.duration).toBeLessThanOrEqual(400);
      expect(a.props).toEqual(['opacity']); // never a morph
    }
    await expect(page.locator('.board-old')).toHaveCount(0);
    await expect(page.locator('svg.board-svg [data-crossing]')).toHaveCount(12);
    await expect(page.locator('.move-mark')).toHaveCount(1);
    await expect(page.locator('.move-mark')).toHaveCount(0, { timeout: 5000 });
    expect(errors).toEqual([]);
  });

  test('with prefers-reduced-motion: reduce there is no fade, and the outline still shows', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const [x, y] = await strandSpot(page, 27);
    await page.mouse.click(x, y);
    const after = await page.locator('.choice[data-token="tr.2"]').evaluate((el) => {
      (el as HTMLElement).click();
      return { anims: document.getAnimations().length, old: document.querySelectorAll('.board-old').length };
    });
    expect(after).toEqual({ anims: 0, old: 0 });
    await expect(page.locator('.move-mark')).toHaveCount(1);
  });
});

test.describe('AC-27 a game survives a reload', () => {
  test('the same line returns after a reload, and Undo goes on from it', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    const [x, y] = await strandSpot(page, 27);
    await page.mouse.click(x, y);
    await page.locator('.choice[data-token="tr.2"]').click();
    for (const t of ['sq', 'sk', 'pk']) await page.locator(`.move[data-token="${t}"]`).click();
    await expect(page.locator('.count')).toHaveText('10');
    const strand = await page.locator('svg.board-svg path.strand').getAttribute('d');
    await page.reload();
    await expect(page.locator('.count')).toHaveText('10');
    await expect(page.locator('.chart-point')).toHaveCount(5);
    await expect(page.locator('.status')).toHaveText('Your game is back: 10 crossings, 1 lit move.');
    expect(await page.locator('svg.board-svg path.strand').getAttribute('d')).toBe(strand);
    await page.locator('.count-row [data-action="undo"]').click();
    await expect(page.locator('.count')).toHaveText('12');
    expect(errors).toEqual([]);
  });

  test('with storage blocked the game works and a reload starts fresh', async ({ page }) => {
    const errors = watchErrors(page);
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.goto('/');
    const [x, y] = await strandSpot(page, 27);
    await page.mouse.click(x, y);
    await page.locator('.choice[data-token="tr.2"]').click();
    await page.locator('.move[data-token="sq"]').click();
    await expect(page.locator('.count')).toHaveText('12');
    await page.reload();
    await expect(page.locator('.count')).toHaveText('11');
    await expect(page.locator('.chart-point')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
});

test.describe('AC-28 without JavaScript', () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 375, height: 667 } });

  test('the page shows the start drawing, what the puzzle is, and that it needs JavaScript', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('svg.board-svg')).toBeVisible();
    await expect(page.locator('svg.board-svg [data-crossing]')).toHaveCount(11);
    await expect(page.locator('.count')).toHaveText('11');
    await expect(page.getByText('This loop is not really knotted. Get it to 0 crossings.')).toBeVisible();
    await expect(page.getByText(/Tangle to Untie is a puzzle: this loop looks knotted.*needs JavaScript/)).toBeVisible();
    // the drawing is styled (the stylesheet is in the built page): its strand has a colour and no fill
    const stroke = await page.locator('svg.board-svg path.strand').evaluate((el) => getComputedStyle(el).stroke);
    expect(stroke).not.toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test('with JavaScript the static drawing is replaced by the page, one board only', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-action="twist"]')).toBeVisible();
  await expect(page.locator('svg.board-svg')).toHaveCount(1);
  await expect(page.locator('noscript')).toHaveCount(0);
});

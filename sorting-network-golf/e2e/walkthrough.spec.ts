// Milestone 1 in a real browser, against `vite preview` of the built app.
import { expect, test, type Locator, type Page } from '@playwright/test';

const FIXTURE_4 = [
  [1, 2],
  [3, 4],
  [1, 3],
  [2, 4],
  [2, 3],
];

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const strokes = (page: Page) => page.locator('.strokes b');
const network = (page: Page) =>
  page.locator('[data-comparator]').evaluateAll((els) => els.map((e) => e.getAttribute('data-comparator')).join(' '));

/** The point on the board's drawing on wire w's row, x px from the drawing's left edge, dy from the wire. */
async function rowPoint(page: Page, w: number, x = 120, dy = 0) {
  const box = (await page.locator('svg.board-drawing').boundingBox())!;
  const y = Number(await page.locator(`line.wire[data-wire="${w}"]`).getAttribute('y1'));
  return { x: box.x + x, y: box.y + y + dy };
}

async function clickRow(page: Page, w: number, x = 120, dy = 0) {
  const p = await rowPoint(page, w, x, dy);
  await page.mouse.click(p.x, p.y);
}

async function boxOf(l: Locator) {
  return (await l.boundingBox())!;
}

test('a first visit opens hole 3 with its instruction and seven open holes (AC-3, CR-2)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 3: 4 wires');
  await expect(page.locator('.strokes')).toHaveText('Strokes 0');
  await expect(page.locator('.par')).toHaveText('Par 5');
  await expect(page.getByText('11 of 16 inputs of 0s and 1s come out wrong', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hole 3, 4 wires', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('Click one wire, then another, to join them with a comparator.', { exact: true })).toBeVisible();
  const holes = page.getByRole('navigation', { name: 'Holes' }).getByRole('button');
  await expect(holes).toHaveCount(7);
  for (let h = 1; h <= 7; h++) {
    const b = page.getByRole('button', { name: `Hole ${h}, ${h + 1} wires`, exact: true });
    await expect(b).toBeEnabled();
    await expect(b).toContainText(`${h}`);
    await expect(b).toContainText(`${h + 1} wires`);
  }
  // Nothing static is left from before the script ran.
  await expect(page.getByText('Loading the course...')).toHaveCount(0);
});

test('an explicit #/hole/1 still opens the two-wire hole (CR-2)', async ({ page }) => {
  await page.goto('/#/hole/1');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 1: 2 wires');
  await expect(page.locator('.par')).toHaveText('Par 1');
  await expect(page.getByText('1 of 4 inputs of 0s and 1s comes out wrong', { exact: true })).toBeVisible();
});

test('mouse: clicks along the rows, a drag, and pressing the chosen wire again (AC-4)', async ({ page }) => {
  await page.goto('/#/hole/3');
  await clickRow(page, 1, 200, 15);
  await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await clickRow(page, 3, 60, -15);
  await expect(strokes(page)).toHaveText('1');
  expect(await network(page)).toBe('1-3');
  await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'false');

  // Wire 3, then wire 1.
  await clickRow(page, 3);
  await clickRow(page, 1);
  expect(await network(page)).toBe('1-3 1-3');

  // A drag from wire 4 to wire 2.
  const from = await rowPoint(page, 4, 150);
  const to = await rowPoint(page, 2, 150);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  expect(await network(page)).toBe('1-3 1-3 2-4');
  await expect(strokes(page)).toHaveText('3');

  // The chosen wire pressed again: its row, its button, Escape.
  await clickRow(page, 2);
  await clickRow(page, 2);
  await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'false');
  await wire(page, 2).click();
  await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await wire(page, 2).click();
  await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'false');
  await clickRow(page, 2);
  await page.keyboard.press('Escape');
  await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'false');
  await expect(strokes(page)).toHaveText('3');
});

test('keyboard: Tab and Enter on the wire buttons, digits on the board, Ctrl+Z (AC-5, AC-6)', async ({ page }) => {
  await page.goto('/#/hole/3');
  // Tab to "Wire 1".
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    if (await wire(page, 1).evaluate((el) => el === document.activeElement)) break;
  }
  await expect(wire(page, 1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(wire(page, 3)).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await network(page)).toBe('1-3');
  await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('Control+z');
  expect(await network(page)).toBe('');
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Clear' })).toBeDisabled();

  // Digits with the focus on the board.
  await page.locator('.board').focus();
  await page.keyboard.press('1');
  await expect(wire(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('3');
  expect(await network(page)).toBe('1-3');
  await page.keyboard.press('Meta+z');
  expect(await network(page)).toBe('');

  // A digit with the focus on a hole button, or above the wire count, adds nothing.
  await page.getByRole('button', { name: 'Hole 2, 3 wires', exact: true }).focus();
  await page.keyboard.press('1');
  await page.keyboard.press('3');
  await page.locator('.board').focus();
  await page.keyboard.press('5');
  await page.keyboard.press('Control+1');
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
  await expect(strokes(page)).toHaveText('0');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 3: 4 wires');

  // Clear, then Undo puts the network back as one change.
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('3');
  await page.keyboard.press('4');
  await page.getByRole('button', { name: 'Clear' }).click();
  expect(await network(page)).toBe('');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await network(page)).toBe('1-2 3-4');
});

test('hole 3 from empty to par, the trace on the way, and the next hole (AC-7, AC-8, AC-11, AC-13)', async ({ page }) => {
  await page.goto('/#/hole/3');
  const failing = page.locator('.failing');
  const counts = [await failing.textContent()];
  for (const [i, [a, b]] of FIXTURE_4.entries()) {
    await wire(page, a).click();
    await wire(page, b).click();
    counts.push(await failing.textContent());
    if (i === 0) {
      await expect(page.locator('.status')).toHaveText('One of them: 1 0 0 0 comes out 0 1 0 0.');
      await expect(page.locator('[data-comparator="1-2"] .swap-mark')).toBeVisible();
      await expect(page.locator('.misplaced')).toHaveCount(2);
      await expect(page.locator('.unsorted-label')).toHaveText(['unsorted', 'unsorted']);
      // The 1 is drawn thicker than the 0s.
      const one = await page.locator('.trace.one').first().evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth));
      const zero = await page.locator('.trace.zero').first().evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth));
      expect(one).toBeGreaterThan(zero);
    }
    if (i === 3) await expect(page.locator('.status')).toHaveText('One of them: 0 1 1 0 comes out 0 1 0 1.');
  }
  expect(counts.slice(0, 5)).toEqual([11, 10, 9, 7, 4].map((k) => `${k} of 16 inputs of 0s and 1s come out wrong`));
  await expect(page.locator('.board')).toHaveClass(/solved/);
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');

  await wire(page, 1).click();
  await expect(page.locator('.notice')).toHaveText('This hole sorts. Undo or Clear to keep playing.');
  await expect(strokes(page)).toHaveText('5');
  await page.getByRole('button', { name: 'Next hole' }).click();
  await expect(page).toHaveURL(/#\/hole\/4$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 4: 5 wires');
});

test('each hole keeps its network; unknown routes are not found (AC-10)', async ({ page }) => {
  await page.goto('/#/hole/3');
  await wire(page, 1).click();
  await wire(page, 2).click();
  const title = page.getByRole('heading', { level: 1 });
  await page.getByRole('button', { name: 'Hole 5, 6 wires', exact: true }).click();
  await expect(title).toHaveText('Hole 5: 6 wires');
  await wire(page, 1).click();
  await wire(page, 6).click();
  await page.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
  await expect(title).toHaveText('Hole 3: 4 wires');
  expect(await network(page)).toBe('1-2');
  await page.getByRole('button', { name: /^Hole 5, 6 wires/ }).click();
  await expect(title).toHaveText('Hole 5: 6 wires');
  expect(await network(page)).toBe('1-6');
  await page.goto('/#/hole/4');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 4: 5 wires');
  for (const hash of ['#/hole/9', '#/nowhere']) {
    await page.goto(`/${hash}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('There is no such page.');
    await page.getByRole('link', { name: 'Go to the course', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Hole \d: \d wires$/);
  }
});

test.describe('light and dark (AC-14)', () => {
  test('a first visit follows the device; a click switches the whole page, board included; a reload keeps it', async ({ browser }) => {
    for (const scheme of ['light', 'dark'] as const) {
      const ctx = await browser.newContext({ colorScheme: scheme });
      const page = await ctx.newPage();
      await page.goto('/#/hole/3');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      const toggle = page.locator('header hw-theme-toggle');
      await expect(toggle).toBeVisible();
      // At the right of the header.
      const [hb, tb] = [await boxOf(page.locator('header.site-header')), await boxOf(toggle)];
      expect(tb.x + tb.width).toBeGreaterThan(hb.x + hb.width - 40);
      const look = () =>
        page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('.board')!).backgroundColor, getComputedStyle(document.querySelector('line.wire')!).stroke].join(' | '));
      const before = await look();
      const other = scheme === 'light' ? 'dark' : 'light';
      await page.getByRole('button', { name: `Switch to ${other} mode` }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', other);
      const after = await look();
      for (const [i, part] of before.split(' | ').entries()) expect(after.split(' | ')[i], `part ${i}`).not.toBe(part);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', other);
      await expect(page.getByRole('button', { name: `Switch to ${scheme} mode` })).toBeVisible();
      await ctx.close();
    }
  });
});

test.describe('on a phone (AC-15)', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test('hole 7: wires 44 px apart, taps add, a swipe only scrolls, 30 comparators scroll in the box, and the count and board fit', async ({ page }) => {
    await page.goto('/#/hole/7');
    const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(await noSideScroll()).toBe(true);

    // Neighbouring wires at least 44 CSS px apart, and their buttons 44 px.
    const ys: number[] = [];
    for (let w = 1; w <= 8; w++) {
      const b = await boxOf(wire(page, w));
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      ys.push(b.y + b.height / 2);
    }
    for (let w = 1; w < 8; w++) expect(ys[w] - ys[w - 1]).toBeGreaterThanOrEqual(44);

    // Tapping two wires on the board adds a comparator.
    const a = await rowPoint(page, 2, 100);
    const b = await rowPoint(page, 6, 140);
    await page.touchscreen.tap(a.x, a.y);
    await expect(wire(page, 2)).toHaveAttribute('aria-pressed', 'true');
    await page.touchscreen.tap(b.x, b.y);
    expect(await network(page)).toBe('2-6');

    // The failing count and the whole board fit in the viewport at once.
    const count = await boxOf(page.locator('.failing'));
    const board = await boxOf(page.locator('.board'));
    expect(Math.max(count.y + count.height, board.y + board.height) - Math.min(count.y, board.y)).toBeLessThanOrEqual(667);

    // 30 comparators: the board scrolls in its own box, with the newest in view.
    for (let i = 1; i < 30; i++) {
      await wire(page, 1 + (i % 7)).tap();
      await wire(page, 2 + (i % 7)).tap();
    }
    await expect(strokes(page)).toHaveText('30');
    const box = page.locator('.board');
    const sizes = await box.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, left: el.scrollLeft }));
    expect(sizes.sw).toBeGreaterThan(sizes.cw);
    expect(sizes.left).toBeGreaterThan(0);
    const newest = await boxOf(page.locator('[data-comparator]').last());
    const boardBox = await boxOf(box);
    const buttons = await boxOf(page.locator('.wire-buttons'));
    expect(newest.x).toBeGreaterThanOrEqual(buttons.x + buttons.width);
    expect(newest.x + newest.width).toBeLessThanOrEqual(boardBox.x + boardBox.width);
    expect(await noSideScroll()).toBe(true);

    // A horizontal swipe on the board scrolls it, chooses no wire and adds no comparator.
    const start = await rowPoint(page, 4, 0, 0);
    const x0 = boardBox.x + 120;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: start.y }] });
    await touch('touchStart', x0);
    for (let k = 1; k <= 10; k++) await touch('touchMove', x0 + k * 18);
    await touch('touchEnd', x0 + 180);
    await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeLessThan(sizes.left);
    await expect(strokes(page)).toHaveText('30');
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(0);
    expect(await noSideScroll()).toBe(true);
  });
});

test('every request while a hole is played goes to the app itself (AC-17)', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 3: 4 wires');
  for (const [a, b] of FIXTURE_4) {
    await wire(page, a).click();
    await wire(page, b).click();
  }
  await page.getByRole('button', { name: 'Next hole' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 4: 5 wires');
  await clickRow(page, 1);
  await clickRow(page, 3);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: /^Switch to (dark|light) mode$/ }).click();
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How it works');
  await page.goto('/#/hole/9');
  await page.reload();
  const origin = new URL(baseURL!).origin;
  expect(requests.length).toBeGreaterThan(0);
  // data: URLs (the inline favicon) are not requests to a host.
  const elsewhere = requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin);
  expect(elsewhere).toEqual([]);
});

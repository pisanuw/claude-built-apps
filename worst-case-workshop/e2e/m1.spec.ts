/**
 * Milestone 1 in Chromium, on the preview build: AC-1 (the first viewport at 375 x 667 and 1280 x 800), AC-5 (a drag
 * with a mouse, and with a finger at 375 px), AC-6 and AC-7 (press and keys, with the real layout's rows), AC-8 and
 * AC-9 (buttons, Undo, the best and a reload), AC-11 (the theme switch) and AC-16 (the main flow requests nothing
 * outside its own origin).
 */
import { expect, test, type Page } from '@playwright/test';

const cards = (page: Page) => page.getByRole('group', { name: 'Cards' }).getByRole('button');
const card = (page: Page, place: number) => page.locator(`.card[data-place="${place - 1}"]`);
const values = async (page: Page) => (await cards(page).locator('.card-number').allTextContents()).map(Number);
const sorted = Array.from({ length: 20 }, (_, i) => i + 1);
const count = (page: Page) => page.locator('#count');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`AC-1 at ${size.width} x ${size.height}: the sentence, the count and all 20 cards lie inside the first viewport`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Worst Case Workshop');
    const lede = page.getByText('Make quicksort work hard: swap two cards to raise the count. Beat 118.', { exact: true });
    await expect(lede).toBeVisible();
    await expect(count(page)).toHaveText('68 comparisons');
    expect(await values(page)).toEqual(sorted);
    await expect(page.locator('dialog, [role="dialog"]')).toHaveCount(0);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
    const inside = async (box: { x: number; y: number; width: number; height: number } | null, what: string) => {
      expect(box, what).not.toBeNull();
      expect(box!.x, what).toBeGreaterThanOrEqual(0);
      expect(box!.y, what).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, what).toBeLessThanOrEqual(size.width);
      expect(box!.y + box!.height, what).toBeLessThanOrEqual(size.height);
    };
    await inside(await lede.boundingBox(), 'the sentence');
    await inside(await count(page).boundingBox(), 'the count');
    for (let p = 1; p <= 20; p++) await inside(await card(page, p).boundingBox(), `card at place ${p}`);
    // Nothing scrolls sideways, and the cards are at least 44 px each way.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
    const box = await card(page, 1).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const bottom = (await card(page, 20).boundingBox())!;
    test.info().annotations.push({ type: 'measure', description: `${size.width}: last card ends at ${Math.round(bottom.y + bottom.height)} of ${size.height}` });
  });
}

test('AC-5 a mouse drag of card 1 onto card 20 swaps exactly those two; a drag released outside changes nothing', async ({ page }) => {
  const from = (await card(page, 1).boundingBox())!;
  const to = (await card(page, 20).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 5, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  expect(await values(page)).toEqual([20, ...sorted.slice(1, 19), 1]);
  await expect(count(page)).toHaveText('80 comparisons');
  await expect(page.locator('#change')).toHaveText('Up 12');
  await expect(page.locator('.card[aria-pressed="true"]')).toHaveCount(0);

  const c2 = (await card(page, 2).boundingBox())!;
  await page.mouse.move(c2.x + c2.width / 2, c2.y + c2.height / 2);
  await page.mouse.down();
  await page.mouse.move(c2.x + c2.width / 2, 2, { steps: 8 });
  await page.mouse.up();
  expect(await values(page)).toEqual([20, ...sorted.slice(1, 19), 1]);
  await expect(count(page)).toHaveText('80 comparisons');
  await expect(page.locator('.card[aria-pressed="true"]')).toHaveCount(0);
});

test.describe('at 375 px with a touch screen', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('AC-5 a finger drags card 1 onto card 20', async ({ page }) => {
    const from = (await card(page, 1).boundingBox())!;
    const to = (await card(page, 20).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y) }];
    const [x0, y0] = [from.x + from.width / 2, from.y + from.height / 2];
    const [x1, y1] = [to.x + to.width / 2, to.y + to.height / 2];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x0, y0) });
    for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x0 + ((x1 - x0) * k) / 10, y0 + ((y1 - y0) * k) / 10) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(count(page)).toHaveText('80 comparisons');
    expect(await values(page)).toEqual([20, ...sorted.slice(1, 19), 1]);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  // Its own test: in the session's Chromium a tap less than about a second after a touch drag sent through CDP gets
  // no click at all (the page sees pointerdown and pointerup only), whatever the page does (D-15).
  test('AC-6 a tap picks a card, a tap on it again clears the pick, and a tap on a second card swaps', async ({ page }) => {
    await card(page, 3).tap();
    await expect(card(page, 3)).toHaveAttribute('aria-pressed', 'true');
    await card(page, 3).tap();
    await expect(card(page, 3)).toHaveAttribute('aria-pressed', 'false');
    await card(page, 3).tap();
    await card(page, 4).tap();
    expect((await values(page)).slice(2, 4)).toEqual([4, 3]);
    await expect(page.locator('.card[aria-pressed="true"]')).toHaveCount(0);
  });

  test('AC-7 Up and Down move 5 places in the five-a-row layout', async ({ page }) => {
    await card(page, 3).focus();
    await page.keyboard.press('ArrowDown');
    await expect(card(page, 8)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(card(page, 18)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(card(page, 13)).toBeFocused();
  });
});

test('AC-7 keyboard only: one tab stop, arrows (10 a row), Home and End, Enter and Space swap, Escape clears, the swap is said', async ({ page }) => {
  await page.getByRole('button', { name: 'Show it' }).focus();
  await page.keyboard.press('Tab');
  await expect(card(page, 1)).toBeFocused();
  await expect(card(page, 1)).toHaveAccessibleName('Card 1, place 1 of 20');
  await expect(page.getByRole('group', { name: 'Cards' })).toHaveAccessibleDescription(/Left and Right.*Up and Down.*Home and End.*Enter or Space.*Escape/);
  await page.keyboard.press('ArrowLeft');
  await expect(card(page, 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(card(page, 11)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(card(page, 11)).toBeFocused();
  await page.keyboard.press('End');
  await expect(card(page, 20)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(card(page, 20)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(card(page, 1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(card(page, 1)).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await page.keyboard.press('Space');
  expect(await values(page)).toEqual([20, ...sorted.slice(1, 19), 1]);
  await expect(page.locator('#said')).toHaveText('Swapped 1 and 20. 80 comparisons, up 12.');
  await expect(card(page, 20)).toBeFocused();
  await expect(card(page, 20)).toHaveAccessibleName('Card 1, place 20 of 20');
  // One tab stop: Tab leaves the cards for the next button.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sorted' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(card(page, 20)).toBeFocused();
});

test('AC-8 and AC-9: the buttons, Undo, the best, "Show it" and a reload', async ({ page }) => {
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeDisabled();
  await expect(page.getByText('Average shuffle: about 80 · Par, the adversary: 118', { exact: true })).toBeVisible();
  await expect(page.locator('.best-value')).toHaveText('Your best: 68');
  await page.getByRole('button', { name: 'Reversed' }).click();
  await expect(count(page)).toHaveText('75 comparisons');
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  await page.getByRole('button', { name: 'Shuffle' }).click();
  const shuffled = await values(page);
  expect([...shuffled].sort((a, b) => a - b)).toEqual(sorted);
  await page.getByRole('button', { name: 'Sorted' }).click();
  await expect(count(page)).toHaveText('68 comparisons');
  await undo.click();
  expect(await values(page)).toEqual(shuffled);
  await page.getByRole('button', { name: 'Sorted' }).click();
  const best = await page.locator('.best-value').textContent();
  await page.getByRole('button', { name: 'Show it' }).click();
  await expect(page.locator('.best-value')).toHaveText(best!);
  const shown = await values(page);
  await page.reload();
  expect(await values(page)).toEqual(shown);
  await expect(page.locator('.best-value')).toHaveText(best!);
  const stored = await page.evaluate(() => Object.keys(localStorage).sort());
  expect(stored).toEqual(['wcw.best', 'wcw.cards']);
});

test('AC-9 with a value that is not an arrangement, the page starts sorted and works', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('wcw.cards', '[1,1,1]');
    localStorage.setItem('wcw.best', '{oops');
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.reload();
  expect(await values(page)).toEqual(sorted);
  await expect(page.locator('.best-value')).toHaveText('Your best: 68');
  await page.getByRole('button', { name: 'Reversed' }).click();
  await expect(count(page)).toHaveText('75 comparisons');
  expect(errors).toEqual([]);
});

test('AC-11 the switch changes the whole page at once and is remembered; a first visit follows the device', async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const look = () =>
    page.evaluate(() => {
      const s = (el: Element) => getComputedStyle(el);
      const c = document.querySelector('.card')!;
      return { body: s(document.body).backgroundColor, text: s(document.body).color, card: s(c).backgroundColor, border: s(c).borderTopColor };
    });
  const light = await look();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const dark = await look();
  for (const k of Object.keys(light) as (keyof typeof light)[]) expect(dark[k], k).not.toBe(light[k]);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  expect(await look()).toEqual(dark);

  const fresh = await browser.newContext({ colorScheme: 'dark' });
  const p2 = await fresh.newPage();
  await p2.goto('/');
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'dark');
  await fresh.close();
});

test('AC-16 the main flow requests nothing outside its own origin, and About shows "What is stored"', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await page.getByRole('button', { name: 'Reversed' }).click();
  await card(page, 1).click();
  await card(page, 5).click();
  await page.getByRole('button', { name: 'Shuffle' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Show it' }).click();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { name: 'What is stored' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your cards and best in this browser' })).toBeVisible();
  await expect(page.getByText('Supabase stores the counts.', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to the workshop' }).click();
  await expect(count(page)).toBeVisible();
  await page.reload();
  const origin = new URL(baseURL!).origin;
  const outside = requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin);
  expect(requests.length).toBeGreaterThan(2);
  expect(outside).toEqual([]);
});

test('AC-9 two tabs on one device: an earlier tab keeps the higher best and shows it at once (R1.1-1)', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('.best-value')).toHaveText('Your best: 68');
  await page.getByRole('button', { name: 'Reversed' }).click();
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  // The storage event reaches the other tab without a change there.
  await expect(other.locator('.best-value')).toHaveText('Your best: 75');
  await card(other, 1).click();
  await card(other, 2).click();
  await expect(other.locator('.best-value')).toHaveText('Your best: 75');
  await page.reload();
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  await page.getByRole('button', { name: 'Show it' }).click();
  await expect(count(page)).toHaveText('75 comparisons');
  await other.close();
});

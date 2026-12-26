/**
 * Milestone 2 in Chromium, on the preview build: AC-18 (the workings panel), AC-19 (the rungs after a reload), AC-21
 * (Copy link, with the clipboard allowed and refused), AC-22 (opening a link, good and bad), AC-23 (About and the
 * spoiler's button), and the findings carried from milestone 1 with a real mouse and a real second finger (R1.2-1,
 * R1.2-2).
 */
import { expect, test, type Page } from '@playwright/test';

const card = (page: Page, place: number) => page.locator(`.card[data-place="${place - 1}"]`);
const values = async (page: Page) => (await page.locator('.card .card-number').allTextContents()).map(Number);
const count = (page: Page) => page.locator('#count');
const sorted = Array.from({ length: 20 }, (_, i) => i + 1);
const reversed = [...sorted].reverse();
const ADVERSARY = [1, 4, 6, 8, 10, 12, 14, 16, 18, 2, 3, 5, 7, 9, 11, 13, 15, 17, 20, 19];
const ORGAN = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2];
const stored = (page: Page) => page.evaluate(() => ({ cards: localStorage.getItem('wcw.cards'), best: localStorage.getItem('wcw.best') }));

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('AC-18 the workings panel opens on 12 nested rows for sorted cards and follows a change', async ({ page }) => {
  const panel = page.locator('details.workings');
  await expect(panel).not.toHaveAttribute('open', '');
  await expect(panel.locator('.calls')).toBeHidden();
  await page.getByText('Where the comparisons go', { exact: true }).click();
  await expect(panel.locator('li')).toHaveCount(12);
  const first = panel.locator('li').first().locator('> .call');
  await expect(first).toContainText('choosing the pivot 2 + splitting 19 = 21');
  await expect(first).toContainText('9 smaller, 10 larger');
  await expect(first.locator('.pivot')).toHaveText('10');
  // The pivot is boxed: a shape, not a colour alone.
  expect(await first.locator('.pivot').evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe('solid');
  expect(await panel.locator('li li li').count()).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Reversed' }).click();
  await expect(panel).toHaveAttribute('open', '');
  const costs = await panel.locator('.call-cost').allTextContents();
  expect(costs.reduce((t, c) => t + Number(c.match(/= (\d+)$/)![1]), 0)).toBe(75);
});

test('AC-19 the rung and the target line come from the device\'s best and survive a reload', async ({ page }) => {
  await expect(page.locator('#rung')).toHaveText('');
  await page.evaluate((best) => localStorage.setItem('wcw.best', JSON.stringify(best)), ADVERSARY);
  await page.reload();
  await expect(page.locator('#rung')).toHaveText('Par. You matched the adversary.');
  await expect(page.locator('#targets')).toHaveText('Average shuffle: about 80 · Par, the adversary: 118 · The most possible: 127');
  await page.evaluate((best) => localStorage.setItem('wcw.best', JSON.stringify(best)), ORGAN);
  await page.reload();
  await expect(page.locator('#rung')).toHaveText('127: the most this sort can do with 20 cards. Nobody can beat it.');
});

test.describe('AC-21 with the clipboard allowed', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  test('"Copy link" puts <origin>/#/c/ and the numbers on the clipboard and says "Link copied"', async ({ page, baseURL }) => {
    await page.getByRole('button', { name: 'Reversed' }).click();
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.locator('#copy-status')).toHaveText('Link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(baseURL!).origin}/#/c/${reversed.join('.')}`);
  });
});

test('AC-21 with the clipboard refused, the link is shown selected in a text field', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Copy link' }).click();
  const field = page.getByLabel('Link to these cards');
  await expect(field).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(`${new URL(baseURL!).origin}/#/c/${sorted.join('.')}`);
  expect(await field.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd, e.value.length])).toEqual([0, 50 + new URL(baseURL!).origin.length + 5, 50 + new URL(baseURL!).origin.length + 5]);
  await page.getByRole('button', { name: 'Sorted' }).click();
  await page.getByRole('button', { name: 'Reversed' }).click();
  await expect(field).toBeHidden();
});

test('AC-22 a link loads its cards without keeping them; the first swap keeps them and the address becomes #/', async ({ page }) => {
  await page.getByRole('button', { name: 'Reversed' }).click();
  const before = await stored(page);
  await page.goto(`/#/c/${ADVERSARY.join('.')}`);
  expect(await values(page)).toEqual(ADVERSARY);
  await expect(count(page)).toHaveText('118 comparisons');
  await expect(page.locator('#note')).toHaveText('Opened from a link: 118 comparisons. Can you beat it?');
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  expect(await stored(page)).toEqual(before);
  // Another screen and back keeps the cards on screen.
  await page.getByRole('link', { name: 'How it works' }).click();
  await page.getByRole('link', { name: 'Back to the workshop' }).click();
  // The hashchange draws the workshop after the click returns: wait for it before reading the cards.
  await expect(page.locator('#note')).toHaveText('Opened from a link: 118 comparisons. Can you beat it?');
  await expect(page.locator('.card')).toHaveCount(20);
  expect(await values(page)).toEqual(ADVERSARY);
  await page.goto(`/#/c/${ADVERSARY.join('.')}`);
  await card(page, 1).click();
  await card(page, 19).click();
  await expect(count(page)).toHaveText('127 comparisons');
  expect(new URL(page.url()).hash).toBe('#/');
  await expect(page.locator('.best-value')).toHaveText('Your best: 127');
  expect(JSON.parse((await stored(page)).cards!)).toEqual(await values(page));
  await page.reload();
  await expect(count(page)).toHaveText('127 comparisons');
});

test('AC-22 Undo as the first change goes back to the stored cards; a bad link says so and writes no markup', async ({ page }) => {
  await page.getByRole('button', { name: 'Reversed' }).click();
  await page.goto(`/#/c/${ORGAN.join('.')}`);
  await expect(count(page)).toHaveText('127 comparisons');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await values(page)).toEqual(reversed);
  expect(new URL(page.url()).hash).toBe('#/');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/c/%3Cimg%20src=x%20onerror=alert(1)%3E');
  await expect(page.locator('#note')).toHaveText('That link does not hold an arrangement of the 20 cards.');
  expect(await values(page)).toEqual(reversed);
  await expect(page.locator('main img')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('AC-23 About counts the steps, and the spoiler\'s button loads 127 without changing the best; Undo puts back', async ({ page }) => {
  await page.getByRole('button', { name: 'Reversed' }).click();
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { name: 'How it counts' })).toBeVisible();
  await expect(page.getByText(/A Killer Adversary for Quicksort", Software: Practice and Experience 29\(4\), 1999\./)).toBeVisible();
  const button = page.getByRole('button', { name: 'Show an arrangement that does it' });
  await expect(button).toBeHidden();
  await page.getByText('Spoiler: the most possible', { exact: true }).click();
  await expect(page.getByText('22 + 20 + 18 + 16 + 14 + 12 + 10 + 8 + 6 + 1 = 127', { exact: true })).toBeVisible();
  await button.click();
  await expect(count(page)).toHaveText('127 comparisons');
  expect(new URL(page.url()).hash).toBe('#/');
  expect(await values(page)).toEqual(ORGAN);
  await expect(page.locator('.best-value')).toHaveText('Your best: 75');
  await page.getByRole('button', { name: 'Undo' }).click();
  expect(await values(page)).toEqual(reversed);
});

test('R1.2-1 after a mouse drag the arrow keys move from the card dropped on, where the focus is', async ({ page }) => {
  const from = (await card(page, 1).boundingBox())!;
  const to = (await card(page, 20).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(card(page, 20)).toBeFocused();
  await expect(card(page, 20)).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('ArrowLeft');
  await expect(card(page, 19)).toBeFocused();
});

test.describe('at 375 px with a touch screen', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });
  test('R1.2-2 a second finger during a drag leaves no card drawn as dragged and swaps nothing', async ({ page }) => {
    const a = (await card(page, 3).boundingBox())!;
    const b = (await card(page, 8).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const [ax, ay] = [Math.round(a.x + a.width / 2), Math.round(a.y + a.height / 2)];
    const [bx, by] = [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ax, y: ay, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ax + 15, y: ay, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: ax + 30, y: ay, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: ax + 30, y: ay, id: 1 }, { x: bx, y: by, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: bx, y: by, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('.dragging')).toHaveCount(0);
    expect(await values(page)).toEqual(sorted);
  });
});

test('the milestone 2 flow requests nothing outside its own origin', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`/#/c/${ADVERSARY.join('.')}`);
  await page.getByText('Where the comparisons go', { exact: true }).click();
  await card(page, 1).click();
  await card(page, 19).click();
  await page.getByRole('button', { name: 'Copy link' }).click();
  await page.getByRole('link', { name: 'How it works' }).click();
  await page.getByText('Spoiler: the most possible', { exact: true }).click();
  await page.getByRole('button', { name: 'Show an arrangement that does it' }).click();
  await expect(count(page)).toHaveText('127 comparisons');
  const origin = new URL(baseURL!).origin;
  expect(requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin)).toEqual([]);
});

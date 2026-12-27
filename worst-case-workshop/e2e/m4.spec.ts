/**
 * Milestone 4 in Chromium, on the preview build: AC-28 (the size page from the workshop's link, the slider moved by
 * the arrow keys, Home and End, the table and the sentence at every stop) and AC-29 (the chart and the dot plot, both
 * recoloured at once by the theme switch; the table of all sizes for screen readers and print), the page at 375 px,
 * and no request outside the origin.
 */
import { expect, test, type Page } from '@playwright/test';

const ROWS: [string, string[], string][] = [
  ['20 cards', ['20', '68', '81', '118', '127'], '1.7'],
  ['50 cards', ['50', '229', '273', '673', '697'], '2.9'],
  ['100 cards', ['100', '552', '660', '2,598', '2,647'], '4.7'],
  ['200 cards', ['200', '1,297', '1,549', '10,198', '10,297'], '7.9'],
  ['500 cards', ['500', '3,986', '4,617', '62,998', '63,247'], '15.8'],
  ['1,000 cards', ['1,000', '8,963', '10,479', '250,998', '251,497'], '28.0'],
];

const slider = (page: Page) => page.getByRole('slider', { name: 'Size' });
const row = (page: Page) => page.locator('#size-table tbody tr').first().locator('th, td').allTextContents();
const ratio = (page: Page) => page.locator('#ratio');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test('AC-28 the slider moves by the arrow keys through the six stops; the table and the sentence follow', async ({ page }) => {
  await page.getByRole('link', { name: 'What happens with 1,000 cards?' }).click();
  expect(new URL(page.url()).hash).toBe('#/scale');
  await expect(page.getByRole('heading', { name: 'What happens with 1,000 cards?' })).toBeVisible();
  await expect(page.locator('#size-table thead th')).toHaveText(['Cards', 'Sorted', 'Average of 200 shuffles', 'Adversary', 'Most possible']);
  await slider(page).focus();
  for (let i = 0; i < ROWS.length; i++) {
    if (i > 0) await page.keyboard.press('ArrowRight');
    const [text, cells, x] = ROWS[i];
    await expect(slider(page)).toHaveAttribute('aria-valuetext', text);
    await expect(page.locator('#size-value')).toHaveText(text);
    expect(await row(page)).toEqual(cells);
    await expect(ratio(page)).toHaveText(`The adversary costs ${x} times as much as sorted order.`);
  }
  // No wrap past the last stop; Home and End go to the ends; Left goes back one.
  await page.keyboard.press('ArrowRight');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '1,000 cards');
  await page.keyboard.press('ArrowLeft');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '500 cards');
  await page.keyboard.press('Home');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '20 cards');
  expect(await row(page)).toEqual(ROWS[0][1]);
  await page.keyboard.press('End');
  await expect(ratio(page)).toHaveText('The adversary costs 28.0 times as much as sorted order.');
});

test('AC-29 the chart and the dot plot: four series apart by dash, one dot per card, both recoloured by the theme switch', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/#/scale');
  const chart = page.getByRole('img', { name: /Comparisons at each size/ });
  await expect(chart).toBeVisible();
  await expect(page.getByText('At this scale the adversary and the most possible nearly coincide.', { exact: true })).toBeVisible();
  const look = () =>
    page.evaluate(() => {
      const lines = [...document.querySelectorAll('.size-chart g.series')].map((g) => {
        const s = getComputedStyle(g.querySelector('polyline')!);
        return { key: g.getAttribute('data-series'), stroke: s.stroke, dash: s.strokeDasharray, width: s.strokeWidth };
      });
      return { lines, dot: getComputedStyle(document.querySelector('.dot-plot .dot')!).fill, label: getComputedStyle(document.querySelector('.size-chart .axis-label')!).fill };
    });
  const light = await look();
  expect(new Set(light.lines.map((l) => l.dash)).size).toBe(4);
  expect(new Set(light.lines.map((l) => l.stroke)).size).toBe(4);
  expect(light.lines.every((l) => l.width === '2px')).toBe(true);
  expect(light.lines.find((l) => l.key === 'sorted')!.stroke).toBe('rgb(31, 111, 209)');
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const dark = await look();
  expect(dark.lines.find((l) => l.key === 'sorted')!.stroke).toBe('rgb(51, 140, 237)');
  for (let k = 0; k < 4; k++) expect(dark.lines[k].stroke, light.lines[k].key!).not.toBe(light.lines[k].stroke);
  expect(dark.dot).not.toBe(light.dot);
  expect(dark.label).not.toBe(light.label);
  // The dot plot: one dot per card at each stop.
  const plot = page.getByRole('img', { name: /Dot plot of the adversary's arrangement for 20 cards/ });
  await expect(plot.locator('circle.dot')).toHaveCount(20);
  await expect(page.locator('#dot-description')).toHaveText(
    'Place 1 holds 1, places 2 to 9 hold the even numbers 4 to 18, place 10 holds 2, places 11 to 18 hold 3 and the odd numbers to 17, and the last two places hold 20 and 19.',
  );
  await slider(page).focus();
  await page.keyboard.press('End');
  await expect(page.locator('.dot-plot circle.dot')).toHaveCount(1000);
  await expect(page.getByRole('img', { name: /for 1,000 cards/ })).toBeVisible();
});

test('AC-29 the table of all six sizes: read by a screen reader, clipped on screen, printed', async ({ page }) => {
  await page.goto('/#/scale');
  const all = page.getByRole('table', { name: 'Comparisons at every size' });
  await expect(all).toHaveCount(1);
  expect(await all.locator('tbody tr').evaluateAll((rows) => rows.map((r) => [...r.children].map((c) => c.textContent)))).toEqual(ROWS.map((r) => r[1]));
  const box = () => page.locator('.all-sizes-box').evaluate((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]);
  expect(await box()).toEqual([1, 1]);
  await page.emulateMedia({ media: 'print' });
  const [w, h] = await box();
  expect(w).toBeGreaterThan(200);
  expect(h).toBeGreaterThan(100);
});

test.describe('at 375 px', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });
  test('nothing scrolls sideways at any stop, and the slider is at least 44 px high', async ({ page }) => {
    await page.goto('/#/scale');
    const s = (await slider(page).boundingBox())!;
    expect(s.height).toBeGreaterThanOrEqual(44);
    await slider(page).focus();
    for (let i = 0; i < ROWS.length; i++) {
      if (i > 0) await page.keyboard.press('ArrowRight');
      await expect(slider(page)).toHaveAttribute('aria-valuetext', ROWS[i][0]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), ROWS[i][0]).toBeLessThanOrEqual(375);
    }
  });
});

test('the milestone 4 flow requests nothing outside its own origin', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('link', { name: 'What happens with 1,000 cards?' }).click();
  await slider(page).focus();
  await page.keyboard.press('End');
  await expect(ratio(page)).toHaveText('The adversary costs 28.0 times as much as sorted order.');
  await page.getByRole('link', { name: 'Back to the workshop' }).click();
  await expect(page.locator('#count')).toHaveText('68 comparisons');
  const origin = new URL(baseURL!).origin;
  expect(requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin)).toEqual([]);
});

import { expect, test } from '@playwright/test';
import { pickSample } from './start-from';

/**
 * AC-15 in a browser: a first visit follows prefers-color-scheme, a click
 * switches the whole page at once, the choice is remembered, the page works
 * with storage blocked, and the switch is hidden in print.
 */
const theme = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.dataset.theme);
const bodyBg = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('a first visit follows the device, a click switches the page and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  expect(await theme(page)).toBe('dark');
  const darkBg = await bodyBg(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  expect(await theme(page)).toBe('light');
  const lightBg = await bodyBg(page);
  expect(lightBg).not.toBe(darkBg);
  const toggle = page.locator('header hw-theme-toggle').locator('button');
  await expect(toggle).toHaveAccessibleName('Switch to dark mode');
  await toggle.click();
  expect(await theme(page)).toBe('dark');
  expect(await bodyBg(page)).toBe(darkBg);
  await page.reload();
  expect(await theme(page)).toBe('dark');
  await expect(toggle).toHaveAccessibleName('Switch to light mode');
});

test('with storage blocked the page works and the switch still switches it', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  expect(await theme(page)).toBe('light');
  await page.locator('header hw-theme-toggle').locator('button').click();
  expect(await theme(page)).toBe('dark');
  await pickSample(page, 'Arch');
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await page.getByRole('tab', { name: 'Parts', exact: true }).click();
  await expect(page.locator('table.parts')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the switch is hidden in print', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('hw-theme-toggle')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('hw-theme-toggle')).toBeHidden();
});

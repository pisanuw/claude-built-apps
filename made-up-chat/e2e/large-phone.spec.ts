// The picture, large, on a touch-first phone (the "phone" project runs every *phone.spec.ts), at both small sizes, and
// beside sharing and the picture to press and hold.
import { expect, test } from '@playwright/test';
import { dialog, largeTests, pressPicture } from './large';
import { SHARE_STUB, open } from './helpers';

largeTests(375, 667);
largeTests(360, 640);

test('sharing works as before after a look at the large picture: one press, one file', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'ok');
  await open(page);
  await pressPicture(page);
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(dialog(page)).toBeHidden();
  await page.locator('button.pri').tap();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
  await expect(page.locator('.hold')).toBeHidden();
});

test('the picture to press and hold stays as it was, with its download, after a look at the large one', async ({ page }) => {
  await page.addInitScript(SHARE_STUB, 'no-files');
  await open(page);
  await page.locator('button.pri').tap();
  await expect(page.locator('.hold img')).toBeVisible();
  await pressPicture(page);
  await page.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByText('Press and hold the picture to save it.')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download the picture' }).tap()]);
  expect(file.suggestedFilename()).toBe('made-up-chat.png');
  expect(await file.failure()).toBeNull();
});

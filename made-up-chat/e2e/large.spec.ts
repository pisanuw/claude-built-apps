// The picture, large, on a computer, and that the downloaded file is the picture shown large.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { differs, largeTests, pressPicture } from './large';
import { differsFromPreview, open } from './helpers';

largeTests(1280, 800);

test('the large picture and the downloaded file are the same pixels', async ({ page }) => {
  await open(page);
  await pressPicture(page);
  expect(await differs(page)).toBe(0);
  await page.keyboard.press('Escape');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('button.pri').click()]);
  expect(await differsFromPreview(page, readFileSync(await file.path()).toString('base64'))).toBe(0);
});

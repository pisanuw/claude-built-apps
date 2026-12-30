/**
 * Milestone 3 on the preview build (no Supabase values): the sign-in buttons at the right of the top bar say where
 * sign-in works and make no request (AC-48), and `#/me` signed out clears the browser's copy with a new device id
 * (AC-53, R1b.1-3). e2e/m3-live.spec.ts runs the signed-in steps on the live build.
 */
import { expect, test } from '@playwright/test';
import { tapWord, watchErrors } from './helpers';

test('AC-48 in the preview: the two buttons; asking for a code says where sign-in works, with no request off the page', async ({ page, baseURL }) => {
  const errors = watchErrors(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/#/');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  // Google's button does nothing visible here (the template ignores its refusal); the email form says it.
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByLabel('Email for a sign-in code').fill('ann@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(page.locator('.hw-signin-panel')).toContainText('Sign-in works on line-break.hintwise.org, not in this preview.');
  const origin = new URL(baseURL ?? '').origin;
  expect(requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin)).toEqual([]);
  errors.expectNone();
});

test('AC-53 signed out: "Clear it" empties this browser’s progress and gives it a new device id', async ({ page }, info) => {
  await page.goto('/#/level/w1-01');
  await tapWord(page, 3, info.project.name === 'phone');
  const device = await page.evaluate(() => localStorage.getItem('line-break:device') ?? 'none');
  await page.goto('/#/me');
  await expect(page.locator('main')).toContainText('Your progress is kept in this browser.');
  await page.getByRole('button', { name: 'Clear it' }).click();
  await page.getByRole('button', { name: 'Yes, clear it' }).click();
  await expect(page.locator('.me-message')).toHaveText('This browser’s progress is cleared.');
  expect(await page.evaluate(() => localStorage.getItem('line-break:progress'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('line-break:device'))).not.toBe(device);
});

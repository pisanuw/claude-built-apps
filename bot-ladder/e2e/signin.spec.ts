import { expect, test } from '@playwright/test';
import { auth, signIn, USER } from './stubs';

/**
 * AC-24 on the build with the production values: signed out, the top bar has
 * "Sign in with Google" and "Email code" at the right; with sign-in mocked (a
 * stored session, auth.hintwise.org answered by stubs), it shows the person
 * beside "Sign out", and the panel holds "Delete my account".
 */
test.beforeEach(async ({ page }) => {
  await page.route('https://auth.hintwise.org/**', auth);
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
});

test('signed out: two separate buttons at the right of the top bar, after the theme switch', async ({ page }) => {
  await page.goto('/');
  const google = page.getByRole('button', { name: 'Sign in with Google' });
  const email = page.getByRole('button', { name: 'Email code' });
  await expect(google).toBeVisible();
  await expect(email).toBeVisible();
  await expect(google.locator('svg')).toHaveCount(1);
  const [g, e, t, h] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('hw-theme-toggle').boundingBox(), page.locator('header h1').boundingBox()]);
  expect(t!.x).toBeGreaterThan(h!.x + h!.width - 1);
  expect(g!.x).toBeGreaterThan(t!.x);
  expect(e!.x).toBeGreaterThan(g!.x);
  // Practice works signed out (AC-9's promise): Run is there and enabled.
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeEnabled();
});

test('signed in (mocked): the person beside "Sign out", and "Delete my account" in the panel', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  const person = page.locator('#signin .hw-signin-person');
  await expect(person).toContainText(USER.email);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toHaveCount(0);
  await person.click();
  await expect(page.locator('#signin p.hw-signin-user')).toHaveText(`Signed in as ${USER.email}`);
  await expect(page.locator('#signin summary', { hasText: 'Delete my account' })).toBeVisible();
});

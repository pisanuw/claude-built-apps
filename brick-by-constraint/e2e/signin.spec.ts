import { expect, test } from '@playwright/test';
import { auth, signIn, USER } from './stubs';

/**
 * AC-14 on the build with the production values, auth.hintwise.org answered
 * by stubs: signed out, "Sign in with Google" and "Email code" at the right of
 * the top bar after the theme switch, round icon buttons with their full
 * names below 640 px; signed in (a stored session), the person, "Sign out" and
 * "Delete my account". Every request goes to a host of SPEC section 6.
 */
const HOSTS = ['auth.hintwise.org', 'challenges.cloudflare.com'];

test.beforeEach(async ({ page }) => {
  await page.route('https://auth.hintwise.org/**', auth);
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
});

test('signed out: two separate buttons at the right of the top bar, after the theme switch; the conversion works', async ({ page, baseURL }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const google = page.getByRole('button', { name: 'Sign in with Google', exact: true });
  const email = page.getByRole('button', { name: 'Email code', exact: true });
  await expect(google).toBeVisible();
  await expect(email).toBeVisible();
  const [g, e, t, h] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('hw-theme-toggle').boundingBox(), page.locator('header h1').boundingBox()]);
  expect(t!.x).toBeGreaterThan(h!.x + h!.width - 1);
  expect(g!.x).toBeGreaterThan(t!.x);
  expect(e!.x).toBeGreaterThan(g!.x);
  await page.getByRole('button', { name: 'Pyramid', exact: true }).click();
  await page.getByRole('button', { name: 'Make bricks', exact: true }).click();
  await expect(page.locator('#results-status')).toHaveText('Made 10 bricks. Holds together.');
  const own = new URL(baseURL!).host;
  expect([...hosts].filter((x) => x !== own && !HOSTS.includes(x))).toEqual([]);
});

test('below 640 px each is a round icon button with its full accessible name', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  for (const name of ['Sign in with Google', 'Email code']) {
    const b = page.getByRole('button', { name, exact: true });
    await expect(b).toBeVisible();
    const box = (await b.boundingBox())!;
    expect(Math.abs(box.width - box.height)).toBeLessThan(2);
    expect(box.width).toBeGreaterThanOrEqual(40);
    expect(await b.evaluate((el) => getComputedStyle(el).borderRadius)).toMatch(/50%|9999px|\d{2,}px/);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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

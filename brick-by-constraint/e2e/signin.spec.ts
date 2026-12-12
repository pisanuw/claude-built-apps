import { expect, test } from '@playwright/test';
import { auth, signIn, USER } from './stubs';
import { pickSample } from './start-from';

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
  await pickSample(page, 'Pyramid');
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

test("m6's branding check: Google's light theme on the light page and its dark theme on the dark page, with the matching G; the type, padding and shape; the email button as prominent", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [theme, fill, stroke, text, shown] of [
    ['light', 'rgb(255, 255, 255)', 'rgb(116, 119, 117)', 'rgb(31, 31, 31)', '.hw-g-light'],
    ['dark', 'rgb(19, 19, 20)', 'rgb(142, 145, 143)', 'rgb(227, 227, 227)', '.hw-g-dark'],
  ] as const) {
    await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
    await page.goto('/');
    const google = page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true });
    const email = page.locator('#signin').getByRole('button', { name: 'Email code', exact: true });
    const style = await google.evaluate((b) => {
      const s = getComputedStyle(b);
      const logo = b.querySelector('.hw-signin-google-logo') as HTMLElement;
      return { bg: s.backgroundColor, border: s.borderTopColor, width: s.borderTopWidth, color: s.color, size: s.fontSize, line: s.lineHeight, weight: s.fontWeight, left: s.paddingLeft, right: s.paddingRight, gap: getComputedStyle(logo).marginRight, radius: s.borderTopLeftRadius };
    });
    expect(style).toMatchObject({ bg: fill, border: stroke, width: '1px', color: text, size: '14px', line: '20px', weight: '500', left: '12px', right: '12px', gap: '10px' });
    expect(parseFloat(style.radius)).toBeGreaterThanOrEqual(20);
    // The G shown is the one for the page's theme, 20 by 20 px, unmodified (its file's hash is a unit test).
    await expect(google.locator(shown)).toBeVisible();
    await expect(google.locator(shown === '.hw-g-light' ? '.hw-g-dark' : '.hw-g-light')).toBeHidden();
    expect(await google.locator(`${shown} svg`).evaluate((s) => [s.getBoundingClientRect().width, s.getBoundingClientRect().height])).toEqual([20, 20]);
    // "Email code" has the same height, fill, stroke and weight: neither option is more prominent.
    const e = await email.evaluate((b) => { const s = getComputedStyle(b); return { bg: s.backgroundColor, border: s.borderTopColor, weight: s.fontWeight, h: b.getBoundingClientRect().height }; });
    expect(e).toMatchObject({ bg: fill, border: stroke, weight: '500' });
    expect(e.h).toBe((await google.boundingBox())!.height);
    await expect(google).toHaveText('Sign in with Google');
  }
});

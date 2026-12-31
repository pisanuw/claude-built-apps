/**
 * Milestone 7, "Launch text", in a real browser: the About page from Today's link (CR-11, AC-53; its axe, 375 px and
 * hosts checks run with every route in m6.spec.ts), each screen's browser title, and the preview image the build
 * serves (CR-12, AC-54).
 */
import { test, expect } from './fixtures';

test('AC-53: "What is this?" on Today opens About, with the focus on its heading; its Privacy link opens Privacy', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#program-heading')).toBeVisible();
  await page.getByRole('link', { name: 'What is this?' }).click();
  await expect(page.locator('#about-heading')).toBeFocused();
  await expect(page).toHaveTitle('About · Will It Stop?');
  await expect(page.locator('.about')).toContainText('Playing is the only way to get chips');
  await page.getByRole('link', { name: 'The Privacy page' }).click();
  await expect(page.locator('#privacy-heading')).toBeFocused();
  await expect(page).toHaveTitle('Privacy · Will It Stop?');
  await page.goBack();
  await expect(page).toHaveTitle('About · Will It Stop?');
});

test('AC-6 with the new line, at 375 x 667 and 1280 x 720: the link sits on the line, and the buttons stay in the first viewport', async ({ page }) => {
  for (const [width, height] of [
    [375, 667],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const never = page.getByRole('button', { name: 'It never stops', exact: true });
    await expect(never).toBeVisible();
    const [intro, link, button] = await Promise.all([page.locator('main .intro').boundingBox(), page.locator('main .intro a').boundingBox(), never.boundingBox()]);
    expect(link!.y + link!.height, `${width}`).toBeLessThanOrEqual(intro!.y + intro!.height + 1);
    expect(button!.y + button!.height, `${width}`).toBeLessThanOrEqual(height);
  }
});

test('AC-54: the preview image answers 200 as image/png from the build, at the address the tags give (on the app\'s own host here)', async ({ page, request }) => {
  await page.goto('/');
  const image = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toBe('https://will-it-stop.hintwise.org/social.png');
  const res = await request.get(`/${new URL(image!).pathname.slice(1)}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  const png = await res.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  // Nearest case: the tags are the same on any route (a preview never reads the part after "#").
  await page.goto('/#/c/1.1.re0.oxr');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', image!);
  await expect(page).toHaveTitle('A friend’s challenge · Will It Stop?');
});

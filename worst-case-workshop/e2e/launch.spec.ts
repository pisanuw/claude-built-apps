/**
 * The launch release (SPEC CR-3) in Chromium, on the preview build: AC-43 (who the app is for, directly under About's
 * heading, before "How it counts"), AC-33's paragraph after the six rows of "What is stored" (L-1), and AC-44 (the
 * head as served holds the preview tags, and `/og.png` is served as a 1200 by 630 PNG). test/launch.test.ts holds the
 * words to the spec and reads the built dist.
 */
import { expect, test } from '@playwright/test';
import { PRIVACY_SIGN_IN } from '../src/ui/privacy';
import { ABOUT_FOR_WHOM } from '../src/ui/states';

for (const size of [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]) {
  test(`AC-43 and AC-33 at ${size.width} px: who it is for under the heading, and the sign-in paragraph after the rows`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/#/about');
    const heading = page.getByRole('heading', { level: 2, name: 'About' });
    await expect(heading).toBeVisible();
    const forWhom = page.getByText(ABOUT_FOR_WHOM, { exact: true });
    await expect(forWhom).toBeVisible();
    // Directly under the heading, before "How it counts", on screen as in the DOM.
    expect(await forWhom.evaluate((p) => p.previousElementSibling?.textContent)).toBe('About');
    const how = page.getByRole('heading', { name: 'How it counts' });
    const [h, f, c] = await Promise.all([heading.boundingBox(), forWhom.boundingBox(), how.boundingBox()]);
    expect(f!.y).toBeGreaterThan(h!.y);
    expect(c!.y).toBeGreaterThan(f!.y + f!.height - 1);
    // The paragraph is the last thing in "What is stored", after the sixth row.
    const stored = page.locator('section.stored');
    const paragraph = stored.locator('> p');
    await expect(paragraph).toHaveCount(1);
    await expect(paragraph).toHaveText(PRIVACY_SIGN_IN);
    await paragraph.scrollIntoViewIfNeeded();
    await expect(paragraph).toBeVisible();
    expect(await paragraph.evaluate((p) => p === p.parentElement!.lastElementChild && p.previousElementSibling!.querySelector('h4')!.textContent)).toBe(
      'Arrangements saved in this browser',
    );
    // Nothing scrolls sideways (AC-37) with the new text.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
}

test('AC-44: the page as served holds the preview tags, and /og.png is a 1200 by 630 PNG', async ({ page, request }) => {
  const sent = await (await request.get('/')).text();
  const head = sent.slice(0, sent.indexOf('</head>'));
  for (const [attr, key, value] of [
    ['property', 'og:title', 'Worst Case Workshop'],
    ['property', 'og:image', 'https://worst-case-workshop.hintwise.org/og.png'],
    ['property', 'og:url', 'https://worst-case-workshop.hintwise.org/'],
    ['property', 'og:type', 'website'],
    ['name', 'twitter:card', 'summary_large_image'],
  ]) {
    expect(head.split(`${attr}="${key}"`).length - 1, key).toBe(1);
    expect(head).toContain(`<meta ${attr}="${key}" content="${value}"`);
  }
  await page.goto('/');
  const [og, description] = await Promise.all([
    page.locator('meta[property="og:description"]').getAttribute('content'),
    page.locator('meta[name="description"]').getAttribute('content'),
  ]);
  expect(og).toBe(description);
  const png = await request.get('/og.png');
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type']).toBe('image/png');
  const body = await png.body();
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

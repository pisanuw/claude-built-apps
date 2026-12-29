/**
 * Milestone 5 on the preview build (no sign-in): "Copy link to this pattern" with the real clipboard and without one
 * (AC-36), "Challenge a friend" (AC-37), the link preview's image served with the page (AC-38), and the game's events
 * through a stand-in `window.hintwise.track` (AC-39), at a phone's width with no sideways scroll.
 */
import { expect, test, type Page } from '@playwright/test';

const HOME = 'https://two-losing-games.hintwise.org/';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function run(page: Page, pattern: string) {
  await page.getByLabel('Your pattern').fill(pattern);
  await button(page, 'Run').click();
  await expect(page.locator('.result-pattern')).toHaveText(pattern);
}

test.describe('with the clipboard', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('AC-36: the shown run\'s live address is copied, with the seed only when it is not 1, and the page says "Copied."', async ({ page }) => {
    await page.goto('/');
    await expect(button(page, 'Copy link to this pattern')).toBeHidden();
    await run(page, 'ABB');
    await button(page, 'Copy link to this pattern').click();
    await expect(page.locator('.share-pattern .copy-status')).toHaveText('Copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${HOME}#/p/ABB`);
    await page.goto('/#/p/aabb/12');
    await expect(page.locator('.result-pattern')).toHaveText('AABB');
    await button(page, 'Copy link to this pattern').click();
    await expect(page.locator('.share-pattern .copy-status')).toHaveText('Copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${HOME}#/p/AABB/12`);
  });

  test('AC-37: the challenge names the best drift, says each game alone loses, ends with the home address, and holds no pattern', async ({ page }) => {
    await page.goto('/');
    await run(page, 'AAB');
    await run(page, 'ABABB');
    await button(page, 'Challenge a friend').click();
    await expect(page.locator('.share-challenge .copy-status')).toHaveText('Copied.');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain('+65.2 per 1,000 turns');
    expect(text).toContain('each lose chips when played alone');
    expect(text.endsWith(HOME)).toBe(true);
    expect(text).not.toMatch(/\b[AB]{2,20}\b/);
    expect(text.toLowerCase()).not.toContain('ababb');
  });
});

test('AC-36: with no clipboard the link is shown selected, inside the screen at 375 px', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/#/p/AAB/5');
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await button(page, 'Copy link to this pattern').click();
  const box = page.getByRole('textbox', { name: 'Link to this pattern' });
  await expect(box).toBeVisible();
  await expect(box).toHaveValue(`${HOME}#/p/AAB/5`);
  await expect(box).toBeFocused();
  const link = `${HOME}#/p/AAB/5`;
  expect(await box.evaluate((b: HTMLTextAreaElement) => [b.selectionStart, b.selectionEnd])).toEqual([0, link.length]);
  const rect = (await box.boundingBox())!;
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test('AC-38: the page names its preview, and the 1200 x 630 PNG is served with the app', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', `${HOME}og-image.png`);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', HOME);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Two Losing Games');
  const res = await request.get('/og-image.png');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  const png = await res.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});

test("AC-39: A, B, ABB, the reveal and a copied link send only the four events, with no pattern or seed", async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    const w = window as unknown as { hintwise: Record<string, unknown>; sent: unknown[] };
    w.sent = [];
    w.hintwise = { track: (name: string, props?: unknown) => w.sent.push([name, props ?? null]) };
  });
  await page.goto('/');
  await button(page, 'Play game A').click();
  await button(page, 'Play game B').click();
  await button(page, 'Run ABB').first().click();
  await expect(page.locator('.result-pattern')).toHaveText('ABB');
  await button(page, 'Why does that work?').click();
  await button(page, 'Copy link to this pattern').click();
  await expect(page.locator('.share-pattern .copy-status')).toHaveText('Copied.');
  const sent = await page.evaluate(() => (window as unknown as { sent: [string, Record<string, unknown> | null][] }).sent);
  const names = sent.map(([n]) => n);
  expect(names.filter((n) => n === 'pattern_run')).toHaveLength(3);
  expect(names).toContain('goal_solved');
  expect(names).toContain('why_shown');
  expect(new Set(names)).toEqual(new Set(['pattern_run', 'goal_solved', 'why_shown', 'link_copied']));
  expect(sent.find(([n]) => n === 'link_copied')![1]).toEqual({ kind: 'pattern' });
  expect(sent.filter(([n]) => n === 'pattern_run').map(([, p]) => p)).toEqual([
    { length: 1, verdict: 'Sinks' },
    { length: 1, verdict: 'Sinks' },
    { length: 3, verdict: 'Climbs' },
  ]);
  expect(sent.find(([n]) => n === 'goal_solved')![1]).toEqual({ goal: 'G1' });
  for (const [, props] of sent) for (const v of Object.values(props ?? {})) expect(String(v)).not.toMatch(/\b[AB]{1,20}\b|@/);
  // hw-theme.js kept the stand-in and added the theme beside it.
  expect(await page.evaluate(() => typeof (window as unknown as { hintwise: { theme?: unknown } }).hintwise.theme)).toBe('object');
});

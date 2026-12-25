/**
 * Milestone 5b on the build without Supabase env (project "preview"): the two fixture decks of section 4 are seeded
 * into page memory on every load, so a fresh load of their links finds them (AC-67's links, D-126), every mode plays
 * the shared one, and nothing reaches the network.
 */
import { expect, test, type Request } from '@playwright/test';

test.use({ viewport: { width: 375, height: 667 } });

test('section 4 and AC-67: the fixtures on a fresh load; the hidden one and an unknown code; no request leaves the page', async ({ page, baseURL }) => {
  const requests: Request[] = [];
  page.on('request', (r) => requests.push(r));
  await page.goto('/#/d/ember777cake');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sample class deck');
  await expect(page.getByText('12 cards')).toBeVisible();
  await page.getByRole('button', { name: 'Play the imposter game' }).click();
  await expect(page).toHaveURL(/#\/d\/ember777cake\/imposter$/);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByRole('button', { name: 'Show my word' })).toBeVisible();
  await page.goto('/#/d/zebra2345gem');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This deck is under review and cannot be played right now');
  await page.evaluate(() => (location.hash = '#/d/zzzzzzzzzzzz'));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This deck is not here. The link may be wrong, or the owner may have removed it');
  for (const r of requests) expect(new URL(r.url()).host).toBe(new URL(baseURL!).host);
});

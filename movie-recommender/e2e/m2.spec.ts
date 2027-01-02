/**
 * Milestone 2 in Chromium, on the production-values build with every outside request answered by e2e/stand-in.ts:
 * decades and language on the grid, the card's keys, Your ratings with a change and Keep to myself, the sharing switch,
 * "Download my data" as a real download, and "Delete my data". At 375 px in light and dark, no screen scrolls sideways
 * (AC-24's rule, for the new screens), and nothing is requested beyond the own origin and the stand-ins.
 */
import { expect, test, type Page } from '@playwright/test';
import { person, serve, signIn, world } from './stand-in';

const noSideways = async (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const main = (page: Page) => page.locator('main');

for (const theme of ['light', 'dark'] as const) {
  test(`milestone 2's screens at 375 px in ${theme}`, async ({ browser }) => {
    const w = await world();
    const a = await w.add(person('Person A', true));
    const b = await w.add(person('Person B'));
    await w.rest.rpc(a.id, 'start_group', { p_me: a.id });
    const inv = await w.rest.rpc<{ code: string }>(a.id, 'create_invite', { p_me: a.id });
    await w.rest.rpc(b.id, 'accept_invite', { p_me: b.id, p_code: inv.code });
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme, acceptDownloads: true });
    await serve(ctx, w);
    const page = await ctx.newPage();
    await page.goto('/');
    await signIn(page, a);

    // the grid with decades and language
    await expect(page.locator('ul.grid button.poster')).toHaveCount(20);
    await main(page).getByRole('button', { name: '1970s' }).click();
    await expect(main(page).getByText('Films from the 1970s', { exact: false })).toBeVisible();
    await page.getByLabel('Language').selectOption('fr');
    await expect(page.locator('ul.grid button.poster').first()).toBeVisible();
    expect(await noSideways(page)).toBe(true);
    await page.locator('ul.grid button.poster').first().click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();

    // the card: a key press rates
    await page.getByRole('link', { name: /^Rate them/ }).click();
    await expect(page.locator('.rating-card h2')).toBeVisible();
    await expect(page.locator('.rate-buttons kbd').first()).toHaveText('4');
    expect(await noSideways(page)).toBe(true);
    await page.keyboard.press('4');
    await expect(main(page).getByText('Nothing waiting', { exact: false })).toBeVisible();

    // Your ratings: change the rating, keep it to myself
    await page.getByRole('link', { name: 'Lists', exact: true }).click();
    await main(page).getByRole('link', { name: 'Your ratings' }).click();
    await expect(page.locator('li.rating-row')).toHaveCount(1);
    await page.locator('li.rating-row').getByRole('button', { name: 'Liked', exact: true }).click();
    await expect(page.locator('li.rating-row .now strong')).toHaveText('Liked');
    await page.locator('li.rating-row').getByLabel('Keep to myself').check();
    expect(await noSideways(page)).toBe(true);

    // Pair: sharing, download, delete
    await page.getByRole('link', { name: 'Pair', exact: true }).click();
    await page.getByLabel("Put each other's titles first").check();
    await expect(main(page).getByText('On for you. It starts when Person B switches it on too.')).toBeVisible();
    const download = page.waitForEvent('download');
    await main(page).getByRole('button', { name: 'Download my data' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('movie-recommender-my-data.json');
    expect(await noSideways(page)).toBe(true);
    await main(page).getByRole('button', { name: 'Delete my data' }).click();
    await page.getByLabel('Type DELETE to delete your data').fill('DELETE');
    await main(page).locator('.danger-zone').getByRole('button', { name: 'Delete my data' }).click();
    await expect(main(page).getByRole('heading', { name: 'This app is private' })).toBeVisible();
    expect(await noSideways(page)).toBe(true);

    const allowed = new Set([new URL(page.url()).origin, 'https://auth.hintwise.org', 'https://image.tmdb.org', 'https://challenges.cloudflare.com']);
    expect([...w.hosts].filter((h) => !allowed.has(h))).toEqual([]);
    await ctx.close();
  });
}

/**
 * Milestone 3 in Chromium, on the production-values build with every outside request answered by e2e/stand-in.ts and
 * an invented Netflix file: A imports it (Which one?, untick, "Mark as seen"), sees the episodes on the card and
 * presses "We watched this together"; B, in a second browser context, gets "Seen it?", answers Yes and rates by key.
 * At 375 px in light and dark no screen scrolls sideways; the search goes as POSTs with no name in any address; and
 * nothing is requested beyond the own origin and the stand-ins.
 */
import { expect, test, type Page } from '@playwright/test';
import { namedResult } from '../test/fake-tmdb';
import { person, serve, signIn, world } from './stand-in';

const noSideways = async (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const main = (page: Page) => page.locator('main');
const FILE = ['Title,Date', '"Harbour Lights: Season 1: Arrival","3/7/26"', '"Harbour Lights: Season 1: Departure","3/6/26"', '"Harbour Lights: Season 2: Storm","3/5/26"',
  '"The Lantern Keeper","2/1/26"', '"Twin Moons","1/9/26"', '"Nowhere Film","1/2/26"', '" : ","1/1/26"'].join('\n') + '\n';

for (const theme of ['light', 'dark'] as const) {
  test(`milestone 3: import, "We watched this together" and "Seen it?" at 375 px in ${theme}`, async ({ browser }) => {
    const w = await world();
    w.tmdb.search = (media, q) => ({
      'tv|Harbour Lights': [namedResult('tv', 501, 'Harbour Lights', 2011)],
      'movie|The Lantern Keeper': [namedResult('movie', 601, 'The Lantern Keeper', 1997)],
      'movie|Twin Moons': [namedResult('movie', 602, 'Twin Moons', 1984), namedResult('movie', 603, 'Twin Moons', 2019)],
    } as Record<string, unknown[]>)[`${media}|${q}`] ?? [];
    const a = await w.add(person('Person A', true));
    const b = await w.add(person('Person B'));
    await w.rest.rpc(a.id, 'start_group', { p_me: a.id });
    const inv = await w.rest.rpc<{ code: string }>(a.id, 'create_invite', { p_me: a.id });
    await w.rest.rpc(b.id, 'accept_invite', { p_me: b.id, p_code: inv.code });
    const ctxA = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    const ctxB = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    await serve(ctxA, w);
    await serve(ctxB, w);
    const api: { method: string; url: string }[] = [];
    ctxA.on('request', (r) => { if (new URL(r.url()).pathname.startsWith('/api/')) api.push({ method: r.method(), url: r.url() }); });
    const pa = await ctxA.newPage();
    await pa.goto('/');
    await signIn(pa, a);

    // A imports the file: nothing is saved before "Mark as seen"
    await pa.getByRole('link', { name: 'Import', exact: true }).click();
    await expect(main(pa).getByText('Your Netflix file')).toBeVisible();
    expect(await noSideways(pa)).toBe(true);
    await pa.getByLabel('Choose a file').setInputFiles({ name: 'NetflixViewingHistory.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) });
    await expect(main(pa).getByRole('button', { name: 'Mark as seen' })).toBeVisible();
    await expect(pa.locator('.import-summary li')).toHaveText(['7 rows in the file', '1 in films found', '3 in series found', '1 to check', '1 not found', '1 skipped (rows with no title, and any you skip)']);
    expect(await noSideways(pa)).toBe(true);
    await main(pa).getByRole('button', { name: 'Twin Moons (2019) · Film' }).click();
    await main(pa).getByRole('checkbox', { name: /The Lantern Keeper/ }).uncheck();
    expect(Number((await w.rest.su(`select count(*)::int n from app_movie_recommender.marks`))[0].n)).toBe(0);
    await main(pa).getByRole('button', { name: 'Mark as seen' }).click();
    await expect(main(pa).getByText('Marked 2 titles as seen.', { exact: false })).toBeVisible();
    await expect(main(pa).getByRole('link', { name: 'Tap more from well-known titles' })).toBeVisible();

    // the card shows the episodes; A presses "We watched this together"
    await main(pa).getByRole('link', { name: 'Rate them' }).click();
    await main(pa).getByRole('button', { name: 'Series', exact: true }).click();
    await expect(pa.locator('.rating-card h2')).toHaveText('Harbour Lights');
    await expect(main(pa).getByText('You watched 3 episodes')).toBeVisible();
    await main(pa).getByLabel('We watched this together').check();
    await expect(main(pa).getByLabel('We watched this together')).not.toHaveAttribute('aria-disabled', 'true');
    expect(await noSideways(pa)).toBe(true);

    // B is asked "Seen it?", answers Yes and rates by key
    const pb = await ctxB.newPage();
    await pb.goto('/');
    await signIn(pb, b);
    await pb.getByRole('link', { name: /^Rate them/ }).click();
    await main(pb).getByRole('button', { name: 'Series', exact: true }).click();
    await expect(main(pb).getByText('Person A says you watched this together. Seen it?')).toBeVisible();
    expect(await noSideways(pb)).toBe(true);
    await main(pb).getByRole('button', { name: 'Yes, I have seen it' }).click();
    await expect(main(pb).getByRole('button', { name: /^Loved/ })).toBeVisible();
    await pb.keyboard.press('4');
    await expect(main(pb).getByText('Nothing waiting', { exact: false })).toBeVisible();
    expect((await w.rest.su<{ rating: number }>(`select rating from app_movie_recommender.marks where user_id = $1 and tmdb_id = 501`, [b.id]))[0].rating).toBe(4);

    // the search went as POSTs, and no address the page asked for holds a name from the file
    expect(api.filter((r) => new URL(r.url).pathname === '/api/search').every((r) => r.method === 'POST')).toBe(true);
    expect(api.filter((r) => new URL(r.url).pathname === '/api/search').length).toBeGreaterThan(0);
    for (const r of api) expect(decodeURIComponent(r.url)).not.toMatch(/Harbour|Lantern|Twin|Nowhere/);
    const allowed = new Set([new URL(pa.url()).origin, 'https://auth.hintwise.org', 'https://image.tmdb.org', 'https://challenges.cloudflare.com']);
    expect([...w.hosts].filter((h) => !allowed.has(h))).toEqual([]);
    await ctxA.close();
    await ctxB.close();
  });
}

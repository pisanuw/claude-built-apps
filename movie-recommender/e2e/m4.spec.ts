/**
 * Milestone 4 in Chromium, on the production-values build with every outside request answered by e2e/stand-in.ts
 * (made-up TMDB answers, invented titles): A opens Lists, then "New for both", sees what it is doing, then the list
 * with its heading and reasons, and presses "Test my suggestions"; B, in a second browser context, sees the Series
 * tab say how many more series B needs. At 375 px in light and dark no screen scrolls sideways, and nothing is
 * requested beyond the own origin and the stand-ins: no model host (AC-59).
 */
import { expect, test, type Page } from '@playwright/test';
import { person, serve, signIn, world } from './stand-in';

const noSideways = async (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const main = (page: Page) => page.locator('main');

for (const theme of ['light', 'dark'] as const) {
  test(`milestone 4: New for both, its reasons and the test at 375 px in ${theme}`, async ({ browser }) => {
    const w = await world();
    const a = await w.add(person('Person A', true));
    const b = await w.add(person('Person B'));
    await w.rest.rpc(a.id, 'start_group', { p_me: a.id });
    const inv = await w.rest.rpc<{ code: string }>(a.id, 'create_invite', { p_me: a.id });
    await w.rest.rpc(b.id, 'accept_invite', { p_me: b.id, p_code: inv.code });
    // both rated 20 invented films (dramas liked, the rest not); the first recommends a made-up title
    const S = 'app_movie_recommender';
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
      select 'movie', 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990 + g % 10, case when g <= 12 then array[18] else array[99] end,
             case when g <= 12 then g else 1000 + g end, now(), '{}', '{}', case when g = 1 then array[100150] else '{}'::integer[] end, 100, now()
      from generate_series(1, 20) g`);
    for (const p of [a, b])
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, 20) g`, [p.id]);
    const ctxA = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    const ctxB = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    await serve(ctxA, w);
    await serve(ctxB, w);
    const requested: string[] = [];
    for (const ctx of [ctxA, ctxB]) ctx.on('request', (r) => requested.push(r.url()));

    const pa = await ctxA.newPage();
    await pa.goto('/');
    await signIn(pa, a);
    await pa.getByRole('link', { name: 'Lists', exact: true }).click();
    await main(pa).getByRole('link', { name: 'New for both' }).click();
    // it says what it is doing, then lists the suggestions with their reasons
    await expect(main(pa).getByRole('status').first()).toBeVisible();
    await expect(main(pa).getByRole('heading', { level: 2 })).toHaveText('On your past ratings this did better than listing popular titles');
    await expect(pa.locator('ul.suggestions > li')).toHaveCount(30);
    await expect(pa.locator('ul.suggestions > li').first()).toContainText('which you both liked');
    expect(await noSideways(pa)).toBe(true);
    await main(pa).getByRole('button', { name: 'Test my suggestions' }).click();
    await expect(main(pa).getByText('a title you liked scored higher', { exact: false })).toBeVisible();
    await expect(main(pa).getByText('It passes', { exact: false })).toBeVisible();
    expect(await noSideways(pa)).toBe(true);

    // B: no series rated, so the Series tab says how many more B needs
    const pb = await ctxB.newPage();
    await pb.goto('/');
    await signIn(pb, b);
    await pb.goto('/#/new');
    await expect(pb.locator('ul.suggestions > li').first()).toBeVisible();
    await main(pb).getByRole('button', { name: 'Series', exact: true }).click();
    await expect(main(pb).getByText('Rate 10 more series to see suggestions for both of you.')).toBeVisible();
    expect(await noSideways(pb)).toBe(true);

    // AC-59: no model host, and nothing beyond the own origin and the stand-ins
    for (const u of requested) expect(u).not.toMatch(/anthropic|llm-gateway|openai/);
    const allowed = new Set([new URL(pa.url()).origin, 'https://auth.hintwise.org', 'https://image.tmdb.org', 'https://challenges.cloudflare.com']);
    expect([...w.hosts].filter((h) => !allowed.has(h))).toEqual([]);
    await ctxA.close();
    await ctxB.close();
  });
}

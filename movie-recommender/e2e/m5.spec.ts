/**
 * Milestone 5 in Chromium, on the production-values build with every outside request answered by e2e/stand-in.ts
 * (invented titles and people only): A and B, in two browser contexts, each switch on "Share my Loved list" on the
 * Pair page; A opens "Show each other" and sees "Show me" (B's Loved film A has not seen) and "Show Person B" (A's
 * Loved film B has not seen), presses "Want to see" and "Not for me"; B opens "We disagree" and sees the film they
 * rated three steps apart, as a torn stub with both ratings. At 375 px in light and dark no screen scrolls sideways,
 * and nothing is requested beyond the own origin and the stand-ins.
 */
import { expect, test, type Page } from '@playwright/test';
import { person, serve, signIn, world } from './stand-in';

const noSideways = async (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const main = (page: Page) => page.locator('main');

for (const theme of ['light', 'dark'] as const) {
  test(`milestone 5: Share my Loved list, Show each other, Want to see, Not for me and We disagree at 375 px in ${theme}`, async ({ browser }) => {
    const w = await world();
    const a = await w.add(person('Person A', true));
    const b = await w.add(person('Person B'));
    await w.rest.rpc(a.id, 'start_group', { p_me: a.id });
    const inv = await w.rest.rpc<{ code: string }>(a.id, 'create_invite', { p_me: a.id });
    await w.rest.rpc(b.id, 'accept_invite', { p_me: b.id, p_code: inv.code });
    const S = 'app_movie_recommender';
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, details_at)
      select 'movie', 400000 + g, 'Walk Invented ' || g, 'Walk Invented ' || g, 1995, array[18], 100 + g, now(), '{}', '{}', '{}', now() from generate_series(1, 4) g`);
    // B Loved 1 and 2; A Loved 3; both rated 4, three steps apart (A Loved, B Didn't like)
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 400001, true, 4), ($1, 'movie', 400002, true, 4), ($1, 'movie', 400004, true, 1),
      ($2, 'movie', 400003, true, 4), ($2, 'movie', 400004, true, 4)`, [b.id, a.id]);
    const ctxA = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    const ctxB = await browser.newContext({ viewport: { width: 375, height: 740 }, colorScheme: theme });
    await serve(ctxA, w);
    await serve(ctxB, w);
    const requested: string[] = [];
    for (const ctx of [ctxA, ctxB]) ctx.on('request', (r) => requested.push(r.url()));

    // both switch it on, on the Pair page
    const pa = await ctxA.newPage();
    await pa.goto('/');
    await signIn(pa, a);
    const pb = await ctxB.newPage();
    await pb.goto('/');
    await signIn(pb, b);
    for (const [pg, other] of [[pa, 'Person B'], [pb, 'Person A']] as const) {
      await pg.getByRole('link', { name: 'Pair', exact: true }).click();
      await expect(main(pg).getByText(`${other} will see titles you rated Loved that they have not seen`, { exact: false })).toBeVisible();
      await main(pg).getByRole('checkbox', { name: 'Share my Loved list' }).check();
      await expect(main(pg).getByRole('checkbox', { name: 'Share my Loved list' })).toBeChecked();
      expect(await noSideways(pg)).toBe(true);
    }

    // A: Show each other
    await pa.getByRole('link', { name: 'Lists', exact: true }).click();
    await main(pa).getByRole('link', { name: 'Show each other' }).click();
    await expect(main(pa).getByRole('heading', { name: 'Show me' })).toBeVisible();
    await expect(main(pa).getByRole('heading', { name: 'Show Person B' })).toBeVisible();
    const showMe = main(pa).locator('[data-key="show-me"] > li');
    await expect(showMe).toHaveCount(2);
    // by A's score (the same here), then votes
    await expect(showMe).toHaveText([/Walk Invented 2/, /Walk Invented 1/]);
    await expect(main(pa).locator('[data-key="show-them"] > li')).toHaveText([/Walk Invented 3/]);
    expect(await noSideways(pa)).toBe(true);
    // Want to see: a badge; Not for me: marked, with how to take it back
    await showMe.first().getByRole('button', { name: 'Want to see' }).click();
    await expect(showMe.first().getByRole('button', { name: 'Want to see' })).toHaveAttribute('aria-pressed', 'true');
    await expect(showMe.first().locator('.want-badge')).toBeVisible();
    await showMe.nth(1).getByRole('button', { name: 'Not for me' }).click();
    await expect(showMe.nth(1).getByRole('button', { name: 'Not for me' })).toHaveAttribute('aria-pressed', 'true');
    await expect(showMe.nth(1)).toContainText('Press "Not for me" again to take it back.');
    expect(await noSideways(pa)).toBe(true);
    // read again: the "Not for me" title has left; the "Want to see" badge stays
    await main(pa).getByRole('link', { name: 'Both liked' }).click();
    await main(pa).getByRole('link', { name: 'Show each other' }).click();
    await expect(showMe).toHaveCount(1);
    await expect(showMe.first().locator('.want-badge')).toBeVisible();
    // CR-44: A watched it: "Seen it", then "Rate it" opens the card where it waits
    await showMe.first().getByRole('button', { name: 'Seen it' }).click();
    await expect(showMe.first()).toContainText('Marked seen. It waits for your rating on Rate');
    expect(await noSideways(pa)).toBe(true);
    await showMe.first().getByRole('link', { name: 'Rate it' }).click();
    await expect(main(pa).locator('.rating-card h2')).toHaveText('Walk Invented 2');
    await main(pa).getByRole('button', { name: /^Loved/ }).click();
    await pa.getByRole('link', { name: 'Lists', exact: true }).click();
    await main(pa).getByRole('link', { name: 'Show each other' }).click();
    await expect(main(pa).locator('[data-key="show-me-empty"]')).toBeVisible();

    // B: We disagree, as a torn stub with both ratings
    await pb.getByRole('link', { name: 'Lists', exact: true }).click();
    await main(pb).getByRole('link', { name: 'We disagree' }).click();
    const stubs = main(pb).locator('[data-key="disagree-list"] > li');
    await expect(stubs).toHaveCount(1);
    await expect(stubs.first()).toContainText('Walk Invented 4');
    await expect(stubs.first().locator('.mine .what')).toHaveText("Didn't like");
    await expect(stubs.first().locator('.theirs .who')).toHaveText('Person A');
    await expect(stubs.first().locator('.theirs .what')).toHaveText('Loved');
    expect(await noSideways(pb)).toBe(true);

    // nothing beyond the own origin and the stand-ins; no model host
    for (const u of requested) expect(u).not.toMatch(/anthropic|llm-gateway|openai/);
    const allowed = new Set([new URL(pa.url()).origin, 'https://auth.hintwise.org', 'https://image.tmdb.org', 'https://challenges.cloudflare.com']);
    expect([...w.hosts].filter((h) => !allowed.has(h))).toEqual([]);
    await ctxA.close();
    await ctxB.close();
  });
}

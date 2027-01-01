/**
 * Milestone 1 in Chromium, on the build with the production values (playwright.config.ts), every outside request
 * answered by e2e/stand-in.ts. The main flow with two people in two browser contexts on one back end (SPEC.md section
 * 4: A starts the pair and invites, B opens the link, signs in and accepts, each taps and rates, and both open Both
 * liked), requesting nothing but the page's own origin and the stand-ins; then AC-24: no sideways scrolling at 320,
 * 360 and 375 px for the sign-in panels, and at 375 px for the main flow, in light and dark; the theme switch in the
 * header; Google's dark values and the dark panel; the stub's perforation clear of the title line.
 */
import { expect, test, type Page } from '@playwright/test';
import { person, serve, signIn, world, type World } from './stand-in';

const noSideways = async (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const insideScreen = async (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= window.innerWidth && r.width > 0;
  });
const main = (page: Page) => page.locator('main');

test.describe('the main flow, two people', () => {
  test('invite, accept, tap, rate and Both liked; only the own origin and the stand-ins', async ({ browser }) => {
    const w: World = await world();
    const a = await w.add(person('Person A', true));
    const b = await w.add(person('Person B'));
    const ctxA = await browser.newContext({ viewport: { width: 375, height: 740 } });
    const ctxB = await browser.newContext({ viewport: { width: 375, height: 740 } });
    await serve(ctxA, w);
    await serve(ctxB, w);
    const pa = await ctxA.newPage();
    const pb = await ctxB.newPage();

    // A, signed out, then signed in: Start your pair, Invite
    await pa.goto('/');
    await expect(main(pa).getByRole('heading', { name: 'What have you both liked?' })).toBeVisible();
    await expect(main(pa).getByText('Sample', { exact: true })).toBeVisible();
    expect(await noSideways(pa)).toBe(true);
    await signIn(pa, a);
    await main(pa).getByRole('button', { name: 'Start your pair', exact: true }).click();
    await main(pa).getByRole('button', { name: 'Invite', exact: true }).click();
    const link = await main(pa).locator('.invite-link').inputValue();
    expect(link).toMatch(/#invite=[0-9a-f]{24}$/);
    expect(await noSideways(pa)).toBe(true);

    // B opens the link signed out: the code leaves the address bar; B signs in and accepts
    await pb.goto(new URL(link).hash ? `/${new URL(link).hash}` : '/');
    await expect(main(pb).getByText('You have an invitation. Sign in to accept it.')).toBeVisible();
    expect(new URL(pb.url()).hash).toBe('');
    await signIn(pb, b);
    await expect(main(pb).getByRole('heading', { name: 'Person A invites you' })).toBeVisible();
    expect(await noSideways(pb)).toBe(true);
    await main(pb).getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(main(pb).getByRole('heading', { name: 'Tap what you have seen' })).toBeVisible();

    // each taps films 1 and 2 (A also 3) and presses Next
    for (const [page, n] of [[pa, 3], [pb, 2]] as const) {
      if (page === pa) await page.getByRole('link', { name: 'Rate', exact: true }).click();
      const grid = page.locator('ul.grid button.poster');
      await expect(grid).toHaveCount(20);
      for (let i = 0; i < n; i++) {
        await grid.nth(i).click();
        await expect(grid.nth(i)).toHaveAttribute('aria-pressed', 'true');
      }
      expect(await noSideways(page)).toBe(true);
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(grid.first().locator('.poster-name')).toHaveText(/Invented Film 0021/);
    }

    // each rates on the card: A Loved 1, Liked 2, It was OK 3; B Liked 1, Loved 2
    const rateAll = async (page: Page, labels: string[]) => {
      await page.getByRole('link', { name: /^Rate them/ }).click();
      for (const label of labels) {
        const name = await page.locator('.rating-card h2').textContent();
        await page.locator('.rating-card').getByRole('button', { name: label, exact: true }).click();
        await expect(page.locator('.rating-card h2, main p')).not.toHaveText([name ?? '']);
      }
      await expect(main(page).getByText('Nothing waiting. Tap more titles you have seen.')).toBeVisible();
      expect(await noSideways(page)).toBe(true);
    };
    await rateAll(pa, ['Loved', 'Liked', 'It was OK']);
    await rateAll(pb, ['Liked', 'Loved']);

    // Both liked, each from their side
    for (const [page, other, rows] of [[pa, 'Person B', [['Invented Film 0001', 'Loved', 'Liked'], ['Invented Film 0002', 'Liked', 'Loved']]], [pb, 'Person A', [['Invented Film 0001', 'Liked', 'Loved'], ['Invented Film 0002', 'Loved', 'Liked']]]] as const) {
      await page.getByRole('link', { name: 'Lists', exact: true }).click();
      const stubs = page.locator('ul.stubs li.stub:not(.placeholder)');
      await expect(stubs).toHaveCount(2);
      const got = await stubs.evaluateAll((lis) => lis.map((li) => [li.querySelector('.stub-name')!.textContent, li.querySelector('.mine .what')!.textContent, li.querySelector('.theirs .what')!.textContent]));
      expect(got.sort()).toEqual(rows.map((r) => [...r]).sort());
      await expect(stubs.first().locator('.theirs .who')).toHaveText(other);
      expect(await noSideways(page)).toBe(true);
    }

    // nothing reached any host but the page's own origin and the stand-ins' hosts (all answered in this process)
    const allowed = new Set([new URL(pa.url()).origin, 'https://auth.hintwise.org', 'https://image.tmdb.org']);
    expect([...w.hosts].filter((h) => !allowed.has(h))).toEqual([]);
    await ctxA.close();
    await ctxB.close();
  });
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`AC-24 in ${theme}`, () => {
    for (const width of [320, 360, 375]) {
      test(`the sign-in panels lie inside the screen at ${width} px`, async ({ browser }) => {
        const w = await world();
        const a = await w.add(person('Person A'));
        const ctx = await browser.newContext({ viewport: { width, height: 700 }, colorScheme: theme });
        await serve(ctx, w);
        const page = await ctx.newPage();
        await page.goto('/');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.locator('header hw-theme-toggle')).toBeVisible();
        // the email panel with its code box
        await page.locator('.hw-signin-magic').click();
        await page.getByLabel('Email for a sign-in code', { exact: true }).fill('person.a@example.com');
        await page.locator('.hw-signin-panel').getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
        await expect(page.getByLabel('Sign-in code', { exact: true })).toBeVisible();
        expect(await insideScreen(page, '.hw-signin-panel')).toBe(true);
        expect(await noSideways(page)).toBe(true);
        // the signed-in panel with "Delete my account"
        await signIn(page, a);
        await expect(main(page).getByRole('heading', { name: 'This app is private' })).toBeVisible();
        await page.locator('.hw-signin-person').click();
        const del = page.locator('.hw-signin-panel summary', { hasText: 'Delete my account' });
        await expect(del).toBeVisible();
        await del.click(); // opened, with its box for the word DELETE
        await expect(page.locator('.hw-signin-panel .hw-account-delete input')).toBeVisible();
        expect(await insideScreen(page, '.hw-signin-panel')).toBe(true);
        expect(await noSideways(page)).toBe(true);
        if (theme === 'dark') {
          const panelBg = await page.locator('.hw-signin-panel').evaluate((el) => getComputedStyle(el).backgroundColor);
          expect(panelBg).toBe('rgb(33, 31, 28)');
        }
        await ctx.close();
      });
    }

    test('the main flow has no sideways scrolling at 375 px, and the Google button has the theme\'s values', async ({ browser }) => {
      const w = await world();
      const a = await w.add(person('Person A', true));
      const b = await w.add(person('Person B'));
      await w.rest.rpc(a.id, 'start_group', { p_me: a.id });
      const inv = await w.rest.rpc<{ code: string }>(a.id, 'create_invite', { p_me: a.id });
      const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, colorScheme: theme });
      await serve(ctx, w);
      const page = await ctx.newPage();
      await page.goto(`/#invite=${inv.code}`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      // the stub's perforation sits below the title line, never on its text (Manager's m1 observation 1)
      const clear = await page.locator('.sample li.stub').first().evaluate((li) => {
        const title = li.querySelector('.stub-title')!.getBoundingClientRect();
        const mine = li.querySelector('.stub-half.mine')!;
        return mine.getBoundingClientRect().top + parseFloat(getComputedStyle(mine, '::before').top) - title.bottom;
      });
      expect(clear).toBeGreaterThanOrEqual(0);
      const g = page.locator('.hw-signin-google');
      const style = await g.evaluate((el) => {
        const s = getComputedStyle(el);
        const square = el.querySelector('svg > path');
        return { bg: s.backgroundColor, border: s.borderTopColor, color: s.color, gFill: square ? getComputedStyle(square).fill : '' };
      });
      expect(style).toEqual(theme === 'dark'
        ? { bg: 'rgb(19, 19, 20)', border: 'rgb(142, 145, 143)', color: 'rgb(227, 227, 227)', gFill: 'rgb(19, 19, 20)' }
        : { bg: 'rgb(255, 255, 255)', border: 'rgb(116, 119, 117)', color: 'rgb(31, 31, 31)', gFill: 'rgb(255, 255, 255)' });
      expect(await noSideways(page)).toBe(true);
      await signIn(page, b);
      await expect(main(page).getByRole('heading', { name: 'Person A invites you' })).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      await main(page).getByRole('button', { name: 'Accept', exact: true }).click();
      await expect(page.locator('ul.grid button.poster')).toHaveCount(20);
      expect(await noSideways(page)).toBe(true);
      await page.locator('ul.grid button.poster').first().click();
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await page.getByRole('link', { name: /^Rate them/ }).click();
      await expect(page.locator('.rating-card h2')).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      await page.getByRole('link', { name: 'Lists', exact: true }).click();
      await expect(main(page).getByText('Nothing yet.', { exact: false })).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      await page.getByRole('link', { name: 'About', exact: true }).click();
      await expect(main(page).getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.')).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      // the switch flips the page
      await page.locator('header hw-theme-toggle').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'dark' ? 'light' : 'dark');
      await ctx.close();
    });
  });
}

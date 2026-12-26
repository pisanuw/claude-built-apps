/**
 * Milestone 2 in a real browser (`vite preview`, no Supabase env): the address (AC-16), the list kept across a reload
 * and with storage blocked (AC-20, AC-21), the goals (AC-23), About (AC-41, S2-6), and the "Why does that work?"
 * button with what is in view at 375 x 667 and 1280 x 800, the numbers open too (AC-53, AC-54).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const SIZES = [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
] as const;
const SECRET = /multiple of 3|(?<![\d.])9\.5%|74\.5%|mod 3|remainder|divided by 3/i;

async function inView(page: Page, loc: Locator, what: string) {
  const box = await loc.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${what} has a box`).not.toBeNull();
  expect(box!.y, `${what}: top ${box!.y}`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${what}: bottom ${box!.y + box!.height} of ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
}
const verdict = (page: Page) => page.locator('.result .verdict');
const chart = (page: Page) => page.locator('.chart-svg');
const why = (page: Page) => page.getByRole('button', { name: 'Why does that work?' });

for (const size of SIZES) {
  test.describe(`at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('AC-53, AC-54: after each climb the button is in view with the verdict and the chart; a press moves to the heading', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Play game A' }).click();
      await expect(why(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'Play game B' }).click();
      await expect(why(page)).toHaveCount(0);
      const runABB = page.getByRole('button', { name: 'Run ABB' }).first();
      await inView(page, runABB, 'Run ABB before the press');
      await runABB.click();
      await expect(verdict(page)).toHaveText('Climbs');
      await inView(page, why(page), 'the button after Run ABB');
      await inView(page, verdict(page), 'the verdict after Run ABB');
      await inView(page, chart(page), 'the chart after Run ABB');
      await expect(page.locator('.result[role="status"]')).toContainText('Why does that work?');
      const hash = await page.evaluate(() => location.hash);
      await why(page).click();
      const heading = page.getByRole('heading', { name: 'Why does that work?' });
      await expect(heading).toBeFocused();
      await inView(page, heading, 'the heading after the press');
      expect(await page.evaluate(() => location.hash)).toBe(hash);
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
    });

    test('AC-53 with the numbers open: a climb from the box keeps the button, the verdict and the chart in view; Enter and Space press it', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Play game A' }).click();
      await page.getByRole('button', { name: 'Show the numbers' }).click();
      await expect(page.locator('.chart table')).toBeVisible();
      const box = page.getByLabel('Your pattern');
      const run = page.getByRole('button', { name: 'Run', exact: true });
      for (const p of ['AAB', 'AABBAB', 'ABABBABABBABABBABBAB']) {
        await run.scrollIntoViewIfNeeded();
        await inView(page, run, `Run before ${p}`);
        await box.fill(p);
        await run.click();
        await expect(page.locator('.result-pattern')).toHaveText(p);
        await expect(verdict(page)).toHaveText('Climbs');
        await inView(page, why(page), `the button of ${p}`);
        await inView(page, verdict(page), `the verdict of ${p}`);
        await inView(page, chart(page), `the chart of ${p}`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      }
      const heading = page.getByRole('heading', { name: 'Why does that work?' });
      await why(page).focus();
      await page.keyboard.press('Enter');
      await expect(heading).toBeFocused();
      await inView(page, heading, 'the heading after Enter');
      await why(page).scrollIntoViewIfNeeded();
      await why(page).focus();
      await page.keyboard.press('Space');
      await expect(heading).toBeFocused();
      await inView(page, heading, 'the heading after Space');
      await expect(page.locator('.result-pattern')).toHaveText('ABABBABABBABABBABBAB');
    });

    test('AC-54 under reduced motion the move is instant', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/#/p/ABB');
      await expect(verdict(page)).toHaveText('Climbs');
      await why(page).click();
      // Read in the same task as nothing else: the heading is already in view, with no animation frame in between.
      const top = await page.evaluate(() => {
        (document.querySelector('.why-button') as HTMLButtonElement).click();
        return document.getElementById('why-heading')!.getBoundingClientRect().top;
      });
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(size.height);
    });
  });
}

test('AC-16 a pattern from its address, in capitals, with its seed; a bad link shows the message', async ({ page }) => {
  await page.goto('/#/p/aab/42');
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await expect(page).toHaveURL(/#\/p\/AAB\/42$/);
  await expect(page.getByLabel('Your pattern')).toHaveValue('AAB');
  const first = await page.locator('.result-average').textContent();
  await page.goto('/#/p/AAB');
  await page.reload();
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  await expect(page).toHaveURL(/#\/p\/AAB$/);
  expect(await page.locator('.result-average').textContent()).not.toBe(first);
  await page.getByRole('button', { name: 'Play game B' }).click();
  await expect(page).toHaveURL(/#\/p\/B$/);
  for (const bad of ['/#/p/ABC', '/#/p/ABB/0', `/#/p/${'A'.repeat(21)}`]) {
    await page.goto('/');
    await page.goto(bad);
    await expect(page.getByRole('alert').filter({ hasText: "That link's pattern is not valid." })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Play game A' })).toBeVisible();
    await expect(page.locator('.result-pattern')).toHaveCount(0);
  }
});

test('AC-20, AC-21, AC-23: the list and the goals survive a reload; Remove; the goals mark and unmark', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Nothing yet. Play game A to start.')).toBeVisible();
  const box = page.getByLabel('Your pattern');
  for (const p of ['ABB', 'BAB', 'AAB']) {
    await box.fill(p);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('.result-pattern')).toHaveText(p);
    if (p === 'BAB') await expect(page.locator('.result')).toContainText('Same strategy as ABB');
  }
  await expect(page.locator('.tried-list li')).toHaveCount(2);
  await expect(page.locator('.goal-count')).toHaveText('2 of 6 solved');
  await page.reload();
  await expect(page.locator('.tried-list li')).toHaveCount(2);
  await expect(page.locator('.tried-list li').first()).toContainText('ABB');
  await expect(page.locator('.goal-count')).toHaveText('2 of 6 solved');
  await expect(page.getByRole('heading', { name: 'Why does that work?' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('two-losing-games.patterns'))).toBe('["ABB","AAB"]');
  const remove = page.getByRole('button', { name: 'Remove AAB' });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#list-heading')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tried-list li')).toHaveCount(1);
  await expect(page.locator('.list-status')).toHaveText('Removed AAB. One goal is open again.');
  await expect(page.locator('.goal-count')).toHaveText('1 of 6 solved');
  await page.getByRole('button', { name: 'Hint: Use more A than B, and still climb' }).click();
  await expect(page.getByText('Game A can take most of the turns, as long as game B still gets a regular one.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('AC-21 with localStorage blocked the game works, keeps the list for the page and says so', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.getByText('This browser is not keeping your list; it goes when you close the page.')).toBeVisible();
  await page.getByRole('button', { name: 'Play game A' }).click();
  await expect(page.locator('.verdict')).toHaveText('Sinks');
  await expect(page.locator('.tried-list li')).toHaveCount(1);
});

test('AC-41 and S2-6: About says what is stored and what is exact, keeps B\'s secret, and goes back to the game', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play game A' }).click();
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/#\/about$/);
  const heading = page.getByRole('heading', { name: 'About Two Losing Games' });
  await expect(heading).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play game A' })).toBeHidden();
  const text = await page.locator('main').innerText();
  expect(text).toContain('The patterns you tried.');
  expect(text).toContain('Visit counts.');
  expect(text).toContain("Netlify serves this page, Cloudflare handles its address, and visits are counted without cookies in HintWise's database at Supabase.");
  expect(text).toContain('worked out from the games\' rules, not from a simulation');
  expect(text).not.toMatch(SECRET);
  expect(text).not.toMatch(/sign in|account/i);
  await expect(page.locator('main h1, main [role="heading"][aria-level="1"]')).toHaveCount(0);
  await expect(page.locator('h1')).toHaveCount(1);
  await page.getByRole('link', { name: 'Back to the game' }).click();
  await expect(page.getByRole('button', { name: 'Play game A' })).toBeVisible();
  await expect(page.locator('.result-pattern')).toHaveText('A');
});

test('R2.1-1 a removed pattern stays removed after a reload, after About and Back, and in a reopened tab', async ({ page, context }) => {
  await page.goto('/');
  const box = page.getByLabel('Your pattern');
  const run = page.getByRole('button', { name: 'Run', exact: true });
  const stored = () => page.evaluate(() => localStorage.getItem('two-losing-games.patterns'));
  for (const p of ['A', 'B', 'ABB']) {
    await box.fill(p);
    await run.click();
    await expect(page.locator('.result-pattern')).toHaveText(p);
  }
  await expect(page).toHaveURL(/#\/p\/ABB$/);
  await page.getByRole('button', { name: 'Remove ABB' }).click();
  await expect(page).not.toHaveURL(/#/);
  // (a) a reload
  await page.reload();
  await expect(page.locator('.tried-list li')).toHaveCount(2);
  expect(await stored()).toBe('["A","B"]');
  await expect(page.locator('.goal-count')).toHaveText('0 of 6 solved');
  // (b) About, then Back
  await box.fill('BAB');
  await run.click();
  await expect(page).toHaveURL(/#\/p\/BAB$/);
  await page.getByRole('button', { name: 'Remove ABB' }).click();
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page).toHaveURL(/#\/about$/);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Play game A' })).toBeVisible();
  expect(await stored()).toBe('["A","B"]');
  await expect(page.locator('.goal-count')).toHaveText('0 of 6 solved');
  // (c) the tab closed and its address opened again
  const address = page.url();
  await page.close();
  const again = await context.newPage();
  await again.goto(address);
  await expect(again.locator('.tried-list li')).toHaveCount(2);
  expect(await again.evaluate(() => localStorage.getItem('two-losing-games.patterns'))).toBe('["A","B"]');
  // The nearest case: removing another pattern keeps the address, and a reload shows that run.
  await again.getByLabel('Your pattern').fill('AAB');
  await again.getByRole('button', { name: 'Run', exact: true }).click();
  await again.getByRole('button', { name: 'Remove A', exact: true }).click();
  await expect(again).toHaveURL(/#\/p\/AAB$/);
  await again.reload();
  await expect(again.locator('.result-pattern')).toHaveText('AAB');
});

test("R2.1-2 two tabs: Manager's case, and a Remove in one tab is not undone by the other", async ({ context }) => {
  const one = await context.newPage();
  const two = await context.newPage();
  await one.goto('/');
  await two.goto('/');
  const runIn = async (page: typeof one, p: string) => {
    await page.getByLabel('Your pattern').fill(p);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('.result-pattern')).toHaveText(p);
  };
  for (const p of ['A', 'B', 'ABB']) await runIn(one, p);
  await two.goto('/#/p/ABABB');
  await expect(two.locator('.result-pattern')).toHaveText('ABABB');
  await runIn(one, 'AAB');
  const stored = () => one.evaluate(() => JSON.parse(localStorage.getItem('two-losing-games.patterns') ?? '[]') as string[]);
  expect((await stored()).sort()).toEqual(['A', 'AAB', 'ABABB', 'ABB', 'B']);
  // The other tab follows by the storage event.
  await expect(two.locator('.tried-list li')).toHaveCount(5);
  await expect(two.locator('.goal-count')).toHaveText('4 of 6 solved');
  await one.getByRole('button', { name: 'Remove AAB' }).click();
  await expect(two.locator('.tried-list li')).toHaveCount(4);
  await runIn(two, 'AABB');
  expect((await stored()).sort()).toEqual(['A', 'AABB', 'ABABB', 'ABB', 'B']);
  await expect(one.locator('.tried-list li')).toHaveCount(5);
});

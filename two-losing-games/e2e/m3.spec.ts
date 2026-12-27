/**
 * Milestone 3 in a real browser (`vite preview`, no Supabase env), at 375 x 667 and 1280 x 800: the step-by-step player
 * (AC-13, AC-15), the player who sees the dial (AC-14) and with the reveal opened on load (S2-5), "New luck" (AC-17)
 * and the single players (AC-18). Each press leaves what it changed in view, and nothing scrolls sideways.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const SIZES = [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
] as const;

async function inView(page: Page, loc: Locator, what: string) {
  const box = await loc.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${what} has a box`).not.toBeNull();
  expect(box!.y, `${what}: top ${box!.y}`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${what}: bottom ${box!.y + box!.height} of ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
}
const noSideways = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const runABB = async (page: Page) => {
  await page.goto('/');
  await button(page, 'Play game A').click();
  await button(page, 'Play game B').click();
  await button(page, 'Run ABB').click();
  await expect(page.locator('.result .verdict')).toHaveText('Climbs');
};

for (const size of SIZES) {
  test.describe(`at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('AC-13, AC-15: the step-by-step player tosses, says each toss in its status region and counts the hand turns', async ({ page }) => {
      await runABB(page);
      const status = page.locator('.step-status[role="status"]');
      const counts = page.locator('.step-counts');
      await expect(page.locator('.following')).toHaveText('"Next turn" follows ABB.');
      await expect(page.locator('.dial-caption')).toContainText('At 100 chips it points to 1.');
      const next = button(page, 'Next turn');
      await next.scrollIntoViewIfNeeded();
      await next.click();
      await expect(status).toHaveText(/^Turn 1: game A's coin \(wins 49\.5%\)\. (Win\. Chips: 101\. Dial: 2|Lose\. Chips: 99\. Dial: 0)\.$/);
      await inView(page, next, 'Next turn after its press');
      await inView(page, status, 'the status line after Next turn');
      await button(page, 'Toss B').click();
      await expect(status).toHaveText(/^Turn 2: game B's (good coin \(wins 74\.5%\)|bad coin \(wins 9\.5%\))\. (Win|Lose)\. Chips: \d+\. Dial: [012]\.$/);
      await button(page, 'Toss A').click();
      await expect(status).toHaveText(/^Turn 3: game A's coin \(wins 49\.5%\)\. (Win|Lose)\. Chips: \d+\. Dial: [012]\.$/);
      await expect(counts).toHaveText(/^Turns tossed by hand: 3\. Chips: \d+\. Game B's tosses on its bad coin: [01] of 1\.$/);
      await button(page, 'Play 10 turns').click();
      await expect(status).toContainText(/^10 turns of ABB: [+-]\d+ chips\.Turn 13: /);
      await expect(counts).toHaveText(/^Turns tossed by hand: 13\. /);
      await inView(page, status, 'the status after Play 10 turns');
      await button(page, 'Start again').click();
      await expect(status).toHaveText('Back to 100 chips. Dial: 1.');
      await expect(counts).toHaveText("Turns tossed by hand: 0. Chips: 100. Game B's tosses on its bad coin: 0 of 0.");
      await noSideways(page, size.width);
    });

    test('AC-14: the player who sees the dial, +314.5, the two sentences, and its labelled line above 350', async ({ page }) => {
      await runABB(page);
      const seeing = page.locator('.seeing');
      await expect(seeing.getByRole('heading', { name: 'A player who can see the dial' })).toBeVisible();
      await expect(seeing).toContainText('A on a multiple of 3, B otherwise');
      await expect(seeing).toContainText('+314.5');
      await expect(page.locator('.looks-first')).toHaveText(
        'A fixed pattern is a plan made in advance: it never looks at your chips. A player who can see the dial looks first and then chooses, and does far better.',
      );
      const run = button(page, 'Run that player');
      await run.scrollIntoViewIfNeeded();
      await run.click();
      await expect(run).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.seeing-status')).toHaveText(/^Average of 1,000 players who see the dial, after 1,000 turns: (\d+) chips\. Its line is on the chart above\.$/);
      const shown = Number((await page.locator('.seeing-status').textContent())!.match(/: (\d+) chips/)![1]);
      expect(shown).toBeGreaterThan(350);
      await inView(page, page.locator('.seeing-status'), 'the seeing status after the press');
      await expect(page.locator('.chart-svg polyline[data-role="seeing"]')).toHaveCount(1);
      await expect(page.locator('.legend li[data-role="seeing"]')).toHaveText('Sees the dial: A on a multiple of 3, B otherwise');
      await button(page, 'Show the numbers').click();
      await expect(page.locator('.chart-table thead')).toContainText('Sees the dial');
      await run.click();
      await expect(page.locator('.chart-svg polyline[data-role="seeing"]')).toHaveCount(0);
      await noSideways(page, size.width);
    });

    test('S2-5: with the reveal opened on load, the step player follows the share sentence and "Run that player" draws the chart alone', async ({ page }) => {
      await page.goto('/');
      await page.evaluate(() => localStorage.setItem('two-losing-games.patterns', '["ABB","A"]'));
      await page.reload();
      await expect(page.locator('.reveal')).toBeVisible();
      await expect(page.locator('.chart')).toBeHidden();
      await expect(page.locator('.following')).toHaveText('"Next turn" follows ABB.');
      await button(page, 'Next turn').click();
      await expect(page.locator('.step-status')).toHaveText(/^Turn 1: game A's coin/);
      await button(page, 'Run that player').click();
      await expect(page.locator('.chart')).toBeVisible();
      await expect(page.locator('.chart-svg polyline')).toHaveCount(1);
      await expect(page.locator('.chart-svg polyline[data-role="seeing"]')).toHaveCount(1);
      await expect(button(page, 'New luck')).toBeHidden();
      await expect(button(page, 'Show 5 single players')).toBeHidden();
      await noSideways(page, size.width);
    });

    test('AC-17: "New luck" on ABB runs a new seed, shown in the address; the drift stays and the average is near 157', async ({ page }) => {
      await runABB(page);
      const drift = await page.locator('.result-drift strong').textContent();
      const luck = button(page, 'New luck');
      await luck.scrollIntoViewIfNeeded();
      await inView(page, luck, 'New luck before its press');
      await luck.click();
      await expect(page).toHaveURL(/#\/p\/ABB\/\d+$/);
      const seed = Number(page.url().match(/\/(\d+)$/)![1]);
      expect(seed).toBeGreaterThanOrEqual(2);
      expect(seed).toBeLessThanOrEqual(999999);
      await expect(page.locator('.result-drift strong')).toHaveText(drift!);
      const average = Number((await page.locator('.result-average').textContent())!.match(/after 1,000 turns: (\d+) chips/)![1]);
      expect(Math.abs(average - 157)).toBeLessThanOrEqual(5);
      await inView(page, page.locator('.result .verdict'), 'the verdict after New luck');
      await inView(page, luck, 'New luck after its press');
      // A second press moves on again.
      await luck.click();
      await expect(page).not.toHaveURL(new RegExp(`/${seed}$`));
      await noSideways(page, size.width);
    });

    test('R3.1-1: Play game A or B, "New luck", the same button: the chart\'s line is the run the result names', async ({ page }) => {
      await page.goto('/');
      for (const game of ['A', 'B']) {
        const press = button(page, `Play game ${game}`);
        const endOf = async () => Number((await page.locator('.chart-svg').getAttribute('aria-label'))!.match(new RegExp(`(?:: |; )${game} ends at (-?\\d+\\.\\d)`))![1]);
        const shown = async () => Number((await page.locator('.result-average').textContent())!.match(/after 1,000 turns: (\d+) chips/)![1]);
        await press.click();
        await expect(page).toHaveURL(new RegExp(`#/p/${game}$`));
        // The name gives a tenth and the result a whole number, both rounded from the same average.
        const agree = async () => expect(Math.abs((await endOf()) - (await shown()))).toBeLessThanOrEqual(0.55);
        const first = await endOf();
        await agree();
        await button(page, 'New luck').click();
        await expect(page).toHaveURL(new RegExp(`#/p/${game}/\\d+$`));
        await agree();
        await press.click();
        await expect(page).toHaveURL(new RegExp(`#/p/${game}$`));
        expect(await endOf()).toBe(first);
        await agree();
      }
    });

    test('R3.1-2: the status regions are in the accessibility tree before their words come, and stay when they empty', async ({ page }) => {
      await runABB(page);
      const cdp = await page.context().newCDPSession(page);
      const statuses = async () => {
        const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: { ignored: boolean; role?: { value: string } }[] };
        return nodes.filter((n) => !n.ignored && n.role?.value === 'status').length;
      };
      // The result, the goals', the list's three (its status line, from milestone 4 the account's note, and from
      // milestone 5 the question about this browser's patterns), the step player's and the seeing player's, and from
      // milestone 5 the two copy buttons' lines ("Copied.").
      const before = await statuses();
      expect(before).toBe(9);
      await expect(page.locator('.seeing-status')).toHaveCSS('display', 'block');
      await expect(page.locator('.seeing-status')).toBeEmpty();
      const run = button(page, 'Run that player');
      await run.scrollIntoViewIfNeeded();
      await run.click();
      await expect(page.locator('.seeing-status')).not.toBeEmpty();
      expect(await statuses()).toBe(before);
      await run.click();
      await expect(page.locator('.seeing-status')).toBeEmpty();
      expect(await statuses()).toBe(before);
      // Empty, it takes no room.
      expect((await page.locator('.seeing-status').boundingBox())!.height).toBe(0);
    });

    for (const scheme of ['light', 'dark'] as const) {
      test(`R3.1-3 (${scheme}): each switch looks pressed while on, with its name unchanged, and plain again when off`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await runABB(page);
        const bg = (loc: Locator) => loc.evaluate((b) => getComputedStyle(b).backgroundColor);
        const mark = (loc: Locator) => loc.evaluate((b) => getComputedStyle(b, '::before').content);
        const filled = await bg(button(page, 'Play game A'));
        const plain = await bg(button(page, 'Show the numbers'));
        expect(filled).not.toBe(plain);
        for (const name of ['Show 5 single players', 'Run that player']) {
          const sw = button(page, name);
          await sw.scrollIntoViewIfNeeded();
          expect(await bg(sw), `${name} off`).toBe(plain);
          expect(await mark(sw)).toBe('none');
          await sw.click();
          await expect(sw).toHaveAttribute('aria-pressed', 'true');
          expect(await bg(sw), `${name} on`).toBe(filled);
          expect(await mark(sw)).toContain('\u2713');
          // The check mark is not part of the name: the exact name still finds it.
          await expect(button(page, name)).toHaveCount(1);
          await sw.click();
          expect(await bg(sw), `${name} off again`).toBe(plain);
          expect(await mark(sw)).toBe('none');
        }
      });
    }

    test('AC-18: five thin single players, and the sentence in view with its switch; off removes them', async ({ page }) => {
      await runABB(page);
      const toggle = button(page, 'Show 5 single players');
      await toggle.scrollIntoViewIfNeeded();
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.chart-svg polyline[data-role="single"]')).toHaveCount(5);
      const note = page.locator('.singles-note');
      await expect(note).toHaveText("One player's luck is wider than the effect. The average shows the drift.");
      await inView(page, toggle, 'the switch after its press');
      await inView(page, note, 'the sentence after the press');
      for (const w of await page.locator('.chart-svg polyline[data-role="single"]').evaluateAll((ls) => ls.map((l) => getComputedStyle(l).strokeWidth))) {
        expect(w).toBe('1px');
      }
      await toggle.click();
      await expect(page.locator('.chart-svg polyline[data-role="single"]')).toHaveCount(0);
      await expect(note).toBeHidden();
      await noSideways(page, size.width);
    });
  });
}

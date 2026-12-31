/**
 * Milestone 1a in a real browser, against `vite preview` built without Supabase env: AC-6 (the first visit at
 * 375 x 667 and 1280 x 720), AC-7 and AC-14 (a whole day of five, the chips and the day card), AC-11 (a result's
 * proof), AC-21 (the theme: the device setting, the switch, a reload), and every request staying on the page's own
 * host. The clock is fixed to 2026-12-26 (day 1: puzzles 1, 4, 7, 10 and 13).
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const DAY_1 = new Date('2026-12-26T12:00:00Z');

/** A side tap, then "Just run it" when the bonus step shows (milestone 1b's steps have their own spec). */
async function bet(page: Page, side: string) {
  await page.getByRole('button', { name: side, exact: true }).click();
  const run = page.getByRole('button', { name: 'Just run it' });
  if (await run.count()) await run.click();
}

async function open(page: Page) {
  // Reduced motion: the result shows at once, without the run (e2e/m1b.spec.ts plays the run on the page clock).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(DAY_1);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
}

const inViewport = async (page: Page, selector: string) => {
  const vp = page.viewportSize()!;
  const box = (await page.locator(selector).first().boundingBox())!;
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= vp.width && box.y + box.height <= vp.height;
};

for (const [width, height] of [
  [375, 667],
  [1280, 720],
]) {
  test(`AC-6 at ${width} x ${height}: the heading, the line, the whole first program and both buttons in the first viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Will it stop?');
    // CR-11 (AC-53): the line keeps its two sentences and adds the link to the About page; AC-6 still holds.
    await expect(page.locator('.intro')).toHaveText('Read the little program. Bet whether it ever stops. What is this?');
    await expect(page.locator('.intro a')).toHaveAttribute('href', '#/about');
    await expect(page.locator('header .menu a')).toHaveCount(7);
    await expect(page.locator('.program li')).toHaveText(['Start: red 13.', 'Stop when red is even.', 'Otherwise: take 4 from red.']);
    for (const sel of ['h1', '.intro', '.card', '.sides button[data-side="stops"]', '.sides button[data-side="forever"]']) expect(await inViewport(page, sel), sel).toBe(true);
    await expect(page.locator('dialog, [role="dialog"]')).toHaveCount(0);
    // No sideways scroll, and the side buttons are at least 44 px high.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const b of await page.locator('.sides button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

test('AC-7, AC-11, AC-14: a whole day of five, with the chips, a proof, the day card and a reload', async ({ page }) => {
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  await expect(page.locator('.balance')).toHaveText('100');
  await expect(page.locator('input[name="stake"][value="10"]')).toBeChecked();

  // 1: "Start: red 13. Stop when red is even. Otherwise: take 4 from red." stops after 4 turns.
  await page.locator('input[name="stake"][value="50"]').check();
  await bet(page, 'It never stops');
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.result h3')).toBeFocused();
  await expect(page.locator('.chips-won')).toHaveText('You lost 50 chips.');
  await expect(page.locator('.proof p')).toHaveText(['It stopped after 4 turns.']);
  await expect(page.locator('.balance')).toHaveText('50');
  await expect(page.locator('.sides')).toHaveCount(0);

  // A reload keeps the bet: the result shows, the chips are those of one bet.
  await page.reload();
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.balance')).toHaveText('50');

  await page.getByRole('button', { name: 'Next program' }).click();
  await expect(page.locator('#program-heading')).toHaveText('Program 2 of 5');
  await expect(page.locator('#program-heading')).toBeFocused();
  // 2 (puzzle 4) never stops; bet 50 that it stops: 0, then the house lends 10.
  await page.locator('input[name="stake"][value="50"]').check();
  await bet(page, 'It stops');
  // R1a.1-1: the result shows what the bet left (0), and the loan waits for the next program.
  await expect(page.locator('.chips-won')).toHaveText('You lost 50 chips.');
  await expect(page.locator('.balance')).toHaveText('0');
  await expect(page.locator('.loan')).toHaveCount(0);
  await expect(page.locator('.proof p').first()).toHaveText('Red always leaves 2 or 3 when divided by 4.');
  await expect(page.locator('.proof p').last()).toHaveText('Every turn, red gets bigger, so it never comes back to an old position.');
  await page.getByRole('button', { name: 'Next program' }).click();
  await expect(page.locator('#program-heading')).toHaveText('Program 3 of 5');
  await expect(page.locator('.loan')).toHaveText('The house lends you 10 chips.');
  await expect(page.locator('.balance')).toHaveText('10');
  await expect(page.locator('input[name="stake"][value="25"]')).toBeDisabled();
  await expect(page.locator('input[name="stake"][value="50"]')).toBeDisabled();
  // 3 (puzzle 7) stops after 8 turns: right, 20.
  await bet(page, 'It stops');
  await expect(page.locator('.proof p')).toHaveText(['It stopped after 8 turns.']);
  await expect(page.locator('.balance')).toHaveText('20');
  await page.getByRole('button', { name: 'Next program' }).click();
  // 4 (puzzle 10) goes round: right, 30.
  await expect(page.locator('#program-heading')).toHaveText('Program 4 of 5');
  await bet(page, 'It never stops');
  await expect(page.locator('.proof p')).toHaveText([
    'After turn 5 the jars are exactly as they were after turn 1. The same jars always lead to the same next turn, so it goes round for ever.',
  ]);
  await page.getByRole('button', { name: 'Next program' }).click();
  // 5 (puzzle 13) stops after 157 turns: right, 40.
  await expect(page.locator('#program-heading')).toHaveText('Program 5 of 5');
  await expect(page.locator('.jars')).toHaveText(/red\s*20\s*blue\s*0\s*gold\s*0/);
  await bet(page, 'It stops');
  await expect(page.locator('.proof p')).toHaveText(['It stopped after 157 turns.']);

  // The day card, under the fifth result.
  await expect(page.locator('.day-card h2')).toHaveText("Today's five");
  await expect(page.locator('.day-chips')).toHaveText('Chips: 40');
  await expect(page.locator('.day-right')).toHaveText('3 of 5 right');
  await expect(page.locator('.marks')).toHaveText('\u25A1\u25A1\u25A0\u25A0\u25A0');
  await expect(page.locator('.day-lines button')).toHaveCount(5);
  await page.locator('.day-lines button').nth(1).click();
  await expect(page.locator('#program-heading')).toHaveText('Program 2 of 5');
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await page.getByRole('button', { name: 'Back to the day card' }).click();
  await expect(page.locator('.day-card')).toBeVisible();

  // A reload of a finished day opens on the day card.
  await page.reload();
  await expect(page.locator('.day-right')).toHaveText('3 of 5 right');
  await expect(page.locator('.result')).toHaveCount(0);

  // Every request went to the page's own host, or to the (fake) Data API for the crowd counts.
  expect([...hosts].sort()).toEqual([new URL(page.url()).host, 'crowd.wis.test'].sort());
});

test('AC-21: the first visit follows the device; the switch changes the whole page at once; a reload keeps it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkBg = await bg();
  const toggle = page.locator('hw-theme-toggle').locator('button');
  await expect(toggle).toHaveAttribute('aria-label', 'Switch to light mode');
  await toggle.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  expect(await bg()).not.toBe(darkBg);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.card')!).backgroundColor)).toBe('rgb(255, 255, 255)');
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('hw-theme-toggle').locator('button')).toHaveAttribute('aria-label', 'Switch to dark mode');
  // The body is a block, so the deploy's footer goes below the app.
  expect(await page.evaluate(() => getComputedStyle(document.body).display)).toBe('block');
});

test('the light device setting gives the light page', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('R1a.1-2: two tabs on one day record, the late one following the other', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  await open(a);
  await open(b);
  for (let i = 0; i < 3; i++) {
    await bet(a, 'It stops');
    await a.getByRole('button', { name: 'Next program' }).click();
  }
  // Tab B follows tab A through the storage event: it offers program 4, not program 1.
  await expect(b.locator('#program-heading')).toHaveText('Program 4 of 5');
  await expect(b.locator('.balance')).toHaveText('110');
  await bet(b, 'It never stops');
  // Both tabs now show program 4's result, and the record holds the four bets.
  await expect(a.locator('.result h3')).toHaveText('You were right');
  const record = await a.evaluate(() => JSON.parse(localStorage.getItem('wis.day.guest')!));
  expect(record.bets.map((x: { id: number }) => x.id)).toEqual([1, 4, 7, 10]);
  await a.reload();
  await expect(a.locator('#program-heading')).toHaveText('Program 4 of 5');
  await expect(a.locator('.balance')).toHaveText('120');
});

test('R1a.1-1: five losses down to 0: each result shows what its bet left, and the fifth agrees with the day card', async ({ page }) => {
  await open(page);
  // Day 1's verdicts: stops, never, stops, never, stops; each bet below is the wrong side.
  const wrong = ['It never stops', 'It stops', 'It never stops', 'It stops', 'It never stops'];
  const stakes = [50, 50, 10, 10, 10];
  const shown = ['50', '0', '0', '0', '0'];
  for (let i = 0; i < 5; i++) {
    if (i >= 2) await expect(page.locator('.loan')).toHaveText('The house lends you 10 chips.');
    await page.locator(`input[name="stake"][value="${stakes[i]}"]`).check();
    await bet(page, wrong[i]);
    await expect(page.locator('.balance')).toHaveText(shown[i]);
    await expect(page.locator('.loan')).toHaveCount(0);
    if (i < 4) await page.getByRole('button', { name: 'Next program' }).click();
  }
  await expect(page.locator('.day-chips')).toHaveText('Chips: 0');
});

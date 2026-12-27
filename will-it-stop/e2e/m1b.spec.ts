/**
 * Milestone 1b in a real browser: AC-8 (the bonus step), AC-9 (the first turn), AC-10 (the run on Playwright's page
 * clock, "Skip to the result", reduced motion), AC-12 ("Check it yourself"), AC-13 (reloads at the bonus step and in
 * the middle of the run) and AC-15 (all five puzzles with the keyboard only). Day 1 is puzzles 1, 4, 7, 10 and 13:
 * stops (4 turns), never (grows), stops (8), never (circle 1/5), stops (157).
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const DAY_1 = new Date('2026-12-26T12:00:00Z');

/** The page with its clock installed: timers run only when the test moves the clock. */
async function openOnClock(page: Page) {
  await page.clock.install({ time: DAY_1 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
}

const side = (page: Page, name: 'It stops' | 'It never stops') => page.getByRole('button', { name, exact: true }).click();
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

test('AC-8 and AC-10: the bonus step, then the run on the page clock, within 6 seconds, for 157 turns and for one that never stops', async ({ page }) => {
  await openOnClock(page);
  // Program 1 (stops after 4): bet 25 that it stops; the side and stake are locked and the bonus is offered.
  await page.locator('input[name="stake"][value="25"]').check();
  await side(page, 'It stops');
  await expect(page.locator('#bonus-heading')).toHaveText('You bet 25 chips that it stops.');
  await expect(page.locator('#bonus-heading')).toBeFocused();
  await expect(page.locator('.bonus-options button')).toHaveText(['Within 10 turns', '11 to 50 turns', 'More than 50 turns', 'Just run it']);
  await expect(page.locator('input[name="stake"]')).toHaveCount(0);
  await press(page, 'Within 10 turns');
  await expect(page.locator('.run-turn')).toHaveText('Turn 0');
  await page.clock.runFor(350);
  await expect(page.locator('.run-turn')).toHaveText('Turn 1');
  await expect(page.locator('.jars')).toHaveText(/red\s*9/);
  await page.clock.runFor(6000);
  await expect(page.locator('.result h3')).toHaveText('You were right');
  await expect(page.locator('.result h3')).toBeFocused();
  await expect(page.locator('.chips-won')).toHaveText('You won 35 chips: 25 for the call and 10 for the bonus.');
  await expect(page.locator('.bonus-result')).toHaveText('Your bonus guess, "Within 10 turns", was right.');
  await press(page, 'Next program');

  // Program 2 (puzzle 4, never stops): the result within 6 seconds of page time.
  await side(page, 'It never stops');
  await expect(page.locator('.bonus-options button')).toHaveText(['It goes round in circles', 'It never repeats', 'Just run it']);
  await press(page, 'It never repeats');
  await page.clock.runFor(1000);
  await expect(page.locator('.run-turn')).not.toHaveText('Turn 0');
  await expect(page.locator('.result')).toHaveCount(0);
  await page.clock.runFor(5000);
  await expect(page.locator('.result h3')).toHaveText('You were right');
  await expect(page.locator('.chips-won')).toHaveText('You won 20 chips: 10 for the call and 10 for the bonus.');
  await expect(page.locator('.run-end')).toHaveText('The run stops showing at turn 40. It would go on like this for ever.');
  await press(page, 'Next program');

  // Programs 3 and 4: "Skip to the result" shows it at once.
  for (const s of ['It stops', 'It never stops'] as const) {
    await side(page, s);
    await press(page, 'Just run it');
    await press(page, 'Skip to the result');
    await expect(page.locator('.result h3')).toBeVisible();
    await expect(page.locator('.result h3')).toBeFocused();
    await press(page, 'Next program');
  }

  // Program 5 (puzzle 13, 157 turns): turns and jars move, the result and the day card within 6 seconds.
  await side(page, 'It stops');
  await press(page, 'More than 50 turns');
  await page.clock.runFor(1500);
  const mid = await page.locator('.run-turn').textContent();
  expect(Number(mid!.replace(/\D/g, ''))).toBeGreaterThan(20);
  await expect(page.locator('.day-card')).toHaveCount(0);
  await page.clock.runFor(4500);
  await expect(page.locator('.proof p')).toHaveText(['It stopped after 157 turns.']);
  await expect(page.locator('.day-card h2')).toHaveText("Today's five");
  await expect(page.locator('.day-chips')).toHaveText('Chips: 195');
});

test('AC-10: with prefers-reduced-motion there is no run, and the result shows at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openOnClock(page);
  await side(page, 'It stops');
  await press(page, 'Just run it');
  await expect(page.locator('.run')).toHaveCount(0);
  await expect(page.locator('.result h3')).toHaveText('You were right');
});

test('AC-9 and AC-12: the first turn before the bet, then "Check it yourself"', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openOnClock(page);
  await press(page, 'Show the first turn');
  await expect(page.locator('.first-turn p')).toHaveText('Turn 1: the Otherwise line ran. Otherwise: take 4 from red.');
  await expect(page.locator('.first-turn .jars')).toHaveText(/red\s*9/);
  await expect(page.locator('.balance')).toHaveText('100');
  await side(page, 'It never stops');
  await press(page, 'Just run it');
  await press(page, 'Check it yourself');
  await expect(page.locator('.check-heading')).toHaveText('The start');
  await press(page, 'Forward');
  await expect(page.locator('.check-jars')).toHaveText('Jars: red 9.');
  await page.getByLabel('Turn number').fill('4');
  await page.getByLabel('Turn number').press('Enter');
  await expect(page.locator('.check-jars')).toHaveText('Jars: red 0.');
  await expect(page.locator('.check-next')).toHaveText('The stop rule holds: it stops here.');
  await page.getByLabel('Turn number').fill('9');
  await page.getByLabel('Turn number').press('Enter');
  await expect(page.locator('.check-problem')).toHaveText('Enter a turn from 0 to 4.');
  // No sideways scroll at 375 px with the panel open.
  await page.setViewportSize({ width: 375, height: 667 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('AC-13: a reload at the bonus step counts as "Just run it"; a reload in the middle of the run shows the result', async ({ page }) => {
  await openOnClock(page);
  await page.locator('input[name="stake"][value="50"]').check();
  await side(page, 'It never stops'); // puzzle 1 stops: wrong
  await page.reload();
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.balance')).toHaveText('50');
  await expect(page.locator('.sides')).toHaveCount(0);
  await expect(page.locator('.bonus')).toHaveCount(0);
  await press(page, 'Next program');
  await side(page, 'It never stops'); // puzzle 4: right
  await press(page, 'It never repeats');
  await page.clock.runFor(500);
  await expect(page.locator('.run')).toBeVisible();
  await page.reload();
  await expect(page.locator('.result h3')).toHaveText('You were right');
  await expect(page.locator('.balance')).toHaveText('70');
  await expect(page.locator('.run')).toHaveCount(0);
});

/** Presses Tab (or Shift+Tab) until `match` is true of the focused element (at most 30 presses), then returns. */
async function tabTo(page: Page, what: string, match: () => boolean, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press(key);
    if (await page.evaluate(match)) return;
  }
  throw new Error(`Tab never reached ${what}`);
}

/** The focused element shows a visible outline. */
const focusVisible = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    return cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2;
  });

test('AC-15: all five puzzles with the keyboard only (side, stake, bonus, skip, next, "Check it yourself")', async ({ page }) => {
  await openOnClock(page);
  const sides = ['stops', 'forever', 'stops', 'forever', 'stops'];
  for (let i = 0; i < 5; i++) {
    await expect(page.locator('#program-heading')).toHaveText(`Program ${i + 1} of 5`);
    if (i > 0) await expect(page.locator('#program-heading')).toBeFocused();
    // The stake: Tab to the checked radio, then an arrow key moves to 25 (only on the first program, with 100 chips).
    if (i === 0) {
      await tabTo(page, 'the stake', () => (document.activeElement as HTMLInputElement)?.name === 'stake');
      expect(await focusVisible(page)).toBe(true);
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('input[name="stake"][value="25"]')).toBeChecked();
    }
    const s = sides[i];
    let back: 'Tab' | 'Shift+Tab' = 'Tab';
    if (i === 1) {
      // R1b.1-2: the first turn's box takes the focus from the button it replaces; the sides are above it.
      await tabTo(page, '"Show the first turn"', () => document.activeElement?.textContent === 'Show the first turn');
      await page.keyboard.press('Enter');
      await expect(page.locator('.first-turn')).toBeFocused();
      back = 'Shift+Tab';
    }
    await tabTo(page, `the side ${s}`, new Function(`return document.activeElement?.dataset?.side === '${s}'`) as () => boolean, back);
    expect(await focusVisible(page)).toBe(true);
    await page.keyboard.press(i % 2 ? 'Space' : 'Enter');
    await expect(page.locator('#bonus-heading')).toBeFocused();
    if (i === 1) {
      // A bonus guess by keyboard, and the run left to end on the clock: focus moves to the result heading.
      await tabTo(page, 'the bonus', () => document.activeElement?.textContent === 'It never repeats');
      await page.keyboard.press('Enter');
      await page.clock.runFor(6000);
    } else {
      await tabTo(page, '"Just run it"', () => document.activeElement?.textContent === 'Just run it');
      await page.keyboard.press('Enter');
      await expect(page.locator('#run-heading')).toBeFocused();
      await tabTo(page, '"Skip to the result"', () => document.activeElement?.textContent === 'Skip to the result');
      expect(await focusVisible(page)).toBe(true);
      await page.keyboard.press('Space');
    }
    await expect(page.locator('.result h3')).toBeFocused();
    if (i === 2) {
      await tabTo(page, '"Check it yourself"', () => document.activeElement?.textContent === 'Check it yourself');
      await page.keyboard.press('Enter');
      await expect(page.locator('.check')).toBeVisible();
      await tabTo(page, 'Forward', () => document.activeElement?.textContent === 'Forward');
      await page.keyboard.press('Enter');
      await expect(page.locator('.check-heading')).toHaveText('After turn 1');
      await expect(page.getByRole('button', { name: 'Forward' })).toBeFocused();
      // R1b.1-2: Forward on to the last turn (8) turns itself off; the focus goes to the turn's heading.
      for (let k = 0; k < 7; k++) await page.keyboard.press('Enter');
      await expect(page.locator('.check-heading')).toHaveText('After turn 8');
      await expect(page.locator('.check-heading')).toBeFocused();
      await expect(page.locator('.check-next')).toHaveText('The stop rule holds: it stops here.');
      await tabTo(page, 'the turn box', () => document.activeElement?.classList.contains('check-box') ?? false, 'Shift+Tab');
      await page.keyboard.type('3');
      await page.keyboard.press('Enter');
      await expect(page.locator('.check-heading')).toHaveText('After turn 3');
      await tabTo(page, 'Back', () => document.activeElement?.textContent === 'Back', 'Shift+Tab');
      for (let k = 0; k < 3; k++) await page.keyboard.press('Enter');
      await expect(page.locator('.check-heading')).toHaveText('The start');
      await expect(page.locator('.check-heading')).toBeFocused();
    }
    if (i < 4) {
      await tabTo(page, '"Next program"', () => document.activeElement?.textContent === 'Next program');
      expect(await focusVisible(page)).toBe(true);
      await page.keyboard.press('Enter');
    }
  }
  await expect(page.locator('.day-card h2')).toHaveText("Today's five");
  await expect(page.locator('.day-right')).toHaveText('5 of 5 right');
});

/** A tab that hears no `storage` event, as if the other tab's write came in the same instant. */
const deaf = (page: Page) => page.addInitScript(() => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true));

test("AC-13 and D-17 (Manager's note 2): a tab still on program 1 after the other tab's loss cannot bet it again", async ({ context }) => {
  await context.addInitScript(() => {
    // Both tabs: no motion, so each result shows at once.
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  });
  const a = await context.newPage();
  const b = await context.newPage();
  await deaf(b);
  for (const p of [a, b]) {
    await p.clock.install({ time: DAY_1 });
    await p.goto('/');
  }
  await a.locator('input[name="stake"][value="50"]').check();
  await side(a, 'It never stops');
  await press(a, 'Just run it');
  await expect(a.locator('.result h3')).toHaveText('You were wrong');
  // Tab B still offers puzzle 1's buttons; its bet finds A's and shows that result, writing nothing.
  await expect(b.locator('#program-heading')).toHaveText('Program 1 of 5');
  await b.locator('input[name="stake"][value="50"]').check();
  await side(b, 'It stops');
  await expect(b.locator('.notice')).toHaveText('This program was already bet in another tab of this page.');
  await expect(b.locator('.result h3')).toHaveText('You were wrong');
  await expect(b.locator('.balance')).toHaveText('50');
  await expect(b.locator('.bonus')).toHaveCount(0);
  const record = await a.evaluate(() => JSON.parse(localStorage.getItem('wis.day.guest')!));
  expect(record.bets).toHaveLength(1);
  expect(record.bets[0].side).toBe('forever');
  const c = await context.newPage();
  await c.goto('/');
  await expect(c.locator('.result h3')).toHaveText('You were wrong');
  await expect(c.locator('.balance')).toHaveText('50');
});

test('AC-13 and D-19: two tabs betting in the same second end on one bet, the last written, in both tabs', async ({ context }) => {
  await context.addInitScript(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  });
  const a = await context.newPage();
  const b = await context.newPage();
  for (const p of [a, b]) {
    await p.clock.install({ time: DAY_1 });
    await p.goto('/');
  }
  // Tab B's re-read sees the record as it was before A's bet: both pass the check, as two writes in one instant would.
  await b.evaluate(() => {
    const before = localStorage.getItem('wis.day.guest');
    const real = Storage.prototype.getItem;
    let stale = true;
    Storage.prototype.getItem = function (this: Storage, k: string) {
      return stale && k === 'wis.day.guest' ? before : real.call(this, k);
    };
    (window as unknown as { fresh: () => void }).fresh = () => void (stale = false);
  });
  await side(a, 'It never stops');
  await press(a, 'Just run it');
  await expect(a.locator('.result h3')).toHaveText('You were wrong');
  await b.locator('input[name="stake"][value="25"]').check();
  await side(b, 'It stops');
  await press(b, 'Just run it');
  await b.evaluate(() => (window as unknown as { fresh: () => void }).fresh());
  await expect(b.locator('.result h3')).toHaveText('You were right');
  // A follows the last write at its storage event, and says why its own result changed.
  await expect(a.locator('.result h3')).toHaveText('You were right');
  await expect(a.locator('.notice')).toHaveText('This program was already bet in another tab of this page.');
  await expect(a.locator('.balance')).toHaveText('125');
  await expect(b.locator('.balance')).toHaveText('125');
  const record = await a.evaluate(() => JSON.parse(localStorage.getItem('wis.day.guest')!));
  expect(record.bets).toHaveLength(1);
  expect(record.bets[0]).toMatchObject({ side: 'stops', stake: 25 });
  expect(record.bets[0].open).toBeUndefined();
});

test("AC-13 (Manager's note 4): with storage blocked, all five puzzles play and nothing throws", async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('blocked', 'SecurityError'); } });
  });
  await openOnClock(page);
  for (let i = 0; i < 5; i++) {
    await side(page, 'It stops');
    await press(page, 'Just run it');
    await press(page, 'Skip to the result');
    await expect(page.locator('.result h3')).toBeVisible();
    if (i < 4) await press(page, 'Next program');
  }
  await expect(page.locator('.day-card h2')).toHaveText("Today's five");
  expect(errors).toEqual([]);
});

test('R1b.1-3 and R1b.1-4: a live tab shows the other tab\'s open bet locked, without its verdict, and can run it', async ({ context }) => {
  await context.addInitScript(() => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as never;
  });
  const a = await context.newPage();
  const b = await context.newPage();
  for (const p of [a, b]) {
    await p.clock.install({ time: DAY_1 });
    await p.goto('/');
  }
  await side(a, 'It stops');
  await expect(a.locator('#bonus-heading')).toBeVisible();
  // B: the bet, locked, and no answer while A's bonus is still a guess.
  await expect(b.locator('#other-open-heading')).toHaveText('You bet 10 chips that it stops.');
  await expect(b.locator('.other-open-line')).toHaveText('The bonus guess for this bet is open in another tab of this page.');
  await expect(b.locator('.result')).toHaveCount(0);
  await expect(b.locator('.proof')).toHaveCount(0);
  await press(a, 'Within 10 turns');
  await expect(b.locator('.result h3')).toHaveText('You were right');
  await expect(b.locator('.notice')).toHaveCount(0);
  await expect(b.locator('.balance')).toHaveText('120');
  // R1b.1-4: the fifth bet left open in A, then A closed; B still has a way on.
  for (let i = 0; i < 4; i++) {
    await press(a, 'Next program');
    await side(a, i % 2 ? 'It stops' : 'It never stops');
    if (i < 3) await press(a, 'Just run it');
  }
  await expect(a.locator('#bonus-heading')).toBeVisible();
  await a.close();
  await expect(b.locator('#program-heading')).toHaveText('Program 5 of 5');
  await press(b, 'Just run it');
  await expect(b.locator('.day-card h2')).toHaveText("Today's five");
});

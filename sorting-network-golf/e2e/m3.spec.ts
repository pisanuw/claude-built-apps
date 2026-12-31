// Milestone 3 in a real browser: the list and Remove (AC-23), comparators that do nothing
// (AC-24), the scorecard (AC-25), saved progress (AC-26, AC-27), Reset (AC-28), and the
// findings carried from milestone 2 (R2.1-1, R2.1-2).
import { expect, test, type Page } from '@playwright/test';

const FIXTURE_4 = '12 34 13 24 23';
const KEY = 'sng.progress.v1';

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const strokes = (page: Page) => page.locator('.strokes b');
const network = (page: Page) =>
  page.locator('[data-comparator]').evaluateAll((els) => els.map((e) => e.getAttribute('data-comparator')).join(' '));
const rows = (page: Page) => page.locator('.comparator-row .row-text');
const removeButton = (page: Page, i: number) => page.locator('.comparator-row button').nth(i);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

async function addAll(page: Page, text: string, tap = false) {
  for (const p of text.split(' ').filter(Boolean)) {
    for (const d of p) {
      if (tap) await wire(page, Number(d)).tap();
      else await wire(page, Number(d)).click();
    }
  }
}

/** The newest comparator and every output digit lie inside the box, right of the sticky wire buttons. */
async function newestInView(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector('.board')!.getBoundingClientRect();
    const buttons = document.querySelector('.wire-buttons')!.getBoundingClientRect();
    const inside = (r: DOMRect) => r.left >= buttons.right - 0.5 && r.right <= box.right + 0.5;
    const comps = document.querySelectorAll('[data-comparator]');
    const newest = comps[comps.length - 1].getBoundingClientRect();
    const outputs = [...document.querySelectorAll('[data-output]')].map((o) => o.getBoundingClientRect());
    return { newest: inside(newest), outputs: outputs.length > 0 && outputs.every(inside) };
  });
}

test.describe('the comparator list and Remove (AC-23)', () => {
  test('rows in order, Remove in the middle re-checks at once, Undo puts it back, the focus goes to the heading', async ({ page }) => {
    await page.goto('/#/hole/3');
    await expect(page.getByRole('heading', { level: 2, name: 'Comparators' })).toBeVisible();
    await expect(page.getByText('No comparator on this hole yet.')).toBeVisible();
    await addAll(page, FIXTURE_4);
    await expect(rows(page)).toHaveText(['1. wires 1 and 2', '2. wires 3 and 4', '3. wires 1 and 3', '4. wires 2 and 4', '5. wires 2 and 3']);
    await expect(page.locator('.board')).toHaveClass(/solved/);

    await removeButton(page, 2).click();
    expect(await network(page)).toBe('1-2 3-4 2-4 2-3');
    await expect(strokes(page)).toHaveText('4');
    await expect(page.locator('.board')).not.toHaveClass(/solved/);
    await expect(page.locator('.failing')).toHaveText(/^\d+ of 16 inputs of 0s and 1s come out wrong$/);
    await expect(page.locator('#comparators-heading')).toBeFocused();
    await expect(page.getByRole('status')).toHaveText(/^Comparator removed\./);
    // AC-18: drawn at once.
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(await network(page)).toBe('1-2 3-4 1-3 2-4 2-3');
    await expect(page.getByRole('status')).toHaveText('Comparator 1-3 put back. Sorted in 5 strokes. Par.');
  });

  test('holding Enter on a "Remove" takes exactly one comparator; the focus is on the heading, also after the last one', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12 34 13 24');
    await removeButton(page, 1).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect(await network(page)).toBe('1-2 1-3 2-4');
    await expect(page.locator('#comparators-heading')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).not.toBeFocused();

    // The last comparator: its row goes, the heading stays (S3-3 (b)) and holds the focus.
    for (let k = 2; k >= 0; k--) {
      await removeButton(page, k).focus();
      for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await expect(rows(page)).toHaveCount(k);
    }
    expect(await network(page)).toBe('');
    await expect(page.locator('#comparators-heading')).toBeFocused();
    await expect(page.getByText('No comparator on this hole yet.')).toBeVisible();
  });
});

test('comparators that do nothing are dashed and say so; removing one from a Bogey leaves Par (AC-24)', async ({ page }) => {
  await page.goto('/#/hole/3');
  await addAll(page, '12 12');
  const dash = (i: number) => page.locator('[data-comparator] .comp').nth(i).evaluate((el) => getComputedStyle(el).strokeDasharray);
  expect(await dash(0)).toBe('none');
  expect(await dash(1)).not.toBe('none');
  await expect(page.locator('.comparator-row').nth(1)).toContainText('Does nothing: remove it');
  await expect(page.locator('.comparator-row').nth(0)).not.toContainText('Does nothing');

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await addAll(page, '12 34 13 24 12 23');
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 6 strokes. Bogey (+1).');
  await expect(page.locator('.comparator-row.idle')).toHaveCount(1);
  await expect(page.locator('.comparator-row').nth(4)).toContainText('Does nothing: remove it');
  await page.getByRole('button', { name: 'Remove comparator 5, wires 1 and 2' }).click();
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
  await expect(page.locator('.comparator-row.idle')).toHaveCount(0);
});

test('the scorecard: "-" and "No hole solved yet.", then bests, over par and the totals (AC-25)', async ({ page }) => {
  await page.goto('/');
  const card = page.locator('.scorecard');
  await expect(card.getByRole('heading', { name: 'Scorecard' })).toBeVisible();
  await expect(card.locator('.totals')).toHaveText('No hole solved yet.');
  await expect(card.locator('tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '-', '-']);
  await addAll(page, `12 ${FIXTURE_4}`);
  await expect(card.locator('tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '6', '1']);
  await page.getByRole('button', { name: 'Hole 1, 2 wires', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 1: 2 wires');
  await addAll(page, '12');
  await expect(card.locator('tbody tr').nth(0).locator('td')).toHaveText(['2', '1', '1', '0']);
  await expect(card.locator('.totals')).toHaveText('2 of 7 holes, 1 over par');
  // The tick follows the best: hole 3 stays solved with its network cleared.
  await page.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Hole 3, 4 wires, solved', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('progress comes back after a reload at #/: two networks, a best and the hole last played (AC-26)', async ({ page }) => {
  await page.goto('/');
  await addAll(page, FIXTURE_4);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await addAll(page, '12 34');
  await page.getByRole('button', { name: 'Hole 5, 6 wires', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 5: 6 wires');
  await addAll(page, '16');
  await page.goto('/#/');
  await page.reload();
  await expect(heading(page)).toHaveText('Hole 5: 6 wires');
  expect(await network(page)).toBe('1-6');
  await expect(page.locator('.scorecard tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '5', '0']);
  await page.getByRole('button', { name: 'Hole 3, 4 wires, solved', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  expect(await network(page)).toBe('1-2 3-4');
  // After a reload the stored comparators count as added: Undo takes the last.
  await page.keyboard.press('Control+z');
  expect(await network(page)).toBe('1-2');

  // A stored best that does not sort, and a comparator outside the hole's wires, are dropped.
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ version: 1, last: 3, holes: { '3': { network: '121534', best: '12' } } })), KEY);
  await page.reload();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  expect(await network(page)).toBe('1-2 3-4');
  await expect(page.locator('.scorecard .totals')).toHaveText('No hole solved yet.');
});

test.describe('storage that fails (AC-27)', () => {
  test('storage that throws: the game still plays and says so', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByText('Progress is not being saved in this browser.')).toBeVisible();
    await addAll(page, FIXTURE_4);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    await expect(page.locator('.scorecard tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '5', '0']);
    expect(errors).toEqual([]);
  });

  test('an unreadable stored value: the game starts fresh and says so', async ({ page }) => {
    await page.goto('/');
    await page.evaluate((k) => localStorage.setItem(k, '{"version":1,"holes":'), KEY);
    await page.reload();
    await expect(page.getByText('Saved progress could not be read, so you start fresh.')).toBeVisible();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await expect(strokes(page)).toHaveText('0');
  });
});

test.describe('Reset all progress (AC-28)', () => {
  test('"Keep" changes nothing; "Reset" removes the stored value, empties everything and opens hole 3', async ({ page }) => {
    await page.goto('/#/hole/1');
    await addAll(page, '12');
    await page.getByRole('button', { name: /^Hole 5, 6 wires/ }).click();
    await expect(heading(page)).toHaveText('Hole 5: 6 wires');
    await addAll(page, '12 34');
    const before = await stored(page);
    expect(before).not.toBeNull();

    await page.getByRole('button', { name: 'Reset all progress', exact: true }).click();
    const question = page.locator('.reset-question');
    await expect(question).toBeVisible();
    await expect(question.getByRole('button')).toHaveText(['Reset', 'Keep']);
    await question.getByRole('button', { name: 'Keep', exact: true }).click();
    await expect(question).toBeHidden();
    expect(await stored(page)).toBe(before);
    expect(await network(page)).toBe('1-2 3-4');

    await page.getByRole('button', { name: 'Reset all progress', exact: true }).click();
    await question.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page).toHaveURL(/#\/hole\/3$/);
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await expect(page.getByText('11 of 16 inputs of 0s and 1s come out wrong', { exact: true })).toBeVisible();
    await expect(page.locator('.scorecard .totals')).toHaveText('No hole solved yet.');
    await expect(page.locator('.hole-button.solved')).toHaveCount(0);
    expect(await stored(page)).toBeNull();
    await page.reload();
    expect(await stored(page)).toBeNull();
    await expect(heading(page)).toHaveText('Hole 3: 4 wires');
    await page.getByRole('button', { name: 'Hole 5, 6 wires', exact: true }).click();
    await expect(heading(page)).toHaveText('Hole 5: 6 wires');
    expect(await network(page)).toBe('');
  });

  test('holding Enter on "Reset all progress" opens the question and answers nothing', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12');
    const before = await stored(page);
    await page.getByRole('button', { name: 'Reset all progress', exact: true }).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(page.locator('.reset-question')).toBeVisible();
    await expect(page.locator('#reset-question-text')).toBeFocused();
    expect(await stored(page)).toBe(before);
    expect(await network(page)).toBe('1-2');
  });
});

test('R2.1-1: Enter on "Another list" keeps the focus there; the next Tab goes on to "Next hole"', async ({ page }) => {
  await page.goto('/#/hole/1');
  await addAll(page, '12');
  const another = page.getByRole('button', { name: 'Another list', exact: true });
  await another.focus();
  const first = await page.locator('.numbers-message').textContent();
  await page.keyboard.press('Enter');
  await expect(another).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(another).toBeFocused();
  expect(await page.locator('.numbers-message').textContent()).toMatch(/^Real numbers, same network: /);
  expect(first).toMatch(/^Real numbers, same network: /);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Next hole', exact: true })).toBeFocused();
  // The nearest case the old code got right: "Next hole" gives the focus to the next board.
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Hole 2: 3 wires');
  await expect(page.locator('.board')).toBeFocused();
});

test.describe('R2.1-2: a resize keeps the newest comparator and the outputs in view', () => {
  test('a phone turned from landscape to portrait', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/#/hole/7');
    for (let i = 0; i < 15; i++) await addAll(page, '12 23', true);
    await expect(strokes(page)).toHaveText('30');
    // The case the old code got right: just after the adds.
    expect(await newestInView(page)).toEqual({ newest: true, outputs: true });
    await page.setViewportSize({ width: 375, height: 667 });
    await expect.poll(() => newestInView(page)).toEqual({ newest: true, outputs: true });
    await ctx.close();
  });

  test('a desktop window made narrower; a box the player scrolled away from its end keeps its scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/#/hole/7');
    for (let i = 0; i < 15; i++) await addAll(page, '12 23');
    expect(await newestInView(page)).toEqual({ newest: true, outputs: true });
    await page.setViewportSize({ width: 700, height: 800 });
    await expect.poll(() => newestInView(page)).toEqual({ newest: true, outputs: true });

    // D-22's case: the player's own scroll is kept when it is not at the end.
    const box = page.locator('.board');
    // R3.F2-3 (D-46): the page learns of a scroll only from the box's `scroll` event, which Chromium sends on the
    // next frame. Resize only after that event has reached the page (its listener runs before this one,
    // which was added later), and two frames on, as a person who scrolls and then drags the window does.
    await box.evaluate(
      (el) =>
        new Promise<void>((resolve, reject) => {
          // At its end after the adds, so setting 0 is a real scroll and sends the event.
          if (el.scrollLeft === 0) return reject(new Error('the box should start at its end'));
          el.addEventListener('scroll', () => requestAnimationFrame(() => requestAnimationFrame(() => resolve())), { once: true });
          el.scrollLeft = 0;
        }),
    );
    expect(await box.evaluate((el) => el.scrollLeft)).toBe(0);
    await page.setViewportSize({ width: 600, height: 800 });
    await expect.poll(() => page.evaluate(() => document.querySelector('.board')!.clientWidth)).toBeLessThan(600);
    expect(await box.evaluate((el) => el.scrollLeft)).toBe(0);
  });
});

test('Back from the hole picked on a first visit returns to hole 3 (D-10)', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/#\/hole\/3$/);
  await page.getByRole('button', { name: 'Hole 2, 3 wires', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 2: 3 wires');
  await page.goBack();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
});

// Milestone 2 in a real browser, and the findings carried from milestone 1's review.
import { expect, test, type Page } from '@playwright/test';

const FIXTURE_4 = '12 34 13 24 23';
const FIXTURE_8 = '12 34 56 78 13 24 57 68 23 67 15 26 37 48 35 46 23 45 67';

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const strokes = (page: Page) => page.locator('.strokes b');

async function addAll(page: Page, text: string, tap = false) {
  for (const p of text.split(' ')) {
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

/** The latest end time of every animation running in the page, in ms from its start. */
const animationEnds = (page: Page) =>
  page.evaluate(() => document.getAnimations().map((a) => Number(a.effect!.getComputedTiming().endTime)));

for (const [name, use] of [
  ['a phone', { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }],
  ['a desktop', { viewport: { width: 1280, height: 800 } }],
] as const) {
  test.describe(`R1.1-1 on ${name}: the newest comparator and the outputs stay in view`, () => {
    test.use(use);
    test('after a change of hole and back, Undo, and Clear then Undo', async ({ page }) => {
      const tap = name === 'a phone';
      await page.goto('/#/hole/7');
      for (let i = 0; i < 15; i++) await addAll(page, '12 23', tap);
      await expect(strokes(page)).toHaveText('30');
      // The case the old code got right: just after an add.
      expect(await newestInView(page)).toEqual({ newest: true, outputs: true });

      await page.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 3: 4 wires');
      await page.getByRole('button', { name: /^Hole 7, 8 wires/ }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 7: 8 wires');
      expect(await newestInView(page)).toEqual({ newest: true, outputs: true });

      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(strokes(page)).toHaveText('29');
      expect(await newestInView(page)).toEqual({ newest: true, outputs: true });

      await page.getByRole('button', { name: 'Clear' }).click();
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(strokes(page)).toHaveText('29');
      expect(await newestInView(page)).toEqual({ newest: true, outputs: true });

      // Leaving the screen and coming back.
      await page.getByRole('link', { name: 'How it works' }).click();
      await page.getByRole('link', { name: 'Back to the course' }).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hole 7: 8 wires');
      expect(await newestInView(page)).toEqual({ newest: true, outputs: true });

      // A swipe of the player's own is kept while the network does not change.
      if (!tap) {
        await page.locator('.board').evaluate((el) => (el.scrollLeft = 0));
        await page.getByRole('button', { name: 'Replay' }).click();
        expect(await page.locator('.board').evaluate((el) => el.scrollLeft)).toBe(0);
      }
    });
  });
}

test.describe('the movement (AC-18)', () => {
  test('an add moves only its step and the outputs, ending within 0.5 s; Undo and Clear draw at once; Replay at most 3 s', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '34 13');
    await wire(page, 1).click();
    await wire(page, 2).click();
    const ends = await animationEnds(page);
    expect(ends.length).toBeGreaterThan(0);
    expect(Math.max(...ends)).toBeLessThanOrEqual(500);
    // Only the segment after the new comparator moves on each wire.
    const cols = await page.evaluate(() => [...new Set(document.getAnimations().map((a) => (a.effect as KeyframeEffect).target!.getAttribute('data-col')).filter((c) => c !== null))]);
    expect(cols).toEqual(['3']);
    await expect(page.getByRole('status')).toHaveText(/^Comparator 1-2 added\./);

    await page.getByRole('button', { name: 'Undo' }).click();
    expect(await animationEnds(page)).toEqual([]);
    await page.getByRole('button', { name: 'Clear' }).click();
    expect(await animationEnds(page)).toEqual([]);
    await page.getByRole('button', { name: 'Undo' }).click();
    expect(await animationEnds(page)).toEqual([]);

    await page.getByRole('button', { name: 'Replay' }).click();
    const replay = await animationEnds(page);
    expect(Math.max(...replay)).toBe(3 * 250 + 150);

    await page.goto('/#/hole/7');
    for (let i = 0; i < 20; i++) await addAll(page, '12 23');
    await page.getByRole('button', { name: 'Replay' }).click();
    expect(Math.max(...(await animationEnds(page)))).toBeLessThanOrEqual(3000);
    // The trace finishes: every line ends drawn.
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    expect(await animationEnds(page)).toEqual([]);
  });

  test('with prefers-reduced-motion: reduce, every trace is drawn at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/hole/3');
    await addAll(page, '12');
    expect(await animationEnds(page)).toEqual([]);
    await page.getByRole('button', { name: 'Replay' }).click();
    expect(await animationEnds(page)).toEqual([]);
    await addAll(page, '34 13 24 23');
    expect(await animationEnds(page)).toEqual([]);
  });
});

test('a solved hole runs real numbers, says why it is proven, and links to "How it works" (AC-19, AC-20)', async ({ page }) => {
  await page.goto('/#/hole/3');
  await addAll(page, FIXTURE_4);
  // The solved message is there at once, whatever the numbers are doing.
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
  const message = page.locator('.numbers-message');
  await expect(message).toHaveText(/^Real numbers, same network: (\d+) (\d+) (\d+) (\d+) comes out (\d+) (\d+) (\d+) (\d+)\.$/);
  const read = async () => {
    const m = (await message.textContent())!.match(/\d+/g)!.map(Number);
    return { input: m.slice(0, 4), output: m.slice(4) };
  };
  const first = await read();
  expect(new Set(first.input).size).toBe(4);
  expect(first.output).toEqual([...first.input].sort((a, b) => a - b));
  expect(first.input).not.toEqual(first.output);
  await expect(page.locator('[data-output]')).toHaveText(first.output.map(String));
  await page.getByRole('button', { name: 'Another list' }).click();
  const second = await read();
  expect(second.output).toEqual([...second.input].sort((a, b) => a - b));

  await expect(page.locator('.proof-message')).toHaveText('16 inputs of 0s and 1s are enough to prove this network sorts every list of 4 numbers.');
  await expect(page.locator('.par-message')).toContainText('Par 5 cannot be beaten: it is a proven minimum.');
  await page.getByRole('link', { name: 'Why 0s and 1s are enough' }).click();
  await expect(page).toHaveURL(/#\/how$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How it works');
});

test('"How it works" from the header: its headings, the pars and no request (AC-21)', async ({ page }) => {
  await page.goto('/');
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['The rules', 'What a comparator does', 'Why 0s and 1s are enough', 'Pars']);
  await expect(page.getByRole('columnheader')).toHaveText(['Wires', 'Par', 'Checked here or cited']);
  await expect(page.locator('table.pars tbody tr')).toHaveCount(7);
  await expect(page.getByText(/All seven pars are proven results/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Sorting network/ })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Sorting_network');
  await expect(page.getByRole('link', { name: 'How it works', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('the live region is in the page before its first message, and says each change (AC-22, R1.1-2)', async ({ page }) => {
  await page.goto('/#/hole/1');
  const live = page.getByRole('status');
  await expect(live).toHaveCount(1);
  await expect(live).toHaveText('');
  expect(await live.evaluate((el) => getComputedStyle(el).display)).not.toBe('none');
  expect(await live.evaluate((el) => getComputedStyle(el).visibility)).toBe('visible');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  await expect(page.getByRole('group', { name: 'Board: hole 1, 2 wires' })).toBeVisible();
  // Keyboard and screen reader: Enter on a wire of a solved hole says why nothing was added.
  await addAll(page, '12');
  await expect(live).toHaveText('Sorted in 1 stroke. Par.');
  await wire(page, 1).focus();
  await page.keyboard.press('Enter');
  await expect(live).toHaveText('This hole sorts. Undo or Clear to keep playing.');
  await page.keyboard.press('Control+z');
  await expect(live).toHaveText('Comparator removed. 1 of 4 inputs still comes out wrong.');
});

test('the whole course solves at par, by keyboard digits', async ({ page }) => {
  await page.goto('/#/hole/7');
  await page.locator('.board').focus();
  for (const d of FIXTURE_8.replace(/ /g, '')) await page.keyboard.press(d);
  await expect(page.locator('.solved-message')).toHaveText('Sorted in 19 strokes. Par.');
  await expect(page.locator('.proof-message')).toHaveText('256 inputs of 0s and 1s are enough to prove this network sorts every list of 8 numbers.');
});

// Milestone 3, review round 1, in a real browser: R3.1-1 to R3.1-7.
import { expect, test, type Page } from '@playwright/test';

const FIXTURE_4 = '12 34 13 24 23';
const KEY = 'sng.progress.v1';

const wire = (page: Page, w: number) => page.getByRole('button', { name: `Wire ${w}`, exact: true });
const network = (page: Page) =>
  page.locator('[data-comparator]').evaluateAll((els) => els.map((e) => e.getAttribute('data-comparator')).join(' '));
const removeButton = (page: Page, i: number) => page.locator('.comparator-row button').nth(i);
const stored = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const totals = (page: Page) => page.locator('.scorecard .totals');

/**
 * Each click's event time and `detail`, as the page saw them. A step that expects two quick presses to be
 * both taken asserts their gap too: after 500 ms both are taken whatever the rule (R3.F4-1).
 */
const recordClicks = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { clicks: { t: number; detail: number }[] };
    w.clicks = [];
    document.addEventListener('click', (e) => w.clicks.push({ t: e.timeStamp, detail: e.detail }), true);
  });
const clicks = (page: Page) => page.evaluate(() => (window as unknown as { clicks: { t: number; detail: number }[] }).clicks);

async function addAll(page: Page, text: string, tap = false) {
  for (const p of text.split(' ').filter(Boolean)) {
    for (const d of p) {
      if (tap) await wire(page, Number(d)).tap();
      else await wire(page, Number(d)).click();
    }
  }
}

test.describe('R3.1-1: a double press on "Remove" takes one comparator', () => {
  test('a double-click on a desktop', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12 34 13 24');
    await removeButton(page, 1).dblclick();
    await expect(page.locator('.comparator-row')).toHaveCount(3);
    expect(await network(page)).toBe('1-2 1-3 2-4');
    // The nearest case the old code got right: a keyboard press right after takes the next one.
    await removeButton(page, 1).focus();
    await page.keyboard.press('Enter');
    expect(await network(page)).toBe('1-2 2-4');
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
    test('two quick taps at the same point', async ({ page }) => {
      await page.goto('/#/hole/3');
      await addAll(page, '12 34 13 24', true);
      const btn = removeButton(page, 1);
      await btn.scrollIntoViewIfNeeded();
      const b = (await btn.boundingBox())!;
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await expect(page.locator('.comparator-row')).toHaveCount(3);
      expect(await network(page)).toBe('1-2 1-3 2-4');
    });
  });
});

test.describe('R3.1-2: two tabs of the game', () => {
  test('(a) a best made in one tab is not written away by the other tab\'s save', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await a.goto('/#/hole/3');
    await b.goto('/#/hole/3');
    await addAll(a, FIXTURE_4);
    await expect(a.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    // Tab B hears it: the best, and hole 3's network, are shown there too.
    await expect(b.locator('.scorecard tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '5', '0']);
    expect(await network(b)).toBe('1-2 3-4 1-3 2-4 2-3');
    // B's next change, on another hole, keeps them.
    await b.getByRole('button', { name: 'Hole 4, 5 wires', exact: true }).click();
    await expect(heading(b)).toHaveText('Hole 4: 5 wires');
    await addAll(b, '12');
    const v = JSON.parse((await stored(b))!);
    expect(v.holes['3']).toEqual({ network: '1234132423', best: '1234132423' });
    expect(v.holes['4']).toEqual({ network: '12' });
    await a.reload();
    await expect(a.locator('.scorecard tbody tr').nth(2).locator('td')).toHaveText(['4', '5', '5', '0']);
    await expect(totals(a)).toHaveText('1 of 7 holes, at par');
  });

  test('(b) "Reset all progress" in one tab is not undone by the other tab\'s next action', async ({ context }) => {
    const a = await context.newPage();
    await a.goto('/#/hole/3');
    await addAll(a, FIXTURE_4);
    const b = await context.newPage();
    await b.goto('/#/hole/3');
    await expect(totals(b)).toHaveText('1 of 7 holes, at par');
    await a.getByRole('button', { name: 'Reset all progress', exact: true }).click();
    await a.locator('.reset-question').getByRole('button', { name: 'Reset', exact: true }).click();
    expect(await stored(a)).toBeNull();
    // Tab B hears the reset.
    await expect(totals(b)).toHaveText('No hole solved yet.');
    await expect(b.getByRole('status')).toHaveText('All progress was reset in another tab.');
    await b.getByRole('button', { name: 'Hole 2, 3 wires', exact: true }).click();
    await expect(heading(b)).toHaveText('Hole 2: 3 wires');
    expect(await stored(b)).toBeNull();
    await a.reload();
    await expect(totals(a)).toHaveText('No hole solved yet.');
    expect(await stored(a)).toBeNull();
  });
});

test('R3.1-3: a "Remove" is saved; after a reload the comparator stays gone', async ({ page }) => {
  await page.goto('/#/hole/3');
  await addAll(page, '12 34 13');
  await removeButton(page, 1).click();
  expect(await network(page)).toBe('1-2 1-3');
  await page.reload();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  expect(await network(page)).toBe('1-2 1-3');
});

test('R3.1-4: holding Enter on "Keep" closes the question and leaves it closed', async ({ page }) => {
  await page.goto('/#/hole/3');
  await addAll(page, '12');
  await page.getByRole('button', { name: 'Reset all progress', exact: true }).click();
  await page.getByRole('button', { name: 'Keep', exact: true }).focus();
  for (let i = 0; i < 6; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.locator('.reset-question')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Reset all progress', exact: true })).toBeFocused();
  // The nearest case: one more Enter, pressed anew, opens the question.
  await page.keyboard.press('Enter');
  await expect(page.locator('.reset-question')).toBeVisible();
});

test.describe('R3.1-5: after a "Remove" on a long list the page stays where it was', () => {
  for (const [name, use] of [
    ['a phone', { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }],
    ['a desktop', { viewport: { width: 1280, height: 800 } }],
  ] as const) {
    test.describe(name, () => {
      test.use(use);
      test('a pointer press keeps the page; a keyboard press shows the heading', async ({ page }) => {
        const tap = name === 'a phone';
        await page.goto('/#/hole/7');
        for (let i = 0; i < 15; i++) await addAll(page, '12 23', tap);
        const btn = removeButton(page, 27);
        await btn.scrollIntoViewIfNeeded();
        const before = await page.evaluate(() => window.scrollY);
        const b = (await btn.boundingBox())!;
        if (tap) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await expect(page.locator('.comparator-row')).toHaveCount(29);
        await expect(page.locator('#comparators-heading')).toBeFocused();
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(60);
        // From the keyboard the focus is shown: the heading is scrolled into view.
        await removeButton(page, 26).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.comparator-row')).toHaveCount(28);
        await expect(page.locator('#comparators-heading')).toBeInViewport();
      });
    });
  }
});

test('R3.1-6: the header\'s name on the play screen adds no history entry; Back returns to the hole before', async ({ page }) => {
  await page.goto('/#/hole/3');
  await page.getByRole('button', { name: 'Hole 5, 6 wires', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 5: 6 wires');
  await page.getByRole('link', { name: 'Sorting Network Golf' }).click();
  await expect(page).toHaveURL(/#\/hole\/5$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/hole\/3$/);
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  // The nearest case: from "How it works" the name goes to the course.
  await page.getByRole('link', { name: 'How it works', exact: true }).click();
  await page.getByRole('link', { name: 'Sorting Network Golf' }).click();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
});

test('R3.1-7: a first visit through a hole\'s link stores nothing', async ({ page }) => {
  await page.goto('/#/hole/5');
  await expect(heading(page)).toHaveText('Hole 5: 6 wires');
  await page.getByRole('button', { name: 'Hole 2, 3 wires', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 2: 3 wires');
  await page.reload();
  expect(await stored(page)).toBeNull();
});

// ---- Manager's re-check plan (acceptance/m3.md) ----

/** A tab that never hears the others: a capture listener stops every `storage` event before the app's. */
const deaf = () => window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true);

test.describe('re-check: double presses on the middle and the last row', () => {
  for (const row of ['middle', 'last'] as const) {
    test(`a mouse dblclick() on the ${row} row takes one`, async ({ page }) => {
      await page.goto('/#/hole/3');
      await addAll(page, '12 34 13 24');
      await removeButton(page, row === 'middle' ? 1 : 3).dblclick();
      await expect(page.locator('.comparator-row')).toHaveCount(3);
      expect(await network(page)).toBe(row === 'middle' ? '1-2 1-3 2-4' : '1-2 3-4 1-3');
    });
  }

  test.describe('touch', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
    for (const row of ['middle', 'last'] as const) {
      for (const gap of [120, 300]) {
        test(`two CDP taps ${gap} ms apart on the ${row} row take one`, async ({ page }) => {
          await page.goto('/#/hole/3');
          await addAll(page, '12 34 13 24', true);
          const btn = removeButton(page, row === 'middle' ? 1 : 3);
          await btn.scrollIntoViewIfNeeded();
          const b = (await btn.boundingBox())!;
          const cdp = await page.context().newCDPSession(page);
          const tap = async () => {
            const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          };
          await tap();
          // The gap between the taps is the input under test (D-40).
          await page.waitForTimeout(gap);
          await tap();
          await expect(page.locator('.comparator-row')).toHaveCount(3);
          expect(await network(page)).toBe(row === 'middle' ? '1-2 1-3 2-4' : '1-2 3-4 1-3');
        });
      }
    }
  });
});

test.describe('re-check: tabs', () => {
  for (const order of ['the older tab is stale', 'the newer tab is stale'] as const) {
    test(`${order}: its change keeps the other tab's best and networks`, async ({ context }) => {
      const first = await context.newPage();
      await first.goto('/#/hole/5');
      await addAll(first, '12');
      const second = await context.newPage();
      if (order === 'the newer tab is stale') await second.addInitScript(deaf);
      else await first.addInitScript(deaf);
      await second.goto('/#/hole/5');
      if (order === 'the older tab is stale') await first.reload();
      const [stale, fresh] = order === 'the older tab is stale' ? [first, second] : [second, first];
      await fresh.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
      await expect(heading(fresh)).toHaveText('Hole 3: 4 wires');
      await addAll(fresh, FIXTURE_4);
      await fresh.getByRole('button', { name: /^Hole 1, 2 wires/ }).click();
      await expect(heading(fresh)).toHaveText('Hole 1: 2 wires');
      await addAll(fresh, '12');
      await expect(totals(fresh)).toHaveText('2 of 7 holes, at par');
      // The stale tab heard nothing and still shows nothing solved; its first change is a Remove.
      await expect(totals(stale)).toHaveText('No hole solved yet.');
      await removeButton(stale, 0).click();
      await expect(totals(stale)).toHaveText('2 of 7 holes, at par');
      const v = JSON.parse((await stored(stale))!);
      expect(v.holes['3']).toEqual({ network: '1234132423', best: '1234132423' });
      expect(v.holes['1']).toEqual({ network: '12', best: '12' });
      // Hole 5 was emptied by the stale tab's Remove: an empty hole is not stored.
      expect(v.holes['5']).toBeUndefined();
      const fresh2 = await context.newPage();
      await fresh2.goto('/#/hole/3');
      await expect(totals(fresh2)).toHaveText('2 of 7 holes, at par');
      expect(await network(fresh2)).toBe('1-2 3-4 1-3 2-4 2-3');
    });
  }

  test('three tabs: bests from two of them survive the third\'s change', async ({ context }) => {
    const [a, b, c] = [await context.newPage(), await context.newPage(), await context.newPage()];
    for (const p of [a, b, c]) await p.goto('/#/hole/1');
    await addAll(a, '12');
    await b.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
    await expect(heading(b)).toHaveText('Hole 3: 4 wires');
    await addAll(b, FIXTURE_4);
    await c.getByRole('button', { name: /^Hole 4, 5 wires/ }).click();
    await expect(heading(c)).toHaveText('Hole 4: 5 wires');
    await addAll(c, '12');
    for (const p of [a, b, c]) await expect(totals(p)).toHaveText('2 of 7 holes, at par');
    const d = await context.newPage();
    await d.goto('/#/hole/4');
    await expect(totals(d)).toHaveText('2 of 7 holes, at par');
    expect(await network(d)).toBe('1-2');
  });

  test('a Reset in one tab is heard at once in another: it shows nothing solved, has nothing to undo, and its new play keeps nothing from before', async ({ context }) => {
    const a = await context.newPage();
    await a.goto('/#/hole/5');
    await addAll(a, '12');
    await a.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
    await expect(heading(a)).toHaveText('Hole 3: 4 wires');
    await addAll(a, FIXTURE_4);
    const b = await context.newPage();
    await b.goto('/#/hole/5');
    await expect(totals(b)).toHaveText('1 of 7 holes, at par');
    await a.getByRole('button', { name: 'Reset all progress', exact: true }).click();
    await a.locator('.reset-question').getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(totals(b)).toHaveText('No hole solved yet.');
    await expect(b.getByRole('status')).toHaveText('All progress was reset in another tab.');
    expect(await network(b)).toBe('');
    await expect(b.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await expect(b.getByRole('button', { name: 'Clear', exact: true })).toBeDisabled();
    await expect(b.locator('.comparator-row')).toHaveCount(0);
    expect(await stored(b)).toBeNull();
    // New play in B, then a change of hole: only the new play is kept.
    await addAll(b, '34');
    await b.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
    await expect(heading(b)).toHaveText('Hole 3: 4 wires');
    expect(await network(b)).toBe('');
    expect(JSON.parse((await stored(b))!).holes).toEqual({ '5': { network: '34' } });
    for (const p of [a, b]) {
      await p.reload();
      await expect(totals(p)).toHaveText('No hole solved yet.');
    }
    const n = await context.newPage();
    await n.goto('/#/hole/3');
    await expect(totals(n)).toHaveText('No hole solved yet.');
    expect(await network(n)).toBe('');
  });

  const changes: [string, (p: Page) => Promise<void>][] = [
    ['an add', (p) => addAll(p, '34')],
    ['a Remove', (p) => removeButton(p, 0).click()],
    ['an Undo', (p) => p.getByRole('button', { name: 'Undo', exact: true }).click()],
    ['a Clear', (p) => p.getByRole('button', { name: 'Clear', exact: true }).click()],
    ['a change of hole', (p) => p.getByRole('button', { name: /^Hole 2, 3 wires/ }).click()],
  ];
  for (const [name, act] of changes) {
    test(`a Reset in one tab, then ${name} in another that never hears it: nothing comes back`, async ({ context }) => {
      const a = await context.newPage();
      await a.goto('/#/hole/5');
      await addAll(a, '12');
      await a.getByRole('button', { name: /^Hole 3, 4 wires/ }).click();
      await expect(heading(a)).toHaveText('Hole 3: 4 wires');
      await addAll(a, FIXTURE_4);
      const b = await context.newPage();
      await b.addInitScript(deaf);
      await b.goto('/#/hole/5');
      await expect(totals(b)).toHaveText('1 of 7 holes, at par');
      await a.getByRole('button', { name: 'Reset all progress', exact: true }).click();
      await a.locator('.reset-question').getByRole('button', { name: 'Reset', exact: true }).click();
      expect(await stored(a)).toBeNull();
      // B heard nothing.
      await expect(totals(b)).toHaveText('1 of 7 holes, at par');
      await act(b);
      await expect(totals(b)).toHaveText('No hole solved yet.');
      await expect(b.getByRole('status')).toHaveText('All progress was reset in another tab.');
      expect(await stored(b)).toBeNull();
      for (const p of [a, b]) {
        await p.reload();
        await expect(totals(p)).toHaveText('No hole solved yet.');
      }
      const n = await context.newPage();
      await n.goto('/#/hole/5');
      await expect(totals(n)).toHaveText('No hole solved yet.');
      expect(await network(n)).toBe('');
    });
  }
});

test('re-check: Back after a Reset stores nothing (R3.1-7\'s class)', async ({ page }) => {
  await page.goto('/#/hole/5');
  await addAll(page, '12');
  await page.getByRole('button', { name: 'Reset all progress', exact: true }).click();
  await page.locator('.reset-question').getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(heading(page)).toHaveText('Hole 3: 4 wires');
  await page.goBack();
  await expect(heading(page)).toHaveText('Hole 5: 6 wires');
  expect(await stored(page)).toBeNull();
});

// ---- Manager's re-check at eaccd26 and R3.2-1: only a second press on the same row is held back ----

test.describe('R3.2-1: presses on two different rows take both; a double press leaves the focus on the heading', () => {
  test('mouse: the first row, then the last, at once; then a dblclick() and an Enter', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, FIXTURE_4);
    await removeButton(page, 0).click();
    await removeButton(page, 3).click();
    await expect(page.locator('.comparator-row')).toHaveCount(3);
    expect(await network(page)).toBe('3-4 1-3 2-4');
    await expect(page.locator('#comparators-heading')).toBeFocused();
    // A double-click on the middle row takes one, and the focus is on the heading, so an Enter takes nothing.
    await removeButton(page, 1).dblclick();
    expect(await network(page)).toBe('3-4 2-4');
    await expect(page.locator('#comparators-heading')).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await network(page)).toBe('3-4 2-4');
  });

  test.describe('touch', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
    for (const gap of [120, 300]) {
      test(`CDP taps ${gap} ms apart on two different rows take both; a double tap leaves the focus on the heading`, async ({ page }) => {
        await page.goto('/#/hole/3');
        await addAll(page, FIXTURE_4, true);
        const cdp = await page.context().newCDPSession(page);
        const tapOn = async (i: number) => {
          const btn = removeButton(page, i);
          await btn.scrollIntoViewIfNeeded();
          const b = (await btn.boundingBox())!;
          const p = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        await tapOn(3);
        // The gap between the taps is the input under test (D-40).
        await page.waitForTimeout(gap);
        await tapOn(0);
        await expect(page.locator('.comparator-row')).toHaveCount(3);
        expect(await network(page)).toBe('3-4 1-3 2-3');
        // A double tap on the middle row.
        await page.waitForTimeout(600);
        await tapOn(1);
        await page.waitForTimeout(gap);
        await tapOn(1);
        await expect(page.locator('.comparator-row')).toHaveCount(2);
        expect(await network(page)).toBe('3-4 2-3');
        await expect(page.locator('#comparators-heading')).toBeFocused();
      });
    }
  });
});

// ---- R3.F1-1: a double press at one point takes one, even when the rows move under the pointer ----

test.describe('R3.F1-1: a double press on the last row takes one when the page moves', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('hole 3, 1-2 3-4 1-3 2-4, the page scrolled to its bottom: a dblclick() on the last "Remove" takes one', async ({ page }) => {
    await page.goto('/#/hole/3');
    await addAll(page, '12 34 13 24');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const b = (await removeButton(page, 3).boundingBox())!;
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator('.comparator-row')).toHaveCount(3);
    expect(await network(page)).toBe('1-2 3-4 1-3');
    await expect(page.locator('#comparators-heading')).toBeFocused();
    // The nearest case the old code got right, beside it: the first, then the last, are both taken.
    await removeButton(page, 0).click();
    await removeButton(page, 1).click();
    expect(await network(page)).toBe('3-4');
  });

  test('a long list, the last row 40 px above the window\'s bottom: a double press takes one', async ({ page }) => {
    await page.goto('/#/hole/7');
    for (let i = 0; i < 6; i++) await addAll(page, '12 23');
    const last = removeButton(page, 11);
    await last.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - (window.innerHeight - 40)));
    const b = (await last.boundingBox())!;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    await page.mouse.click(x, y);
    await page.mouse.click(x, y, { clickCount: 2 });
    await expect(page.locator('.comparator-row')).toHaveCount(11);
    // The second press may land on no control once the page has moved; never on a "Remove".
    expect(await page.evaluate(() => !!document.activeElement?.closest('.comparator-row'))).toBe(false);
  });
});

// ---- R3.F2-1: a quick single click on the row the page moved under the mouse is taken ----

test.describe('R3.F2-1: hole 3 solved, page at its top, 1280 x 800: removing row 1 moves the last row under the pointer', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  const centre = async (page: Page, i: number) => {
    const b = (await removeButton(page, i).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  async function solvedAtTop(page: Page) {
    await page.goto('/#/hole/3');
    await addAll(page, FIXTURE_4);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    await page.evaluate(() => window.scrollTo(0, 0));
    await recordClicks(page);
  }

  test('the finding\'s case: a click on row 1, then a quick click on the last row, takes both', async ({ page }) => {
    await solvedAtTop(page);
    const first = await centre(page, 0);
    await page.mouse.click(first.x, first.y);
    await expect(page.locator('.comparator-row')).toHaveCount(4);
    // The list moved up without a scroll; the last row is now a few px from the first press.
    const last = await centre(page, 3);
    expect(Math.abs(last.y - first.y)).toBeLessThan(20);
    await page.mouse.click(last.x, last.y);
    await expect(page.locator('.comparator-row')).toHaveCount(3);
    expect(await network(page)).toBe('3-4 1-3 2-4');
    const c = await clicks(page);
    expect(c.map((k) => k.detail)).toEqual([1, 1]);
    expect(c[1].t - c[0].t).toBeLessThan(500);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test('the nearest case the old code got right: a double-click on row 1 there takes one', async ({ page }) => {
    await solvedAtTop(page);
    const first = await centre(page, 0);
    await page.mouse.dblclick(first.x, first.y);
    await expect(page.locator('.comparator-row')).toHaveCount(4);
    expect(await network(page)).toBe('3-4 1-3 2-4 2-3');
    expect((await clicks(page)).map((k) => k.detail)).toEqual([1, 2]);
    await expect(page.locator('#comparators-heading')).toBeFocused();
  });

  test('the nearest case the old code got right: a double-click on the last row of the solved list, scrolled into view, takes one', async ({ page }) => {
    await solvedAtTop(page);
    // At the top of the page the last row is below the window; bring it in, as a player would.
    await removeButton(page, 4).scrollIntoViewIfNeeded();
    const last = await centre(page, 4);
    await page.mouse.dblclick(last.x, last.y);
    await expect(page.locator('.comparator-row')).toHaveCount(4);
    expect(await network(page)).toBe('1-2 3-4 1-3 2-4');
  });
});

// ---- R3.F3-1: a double tap near the edge of the last row on a long list takes one ----

test.describe('R3.F3-1: a phone, hole 7 with 12 rows, the last row 150 px above the window\'s bottom', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  for (const [edge, inset, drift] of [
    ['bottom', 2, 4],
    ['bottom', 4, 8],
    ['top', 2, 4],
  ] as const) {
    test(`CDP taps ${inset} px inside the button's ${edge} edge, then ${drift} px further out: one taken`, async ({ page, context }) => {
      // Twelve rows stored, as after a reload (AC-26).
      await page.goto('/#/hole/7');
      const net = '12 34 56 78 13 24 57 68 23 67 14 58'.replace(/ /g, '');
      await page.evaluate(([k, n]) => localStorage.setItem(k, JSON.stringify({ version: 1, last: 7, holes: { 7: { network: n } } })), [KEY, net]);
      await page.reload();
      await expect(page.locator('.comparator-row')).toHaveCount(12);
      const last = removeButton(page, 11);
      await last.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().bottom - (window.innerHeight - 150)));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const b = (await last.boundingBox())!;
      const x = b.x + b.width / 2;
      const y1 = edge === 'top' ? b.y + inset : b.y + b.height - inset;
      const y2 = edge === 'top' ? y1 - drift : y1 + drift;
      const client = await context.newCDPSession(page);
      const tap = async (y: number) => {
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await tap(y1);
      await expect(page.locator('.comparator-row')).toHaveCount(11);
      // The gap is the input under test (D-40): well inside the 500 ms window.
      await page.waitForTimeout(150);
      await tap(y2);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await expect(page.locator('.comparator-row')).toHaveCount(11);
    });
  }
});

// ---- R3.F3-2: a click with no pointerType (Firefox before 129, Safari before 18.2) ----

test.describe('R3.F3-2: R3.F2-1\'s case in a browser whose click carries no pointerType', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('a click on row 1, then a quick click on the last row the page moved there, takes both', async ({ page }) => {
    await page.addInitScript(() => {
      const d = Object.getOwnPropertyDescriptor(PointerEvent.prototype, 'pointerType')!;
      Object.defineProperty(PointerEvent.prototype, 'pointerType', {
        configurable: true,
        get(this: PointerEvent) {
          return this.type === 'click' ? undefined : d.get!.call(this);
        },
      });
    });
    await page.goto('/#/hole/3');
    await addAll(page, FIXTURE_4);
    await expect(page.locator('.solved-message')).toHaveText('Sorted in 5 strokes. Par.');
    await page.evaluate(() => window.scrollTo(0, 0));
    const types = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          document.addEventListener('click', (e) => resolve(String((e as PointerEvent).pointerType)), { once: true, capture: true });
          document.body.dispatchEvent(new PointerEvent('click', { pointerType: 'mouse' }));
        }),
    );
    expect(types).toBe('undefined');
    // After the check above, so that its synthetic click is not counted (R3.F4-1).
    await recordClicks(page);
    const centre = async (i: number) => {
      const b = (await removeButton(page, i).boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const first = await centre(0);
    await page.mouse.click(first.x, first.y);
    await expect(page.locator('.comparator-row')).toHaveCount(4);
    const last = await centre(3);
    expect(Math.abs(last.y - first.y)).toBeLessThan(20);
    await page.mouse.click(last.x, last.y);
    await expect(page.locator('.comparator-row')).toHaveCount(3);
    expect(await network(page)).toBe('3-4 1-3 2-4');
    // Two single clicks inside the 500 ms window, or the step would pass whatever the rule (R3.F4-1).
    const c = await clicks(page);
    expect(c.map((k) => k.detail)).toEqual([1, 1]);
    expect(c[1].t - c[0].t).toBeLessThan(500);
    // The nearest case the old code got right: a double-click there still takes one.
    const now = await centre(0);
    await page.mouse.dblclick(now.x, now.y);
    await expect(page.locator('.comparator-row')).toHaveCount(2);
  });
});

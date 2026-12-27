/**
 * Milestone 1b in Chromium, at 375 x 667 (touch) and 1280 x 800: AC-15's browser clauses (CR-6: storage that can be
 * read but not written; progress removed while a tab is open).
 */
import { expect, test } from '@playwright/test';
import { setOptimum, tapWord, watchErrors } from './helpers';

const isPhone = (name: string) => name === 'phone';

test('AC-15 (CR-6, R1a.2-1): with storage readable but not writable, the page keeps its progress and sends each event once', async ({ page }, info) => {
  const touch = isPhone(info.project.name);
  const errors = watchErrors(page);
  await page.goto('/#/level/w1-02');
  await tapWord(page, 3, touch); // an item stored earlier
  await page.addInitScript(() => {
    const sent: unknown[] = [];
    (window as unknown as { hintwise: unknown; sent: unknown[] }).sent = sent;
    (window as unknown as { hintwise: unknown }).hintwise = { track: (name: string, props: unknown) => sent.push([name, props]) };
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'line-break:progress') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return real.call(this, key, value);
    };
  });
  await page.goto('about:blank');
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('link', { name: 'Levels' }).click();
  await expect(page.locator('.level-link').first()).toContainText('Optimal · best 85');
  await expect(page.locator('.level-link').nth(1)).toContainText('Not set yet');
  await page.locator('.level-link').first().click();
  await expect(page.locator('.tally')).toContainText('Moves: 5');
  const sent = await page.evaluate(() => (window as unknown as { sent: unknown[] }).sent);
  expect(sent).toEqual([
    ['level_start', { level: 'w1-01' }],
    ['level_solved', { level: 'w1-01', optimal: true }],
  ]);
  errors.expectNone();
});

test('AC-15 (CR-6, R1a.2-2): progress removed in another tab is never written back', async ({ context, page }, info) => {
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w1-01');
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await page.getByRole('link', { name: 'Levels' }).click();
  await expect(page.locator('.level-link').first()).toContainText('Optimal · best 85');
  const other = await context.newPage();
  await other.goto('/#/about');
  await other.evaluate(() => localStorage.removeItem('line-break:progress'));
  await expect(page.locator('.level-link').first()).toContainText('Not set yet');
  await page.locator('.level-link').nth(1).click();
  await tapWord(page, 3, touch);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('line-break:progress') ?? 'null'));
  expect(Object.keys(stored.levels)).toEqual(['w1-02']);
  expect(stored.tracked).toEqual(['level_start:w1-02']);
});

/**
 * Milestone 3 in a real browser: AC-30 ("More programs" from the menu and the day card), AC-31 (a program's link,
 * copied and opened in a fresh page; one of today's five; an unknown id), AC-32 (`#/why`) and AC-33 (`#/nobody`),
 * with no sideways scroll at 375 px on the new pages.
 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Puzzle } from '../src/core/bank';
import { moreOrder } from '../src/core/day';
import { expect, test } from './fixtures';

// Read as a file: Playwright's loader takes no JSON module without an import attribute.
const bank = JSON.parse(readFileSync('src/data/bank.json', 'utf8')) as Puzzle[];
const startLine = (id: number) => `Start: ${bank.find((p) => p.id === id)!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`;
const rightSide = (id: number) => (bank.find((p) => p.id === id)!.verdict === 'stops' ? 'It stops' : 'It never stops');
const wrongSide = (id: number) => (bank.find((p) => p.id === id)!.verdict === 'stops' ? 'It never stops' : 'It stops');

async function open(page: Page, hash = '#/') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
  await page.goto(`/${hash}`);
}
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('AC-30: "More programs" from the menu: the order, no chips, the streak, and a reload', async ({ page }) => {
  await open(page);
  await page.getByRole('link', { name: 'More programs' }).first().click();
  await expect(page).toHaveURL(/#\/more$/);
  await expect(page.locator('#program-heading')).toHaveText('More programs');
  await expect(page.locator('#program-heading')).toBeFocused();
  await expect(page.locator('.menu a[aria-current="page"]')).toHaveText('More programs');
  await expect(page.locator('.streak')).toHaveText('Right calls in a row: 0');
  await expect(page.locator('.balance')).toHaveCount(0);
  const order = moreOrder(bank, 1).map((p) => p.id);
  await expect(page.locator('.card li').first()).toHaveText(startLine(order[0]));
  await press(page, rightSide(order[0]));
  await expect(page.locator('.result h3')).toHaveText('You were right');
  await expect(page.locator('.streak')).toHaveText('Right calls in a row: 1');
  await press(page, 'Next program');
  await press(page, rightSide(order[1]));
  await expect(page.locator('.streak')).toHaveText('Right calls in a row: 2');
  await press(page, 'Next program');
  await press(page, wrongSide(order[2]));
  await expect(page.locator('.result h3')).toHaveText('You were wrong');
  await expect(page.locator('.streak')).toHaveText('Right calls in a row: 0');
  await page.reload();
  await expect(page.locator('.card li').first()).toHaveText(startLine(order[3]));
  await expect(page.locator('.streak')).toHaveText('Right calls in a row: 0');
});

test('AC-30 and AC-33: the day card offers "More programs" and "The one nobody knows"', async ({ page }) => {
  await open(page);
  for (let k = 0; k < 5; k++) {
    await press(page, 'It stops');
    await press(page, 'Just run it');
    if (k < 4) await press(page, 'Next program');
  }
  await page.locator('.day-card').getByRole('link', { name: 'The one nobody knows' }).click();
  await expect(page.locator('#nobody-heading')).toBeFocused();
  await page.goBack();
  await expect(page.locator('.day-card')).toBeVisible();
  await page.locator('.day-card').getByRole('link', { name: 'More programs' }).click();
  await expect(page.locator('#program-heading')).toHaveText('More programs');
});

test('AC-31: a result\'s link is copied; opened in a fresh page it shows the program with no chips, and its bet is a More bet', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
  await open(page, '#/more');
  const first = moreOrder(bank, 1)[0].id;
  await press(page, 'It stops');
  await press(page, 'Send this program to a friend');
  await expect(page.locator('.send-status')).toHaveText('Copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`https://will-it-stop.hintwise.org/#/p/${first}`);

  // A friend's browser: the same program, the two buttons, no chips.
  const friend = await browser.newContext({ reducedMotion: 'reduce' });
  const other = await friend.newPage();
  await other.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
  await other.goto(`/${new URL(link).hash}`);
  await expect(other.locator('#program-heading')).toHaveText(`Program ${first}`);
  await expect(other.locator('.card li').first()).toHaveText(startLine(first));
  await expect(other.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
  await expect(other.getByRole('button', { name: 'It never stops', exact: true })).toBeVisible();
  await expect(other.locator('.balance')).toHaveCount(0);
  await press(other, 'It never stops');
  await expect(other.locator('.result h3')).toBeVisible();
  // It counts as a "More programs" bet there: More offers the next one.
  await other.reload();
  await expect(other.locator('.result h3')).toBeVisible();
  await other.getByRole('link', { name: 'More programs' }).first().click();
  await expect(other.locator('.card li').first()).toHaveText(startLine(moreOrder(bank, 1)[1].id));
  await friend.close();
});

test('AC-31: a link to one of today\'s five opens today\'s set where the player is; an unknown id says "No such program."', async ({ page }) => {
  await open(page, '#/p/10');
  await expect(page.locator('.link-notice')).toHaveText("This one is number 4 of today's five.");
  await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
  await expect(page).toHaveURL(/#\/$/);
  await page.goto('/#/p/12345');
  await expect(page.locator('#program-heading')).toHaveText('No such program.');
  await page.getByRole('link', { name: "Today's programs" }).click();
  await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
});

test('AC-30 and AC-31 (R3.1-1): a day played, then the next day: More skips its five, and a link to one shows its result', async ({ page }) => {
  await open(page);
  for (let k = 0; k < 5; k++) {
    await press(page, 'It stops');
    await press(page, 'Just run it');
    if (k < 4) await press(page, 'Next program');
  }
  await expect(page.locator('.day-card')).toBeVisible();
  const day1 = [1, 4, 7, 10, 13];
  await page.clock.setFixedTime(new Date('2026-12-27T08:00:00Z'));
  await page.goto('/#/more');
  await page.reload();
  const order = moreOrder(bank, 2).map((p) => p.id);
  expect(order.slice(0, 5)).toEqual(day1);
  const offered: number[] = [];
  for (let k = 0; k < 3; k++) {
    const shown = await page.locator('.card li').first().textContent();
    offered.push(order.find((id) => startLine(id) === shown)!);
    await press(page, 'It stops');
    await press(page, 'Next program');
  }
  expect(offered).toEqual(order.filter((id) => !day1.includes(id)).slice(0, 3));
  // A link to day 1's third program (id 7, which stops): its result, not the buttons.
  await page.goto('/#/p/7');
  await expect(page.locator('#program-heading')).toHaveText('Program 7');
  await expect(page.locator('.result h3')).toHaveText('You were right');
  await expect(page.locator('.past-set')).toHaveText('You bet on this one in Set #1.');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toHaveCount(0);
});

test('AC-32: #/why: either answer is wrong, with what Contrary does, then why', async ({ page }) => {
  await open(page);
  await page.getByRole('link', { name: 'Why?' }).click();
  await expect(page.locator('#why-heading')).toHaveText("Why can't a computer just tell you?");
  await expect(page.getByText('You are the referee. Contrary asks you: will I stop? Then it does the opposite.')).toBeVisible();
  await expect(page.locator('.why-lesson')).toBeHidden();
  await press(page, 'You will never stop');
  await expect(page.locator('.why-outcome')).toHaveText('You said Contrary will never stop. So Contrary stops at once: your answer was wrong.');
  await expect(page.locator('.why-lesson')).toContainText('Alan Turing proved this in 1936.');
  await expect(page.locator('.why-lesson')).toContainText('saying "I cannot prove it" sometimes');
  await press(page, 'You will stop');
  await expect(page.locator('.why-outcome')).toHaveText('You said Contrary will stop. So Contrary goes round for ever: your answer was wrong.');
});

test('AC-33: #/nobody: 27, 1, a bad start, and the bound with its source', async ({ page }) => {
  await open(page, '#/nobody');
  await expect(page.getByLabel('Start red at')).toHaveValue('27');
  await press(page, 'Run');
  await expect(page.locator('.nobody-result')).toHaveText('It stopped after 111 turns. The highest value was 9,232.');
  await page.getByLabel('Start red at').fill('1');
  await page.getByLabel('Start red at').press('Enter');
  await expect(page.locator('.nobody-result')).toHaveText('Red is already 1, so it has already stopped: 0 turns.');
  await page.getByLabel('Start red at').fill('1000001');
  await press(page, 'Run');
  await expect(page.locator('.nobody-problem')).toHaveText('Enter a whole number from 1 to 1,000,000.');
  await expect(page.locator('.nobody-bound')).toContainText('(more than 2,000 billion billion), and every one stopped. Nobody has proved that every start stops');
  await expect(page.getByRole('link', { name: 'D. Barina, The Journal of Supercomputing, 2025' })).toHaveAttribute('href', 'https://doi.org/10.1007/s11227-025-07337-0');
});

test('no sideways scroll at 375 px on the new pages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  for (const hash of ['#/more', '#/p/150', '#/p/0', '#/why', '#/nobody']) {
    await open(page, hash);
    await expect(page.locator('h2').first()).toBeVisible();
    expect(await noSidewaysScroll(page), hash).toBe(true);
  }
});

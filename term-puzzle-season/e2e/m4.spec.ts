import { expect, test, type Page } from '@playwright/test';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, signInByStorage, type Person } from './stubs';

/**
 * Milestone 4 in Chromium, on the same build and stand-ins as e2e/m1.spec.ts, at 375 px: the library picker by level
 * with "Try it" and "Show the answers" (AC-43), and the order of three puzzles at levels 3, 1 and 2 set with the
 * keyboard alone, saved at positions 1, 2 and 3, with a puzzle picked twice refused (AC-44).
 */
let rest: PgRest;
const people: Person[] = [];

test.beforeAll(async () => {
  rest = await PgRest.start();
});

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);
const order = (page: Page) => page.locator('#setup-order li').evaluateAll((lis) => lis.map((li) => (li as HTMLElement).dataset.key));
/** Moves the keyboard focus to a control and presses a key: no pointer. */
async function press(page: Page, id: string, key = 'Enter') {
  await page.locator(`#${id}`).focus();
  await page.keyboard.press(key);
}

test('AC-43 and AC-44: the library by level, "Try it", and three puzzles put in order with the keyboard', async ({ browser }) => {
  const ann = person('Ann');
  people.push(ann);
  const context = await browser.newContext();
  await serveAuth(context, rest, people, { next: null });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/rest/v1/')) requests.push(r.url());
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await signInByStorage(page, ann);
  await page.getByLabel('Group name', { exact: true }).fill('Library club');
  await page.getByLabel('Time zone', { exact: true }).selectOption('America/Los_Angeles');
  await page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  await page.locator('main').getByRole('link', { name: 'Set up Warm-up', exact: true }).click();
  await expect(page.locator('#setup-save')).toBeVisible();

  // AC-43: by level, with the level in words.
  await expect(page.locator('#setup-library h5')).toHaveText(['Level 1', 'Level 2', 'Level 3']);
  await expect(page.locator('#setup-library li.library-item h6')).toHaveText(['Lantern Row', 'Bakery Queue', 'Seed Trays', 'Postcard Swaps', 'Stepping Stones', 'Vault Clock']);
  await expect(page.locator('#setup-library li[data-key="p05"] p.level')).toHaveText('Level 3');

  // "Try it", from the keyboard: an example input, the statements, the answers only when asked for. No request goes out.
  const before = requests.length;
  await press(page, 'pick-try-p05');
  await expect(page.locator('#try-p05')).toBeVisible();
  const input = await page.locator('#try-p05-input').inputValue();
  expect(input).toMatch(/^(\d+ )+\d+\n$/);
  await expect(page.locator('#try-p05')).toContainText('Stage 1');
  await expect(page.locator('#try-p05')).toContainText('Stage 2');
  await expect(page.locator('#try-p05-answers')).toBeHidden();
  await press(page, 'try-p05-reveal', 'Space');
  const answers = puzzleByKey('p05')!.solve(input);
  await expect(page.locator('#try-p05-answers')).toHaveText(`Stage 1: ${answers[0]}Stage 2: ${answers[1]}`);
  await expect(page.locator('#try-p05-reveal')).toHaveAttribute('aria-expanded', 'true');
  // Vault Clock's line and Stepping Stones' long line both wrap at 375 px.
  await press(page, 'pick-try-p06');
  await expect(page.locator('#try-p06-input')).toHaveValue(/^\d+ \d+ \d+ \d+\n$/);
  expect(await noSideScroll(page)).toBe(true);
  expect(requests.length).toBe(before);

  // AC-44 with the keyboard: Lantern Row out, then Stepping Stones (3), Lantern Row (1) and Seed Trays (2) in.
  await press(page, 'order-remove-p01');
  await expect(page.locator('#setup-no-picks')).toBeFocused();
  for (const k of ['p05', 'p01', 'p03']) await press(page, `pick-add-${k}`);
  expect(await order(page)).toEqual(['p05', 'p01', 'p03']);
  await expect(page.locator('#setup-picks-status')).toHaveText('Seed Trays is puzzle 3 of this season.');
  // Picked twice: refused in the page.
  await press(page, 'pick-add-p01');
  await expect(page.locator('#setup-picks-status')).toHaveText('That puzzle is already in this season.');
  expect(await order(page)).toEqual(['p05', 'p01', 'p03']);
  // Stepping Stones down twice: Enter, then Space on the button that keeps the focus.
  await press(page, 'order-down-p05');
  await expect(page.locator('#order-down-p05')).toBeFocused();
  await page.keyboard.press('Space');
  expect(await order(page)).toEqual(['p01', 'p03', 'p05']);
  await expect(page.locator('#order-down-p05')).toBeFocused();
  await expect(page.locator('#order-down-p05')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('#setup-picks-status')).toHaveText('Stepping Stones is puzzle 3 of this season.');
  // Review R4.1-2: a second Enter at the end does nothing; a held Enter moves once, never back.
  await page.keyboard.press('Enter');
  expect(await order(page)).toEqual(['p01', 'p03', 'p05']);
  await page.locator('#order-up-p05').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await order(page)).toEqual(['p01', 'p05', 'p03']);
  await page.keyboard.press('Enter');
  expect(await order(page)).toEqual(['p05', 'p01', 'p03']);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await order(page)).toEqual(['p05', 'p01', 'p03']);
  // A held Enter on "Remove" removes one puzzle, and a second Enter removes nothing more (the focus is on a title).
  await page.locator('#order-remove-p05').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await order(page)).toEqual(['p01', 'p03']);
  await expect(page.locator('#order-title-p01')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await order(page)).toEqual(['p01', 'p03']);
  // Held Space on "Move down" acts once, when it is let go.
  await page.locator('#order-down-p01').focus();
  await page.keyboard.down(' ');
  await page.keyboard.down(' ');
  await page.keyboard.up(' ');
  expect(await order(page)).toEqual(['p03', 'p01']);
  // Back to the order of the criterion.
  await press(page, 'pick-add-p05');
  await press(page, 'order-up-p01');
  expect(await order(page)).toEqual(['p01', 'p03', 'p05']);
  expect(await noSideScroll(page)).toBe(true);

  // Saved at positions 1, 2 and 3 in that order.
  await page.getByLabel('Daily', { exact: true }).check();
  await page.getByLabel('Hours each puzzle stays open', { exact: true }).fill('24');
  await page.getByLabel('AI help is allowed', { exact: true }).check();
  await press(page, 'setup-save');
  await expect(page.locator('#setup-status')).toHaveText('Season saved.', { timeout: 45_000 });
  await expect(page.locator('#inputs-ready')).toHaveText('Inputs ready: 100 for each puzzle');
  const rows = (
    await rest.db.query<{ position: number; puzzle_key: string }>(
      `select sp.position, sp.puzzle_key from ${SCHEMA}.season_puzzles sp join ${SCHEMA}.seasons s on s.id = sp.season_id join ${SCHEMA}.groups g on g.id = s.group_id where g.name = 'Library club' order by sp.position`,
    )
  ).rows;
  expect(rows.map((r) => [r.position, r.puzzle_key])).toEqual([
    [1, 'p01'],
    [2, 'p03'],
    [3, 'p05'],
  ]);
  expect(await order(page)).toEqual(['p01', 'p03', 'p05']);
  await context.close();
});

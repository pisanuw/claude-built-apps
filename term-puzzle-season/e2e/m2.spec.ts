import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { localText } from '../src/core/schedule';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, signInByStorage, type Person } from './stubs';

/**
 * Milestone 2 in Chromium, on the same build and stand-ins as e2e/m1.spec.ts: the organiser sets up a season of three
 * library puzzles on their calendar with an AI-use policy (AC-21, AC-22, AC-26), a player joins and sees the policy on
 * the join confirmation, the season page and the puzzle page (AC-26), the season page's states (AC-23), the stage-2
 * reveal with its live sentence and the focus on the stage-2 heading (AC-24), the not-yet-open and the closed puzzle
 * (AC-23, AC-25), another season (AC-27), and no sideways scroll at 375 px on the new pages.
 */
let rest: PgRest;
const people: Person[] = [];
const newPerson = (name: string) => {
  const p = person(name);
  people.push(p);
  return p;
};

test.beforeAll(async () => {
  rest = await PgRest.start();
});

async function open(browser: Browser, timezoneId?: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(timezoneId ? { timezoneId } : {});
  await serveAuth(context, rest, people, { next: null });
  return { context, page: await context.newPage() };
}

const main = (page: Page) => page.locator('main');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);

test('AC-21 to AC-27: a season of three puzzles on the calendar, the policy everywhere, the stage-2 reveal, the closed and not-yet-open puzzles, another season', async ({ browser }) => {
  const ann = newPerson('Ann');
  const ben = newPerson('Ben');
  const a = await open(browser);
  await a.page.setViewportSize({ width: 375, height: 800 });
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  await expect(main(a.page)).toContainText('You have no groups yet.');
  await a.page.getByLabel('Group name', { exact: true }).fill('Term club');
  await a.page.getByLabel('Time zone', { exact: true }).selectOption('America/Los_Angeles');
  await a.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(a.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await a.page.locator('#join-code-value').textContent()) ?? '';

  // The setup: first opening two hours ago in Los Angeles, daily, 24 hours, three puzzles, "No AI help".
  await main(a.page).getByRole('link', { name: 'Set up Warm-up', exact: true }).click();
  await expect(a.page.locator('#setup-save')).toHaveText('Save season: choose an AI-use policy first');
  const first = localText('America/Los_Angeles', Date.now() - 2 * 3_600_000);
  await a.page.getByLabel('Season name', { exact: true }).fill('Winter term');
  await a.page.getByLabel('Daily', { exact: true }).check();
  await a.page.getByLabel("First opening, in the group's time zone", { exact: true }).fill(first);
  await a.page.getByLabel("The group's time zone", { exact: true }).selectOption('America/Los_Angeles');
  await expect(a.page.locator('#setup-zone-hint')).toHaveText(/^America\/Los_Angeles, UTC-[78]$/);
  await a.page.getByLabel('Hours each puzzle stays open', { exact: true }).fill('24');
  for (const t of ['Bakery Queue', 'Seed Trays']) await a.page.getByRole('button', { name: `Add to the season: ${t}`, exact: true }).click();
  await a.page.getByLabel('No AI help', { exact: true }).check();
  await a.page.getByLabel('A note for players about AI help (optional, up to 300 characters)').fill('Work it out on paper first.');
  await a.page.getByLabel('Show when each player solved', { exact: true }).check();
  expect(await noSideScroll(a.page)).toBe(true);
  await a.page.getByRole('button', { name: 'Save season', exact: true }).click();
  await expect(a.page.locator('#setup-status')).toHaveText('Season saved.', { timeout: 45_000 });
  await expect(a.page.locator('#inputs-ready')).toHaveText('Inputs ready: 100 for each puzzle');
  expect(await noSideScroll(a.page)).toBe(true);
  const rows = (await rest.db.query<{ position: number; puzzle_key: string }>(`select position, puzzle_key from ${SCHEMA}.season_puzzles sp join ${SCHEMA}.seasons s on s.id = sp.season_id where s.name = 'Winter term' order by position`)).rows;
  expect(rows.map((r) => [r.position, r.puzzle_key])).toEqual([[1, 'p01'], [2, 'p02'], [3, 'p03']]);

  // Ben joins by the invite link: the join confirmation carries the policy and the note.
  const b = await open(browser);
  await b.page.setViewportSize({ width: 375, height: 800 });
  await b.page.goto('/');
  await signInByStorage(b.page, ben);
  await b.page.goto(`/#/join/${code}`);
  await b.page.getByLabel('Nickname', { exact: true }).fill('Ben');
  await b.page.getByLabel('I am 13 or older', { exact: true }).check();
  await b.page.getByRole('button', { name: 'Join the group', exact: true }).click();
  await expect(b.page.locator('.joined')).toContainText('You joined as Ben.');
  await expect(b.page.locator('.joined')).toContainText('No AI help.');
  await expect(b.page.locator('.joined')).toContainText('Note from the organiser: Work it out on paper first.');

  // The season page: the policy, each puzzle's state in the group's zone.
  await main(b.page).getByRole('link', { name: 'Winter term', exact: true }).click();
  await expect(main(b.page).locator('ol.puzzles li')).toHaveCount(3);
  await expect(main(b.page).locator('.policy')).toContainText('No AI help.');
  await expect(main(b.page).locator('ol.puzzles li').nth(0)).toContainText(/Open until .+ \(America\/Los_Angeles\)/);
  await expect(main(b.page).locator('ol.puzzles li').nth(1)).toContainText(/Opens .+ \(America\/Los_Angeles\)/);
  expect(await noSideScroll(b.page)).toBe(true);

  // Not open yet: when it opens, and nothing else of it.
  await main(b.page).getByRole('link', { name: 'Bakery Queue', exact: true }).click();
  await expect(main(b.page)).toContainText(/This puzzle opens on .+ \(America\/Los_Angeles\)\./);
  await expect(b.page.locator('#puzzle-input')).toHaveCount(0);
  await expect(b.page.locator('#answer')).toHaveCount(0);
  await b.page.goBack();

  // The puzzle: the policy above the statement; stage 1 reveals stage 2 in place, says so, and moves the focus.
  await main(b.page).getByRole('link', { name: 'Lantern Row', exact: true }).click();
  await expect(b.page.locator('#puzzle-input')).toBeVisible();
  const policyAbove = await b.page.evaluate(() => {
    const policy = document.querySelector('main .policy');
    const heading = document.getElementById('stage-heading');
    return !!policy && !!heading && (policy.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  expect(policyAbove).toBe(true);
  const answers = puzzleByKey('p01')!.solve(await b.page.locator('#puzzle-input').inputValue());
  await b.page.locator('#answer').fill(answers[0]);
  await b.page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(b.page.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');
  await expect(b.page.locator('#answer-result')).toHaveAttribute('aria-live', 'polite');
  await expect(b.page.locator('#stage-heading')).toBeFocused();
  await expect(b.page.locator('#stage-heading')).toHaveText('Stage 2');
  await b.page.locator('#answer').fill(answers[1]);
  await b.page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(b.page.locator('#answer-result')).toHaveText('Correct. Stage 2 is done.');
  expect(await noSideScroll(b.page)).toBe(true);

  // The window closes: the closed sentence, the input, the own result, and no answer box.
  await rest.db.query(`update ${SCHEMA}.season_puzzles set open_at = now() - interval '1 day', close_at = now() - interval '1 minute' where puzzle_key = 'p01' and season_id in (select id from ${SCHEMA}.seasons where name = 'Winter term')`);
  await b.page.reload();
  await expect(main(b.page)).toContainText('This puzzle has closed.');
  await expect(b.page.locator('#puzzle-input')).toBeVisible();
  await expect(main(b.page)).toContainText(/Stage 1 solved on .+ \(America\/Los_Angeles\)\./);
  await expect(main(b.page)).toContainText(/Stage 2 solved on .+ \(America\/Los_Angeles\)\./);
  await expect(b.page.locator('#answer')).toHaveCount(0);

  // The group page in words, and another season with the first one's cadence and policy.
  await a.page.goto('/');
  await main(a.page).getByRole('link', { name: 'Term club', exact: true }).click();
  await expect(main(a.page)).toContainText("Player data is deleted 30 days after the group's last puzzle closes.");
  await expect(main(a.page)).toContainText('When each player solved is shown.');
  await a.page.getByRole('button', { name: 'Start another season', exact: true }).click();
  await expect(a.page.locator('#setup-save')).toBeVisible();
  await expect(main(a.page).locator('h2')).toHaveText('Set up Season 2');
  await expect(a.page.getByLabel('No AI help', { exact: true })).toBeChecked();
  await a.page.goto('/');
  await main(a.page).getByRole('link', { name: 'Term club', exact: true }).click();
  await expect(main(a.page).locator('.season h4')).toHaveText(['Season 2', 'Winter term']);
  expect(await noSideScroll(a.page)).toBe(true);
  await a.context.close();
  await b.context.close();
});

test("AC-60 (f): with the device's zone set to Asia/Kolkata, Chromium's old name is offered and stored as Asia/Kolkata, and the setup page's select holds it", async ({ browser }) => {
  const olive = newPerson('Olive');
  const o = await open(browser, 'Asia/Kolkata');
  await o.page.goto('/');
  await signInByStorage(o.page, olive);
  await expect(main(o.page)).toContainText('You have no groups yet.');
  await expect(o.page.getByLabel('Time zone', { exact: true })).toHaveValue('Asia/Kolkata');
  const offered = await o.page.locator('#make-zone option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  expect(offered).not.toContain('Asia/Calcutta');
  await o.page.getByLabel('Group name', { exact: true }).fill('Kolkata club');
  await o.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await o.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(o.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  await main(o.page).getByRole('link', { name: 'Set up Warm-up', exact: true }).click();
  await expect(o.page.locator('#setup-zone')).toHaveValue('Asia/Kolkata');
  await expect(o.page.locator('#setup-zone-hint')).toHaveText('Asia/Kolkata, UTC+5:30');
  const [g] = (await rest.db.query<{ tz: string }>(`select tz from ${SCHEMA}.groups where name = 'Kolkata club'`)).rows;
  expect(g.tz).toBe('Asia/Kolkata');
  await o.context.close();
});

test('AC-23 and AC-25: a device clock 15 minutes slow gets the closed view of a puzzle the database closed, and one 15 minutes fast keeps the answer box of a puzzle the database keeps open', async ({ browser }) => {
  const ann = newPerson('Ana');
  const ben = newPerson('Bo');
  const a = await open(browser);
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  await expect(main(a.page)).toContainText('You have no groups yet.');
  await a.page.getByLabel('Group name', { exact: true }).fill('Clock club');
  await a.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(a.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await a.page.locator('#join-code-value').textContent()) ?? '';
  const b = await open(browser);
  await b.page.goto('/');
  await signInByStorage(b.page, ben);
  await b.page.goto(`/#/join/${code}`);
  await b.page.getByLabel('Nickname', { exact: true }).fill('Bo');
  await b.page.getByLabel('I am 13 or older', { exact: true }).check();
  await b.page.getByRole('button', { name: 'Join the group', exact: true }).click();
  await main(b.page).getByRole('link', { name: 'Lantern Row', exact: true }).click();
  await expect(b.page.locator('#puzzle-input')).toBeVisible();
  const where = `season_id in (select s.id from ${SCHEMA}.seasons s join ${SCHEMA}.groups g on g.id = s.group_id where g.name = 'Clock club')`;
  // Fast: the database keeps it open 10 more minutes.
  await rest.db.query(`update ${SCHEMA}.season_puzzles set open_at = now() - interval '1 day', close_at = now() + interval '10 minutes' where ${where}`);
  await b.page.clock.install({ time: Date.now() + 15 * 60_000 });
  await b.page.reload();
  await expect(b.page.locator('#puzzle-input')).toBeVisible();
  await expect(b.page.locator('#answer')).toBeVisible();
  await expect(main(b.page)).not.toContainText('This puzzle has closed.');
  // Slow: the database closed it 5 minutes ago.
  await rest.db.query(`update ${SCHEMA}.season_puzzles set close_at = now() - interval '5 minutes' where ${where}`);
  const slow = await open(browser);
  await slow.page.clock.install({ time: Date.now() - 15 * 60_000 });
  await slow.page.goto('/');
  await signInByStorage(slow.page, ben);
  await slow.page.goto(b.page.url());
  await expect(main(slow.page)).toContainText('This puzzle has closed.');
  await expect(slow.page.locator('#puzzle-input')).toBeVisible();
  await expect(slow.page.locator('#answer')).toHaveCount(0);
  await a.context.close();
  await b.context.close();
  await slow.context.close();
});

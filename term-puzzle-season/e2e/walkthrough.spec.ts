import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CSV_HEADER, parseCsv } from '../src/core/board';
import { purgedSentence, TEXT } from '../src/core/messages';
import { formatDateInZone } from '../src/core/zones';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, signInByStorage, type Person } from './stubs';

/**
 * AC-56, the full walkthrough, in the page at 375 px against the stand-in Data API: an organiser makes a group and a
 * season of three puzzles with an AI policy; two players join by the invite link; they solve across three days, one of
 * them missing the second; the final board has the expected ranks; the share link, opened signed out, shows the same
 * board; the CSV is downloaded and read back; and after the retention a purge leaves the group and removes the players.
 * Days pass by moving the stored times one day back (puzzles, joins and solves alike), never the clock.
 */
let rest: PgRest;
const people: Person[] = [];

test.beforeAll(async () => {
  rest = await PgRest.start();
});

async function open(browser: Browser, who: Person | null): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  await serveAuth(context, rest, people, { next: null });
  const page = await context.newPage();
  await page.goto('/');
  if (who) await signInByStorage(page, who);
  return { context, page };
}

const main = (page: Page) => page.locator('main');
const q = async <R>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

test('AC-56: a group, a three-puzzle season, two players over three days, the final board, the share link, the CSV and the purge', async ({ browser }) => {
  const ann = person('Ann');
  const ben = person('Ben');
  const cleo = person('Cleo');
  people.push(ann, ben, cleo);

  // The organiser makes the group and sets a season of three puzzles, daily, with an AI policy.
  const a = await open(browser, ann);
  await a.page.getByLabel('Group name', { exact: true }).fill('Walk club');
  await a.page.getByLabel('Time zone', { exact: true }).selectOption('America/Los_Angeles');
  await a.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(a.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await a.page.locator('#join-code-value').textContent()) ?? '';
  await main(a.page).getByRole('link', { name: 'Set up Warm-up', exact: true }).click();
  await a.page.getByLabel('Season name', { exact: true }).fill('Spring sprint');
  await a.page.getByLabel('Daily', { exact: true }).check();
  for (const t of ['Bakery Queue', 'Seed Trays']) await a.page.getByRole('button', { name: `Add to the season: ${t}`, exact: true }).click();
  await a.page.getByLabel('AI help is allowed if you say so', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Save season', exact: true }).click();
  await expect(a.page.locator('#setup-status')).toHaveText('Season saved.', { timeout: 45_000 });
  await expect(a.page.locator('#inputs-ready')).toHaveText(/^Inputs ready: /);
  const [g] = await q<{ id: string; retention_days: number }>(`select id, retention_days from ${SCHEMA}.groups where name = 'Walk club'`);
  const [s] = await q<{ id: string }>(`select id from ${SCHEMA}.seasons where group_id = $1`, [g.id]);
  const puzzles = await q<{ id: string; position: number; puzzle_key: string }>(`select id, position, puzzle_key from ${SCHEMA}.season_puzzles where season_id = $1 order by position`, [s.id]);
  expect(puzzles.map((p) => p.puzzle_key)).toEqual(['p01', 'p02', 'p03']);
  // Day 1 is today: puzzle 1 opened an hour ago, then one a day, each open 24 hours.
  for (const p of puzzles) await q(`update ${SCHEMA}.season_puzzles set open_at = now() + make_interval(hours => $2::int), close_at = now() + make_interval(hours => $3::int) where id = $1`, [p.id, 24 * (p.position - 1) - 1, 24 * p.position - 1]);
  /** A day passes: every stored time of the group moves one day (or `days`) back. */
  const dayPasses = async (days = 1) => {
    const back = `make_interval(days => ${days})`;
    await q(`update ${SCHEMA}.season_puzzles set open_at = open_at - ${back}, close_at = close_at - ${back} where season_id = $1`, [s.id]);
    await q(`update ${SCHEMA}.members set joined_at = joined_at - ${back}, age_confirmed_at = age_confirmed_at - ${back} where group_id = $1`, [g.id]);
    await q(`update ${SCHEMA}.solves set solved_at = solved_at - ${back} where season_puzzle_id = any($1::uuid[])`, [puzzles.map((p) => p.id)]);
    await q(`update ${SCHEMA}.attempts set at = at - ${back} where season_puzzle_id = any($1::uuid[])`, [puzzles.map((p) => p.id)]);
  };

  // Two players join by the invite link and see the policy.
  const join = async (who: Person, nick: string) => {
    const x = await open(browser, who);
    await x.page.goto(`/#/join/${code}`);
    await x.page.getByLabel('Nickname', { exact: true }).fill(nick);
    await x.page.getByLabel('I am 13 or older', { exact: true }).check();
    await x.page.getByRole('button', { name: 'Join the group', exact: true }).click();
    await expect(x.page.locator('.joined')).toContainText(`You joined as ${nick}.`);
    await expect(x.page.locator('.joined')).toContainText('AI help is allowed if you say so');
    return x;
  };
  const b = await join(ben, 'Benwalk');
  const c = await join(cleo, 'Cleowalk');

  /** Opens puzzle `n` and gives the right answer to stage 1, in the page. */
  const solve = async (x: { page: Page }, n: number) => {
    await x.page.goto(`/#/g/${g.id}/season/${s.id}/p/${n}`);
    await expect(x.page.locator('#puzzle-input')).toBeVisible({ timeout: 30_000 });
    const [right] = puzzleByKey(puzzles[n - 1].puzzle_key)!.solve(await x.page.locator('#puzzle-input').inputValue());
    await x.page.getByLabel('Your answer for stage 1', { exact: true }).fill(right);
    await x.page.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(x.page.locator('#answer-result')).toHaveText(/^Correct\. Stage 1 is done\./);
  };

  // Day 1: both solve. Day 2: only Ben. Day 3: both. Then the last puzzle closes.
  await solve(b, 1);
  await solve(c, 1);
  await dayPasses();
  await solve(b, 2);
  await dayPasses();
  await solve(b, 3);
  await solve(c, 3);
  await dayPasses();

  // The final board, on the season page: Ben 3 days in a row; Cleo 2 days, the last a streak of 1.
  const want = [
    ['1', 'Benwalk', '3', '3', '3', '3'],
    ['2', 'Cleowalk', '2', '1', '1', '2'],
  ];
  await a.page.goto(`/#/g/${g.id}/season/${s.id}`);
  const board = a.page.locator('table.board');
  await expect(board.locator('thead th')).toHaveText(['Rank', 'Player', 'Days solved', 'Current streak', 'Longest streak', 'Stages solved']);
  await expect(board.locator('tbody tr')).toHaveCount(2);
  for (const [i, row] of want.entries()) await expect(board.locator('tbody tr').nth(i).locator('th, td')).toHaveText(row);
  await expect(main(a.page)).toContainText(TEXT.rankingRule);

  // The share link, opened signed out: the same board.
  await a.page.getByLabel('Share this board', { exact: true }).check();
  const link = (await a.page.locator('#share-url').textContent()) ?? '';
  const shareCode = /#\/s\/([0-9a-f]{20})$/.exec(link)?.[1] ?? '';
  expect(shareCode).toMatch(/^[0-9a-f]{20}$/);
  const v = await open(browser, null);
  await v.page.goto(`/#/s/${shareCode}`);
  await expect(v.page.locator('table.board tbody tr')).toHaveCount(2, { timeout: 30_000 });
  for (const [i, row] of want.entries()) await expect(v.page.locator('table.board tbody tr').nth(i).locator('th, td')).toHaveText(row);

  // The CSV, downloaded and read back.
  const [download] = await Promise.all([a.page.waitForEvent('download'), a.page.getByRole('button', { name: 'Download CSV', exact: true }).click()]);
  const raw = fs.readFileSync((await download.path()) as string, 'utf8');
  // A byte order mark first, so Excel reads it as UTF-8 (Manager's note at m5, D-110).
  expect(raw.charCodeAt(0)).toBe(0xfeff);
  const csv = parseCsv(raw);
  expect(csv[0]).toEqual([...CSV_HEADER]);
  expect(csv.slice(1).map((r) => r.slice(0, 6))).toEqual(want);

  // After the retention (30 days by default) the organiser opens the group: the purge removes the players and their
  // progress, and leaves the group, its season and its puzzles.
  expect(g.retention_days).toBe(30);
  await dayPasses(g.retention_days);
  await a.page.goto(`/#/g/${g.id}`);
  await expect(main(a.page).locator('.purged')).toHaveText(/^Player data was deleted on /, { timeout: 30_000 });
  const [after] = await q<{ purged_at: Date }>(`select purged_at from ${SCHEMA}.groups where id = $1`, [g.id]);
  expect(await main(a.page).locator('.purged').textContent()).toBe(purgedSentence(formatDateInZone(after.purged_at.toISOString(), 'America/Los_Angeles')));
  await expect(main(a.page)).toContainText(TEXT.noPlayers);
  expect(await q(`select 1 from ${SCHEMA}.members where group_id = $1`, [g.id])).toEqual([]);
  expect(await q(`select 1 from ${SCHEMA}.solves where season_puzzle_id = any($1::uuid[])`, [puzzles.map((p) => p.id)])).toEqual([]);
  expect((await q(`select 1 from ${SCHEMA}.season_puzzles where season_id = $1`, [s.id])).length).toBe(3);
  for (const x of [a, b, c, v]) await x.context.close();
});

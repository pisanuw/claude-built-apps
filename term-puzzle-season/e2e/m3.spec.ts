import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { CSV_HEADER, parseCsv } from '../src/core/board';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, signInByStorage, type Person } from './stubs';

/**
 * Milestone 3 in Chromium, on the same build and stand-ins as e2e/m1.spec.ts, with the deploy's analytics script added
 * to the build (scripts/site-analytics.mjs, as the Deploy workflow adds it): the board on the season page at 375 px
 * (AC-31), the share link opened signed out and "New link" (AC-32), the CSV download (AC-33), remove a player (AC-34),
 * and every beacon the page sends through a join by `#/join/<code>`, a view of `#/s/<code>`, an admin visit and a load
 * at `//`, none of which carries a join code, a share code, a nickname or a season name (AC-39).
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

/** Every analytics beacon the page sends, as its body text. */
const beacons: string[] = [];

async function open(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  await serveAuth(context, rest, people, { next: null });
  // The analytics script sends nothing to an automated browser (navigator.webdriver); this run must see what a person's
  // browser sends, so the flag reads false here. It is not a change of person (knowledge 2026-12-12).
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  // Registered after serveAuth, so this route is asked first for the events endpoint.
  await context.route('https://auth.hintwise.org/functions/v1/app-events', (route) => {
    beacons.push(route.request().postData() ?? '');
    return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });
  return { context, page: await context.newPage() };
}

const main = (page: Page) => page.locator('main');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);

test('AC-31 to AC-34 and AC-39: the board, the share link, the CSV, remove a player, and beacons with no code or name', async ({ browser }) => {
  const ann = newPerson('Ann');
  const ben = newPerson('Ben');
  const cleo = newPerson('Cleo');
  const admin = newPerson('Admin');
  await rest.addUser(admin.id, admin.email);
  await rest.db.query(`insert into platform.admins (user_id) values ($1)`, [admin.id]);

  // Ann makes a group (group_created).
  const a = await open(browser);
  await a.page.setViewportSize({ width: 375, height: 800 });
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  await a.page.getByLabel('Group name', { exact: true }).fill('Beacon club');
  await a.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(a.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await a.page.locator('#join-code-value').textContent()) ?? '';

  // Ben loads the page at a doubled-slash path, then joins by the invite link (group_joined) and solves stage 1.
  const b = await open(browser);
  await b.page.setViewportSize({ width: 375, height: 800 });
  // A doubled slash, as a link someone mistyped: the path "//" on this origin (a bare "//" would be a host).
  // The config's own address (Manager's note at m5): no port is assumed.
  await b.page.goto(`${new URL(String(test.info().project.use.baseURL)).origin}//`);
  expect(new URL(b.page.url()).pathname).toBe('//');
  await signInByStorage(b.page, ben);
  await b.page.goto(`/#/join/${code}`);
  await b.page.getByLabel('Nickname', { exact: true }).fill('Benbeacon');
  await b.page.getByLabel('I am 13 or older', { exact: true }).check();
  await b.page.getByRole('button', { name: 'Join the group', exact: true }).click();
  await expect(main(b.page)).toContainText('You joined as Benbeacon.');
  await main(b.page).getByRole('link', { name: 'Lantern Row', exact: true }).first().click();
  const input = await b.page.locator('#puzzle-input').inputValue();
  const [right] = puzzleByKey('p01')!.solve(input);
  await b.page.getByLabel('Your answer for stage 1', { exact: true }).fill(right);
  await b.page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(b.page.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');

  // Cleo joins too, and solves nothing.
  const c = await open(browser);
  await c.page.goto('/');
  await signInByStorage(c.page, cleo);
  await c.page.goto(`/#/join/${code}`);
  await c.page.getByLabel('Nickname', { exact: true }).fill('Cleo');
  await c.page.getByLabel('I am 13 or older', { exact: true }).check();
  await c.page.getByRole('button', { name: 'Join the group', exact: true }).click();
  await expect(main(c.page)).toContainText('You joined as Cleo.');

  // AC-31: Ben's board on the season page, his row marked in words, at 375 px with no sideways scroll.
  await b.page.goto(`/#/`);
  await main(b.page).getByRole('link', { name: 'Beacon club', exact: true }).click();
  await main(b.page).getByRole('link', { name: 'Warm-up', exact: true }).click();
  const board = b.page.locator('table.board');
  await expect(board.locator('caption')).toHaveText('Warm-up');
  await expect(board.locator('thead th')).toHaveText(['Rank', 'Player', 'Days solved', 'Current streak', 'Longest streak', 'Stages solved']);
  await expect(board.locator('tbody tr').first().locator('th, td')).toHaveText(['1', 'Benbeacon (you)', '1', '1', '1', '1']);
  await expect(board.locator('tbody tr').nth(1).locator('th, td')).toHaveText(['2', 'Cleo', '0', '0', '0', '0']);
  await expect(main(b.page)).toContainText('Ranked by days solved, then longest streak, then stages solved. Speed does not count.');
  expect(await noSideScroll(b.page)).toBe(true);
  // R3.1-6: at 375 px the words stay whole (each header and player cell on one line) and the table scrolls inside its
  // own region, not the page.
  const layout = await b.page.evaluate(() => {
    const region = document.querySelector('.board-scroll') as HTMLElement;
    const cells = [...document.querySelectorAll('table.board thead th, table.board tbody th')] as HTMLElement[];
    const line = parseFloat(getComputedStyle(cells[0]).lineHeight) || 24;
    return { overflow: getComputedStyle(region).overflowX, scrolls: region.scrollWidth > region.clientWidth, tallest: Math.max(...cells.map((c) => c.getBoundingClientRect().height)), line };
  });
  expect(layout.overflow).toBe('auto');
  expect(layout.scrolls).toBe(true);
  expect(layout.tallest).toBeLessThan(layout.line * 2 + 16);

  // AC-32: Ann shares the board; a visitor opens it signed out; "New link" retires the first link.
  const groupId = (await rest.db.query<{ id: string }>(`select id from ${SCHEMA}.groups where name = 'Beacon club'`)).rows[0].id;
  const seasonId = (await rest.db.query<{ id: string }>(`select id from ${SCHEMA}.seasons where group_id = $1`, [groupId])).rows[0].id;
  await a.page.goto(`/#/g/${groupId}/season/${seasonId}`);
  await a.page.getByLabel('Share this board', { exact: true }).check();
  const firstLink = (await a.page.locator('#share-url').textContent()) ?? '';
  const shareCode = /#\/s\/([0-9a-f]{20})$/.exec(firstLink)?.[1] ?? '';
  expect(shareCode).toMatch(/^[0-9a-f]{20}$/);
  expect(await noSideScroll(a.page)).toBe(true);
  const v = await open(browser);
  await v.page.setViewportSize({ width: 375, height: 800 });
  await v.page.goto(`/#/s/${shareCode}`);
  await expect(v.page.locator('table.board tbody tr')).toHaveCount(2);
  await expect(v.page.locator('table.board tbody tr').first().locator('th, td')).toHaveText(['1', 'Benbeacon', '1', '1', '1', '1']);
  expect(await noSideScroll(v.page)).toBe(true);

  // AC-33: the CSV, parsed back.
  const [download] = await Promise.all([a.page.waitForEvent('download'), a.page.getByRole('button', { name: 'Download CSV', exact: true }).click()]);
  expect(download.suggestedFilename()).toBe('Warm-up-board.csv');
  const csv = parseCsv(fs.readFileSync((await download.path()) as string, 'utf8'));
  expect(csv[0]).toEqual([...CSV_HEADER]);
  expect(csv.slice(1).map((r) => r.slice(0, 6))).toEqual([
    ['1', 'Benbeacon', '1', '1', '1', '1'],
    ['2', 'Cleo', '0', '0', '0', '0'],
  ]);
  expect(csv[1][6]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);

  await a.page.getByRole('button', { name: 'New link', exact: true }).click();
  await expect(a.page.locator('#share-url')).not.toHaveText(firstLink);
  await v.page.goto('/#/');
  await v.page.goto(`/#/s/${shareCode}`);
  await expect(main(v.page)).toHaveText('This link does not work.');

  // AC-34: Ann removes Cleo after the confirmation.
  await a.page.goto(`/#/g/${groupId}`);
  a.page.once('dialog', (d) => {
    expect(d.message()).toBe('Remove Cleo and the answers they gave in this group? This cannot be undone.');
    void d.accept();
  });
  await a.page.getByRole('button', { name: 'Remove Cleo', exact: true }).click();
  await expect(a.page.locator('ul.players')).not.toContainText('Cleo');
  expect(await noSideScroll(a.page)).toBe(true);

  // An admin visit.
  const ad = await open(browser);
  await ad.page.goto('/');
  await signInByStorage(ad.page, admin);
  await ad.page.goto('/#/admin');
  await expect(ad.page.locator('table.admin').first()).toBeVisible();
  await expect(main(ad.page)).toContainText('Beacon club');

  // AC-39: the beacons. The script sends after a short wait or when a page hides; wait for the events to arrive.
  for (const p of [a.page, b.page, c.page, v.page, ad.page]) await p.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => beacons.join('\n'), { timeout: 20_000 }).toContain('"stage_solved"');
  await expect.poll(() => beacons.join('\n')).toContain('"group_joined"');
  await expect.poll(() => beacons.join('\n')).toContain('"group_created"');
  const all = beacons.join('\n');
  for (const secret of [code, code.toLowerCase(), shareCode, 'Benbeacon', 'Cleo', 'Warm-up', 'Beacon club', groupId, seasonId]) expect(all, secret).not.toContain(secret);
  // The app's own events carry no property at all.
  const events = beacons.flatMap((x) => (JSON.parse(x) as { e: { n: string; p: string; x?: unknown }[] }).e);
  for (const n of ['group_created', 'group_joined', 'stage_solved']) {
    const e = events.find((x) => x.n === n);
    expect(e, n).toBeTruthy();
    expect(Object.keys(e as object).sort(), n).toEqual(['n', 'p']);
  }
  // The doubled-slash load was sent as the path "/", and no path holds a code.
  expect(events.every((e) => e.p === '/')).toBe(true);
  for (const x of [a, b, c, v, ad]) await x.context.close();
});

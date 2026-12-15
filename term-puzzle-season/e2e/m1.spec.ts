import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { puzzleByKey } from '../src/engine';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, SESSION_KEY, signInByStorage, type Person, type Serve } from './stubs';

/**
 * Milestone 1 in Chromium, on `vite preview` of a build with the production values, auth.hintwise.org answered in
 * this process (e2e/stubs.ts): the Data API by a real Postgres (PGlite) holding supabase/migrations/*.sql, each
 * request as the person its token names, so the grants, row level security, the triggers and the functions decide.
 *
 * AC-17: an organiser makes a group, joins it as a player, and a second person joins by the invite link; different
 * inputs; a wrong and a right answer (computed by solve() from the displayed input); the roster; no sideways scroll
 * at 375 px. AC-16: the code survives Google's round trip (a reload at /?code=fake). S2-5: the change of person.
 * AC-1 and AC-19: the top bar's controls and the theme switch.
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

async function open(browser: Browser, serve: Serve = { next: null }): Promise<{ context: BrowserContext; page: Page; serve: Serve }> {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await serveAuth(context, rest, people, serve);
  const page = await context.newPage();
  return { context, page, serve };
}

const main = (page: Page) => page.locator('main');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);

async function makeGroup(page: Page, name: string): Promise<string> {
  await expect(main(page)).toContainText('You have no groups yet. Make one, or join with a code.');
  await page.getByLabel('Group name', { exact: true }).fill(name);
  await page.getByLabel('Time zone', { exact: true }).selectOption('America/Los_Angeles');
  await page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 20_000 });
  return (await page.locator('#join-code-value').textContent()) ?? '';
}

async function join(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Nickname', { exact: true }).fill(nickname);
  await page.getByLabel('I am 13 or older', { exact: true }).check();
  await page.getByRole('button', { name: 'Join the group', exact: true }).click();
  await expect(main(page).locator('ul.players')).toContainText(`${nickname}: `);
}

async function openPuzzle(page: Page): Promise<string> {
  await main(page).getByRole('link', { name: 'Lantern Row', exact: true }).click();
  await expect(page.locator('#puzzle-input')).toBeVisible();
  return page.locator('#puzzle-input').inputValue();
}

async function answer(page: Page, text: string): Promise<void> {
  await page.locator('#answer').fill(text);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
}

test('AC-17 and AC-16: make a group, join it, a second person joins by the invite link through Google; two inputs, a wrong and a right answer, the roster; no sideways scroll at 375 px', async ({ browser }) => {
  const ann = newPerson('Ann');
  const ben = newPerson('Ben');
  const a = await open(browser);
  await a.page.goto('/');
  await expect(main(a.page)).toContainText('Sign in to make a group or join one.');
  await signInByStorage(a.page, ann);
  // R1.1-5: a valid 60-character name with no break opportunity, which must not widen the page at 375 px.
  const longName = 'intro_to_programming_fall_2026_section_b_puzzle_club_cs101_x';
  expect(longName).toHaveLength(60);
  const code = await makeGroup(a.page, longName);
  await expect(main(a.page)).toContainText('No players yet. Share the code.');
  await a.page.getByRole('button', { name: 'Copy invite link', exact: true }).click();
  const link = await a.page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`${new URL(a.page.url()).origin}/#/join/${code}`);
  const groupUrl = a.page.url();
  // The organiser joins their own group as a player.
  await a.page.goto(link);
  await expect(a.page.getByLabel('Join code', { exact: true })).toHaveValue(code);
  await join(a.page, 'Ann');

  // Ben opens the invite link signed out: the code is in the box, and survives Google's round trip.
  const b = await open(browser, { next: ben });
  await b.page.goto(link);
  await expect(main(b.page)).toContainText('Sign in to make a group or join one.');
  await expect(b.page.getByLabel('Join code', { exact: true })).toHaveValue(code);
  await Promise.all([b.page.waitForURL(/\?code=fake/), b.page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect(b.page.locator('#join-nickname')).toBeVisible({ timeout: 20_000 });
  await expect(b.page.getByLabel('Join code', { exact: true })).toHaveValue(code);
  await join(b.page, 'Ben');

  // Two inputs for the same puzzle.
  const inputA = await openPuzzle(a.page);
  const inputB = await openPuzzle(b.page);
  expect(inputA).not.toBe(inputB);
  await expect(main(a.page).locator('h2')).toHaveText('Lantern Row');
  await expect(main(a.page)).toContainText('A row of paper lanterns hangs along the river path.');
  const p01 = puzzleByKey('p01')!;
  const [rightA] = p01.solve(inputA);
  const [rightB] = p01.solve(inputB);
  if (rightA !== rightB) {
    await answer(a.page, rightB);
    await expect(a.page.locator('#answer-result')).toHaveText('Not this one. Try again.');
  }
  await answer(a.page, '1');
  await expect(a.page.locator('#answer-result')).toHaveText('Not this one. Try again.');
  await answer(a.page, rightA);
  await expect(a.page.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');
  await expect(a.page.locator('#stage-heading')).toHaveText('Stage 2');
  await answer(b.page, rightB);
  await expect(b.page.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');

  // The download is a .txt named for the puzzle, holding the input.
  const [download] = await Promise.all([b.page.waitForEvent('download'), b.page.getByRole('button', { name: 'Download', exact: true }).click()]);
  expect(download.suggestedFilename()).toBe('lantern-row-input.txt');

  // The group page lists both nicknames with their stages solved.
  await a.page.goto(groupUrl);
  await expect(main(a.page).locator('ul.players li')).toHaveText([/^Ann: 1 stage solvedRemove$/, /^Ben: 1 stage solvedRemove$/]); // the organiser's rows end in "Remove" (AC-34)
  await b.page.goto(groupUrl);
  await expect(main(b.page).locator('ul.players li')).toHaveText(['Ann: 1 stage solved', 'Ben: 1 stage solved']);
  await expect(b.page.locator('#join-code-value')).toHaveCount(0);

  // At 375 px the home, group and puzzle pages do not scroll sideways.
  await a.page.setViewportSize({ width: 375, height: 800 });
  for (const url of ['/#/', groupUrl]) {
    await a.page.goto(url);
    await expect(main(a.page).locator('h2').first()).toBeVisible();
    expect(await noSideScroll(a.page), url).toBe(true);
  }
  await a.page.goto(groupUrl);
  await openPuzzle(a.page);
  expect(await noSideScroll(a.page)).toBe(true);
  await a.context.close();
  await b.context.close();
});

test("S2-5: after A signs out, the signed-out home shows none of A's code, invite link, nicknames, input or results", async ({ browser }) => {
  const ann = newPerson('Ana');
  const a = await open(browser);
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  const code = await makeGroup(a.page, 'Signout club');
  await a.page.goto(`/#/join/${code}`);
  await join(a.page, 'Anabel');
  const input = await openPuzzle(a.page);
  await answer(a.page, '1');
  await expect(a.page.locator('#answer-result')).toHaveText('Not this one. Try again.');
  await a.page.locator('#signin').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(main(a.page)).toContainText('Sign in to make a group or join one.');
  const html = await a.page.content();
  for (const secret of [code, 'Anabel', 'Signout club', input.trim(), 'Not this one']) expect(html).not.toContain(secret);
  expect(new URL(a.page.url()).hash).toBe('#/');
  await a.context.close();
});

test("S2-5: A's preparePool held after its first batch; A's sign-out stops it and no later batch is sent", async ({ browser }) => {
  const ann = newPerson('Abe');
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const poolPosts: number[] = [];
  const serve: Serve = {
    next: null,
    hold: (path, method) => {
      if (path === '/rest/v1/pool' && method === 'POST') {
        poolPosts.push(poolPosts.length + 1);
        if (poolPosts.length === 1) return gate;
      }
    },
  };
  const a = await open(browser, serve);
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  await expect(main(a.page)).toContainText('You have no groups yet.');
  await a.page.getByLabel('Group name', { exact: true }).fill('Held club');
  await a.page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await a.page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(a.page.locator('#make-status')).toHaveText('Getting inputs ready...');
  await expect.poll(() => poolPosts.length).toBe(1);
  await a.page.locator('#signin').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(main(a.page)).toContainText('Sign in to make a group or join one.');
  const done = a.page.waitForResponse((r) => new URL(r.url()).pathname === '/rest/v1/pool');
  release();
  await done;
  // Let the page run what it would do after the reply: a few turns of its event loop, no clock.
  for (let i = 0; i < 20; i++) await a.page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  expect(poolPosts).toEqual([1]);
  const rows = await rest.db.query<{ n: number }>(`select count(*)::int as n from ${SCHEMA}.pool p join ${SCHEMA}.season_puzzles sp on sp.id = p.season_puzzle_id join ${SCHEMA}.seasons s on s.id = sp.season_id join ${SCHEMA}.groups g on g.id = s.group_id where g.name = 'Held club'`);
  expect(rows.rows[0].n).toBe(50);
  await a.context.close();
});

test("S2-5: with A's assign_input reply held, B signs in from another tab; releasing the reply shows A's input nowhere", async ({ browser }) => {
  const ann = newPerson('Ada');
  const bob = newPerson('Bob');
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  let holding = false;
  let held = 0;
  const serve: Serve = {
    next: bob,
    hold: (path) => {
      if (holding && path === '/rest/v1/rpc/assign_input') {
        held += 1;
        return gate;
      }
    },
  };
  const a = await open(browser, serve);
  await a.page.goto('/');
  await signInByStorage(a.page, ann);
  const code = await makeGroup(a.page, 'Tab club');
  await a.page.goto(`/#/join/${code}`);
  await join(a.page, 'Adalyn');
  holding = true;
  await main(a.page).getByRole('link', { name: 'Lantern Row', exact: true }).click();
  await expect.poll(() => held).toBe(1);
  // Bob signs in through Google in a second tab of the same browser: the library tells the first tab. The second
  // tab first forgets Ann's stored session by hand, which the first tab does not hear of.
  const tab2 = await a.context.newPage();
  await tab2.goto('/');
  await tab2.evaluate((k) => localStorage.removeItem(k), SESSION_KEY);
  await tab2.reload();
  await Promise.all([tab2.waitForURL(/\?code=fake/), tab2.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect(tab2.locator('#signin .hw-signin-person')).toHaveAttribute('title', bob.email, { timeout: 20_000 });
  await expect(a.page.locator('#signin .hw-signin-person')).toHaveAttribute('title', bob.email, { timeout: 20_000 });
  // Bob's home, read with Bob's token (the callback's session, review R1.F1-1): none of Ann's groups, within the
  // default wait.
  await expect(main(a.page)).toContainText('You have no groups yet.');
  await expect(main(a.page)).not.toContainText('Tab club');
  const done = a.page.waitForResponse((r) => new URL(r.url()).pathname === '/rest/v1/rpc/assign_input');
  release();
  await done;
  for (let i = 0; i < 20; i++) await a.page.evaluate(() => new Promise((r) => setTimeout(r, 0)));
  await expect(a.page.locator('#puzzle-input')).toHaveCount(0);
  const [seed] = (await rest.db.query<{ seed: number }>(`select p.seed from ${SCHEMA}.assignments x join ${SCHEMA}.pool p on p.id = x.pool_id where x.user_id = $1`, [ann.id])).rows;
  const html = await a.page.content();
  expect(html).not.toContain(puzzleByKey('p01')!.generate(Number(seed.seed)).input.trim());
  expect(html).not.toContain('Adalyn');
  expect(html).not.toContain(code);
  await a.context.close();
});

test('AC-1: the theme switch, then "Sign in with Google" and "Email code" at the right of the top bar; round icon buttons with their names below 640 px; body is not a row flexbox', async ({ browser }) => {
  const a = await open(browser);
  const page = a.page;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const google = page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true });
  const email = page.locator('#signin').getByRole('button', { name: 'Email code', exact: true });
  await expect(google).toBeVisible();
  await expect(email).toBeVisible();
  const [g, e, t, h] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('hw-theme-toggle').boundingBox(), page.locator('header h1').boundingBox()]);
  expect(t!.x).toBeGreaterThan(h!.x + h!.width - 1);
  expect(g!.x).toBeGreaterThan(t!.x);
  expect(e!.x).toBeGreaterThan(g!.x);
  const body = await page.evaluate(() => ({ display: getComputedStyle(document.body).display, dir: getComputedStyle(document.body).flexDirection }));
  expect(body.display === 'flex' && body.dir === 'row').toBe(false);
  await page.setViewportSize({ width: 375, height: 800 });
  for (const b of [google, email]) {
    const box = (await b.boundingBox())!;
    expect(Math.round(box.width)).toBe(Math.round(box.height));
  }
  const toggle = (await page.locator('hw-theme-toggle').boundingBox())!;
  expect(toggle.width).toBeGreaterThanOrEqual(44);
  expect(toggle.height).toBeGreaterThanOrEqual(44);
  expect(await noSideScroll(page)).toBe(true);
  // Signed in: the person and "Sign out", and "Delete my account" in the person's panel.
  const p = newPerson('Pat');
  await signInByStorage(page, p);
  await page.locator('#signin .hw-signin-person').click();
  await expect(page.locator('#signin summary', { hasText: 'Delete my account' })).toBeVisible();
  await expect(page.locator('#signin').getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await a.context.close();
});

const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset.theme);
const bodyBg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('AC-19: a first visit follows the device, a click switches the page at once and is remembered', async ({ page }) => {
  await page.route('https://auth.hintwise.org/**', (r) => r.fulfill({ status: 200, json: null }));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  expect(await theme(page)).toBe('dark');
  const darkBg = await bodyBg(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  expect(await theme(page)).toBe('light');
  const lightBg = await bodyBg(page);
  expect(lightBg).not.toBe(darkBg);
  const toggle = page.locator('header hw-theme-toggle').locator('button');
  await expect(toggle).toHaveAccessibleName('Switch to dark mode');
  await toggle.click();
  expect(await theme(page)).toBe('dark');
  expect(await bodyBg(page)).toBe(darkBg);
  await page.reload();
  expect(await theme(page)).toBe('dark');
  await expect(toggle).toHaveAccessibleName('Switch to light mode');
});

test('AC-19: with storage blocked the page follows the device and the switch still switches it', async ({ page }) => {
  await page.route('https://auth.hintwise.org/**', (r) => r.fulfill({ status: 200, json: null }));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked');
      },
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  expect(await theme(page)).toBe('dark');
  await page.locator('header hw-theme-toggle').locator('button').click();
  expect(await theme(page)).toBe('light');
  await expect(main(page)).toContainText('Sign in to make a group or join one.');
  expect(errors).toEqual([]);
});

test('AC-19: the switch is hidden in print', async ({ page }) => {
  await page.route('https://auth.hintwise.org/**', (r) => r.fulfill({ status: 200, json: null }));
  await page.goto('/');
  await expect(page.locator('hw-theme-toggle')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('hw-theme-toggle')).toBeHidden();
});

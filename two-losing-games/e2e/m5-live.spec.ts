/**
 * Milestone 5 on the build with the production URL (the "live-build" project), with e2e/stubs.ts and the real
 * Postgres of test/pglite-rest.ts: the page asks before this browser's signed-out patterns join an account (AC-55,
 * AC-56), a yes counts only for the person who gave it, across a sign-out and Bob's sign-in (AC-57, R4.2-2), "Delete
 * my data in this app" leaves the browser's patterns (AC-57), and About says the sign-in sentence (AC-58).
 */
import { expect, test, type Page } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { ANN, BOB, personOf, serve, session, SESSION_KEY, signInByCode } from './stubs';

let rest: PgRest;
test.beforeAll(async () => {
  rest = await PgRest.start();
});
test.beforeEach(async () => {
  await rest.db.exec(`delete from ${SCHEMA}.patterns; delete from ${SCHEMA}.visits; delete from platform.admins;`);
});

const rows = async (who: string) => (await rest.db.query<{ pattern: string }>(`select pattern from ${SCHEMA}.patterns where user_id = $1 order by pattern`, [who])).rows.map((r) => r.pattern);
const entries = (page: Page) => page.locator('.tried-list li').evaluateAll((lis) => lis.map((li) => (li as HTMLElement).dataset.form).sort());
const bar = (page: Page) => page.locator('.signin-slot');
const deviceList = (page: Page) => page.evaluate(() => localStorage.getItem('two-losing-games.patterns'));
const question = (page: Page) => page.locator('.browser-question');
const ask = (n: number) => `This browser has patterns that are not in your account: ${n}. Add them to your account?`;

async function guestRuns(page: Page, ...patterns: string[]) {
  await page.goto('/');
  for (const p of patterns) {
    await page.getByLabel('Your pattern').fill(p);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('.result-pattern')).toHaveText(p);
  }
}

async function signOut(page: Page) {
  await bar(page).locator('.hw-signin-person').click();
  await bar(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(bar(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
}

test('AC-55, AC-56: after a sign-in the page asks, adds nothing until "Add them", then the patterns join the account and leave the browser', async ({ page }) => {
  await serve(page, rest);
  await rest.addUser(ANN.id, ANN.email);
  await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'ABB')`, [ANN.id]);
  await guestRuns(page, 'AAB', 'BAB', 'AABB');
  await signInByCode(page, ANN.email);
  await expect(question(page)).toHaveText(ask(2));
  await expect(question(page)).toHaveAttribute('role', 'status');
  expect(await rows(ANN.id)).toEqual(['ABB']);
  expect(JSON.parse((await deviceList(page)) ?? '[]')).toEqual(['AAB', 'ABB', 'AABB']);
  await expect.poll(() => entries(page)).toEqual(['ABB']);
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect(page.locator('#list-heading')).toBeFocused();
  await expect.poll(() => entries(page)).toEqual(['AAB', 'AABB', 'ABB']);
  expect(await rows(ANN.id)).toEqual(['AAB', 'AABB', 'ABB']);
  expect(await deviceList(page)).toBeNull();
  await expect(question(page)).toHaveText('');
});

test("AC-57 and R4.2-2: Ann's yes is on its way when she signs out and Bob signs in: Bob is not asked about them and gets none; they land in Ann's account and leave the browser", async ({ page }) => {
  const served = await serve(page, rest);
  await guestRuns(page, 'AAB', 'ABB');
  await signInByCode(page, ANN.email);
  await expect(question(page)).toHaveText(ask(2));
  served.holding.add('POST /rest/v1/patterns');
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => served.held()).toBe(1);
  await signOut(page);
  await signInByCode(page, BOB.email);
  // Bob's list has loaded: nothing is asked of him about Ann's yes.
  await expect(page.locator('.tried .empty')).toBeVisible();
  await expect(question(page)).toHaveText('');
  await expect(page.getByRole('button', { name: 'Add them', exact: true })).toBeHidden();
  served.holding.clear();
  served.release();
  await expect.poll(() => rows(ANN.id)).toEqual(['AAB', 'ABB']);
  await expect.poll(() => deviceList(page)).toBeNull();
  expect(await rows(BOB.id)).toEqual([]);
  await expect(question(page)).toHaveText('');
});

test('AC-56, AC-57: "Keep them on this browser" adds nothing and is asked again after a reload; "Delete my data in this app" leaves them, and nothing joins without a new yes', async ({ page }) => {
  const served = await serve(page, rest);
  await guestRuns(page, 'AAB');
  await signInByCode(page, ANN.email);
  await expect(question(page)).toHaveText(ask(1));
  await page.getByRole('button', { name: 'Keep them on this browser', exact: true }).click();
  await expect(question(page)).toHaveText('');
  await page.reload();
  await expect(question(page)).toHaveText(ask(1));
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => rows(ANN.id)).toEqual(['ABB']);
  await page.goto('/#/data');
  await page.getByRole('button', { name: 'Delete my data in this app', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete', exact: true }).click();
  await expect(page.locator('.data-status')).toHaveText('Deleted 1 pattern. Your list is empty.');
  expect(await deviceList(page)).toBe('["AAB"]');
  await page.goto('/#/');
  await expect(question(page)).toHaveText(ask(1));
  expect(await rows(ANN.id)).toEqual([]);
  expect(served.seen.filter((s) => s === 'POST /rest/v1/patterns')).toHaveLength(1);
  // Signed out, they are this browser's list again.
  await signOut(page);
  await expect.poll(() => entries(page)).toEqual(['AAB']);
});

test('AC-58: About on the live build says the sign-in sentence, and not that "Delete my data in this app" deletes the browser\'s patterns', async ({ page }) => {
  await serve(page, rest);
  await page.goto('/#/about');
  const row = page.locator('.about .stored li').filter({ hasText: 'The patterns you tried, when not signed in.' });
  await expect(row).toContainText('When you sign in, the page asks before adding the patterns in this browser to your account.');
  await expect(row).toContainText('the rest are deleted from this browser');
  await expect(row).not.toContainText('Delete my data in this app');
});

test("AC-55, J1 (Manager's REJECT): Ann leaves ABABB on screen and Bob signs in with Google: the run comes back, nothing is saved, and Bob is asked about both", async ({ page }) => {
  await serve(page, rest, BOB);
  await guestRuns(page, 'AAB', 'ABABB');
  await Promise.all([page.waitForURL(/\?code=fake/), bar(page).getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect(bar(page).locator('.hw-signin-person')).toBeVisible();
  await expect(question(page)).toHaveText(ask(2));
  await expect(page.locator('.result-pattern')).toHaveText('ABABB');
  expect(await page.evaluate(() => location.hash)).toBe('#/p/ABABB');
  expect(await rows(BOB.id)).toEqual([]);
  await expect(page.locator('.goal-count')).toHaveText(/^0 of 6/);
  await expect(page.locator('.goal-status')).toHaveText('');
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => rows(BOB.id)).toEqual(['AAB', 'ABABB']);
});

test("AC-55, K3 and R5.1-5: a load with Bob's session and Ann's patterns on the device: before sign-in answers nothing of hers shows, and a run of one waits for the question", async ({ page }) => {
  await serve(page, rest);
  await rest.addUser(BOB.id, BOB.email);
  await guestRuns(page, 'AAB', 'ABABB');
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, JSON.stringify(session(BOB))] as const);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/assets/signin-*.js', async (r) => {
    await gate;
    await r.continue();
  });
  await page.goto('/#/');
  await page.reload();
  await expect(page.locator('.tried .loading')).toHaveText('Loading your patterns...');
  expect(await entries(page)).toEqual([]);
  await expect(page.locator('.goal-count')).toHaveText(/^0 of 6/);
  await expect(page.locator('.reveal')).toHaveCount(0);
  await page.getByLabel('Your pattern').fill('ABABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.result-pattern')).toHaveText('ABABB');
  await page.getByLabel('Your pattern').fill('AABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.result-pattern')).toHaveText('AABB');
  release();
  await expect(bar(page).locator('.hw-signin-person')).toBeVisible();
  await expect(question(page)).toHaveText(ask(2));
  await expect.poll(() => rows(BOB.id)).toEqual(['AABB']);
});

test("R5.1-4, L1 (amended by D-81): Ann is asked; Bob's session lands in this tab's storage unheard; \"Add them\" goes with Ann's own token, so Ann gets them and Bob nothing", async ({ page }) => {
  await serve(page, rest);
  await rest.addUser(BOB.id, BOB.email);
  await guestRuns(page, 'AAB', 'ABB');
  await signInByCode(page, ANN.email);
  await expect(question(page)).toHaveText(ask(2));
  const sent: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/rest/v1/patterns' && req.method() === 'POST') sent.push(personOf(req.headers()['authorization'])?.email ?? 'nobody');
  });
  await page.evaluate(([k, s]) => localStorage.setItem(k, s), [SESSION_KEY, JSON.stringify(session(BOB))] as const);
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await expect.poll(() => rows(ANN.id)).toEqual(['AAB', 'ABB']);
  expect(await rows(BOB.id)).toEqual([]);
  expect(sent).toEqual([ANN.email]);
  await expect(page.locator('.account-note')).toHaveText('');
});

import { expect, test, type Page, type Route } from '@playwright/test';
import { PgRest, SCHEMA, subjectOf } from '../test/pglite-rest';
import { authRoundTrip, BOB, CORS, sessionText, signIn, USER } from './stubs';
import { pickSample } from './start-from';

/**
 * Milestone 5a on the build with the production values: auth.hintwise.org's sign-in is stubbed (it cannot finish off
 * hintwise.org), and its Data API is answered by test/pglite-rest.ts, a real Postgres (PGlite) holding migration
 * 0001, each request as the person its token names, so the grants, row level security and the triggers decide.
 *
 * AC-55: Save signed out asks for a sign-in and opens the panel; Google's round trip, simulated by `/auth/v1/authorize`
 * sending the browser back to `/?code=fake` and the PKCE exchange answering the person, brings back the route (from
 * `#/s/<code>`) and, from the workspace after "Improve the layout", the waiting save, whose row holds the improved
 * tiling. AC-56 and AC-57: a saved model opened from "My models", then a sample and Save: the name is asked and the
 * row is unchanged. AC-58: a sign-out closes the opened model. AC-64: the export file.
 */
let rest: PgRest;
/** Every Data API request of the test, with the person its bearer token names (null: the anon key). */
const sent: { request: string; who: string | null }[] = [];
/** Answers held back, by request ("GET models"), after the request has been recorded. */
const held = new Map<string, Promise<void>>();

test.beforeAll(async () => {
  rest = await PgRest.start();
});

test.beforeEach(async () => {
  sent.length = 0;
  held.clear();
  await rest.db.exec(`delete from ${SCHEMA}.models; delete from ${SCHEMA}.visits;`);
});

async function serve(page: Page, who: typeof USER = USER): Promise<void> {
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await page.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.pathname.startsWith('/rest/v1/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const headers = await req.allHeaders();
      const request = `${req.method()} ${u.pathname.replace('/rest/v1/', '')}`;
      sent.push({ request, who: subjectOf(headers.authorization) });
      await held.get(request);
      const r = await rest.handle({ method: req.method(), url: req.url(), headers, body: req.postData() });
      return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
    }
    if (await authRoundTrip(route, who)) return;
    return route.fulfill({ status: 200, json: null, headers: CORS });
  });
}

const rows = async (who: string) => (await rest.db.query<Record<string, unknown>>(`select * from ${SCHEMA}.models where user_id = $1 order by created_at`, [who])).rows;
const status = (page: Page) => page.locator('#results-status');
const myModels = (page: Page) => page.locator('#my-models-link');

async function insertModel(who: string, name: string, voxels: string, bricks: string): Promise<string> {
  await rest.addUser(who);
  const r = await rest.db.query<{ id: string }>(`insert into ${SCHEMA}.models (user_id, name, source_kind, voxels, bricks, metrics) values ($1, $2, 'sample', $3, $4, '{"bricks": 10, "verdict": "Holds together"}') returning id`, [who, name, voxels, bricks]);
  return r.rows[0].id;
}

const ARCH = 'layer 0\n1....1\n1....1\nlayer 1\n1....1\n1....1\nlayer 2\n111111\n111111\n';

test('AC-55: Save signed out says "Sign in to save this model." and opens the sign-in panel', async ({ page }) => {
  await serve(page);
  await page.goto('/');
  await pickSample(page, 'Arch');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('Sign in to save this model.');
  await expect(page.locator('#signin input[type="email"]')).toBeVisible();
  await expect(page.locator('.save-signin').getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('brick-by-constraint.waitingSave'))).toMatch(/^\d+$/);
});

test("AC-55: Google's round trip from a shared link's route (the top bar's button) comes back to that route, signed in", async ({ page }) => {
  await serve(page);
  const route = '#/s/0123456789abcdef';
  await page.goto(`/${route}`);
  await expect(page.getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await Promise.all([page.waitForURL(/\?code=fake/), page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect.poll(() => new URL(page.url()).hash, { timeout: 10_000 }).toBe(route);
  await expect(myModels(page)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('brick-by-constraint.returnRoute'))).toBeNull();
});

test('AC-55: from the workspace after "Improve the layout", the Save prompt\'s Google button: back signed in, the name is asked, and the saved tiling is the improved one', async ({ page }) => {
  await serve(page);
  await page.goto('/');
  await pickSample(page, 'Tower with a window');
  await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
  await expect(page.locator('.improve-result')).toBeVisible({ timeout: 30_000 });
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('brick-by-constraint.draft') ?? '{}') as { bricks: string; settings: Record<string, unknown> });
  expect(before.settings).toEqual({ seed: 1, effort: 'normal', engine: 1 });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('Sign in to save this model.');
  await Promise.all([page.waitForURL(/\?code=fake/), page.locator('.save-signin').getByRole('button', { name: 'Sign in with Google', exact: true }).click()]);
  await expect(page.locator('#save-name')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#save-name')).toHaveValue('Tower with a window');
  await page.getByRole('button', { name: 'Save model', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('Saved');
  const saved = await rows(USER.id);
  expect(saved).toHaveLength(1);
  expect(saved[0].bricks).toBe(before.bricks);
  expect(saved[0].settings).toEqual(before.settings);
  // A second Save goes to the same row.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-status')).toHaveText('Saved');
  expect(await rows(USER.id)).toHaveLength(1);
});

test('AC-56 and AC-57: open a saved model from "My models", choose a sample and press Save: the name is asked and the saved row is unchanged', async ({ page }) => {
  await serve(page);
  await signIn(page);
  const id = await insertModel(USER.id, 'My arch', ARCH, '0,0,0,1,2,1;5,0,0,1,2,1;0,0,1,1,2,1;5,0,1,1,2,1;0,0,2,6,2,1');
  const before = (await rows(USER.id))[0];
  await page.goto('/');
  await myModels(page).click();
  const item = page.locator('.model-row', { hasText: 'My arch' });
  await expect(item.locator('.model-facts')).toContainText('Sample');
  await expect(item.locator('.model-facts')).toContainText('10 bricks');
  await item.getByRole('button', { name: 'Open My arch', exact: true }).click();
  await expect(status(page)).toHaveText('My arch: opened 5 bricks. Holds together.');
  await expect(page.locator('.summary-card dd').first()).toHaveText('5');
  await pickSample(page, 'Pyramid');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('#save-name')).toBeVisible();
  await expect(page.locator('#save-name')).toHaveValue('Pyramid');
  const after = (await rows(USER.id)).find((r) => r.id === id)!;
  expect(after).toEqual(before);
});

test("AC-58: a sign-out closes the saved model, and the next page view holds nothing of it", async ({ page }) => {
  await serve(page);
  // The session is put in storage by hand, not by an init script, so the reloads below do not sign Ann in again.
  await insertModel(USER.id, 'Ann secret', ARCH, '');
  await page.goto('/');
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(USER));
  await page.goto('/#/models');
  await page.reload();
  await page.locator('.model-row', { hasText: 'Ann secret' }).getByRole('button', { name: 'Open Ann secret', exact: true }).click();
  await expect(status(page)).toHaveText('Ann secret: opened, no bricks.');
  await page.locator('#signin .hw-signin-person').click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(status(page)).toHaveText('You signed out, so your saved model was closed.');
  await expect(page.locator('#layer-text')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Sign in with Google', exact: true }).first()).toBeVisible();
  // A reload signed out brings nothing of Ann's back either.
  await page.reload();
  await expect(page.locator('#layer-text')).toHaveValue('');
  // Bob signs in on the same tab: his editor and his list hold nothing of Ann's.
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(BOB));
  await page.reload();
  await expect(myModels(page)).toBeVisible();
  await expect(page.locator('#layer-text')).toHaveValue('');
  await myModels(page).click();
  await expect(page.locator('#models-status')).toHaveText('No saved models yet. Make one and press Save.');
  await expect(page.locator('body')).not.toContainText('Ann secret');
});

test("a change of person in another tab that this page has not heard of: Ann's Save fails in words, no request carries Bob's token and no row is saved", async ({ page }) => {
  await serve(page);
  await page.goto('/');
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(USER));
  await page.reload();
  await expect(myModels(page)).toBeVisible();
  await pickSample(page, 'Arch');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('#save-name').fill('Meant for Ann');
  // The browser's stored session is Bob's now; no message tells this tab.
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(BOB));
  await page.locator('#save-name').press('Enter');
  await expect(page.locator('#save-status')).toHaveText('Could not save. Your model is still here. Try again.');
  expect(sent.filter((s) => s.who === BOB.id)).toEqual([]);
  expect(await rows(BOB.id)).toEqual([]);
  expect(await rows(USER.id)).toEqual([]);
});

test("the person changes in another tab between the two requests of Ann's list: the second is not sent, with Bob's token or any other, and the list fails in words", async ({ page }) => {
  await serve(page);
  await insertModel(USER.id, 'Ann arch', ARCH, '');
  await page.goto('/#/models');
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(USER));
  let release: () => void = () => undefined;
  held.set('GET models', new Promise<void>((r) => (release = r)));
  await page.reload();
  await expect.poll(() => sent.filter((s) => s.request === 'GET models')).toEqual([{ request: 'GET models', who: USER.id }]);
  // The list's first request is out as Ann. The browser's stored session is Bob's now; no message tells this tab.
  await page.evaluate((s) => localStorage.setItem('sb-auth-auth-token', s), sessionText(BOB));
  release();
  await expect.soft(page.locator('#models-status')).toHaveText('Could not load your models. Try again.');
  expect.soft(sent.filter((s) => s.who === BOB.id)).toEqual([]);
  expect.soft(sent.filter((s) => s.request === 'GET shares')).toEqual([]);
  await expect(page.locator('.model-row')).toHaveCount(0);
});

test('AC-64: "Export my data" downloads brick-by-constraint-data.json with the saved rows; AC-66: the visit is counted', async ({ page }) => {
  await serve(page);
  await signIn(page);
  await insertModel(USER.id, 'My arch', ARCH, '');
  await page.goto('/#/models');
  await expect(page.locator('.model-row')).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export my data', exact: true }).click()]);
  expect(download.suggestedFilename()).toBe('brick-by-constraint-data.json');
  const text = await (await download.createReadStream()).toArray();
  const data = JSON.parse(Buffer.concat(text).toString('utf8')) as { models: { name: string; voxels: string; shareCode: null }[]; visit: { firstSeen: string } | null };
  expect(data.models).toEqual([expect.objectContaining({ name: 'My arch', voxels: ARCH, shareCode: null })]);
  expect(data.visit?.firstSeen).toBeTruthy();
});

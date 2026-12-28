/**
 * Milestone 5 signed in, in Chromium, on the stand-in build (playwright.config.ts, project "stand-in"): the page runs
 * the real sign-in library and Supabase client, and every request to auth.hintwise.org is answered by e2e/stand-in.ts,
 * the Data API by a real Postgres holding migration 0001. AC-32 (the buttons after the switch on every route,
 * touch_person once per sign-in, the merge after the person's yes, at most once), AC-33 (loading, error and "Try
 * again"; a save that fails), AC-34 (A signs out and B signs in on the same page, a merge held across it, the notebook
 * rule, the route kept for Google; two tabs: a sign-in and a "Sign out" in the other tab, R5.3-1 and R5.3-2), AC-35 (Google's round trip from a friend's link and from a case, and what every
 * request held), AC-36 (`#/data` signed in and out) and AC-37 (`#/admin`).
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { CORS, person, SESSION_KEY, serve, sessionText, signInByCode, signInByStorage, storeSession, world, type Person, type World } from './stand-in';

const KEY = 'nobody-said-that.progress';
const DRAFT = 'nobody-said-that.draft';
const RETURN = 'nobody-said-that.return-to';
const PRIVACY_START = [
  'In this browser: the number of each case you solved',
  'If you sign in, HintWise keeps your email address and name',
  'You see your own records.',
  'Download my progress gives you a file, nobody-said-that-progress.json',
  'Your account and progress are stored by Supabase in the eastern United States.',
  'A notebook you send travels inside its link.',
  'Visits are counted without cookies',
];

let w: World;
test.beforeEach(async ({ context }) => {
  w = await world();
  await serve(context, w);
});

const main = (page: Page) => page.locator('main#app');
const slot = (page: Page) => page.locator('#signin');
const count = (page: Page) => main(page).getByTestId('solved-count');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const setKey = (page: Page, value: unknown) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, value] as const);
const getKey = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
async function solve(page: Page, lines: number[]) {
  for (const n of lines) await line(page, n).click();
  await main(page).getByRole('button', { name: 'Retrain', exact: true }).click();
  await expect(main(page).getByTestId('result-line')).toBeVisible();
}
/**
 * The library's SIGNED_IN for the same person again, `times` times, as another tab sends it (knowledge, 2026-11-20).
 * It resolves once the library has handled each one: a page's channels get a message in the order they were made, and
 * the library's was made at load, so a channel made here hears each message after the library's handler has run (and
 * that handler calls the page's callback, where a touch_person or a merge would start, before it awaits anything).
 */
const signedInAgain = (page: Page, p: Person, times = 1) =>
  page.evaluate(
    async ([k, s, n]) => {
      const listen = new BroadcastChannel(k);
      let heard = 0;
      const all = new Promise<void>((resolve) => listen.addEventListener('message', () => ++heard === n && resolve()));
      const send = new BroadcastChannel(k);
      for (let i = 0; i < n; i++) send.postMessage({ event: 'SIGNED_IN', session: JSON.parse(s) });
      await all;
      listen.close();
      send.close();
    },
    [SESSION_KEY, sessionText(p), times] as const,
  );
/**
 * Waits, without a clock, until every request the signed-in page has started has reached the stand-in: the page goes to
 * `#/admin`, which asks admin_users(), and comes back. Every request takes the same steps to `fetch` (the token for
 * its person, then the client's own read of the stored session; auth-js 2.121 takes no lock for either), so a request
 * the page started before this one is recorded before it (R5.1-10, D-71; corrected for R5.3-6, D-100).
 */
async function settle(page: Page) {
  const back = await page.evaluate(() => location.hash);
  const before = w.calls('admin_users');
  await hash(page, '#/data');
  await hash(page, '#/admin');
  await expect.poll(() => w.calls('admin_users')).toBe(before + 1);
  await expect(main(page).getByTestId('admin-state')).toBeVisible();
  await hash(page, back);
}
/** Answers `fn`'s calls with `status` (and the stand-in's CORS), while `when` says so. */
const failing = (path: string, status: number, body: unknown, when: () => boolean = () => true) => (route: Route, p: string) => {
  if (p !== path || !when()) return false;
  void route.fulfill({ status, headers: CORS, json: body });
  return true;
};
const signOut = async (page: Page) => {
  await slot(page).locator('.hw-signin-signout').click();
  await expect(slot(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
};

for (const vp of [
  { width: 1280, height: 800 },
  { width: 375, height: 667 },
]) {
  test(`AC-32 at ${vp.width}: the two sign-in buttons after the switch on every route; signed in, "Delete my account" in the person's panel`, async ({ page }) => {
    await page.setViewportSize(vp);
    for (const route of ['#/', '#/case/07', '#/cases', '#/make', '#/p/abc', '#/data', '#/admin', '#/nowhere']) {
      await page.goto(`/${route}`);
      const google = slot(page).getByRole('button', { name: 'Sign in with Google', exact: true });
      const email = slot(page).getByRole('button', { name: 'Email code', exact: true });
      await expect(google).toBeVisible();
      await expect(email).toBeVisible();
      expect(await page.locator('header.top-bar').evaluate((b) => [...b.children].map((e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : '')))).toEqual(['a', 'nav', 'hw-theme-toggle', 'div#signin']);
      const toggle = (await page.locator('hw-theme-toggle').boundingBox())!;
      const g = (await google.boundingBox())!;
      const e = (await email.boundingBox())!;
      // After the switch, at the right of the bar, Google's first.
      expect(g.x).toBeGreaterThanOrEqual(toggle.x + toggle.width);
      expect(e.x).toBeGreaterThan(g.x + g.width - 1);
      expect(e.x + e.width).toBeLessThanOrEqual(vp.width);
      if (vp.width < 640) {
        // Round icon buttons, each named in full.
        for (const b of [g, e]) expect(Math.abs(b.width - b.height)).toBeLessThanOrEqual(1);
      } else {
        await expect(google).toHaveText('Sign in with Google');
        await expect(email).toHaveText('Email code');
      }
    }
    const a = await w.add(person('Dee'));
    await signInByStorage(page, a);
    await slot(page).locator('.hw-signin-person').click();
    await expect(slot(page).locator('details.hw-account-delete > summary')).toHaveText('Delete my account');
    await expect(slot(page).locator('details.hw-account-delete > summary')).toBeVisible();
    await expect(slot(page).getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  });
}

test('AC-32: touch_person once for a load with a session, none for SIGNED_IN sent again, one for a sign-in on the open page; a failed call changes nothing', async ({ page }) => {
  const a = await w.add(person('Ann'));
  const b = await w.add(person('Ben'));
  await page.goto('/#/cases');
  await signInByStorage(page, a);
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await expect.poll(() => w.calls('touch_person')).toBe(1);
  await signedInAgain(page, a, 2);
  await settle(page);
  expect(w.calls('touch_person')).toBe(1);
  await signOut(page);
  // A failed call: ignored, and the page goes on.
  w.override = failing('/rest/v1/rpc/touch_person', 500, { code: 'XX000', message: 'down' });
  await signInByCode(page, w, b);
  await expect.poll(() => w.calls('touch_person')).toBe(2);
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await expect(main(page).getByTestId('account-state')).toHaveCount(0);
});

test('AC-32, S3-2: guest records join the account only after "Yes", through record_solve, once; the key is then cleared', async ({ page }) => {
  const a = await w.add(person('Ada'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '07', 2, 1)`, [a.id]);
  await page.goto('/#/cases');
  await setKey(page, { solves: { '01': { lines: 1, tries: 3 }, '07': { lines: 3, tries: 1 } } });
  await page.reload();
  await expect(count(page)).toHaveText('Solved 2 of 24');
  await signInByCode(page, w, a);
  const question = page.locator('#account-note');
  await expect(question).toContainText('Add the 2 cases solved in this browser before you signed in to your account?');
  // Signed in, the list is the account's until the person answers.
  await expect(count(page)).toHaveText('Solved 1 of 24');
  expect(w.calls('record_solve')).toBe(0);
  await question.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(count(page)).toHaveText('Solved 2 of 24');
  await expect.poll(() => getKey(page)).toBeNull();
  expect(w.calls('record_solve')).toBe(2);
  // record_solve kept the better of the two for case 07.
  expect(await w.solves(a)).toEqual([
    { case_id: '01', lines: 1, tries: 3 },
    { case_id: '07', lines: 2, tries: 1 },
  ]);
  await expect(main(page).locator('a.case-link[data-case="07"]').getByTestId('record')).toHaveText('Crossed out 2 (best 2), tries: 1.');
  // SIGNED_IN twice more: no second merge.
  await signedInAgain(page, a, 2);
  await settle(page);
  expect(w.calls('record_solve')).toBe(2);
});

test('S3-2: "No" keeps them this browser\'s, and the page does not ask about them again', async ({ page }) => {
  const a = await w.add(person('Abe'));
  await page.goto('/#/cases');
  await setKey(page, { solves: { '01': { lines: 1, tries: 3 } } });
  await signInByStorage(page, a);
  const question = page.locator('#account-note');
  await question.getByRole('button', { name: 'No', exact: true }).click();
  await expect(question).toBeEmpty();
  await page.reload();
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await settle(page);
  await expect(question).toBeEmpty();
  expect(w.calls('record_solve')).toBe(0);
  await signOut(page);
  await expect(count(page)).toHaveText('Solved 1 of 24');
});

test('AC-32: a record refused with 22023 is dropped; after any other failure it stays, with the person\'s id, for the next load', async ({ page }) => {
  const a = await w.add(person('Ali'));
  await page.goto('/#/cases');
  await setKey(page, { solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 }, '03': { lines: 2, tries: 2 } } });
  await page.reload();
  w.override = async (route, path) => {
    if (path !== '/rest/v1/rpc/record_solve') return false;
    const id = (JSON.parse(route.request().postData() ?? '{}') as { case_id: string }).case_id;
    if (id === '02') return void (await route.fulfill({ status: 400, headers: CORS, json: { code: '22023', message: 'invalid_solve' } })), true;
    if (id === '03') return void (await route.fulfill({ status: 503, headers: CORS, json: { code: 'PGRST000', message: 'down' } })), true;
    return false;
  };
  await signInByCode(page, w, a);
  await page.locator('#account-note').getByRole('button', { name: 'Yes', exact: true }).click();
  await expect.poll(() => w.calls('record_solve')).toBe(3);
  await expect.poll(async () => JSON.parse((await getKey(page)) ?? 'null')).toEqual({ solves: {}, pending: { user: a.id, solves: { '03': { lines: 2, tries: 2 } } } });
  expect(await w.solves(a)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
  // The next load sends it, and the key is cleared once it is saved.
  w.override = null;
  await page.reload();
  await expect(count(page)).toHaveText('Solved 2 of 24');
  await expect.poll(() => getKey(page)).toBeNull();
  await expect(page.locator('#account-note')).toBeEmpty();
});

test('AC-33: the list says "Loading your cases..." and, when the read fails, "Could not load your progress." with "Try again"', async ({ page }) => {
  const a = await w.add(person('Lou'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 1)`, [a.id]);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let fail = false;
  w.override = async (route, path) => {
    if (path !== '/rest/v1/solves') return false;
    await held;
    // A 400 is not retried (a 503 would be, three times over seven seconds: knowledge, 2026-12-24).
    if (fail) return void (await route.fulfill({ status: 400, headers: CORS, json: { code: 'XX000', message: 'down' } })), true;
    return false;
  };
  await page.goto('/#/cases');
  await storeSession(page, a);
  fail = true;
  await page.reload();
  await expect(main(page).getByTestId('account-state')).toHaveText('Loading your cases...');
  release();
  await expect(main(page).getByTestId('account-state')).toHaveText('Could not load your progress. Try again');
  fail = false;
  await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(count(page)).toHaveText('Solved 1 of 24');
});

test('AC-33: the home page signed in: "Loading your cases..." in the case\'s height, then the first unsolved case; on an error case 01 with "Try again"', async ({ page }) => {
  const a = await w.add(person('Hal'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '01', 1, 1), ($1, '02', 1, 1)`, [a.id]);
  let release!: () => void;
  let held = new Promise<void>((r) => (release = r));
  let fail = false;
  w.override = async (route, path) => {
    if (path !== '/rest/v1/solves') return false;
    await held;
    if (fail) return void (await route.fulfill({ status: 400, headers: CORS, json: { code: 'XX000', message: 'down' } })), true;
    return false;
  };
  await page.goto('/#/cases');
  await storeSession(page, a);
  await page.goto('/#/');
  await page.reload();
  const loading = main(page).locator('.case-loading');
  await expect(loading).toHaveText('Loading your cases...');
  // The case's height is kept, so the footer link stays below the screen. Read in one step on the box that holds the
  // text (R5.1-9: the box also stays the same element at the library's first answer, test/m5-page.test.ts).
  expect(await loading.evaluate((e) => e.getBoundingClientRect().height)).toBeGreaterThan(300);
  // No guest case was drawn first.
  await expect(main(page).locator('.case-label')).toHaveCount(0);
  release();
  await expect(main(page).locator('.case-label')).toHaveText('Case 3');
  held = new Promise<void>((r) => (release = r));
  fail = true;
  await page.reload();
  release();
  await expect(main(page).getByTestId('case-note')).toHaveText('Could not load your progress. Try again');
  await expect(main(page).locator('.case-label')).toHaveText('Case 1');
  fail = false;
  await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(main(page).locator('.case-label')).toHaveText('Case 3');
});

test('AC-33: a solve signed in whose save fails shows "Not saved to your account." and "Try again", which saves it; nothing goes to the key', async ({ page }) => {
  const a = await w.add(person('Sam'));
  await page.goto('/#/case/01');
  await signInByStorage(page, a);
  await expect.poll(() => w.calls('touch_person')).toBe(1);
  let down = true;
  w.override = failing('/rest/v1/rpc/record_solve', 500, { code: 'XX000', message: 'down' }, () => down);
  await solve(page, [2]);
  const status = main(page).getByTestId('save-status');
  await expect(status).toHaveText('Not saved to your account. Try again');
  await expect(main(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
  down = false;
  await status.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(status).toHaveText('');
  expect(await w.solves(a)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
  expect(await getKey(page)).toBeNull();
});

test('R5.1-1: the sign-in module does not load: "Could not load your progress." with "Try again"; a solve says "Not saved to your account."; "Try again" loads it and saves', async ({ page }) => {
  const a = await w.add(person('Kit'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 1)`, [a.id]);
  await page.goto('/#/cases');
  await storeSession(page, a);
  let lost = true;
  let asked = 0;
  await page.route('**/assets/signin-*.js', (route) => {
    asked++;
    return lost ? route.abort('connectionreset') : route.continue();
  });
  await page.reload();
  await expect(main(page).getByTestId('account-state')).toHaveText('Could not load your progress. Try again');
  await hash(page, '#/');
  await expect(main(page).getByTestId('case-note')).toHaveText('Could not load your progress. Try again');
  await hash(page, '#/data');
  await expect(main(page).getByTestId('account-state')).toHaveText('Could not load your progress. Try again');
  await hash(page, '#/admin');
  await expect(main(page).getByTestId('admin-state')).toHaveText('Could not load the list. Try again');
  // A case solved meanwhile: its result, and that it is not saved; nothing goes to the key. The solve loaded the module
  // again, which failed again, so the line also says to reload (R5.2-3).
  await hash(page, '#/case/01');
  await solve(page, [2]);
  const status = main(page).getByTestId('save-status');
  await expect(status).toHaveText('Not saved to your account. If this keeps happening, reload the page. Try again');
  expect(await getKey(page)).toBeNull();
  // Its "Try again" loads the module again (still lost here), and says so again, now with "reload" (R5.2-3).
  const before = asked;
  await status.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect.poll(() => asked).toBeGreaterThan(before);
  await expect(status).toHaveText('Not saved to your account. If this keeps happening, reload the page. Try again');
  // The connection is back: the module loads, the person is known, and the case is saved to their account.
  lost = false;
  await status.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  await expect(status).toHaveText('');
  expect(await w.solves(a)).toEqual([
    { case_id: '01', lines: 1, tries: 1 },
    { case_id: '05', lines: 1, tries: 1 },
  ]);
  expect(await getKey(page)).toBeNull();
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 2 of 24');
});

test('R5.1-1: on the case list, "Try again" loads the sign-in module that did not arrive, and shows the account\'s marks', async ({ page }) => {
  const a = await w.add(person('Lee'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 1)`, [a.id]);
  await page.goto('/#/cases');
  await storeSession(page, a);
  let lost = true;
  await page.route('**/assets/signin-*.js', (route) => (lost ? route.abort('connectionreset') : route.continue()));
  await page.reload();
  await expect(main(page).getByTestId('account-state')).toHaveText('Could not load your progress. Try again');
  lost = false;
  await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(count(page)).toHaveText('Solved 1 of 24');
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  await expect.poll(() => w.calls('touch_person')).toBe(1);
});

test('R5.2-3: a sign-in chunk that a deploy removed (404): after a failed "Try again" the page says to reload, and a reload with the chunk recovers', async ({ page }) => {
  const a = await w.add(person('Gus'));
  await page.goto('/#/cases');
  await storeSession(page, a);
  let asked = 0;
  await page.route('**/assets/signin-*.js', (route) => (asked++, route.fulfill({ status: 404, body: 'Not Found' })));
  await page.reload();
  const state = main(page).getByTestId('account-state');
  // The first failure: AC-33's words.
  await expect(state).toHaveText('Could not load your progress. Try again');
  for (let i = 0; i < 2; i++) {
    const before = asked;
    await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
    await expect.poll(() => asked).toBeGreaterThan(before);
    await expect(state).toHaveText('Could not load your progress. If this keeps happening, reload the page. Try again');
  }
  await hash(page, '#/admin');
  await expect(main(page).getByTestId('admin-state')).toHaveText('Could not load the list. If this keeps happening, reload the page. Try again');
  await page.unroute('**/assets/signin-*.js');
  await hash(page, '#/cases');
  await page.reload();
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await expect(main(page).getByText('reload the page')).toHaveCount(0);
});

for (const fails of [true, false]) {
  test(`R5.2-2: on the home page's error state, case 01 solved there brings the sign-in module; the same view keeps its result${fails ? ', and a failed save says "Not saved to your account."' : ' and its save'}`, async ({ page }) => {
    const a = await w.add(person(fails ? 'Hal' : 'Ivy'));
    await page.goto('/#/cases');
    await storeSession(page, a);
    let lost = true;
    await page.route('**/assets/signin-*.js', (route) => (lost ? route.abort('connectionreset') : route.continue()));
    if (fails) w.override = failing('/rest/v1/rpc/record_solve', 503, { message: 'down' });
    await hash(page, '#/');
    await page.reload();
    await expect(main(page).getByTestId('case-note')).toHaveText('Could not load your progress. Try again');
    await main(page).locator('.case-label').evaluate((e) => e.setAttribute('data-same-view', '1'));
    lost = false;
    await solve(page, [2]);
    await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
    await expect.poll(() => w.calls('record_solve')).toBe(1);
    await expect(main(page).locator('.case-label[data-same-view="1"]')).toHaveText('Case 1');
    await expect(main(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    await expect(main(page).getByTestId('case-note')).toHaveCount(0);
    const status = main(page).getByTestId('save-status');
    if (fails) {
      await expect(status).toHaveText('Not saved to your account. Try again');
      expect(await w.solves(a)).toEqual([]);
      w.override = null;
      await status.getByRole('button', { name: 'Try again', exact: true }).click();
      await expect(status).toHaveText('');
    } else await expect(status).toHaveText('');
    await expect.poll(() => w.solves(a)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
    expect(await getKey(page)).toBeNull();
  });
}

test('AC-34: A signs out and B signs in on the same page while A\'s merge is held; nothing of A stays, and none of A\'s claimed records reaches B', async ({ page }) => {
  const a = await w.add(person('Amy'));
  const b = await w.add(person('Bea'));
  await w.admin(a);
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '09', 1, 1)`, [a.id]);
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '04', 2, 2)`, [b.id]);
  await page.goto('/#/admin');
  await setKey(page, { solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 }, '03': { lines: 1, tries: 1 } } });
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('people')).toContainText(a.email);
  // The merge: the first record_solve is held at the server.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  w.override = async (_route, path) => {
    if (path === '/rest/v1/rpc/record_solve') await held;
    return false;
  };
  await page.locator('#account-note').getByRole('button', { name: 'Yes', exact: true }).click();
  await expect.poll(() => w.calls('record_solve')).toBe(1);
  expect(JSON.parse((await getKey(page))!).pending.user).toBe(a.id);
  await signOut(page);
  // "Sign out" deleted what was still unsaved of A, before anyone else signed in.
  expect(await getKey(page)).toBeNull();
  await signInByCode(page, w, b);
  // A's held request is answered, and the page has its answer before the next request it makes (R5.1-10).
  const answered = page.waitForEvent('requestfinished', (r) => r.url().endsWith('/rest/v1/rpc/record_solve'));
  release();
  await answered;
  await settle(page);
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 1 of 24');
  // Only the request sent as A before the press reached the server, and it wrote A's row; B's rows are B's own.
  expect(w.calls('record_solve')).toBe(1);
  expect(await w.solves(b)).toEqual([{ case_id: '04', lines: 2, tries: 2 }]);
  const left = await page.evaluate(() => ({ html: document.documentElement.outerHTML, local: JSON.stringify({ ...localStorage }), session: JSON.stringify({ ...sessionStorage }) }));
  for (const s of [a.id, a.email]) {
    expect(left.html).not.toContain(s);
    expect(left.session).not.toContain(s);
  }
  // localStorage holds B's session, and no record claimed by A.
  expect(left.local).not.toContain(a.id);
  expect(await getKey(page)).toBeNull();
  await expect(main(page).locator('a.case-link[data-case="09"]').getByTestId('mark')).toHaveText('Not solved yet');
  await hash(page, '#/admin');
  await expect(main(page).getByTestId('admin-state')).toHaveText('This page is for HintWise admins');
});

test('AC-34, S3-4: the notebook is cleared by "Sign out", kept when the next person signs in from signed out, and cleared when another tab replaces the person', async ({ page, context }) => {
  const a = await w.add(person('Ola'));
  const b = await w.add(person('Pia'));
  await page.goto('/#/make');
  await signInByStorage(page, a);
  const box = main(page).getByLabel('Your notebook, one sentence a line');
  await box.fill('A wrote this.');
  await signOut(page);
  await expect(box).toHaveValue('');
  expect(await page.evaluate((k) => sessionStorage.getItem(k), DRAFT)).toBeNull();
  // A guest writes a new notebook and signs in as B with the emailed code: kept.
  await box.fill('The guest wrote this.');
  await signInByCode(page, w, b);
  await expect(box).toHaveValue('The guest wrote this.');
  // B's session is replaced by A's from another tab of this browser: cleared.
  const other = await context.newPage();
  await other.goto('/#/cases');
  await expect(other.locator('.hw-signin-user')).toHaveText(`Signed in as ${b.email}`);
  await other.locator('#signin .hw-signin-signout').click();
  await expect(page.locator('.hw-signin-user')).toHaveCount(0);
  await expect(box).toHaveValue('The guest wrote this.');
  await signInByCode(other, w, a);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  await expect(box).toHaveValue('');
});

/** The person a request's token names: an id, "anon" for the public key, "none" without a header. */
async function tokenOf(req: Request): Promise<string> {
  const m = /^Bearer [^.]+\.([^.]+)\./i.exec((await req.headerValue('authorization')) ?? '');
  if (!m) return 'none';
  try {
    return (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub ?? 'anon';
  } catch {
    return 'bad';
  }
}

for (const way of ['the emailed code, tab 1 signed out', 'the emailed link\'s "Switch to ...?", tab 1 signed in as A'] as const) {
  test(`R5.3-1, two tabs: B signs in in tab 2 with ${way}; tab 1 shows B's own records, and its requests for B go as B`, async ({ page, context }) => {
    const a = await w.add(person('Ira'));
    const b = await w.add(person('Jon'));
    await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '20', 5, 1), ($1, '21', 5, 1), ($1, '22', 5, 1)`, [a.id]);
    await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '01', 1, 1)`, [b.id]);
    await page.goto('/#/cases');
    const switching = way.includes('Switch');
    if (switching) {
      await signInByStorage(page, a);
      await expect(count(page)).toHaveText('Solved 3 of 24');
    } else await expect(count(page)).toHaveText('Solved 0 of 24');
    // From here, the page's own reads and touch_person in tab 1, with the person each token names.
    const fromTab1: string[] = [];
    w.override = async (route, path) => {
      const req = route.request();
      if (req.frame().page() === page && (path === '/rest/v1/rpc/touch_person' || path === '/rest/v1/solves')) fromTab1.push(`${path} ${await tokenOf(req)}`);
      return false;
    };
    const other = await context.newPage();
    if (switching) {
      w.next = b;
      await other.goto(`/?token_hash=abc&type=email&email_hint=${encodeURIComponent(`${b.email[0]}***@example.com`)}#/cases`);
      await other.locator('#signin .hw-signin-switch').click();
    } else {
      await other.goto('/#/cases');
      await signInByCode(other, w, b);
    }
    await expect(other.locator('.hw-signin-user')).toHaveText(`Signed in as ${b.email}`);
    await expect(count(other)).toHaveText('Solved 1 of 24');
    // Tab 1 heard of B: B's one case, not A's three, and not "Could not load your progress.".
    await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${b.email}`);
    await expect(count(page)).toHaveText('Solved 1 of 24');
    await expect(main(page).getByTestId('account-state')).toHaveCount(0);
    await expect(main(page).locator('a.case-link[data-case="01"]').getByTestId('mark')).not.toHaveText('Not solved yet');
    await expect(main(page).locator('a.case-link[data-case="20"]').getByTestId('mark')).toHaveText('Not solved yet');
    await settle(page);
    expect(fromTab1.length).toBeGreaterThanOrEqual(2);
    expect(fromTab1.filter((r) => !r.endsWith(` ${b.id}`))).toEqual([]);
    expect(await w.solves(b)).toEqual([{ case_id: '01', lines: 1, tries: 1 }]);
  });
}

test('R5.3-2, two tabs: "Sign out" pressed in tab 2 while tab 1 merges; tab 1 is told, sends nothing more, and no claimed record stays in the key', async ({ page, context }) => {
  const a = await w.add(person('Kai'));
  await page.goto('/#/cases');
  await setKey(page, { solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 }, '03': { lines: 1, tries: 1 } } });
  await signInByStorage(page, a);
  const other = await context.newPage();
  await other.goto('/#/cases');
  await expect(other.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  // Tab 1's merge: its first record_solve is held at the server.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  w.override = async (_route, path) => {
    if (path === '/rest/v1/rpc/record_solve') await held;
    return false;
  };
  await page.locator('#account-note').getByRole('button', { name: 'Yes', exact: true }).click();
  await expect.poll(() => w.calls('record_solve')).toBe(1);
  // What tab 1 hears on the app's own channel.
  const told = page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const ch = new BroadcastChannel('nobody-said-that.tabs');
        ch.addEventListener('message', (e) => (ch.close(), resolve(e.data)));
      }),
  );
  await other.locator('#signin .hw-signin-signout').click();
  expect(await told).toEqual({ signedOut: a.id });
  await expect(page.locator('#signin .hw-signin-google')).toBeVisible();
  const answered = page.waitForEvent('requestfinished', (r) => r.url().endsWith('/rest/v1/rpc/record_solve'));
  release();
  await answered;
  // The next thing tab 1 does after the answer: a new read of the key on the guest's list.
  await hash(page, '#/data');
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 0 of 24');
  await expect(count(other)).toHaveText('Solved 0 of 24');
  expect(await getKey(page)).toBeNull();
  expect(await getKey(other)).toBeNull();
  expect(w.calls('record_solve')).toBe(1);
  expect((await w.solves(a)).map((r) => r.case_id)).toEqual(['01']);
});

test('AC-35: Google\'s round trip from a friend\'s link comes back to it; no request holds the marker word or the code; the kept route is removed', async ({ page }) => {
  const g = await w.add(person('Gus'));
  w.next = g;
  const marker = 'Zarquonfish';
  const lines = [`${marker} are birds that swim.`, 'Owls are birds that fly at night.', 'Swifts are birds that fly for months.', `${marker} lay eggs.`];
  const code = Buffer.from(JSON.stringify({ v: 1, s: `${marker} are`, l: lines }), 'utf8').toString('base64url');
  await page.goto(`/#/p/${code}`);
  await expect(main(page).getByTestId('sentence')).toHaveText(`${marker} are birds that fly at night.`);
  await slot(page).getByRole('button', { name: 'Sign in with Google', exact: true }).click();
  await page.waitForURL(/\?code=fake/);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${g.email}`);
  await expect(page).toHaveURL(new RegExp(`#/p/${code}$`));
  await expect(main(page).getByTestId('sentence')).toHaveText(`${marker} are birds that fly at night.`);
  // AC-32: a return from Google is a page load with a session: one touch_person.
  await expect.poll(() => w.calls('touch_person')).toBe(1);
  await settle(page);
  expect(w.calls('touch_person')).toBe(1);
  await expect(main(page).getByTestId('sentence')).toHaveText(`${marker} are birds that fly at night.`);
  expect(await page.evaluate((k) => sessionStorage.getItem(k), RETURN)).toBeNull();
  const authorize = w.seen.filter((s) => s.path === '/auth/v1/authorize');
  expect(authorize).toHaveLength(1);
  expect(new URL(authorize[0].url).searchParams.get('redirect_to')).toBe(new URL(page.url()).origin + '/');
  for (const s of w.seen) {
    for (const secret of [marker, code, code.slice(0, 40), encodeURIComponent(code.slice(0, 40))]) {
      expect(s.url, s.path).not.toContain(secret);
      expect(s.body, s.path).not.toContain(secret);
    }
  }
  // The kept route was used once: a reload at the bare address is the home page.
  await page.goto('/');
  await expect(main(page).locator('.case-label')).toHaveText('Case 1');
});

test('AC-35: from #/case/07 too; and a sign-in with the emailed code keeps the page as it is', async ({ page }) => {
  const g = await w.add(person('Gil'));
  w.next = g;
  await page.goto('/#/case/07');
  await slot(page).getByRole('button', { name: 'Sign in with Google', exact: true }).click();
  await page.waitForURL(/\?code=fake/);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${g.email}`);
  await expect(page).toHaveURL(/#\/case\/07$/);
  await expect(main(page).locator('.case-label')).toHaveText('Case 7');
  await signOut(page);
  await line(page, 2).click();
  await signInByCode(page, w, await w.add(person('Hil')));
  await expect(page).toHaveURL(/#\/case\/07$/);
  await expect(line(page, 2)).toHaveAttribute('aria-pressed', 'true');
});

test('AC-36 signed in: "Download my progress", "Delete my progress" after a confirmation, "Delete my account" on the page, and P-1 to P-7', async ({ page }) => {
  const a = await w.add(person('Dot'));
  const b = await w.add(person('Eve'));
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '05', 1, 2), ($1, '11', 3, 4)`, [a.id]);
  await w.rest.su(`insert into app_nobody_said_that.solves (user_id, case_id, lines, tries) values ($1, '01', 1, 1)`, [b.id]);
  await page.goto('/#/data');
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 2');
  await expect(main(page).locator('details summary')).toHaveText('Delete my account');
  await expect(main(page).getByTestId('kept').locator('h2')).toHaveText('What is kept');
  const kept = main(page).getByTestId('kept').locator('p');
  await expect(kept).toHaveCount(7);
  for (const [i, start] of PRIVACY_START.entries()) await expect(kept.nth(i)).toContainText(start);
  const [download] = await Promise.all([page.waitForEvent('download'), main(page).getByRole('button', { name: 'Download my progress', exact: true }).click()]);
  expect(download.suggestedFilename()).toBe('nobody-said-that-progress.json');
  const file = JSON.parse(readFileSync(await download.path(), 'utf8'));
  expect(file.people.user_id).toBe(a.id);
  expect(file.solves.map((s: { case_id: string }) => s.case_id)).toEqual(['05', '11']);
  expect(JSON.stringify(file)).not.toContain(b.id);
  await main(page).getByRole('button', { name: 'Delete my progress', exact: true }).click();
  await expect(main(page).getByTestId('confirm')).toContainText('Delete every case you solved from your account? This cannot be undone.');
  await main(page).getByRole('button', { name: 'Yes, delete my progress', exact: true }).click();
  await expect(main(page).getByTestId('data-status')).toHaveText('Your progress is deleted.');
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 0');
  expect(await w.solves(a)).toEqual([]);
  expect(await w.solves(b)).toHaveLength(1);
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 0 of 24');
});

test('R5.1-6: "Delete my account" on #/data: the signed-out page says the message at once, and a later visit does not', async ({ page }) => {
  const a = await w.add(person('Uma'));
  w.override = (route, path) => {
    if (path !== '/functions/v1/delete-account') return false;
    void route.fulfill({ headers: CORS, json: { status: 'deleted', message: 'Your account is deleted.' } });
    return true;
  };
  await page.goto('/#/data');
  await signInByStorage(page, a);
  await expect(main(page).getByTestId('account-solved')).toHaveText('Solved in your account: 0');
  const control = main(page).locator('details.hw-account-delete');
  await control.locator('summary').click();
  await control.getByRole('textbox').fill('DELETE');
  await control.getByRole('button', { name: 'Delete my account', exact: true }).click();
  await expect(slot(page).getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await expect(main(page).getByTestId('device-solved')).toHaveText('Solved on this device: 0');
  await expect(main(page).getByTestId('data-status')).toHaveText('Your account is deleted.');
  await hash(page, '#/cases');
  await hash(page, '#/data');
  await expect(main(page).getByTestId('device-solved')).toBeVisible();
  await expect(main(page).getByTestId('data-status')).toHaveText('');
});

test('AC-36, S3-1: a claimed record whose save failed goes with "Delete my progress": a reload with the session finds 0 solved', async ({ page }) => {
  const a = await w.add(person('Fay'));
  await page.goto('/#/data');
  await setKey(page, { solves: {}, pending: { user: a.id, solves: { '02': { lines: 1, tries: 1 } } } });
  w.override = failing('/rest/v1/rpc/record_solve', 503, { code: 'PGRST000', message: 'down' });
  await signInByStorage(page, a);
  await expect.poll(() => w.calls('record_solve')).toBe(1);
  await main(page).getByRole('button', { name: 'Delete my progress', exact: true }).click();
  await main(page).getByRole('button', { name: 'Yes, delete my progress', exact: true }).click();
  await expect(main(page).getByTestId('data-status')).toHaveText('Your progress is deleted.');
  expect(await getKey(page)).toBeNull();
  w.override = null;
  await page.goto('/#/cases');
  await expect(count(page)).toHaveText('Solved 0 of 24');
  expect(w.calls('record_solve')).toBe(1);
});

test('AC-36 signed out: "Solved on this device: N", "Clear progress on this device" after a confirmation, the sign-in sentence, and P-1 to P-7', async ({ page }) => {
  await page.goto('/#/data');
  await setKey(page, { solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } }, pending: { user: '00000000-0000-4000-8000-00000000abcd', solves: { '03': { lines: 1, tries: 1 } } } });
  await page.reload();
  await expect(main(page).getByTestId('device-solved')).toHaveText('Solved on this device: 2');
  await expect(main(page).getByText('Sign in to keep your progress on any device.', { exact: true })).toBeVisible();
  await expect(main(page).getByTestId('kept').locator('p')).toHaveCount(7);
  await main(page).getByRole('button', { name: 'Clear progress on this device', exact: true }).click();
  await expect(main(page).getByTestId('confirm')).toContainText('Clear the cases solved in this browser? This cannot be undone.');
  await main(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await getKey(page)).not.toBeNull();
  await main(page).getByRole('button', { name: 'Clear progress on this device', exact: true }).click();
  await main(page).getByRole('button', { name: 'Yes, clear them', exact: true }).click();
  await expect(main(page).getByTestId('device-solved')).toHaveText('Solved on this device: 0');
  expect(await getKey(page)).toBeNull();
  await page.locator('nav.app-foot').getByRole('link', { name: 'My data' }).isVisible();
  await hash(page, '#/cases');
  await expect(count(page)).toHaveText('Solved 0 of 24');
});

test('AC-37: signed out and not an admin, "This page is for HintWise admins" (no admin call signed out); an admin sees who signed in through the page', async ({ page, browser }) => {
  const admin = await w.add(person('Ida'));
  const other = await w.add(person('Jo'));
  await w.admin(admin);
  await page.goto('/#/admin');
  await expect(main(page).getByTestId('admin-state')).toHaveText('This page is for HintWise admins');
  expect(w.calls('admin_users')).toBe(0);
  // Jo signs in through the page, in a browser of their own.
  const joContext = await browser.newContext();
  await serve(joContext, w);
  const jo = await joContext.newPage();
  await jo.goto(page.url());
  await signInByCode(jo, w, other);
  await expect.poll(() => w.calls('touch_person')).toBe(1);
  await expect(jo.locator('main#app').getByTestId('admin-state')).toHaveText('This page is for HintWise admins');
  expect(w.calls('admin_users')).toBe(1);
  await joContext.close();
  // The admin: loading, then the list, newest first by first seen.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let fail = true;
  w.override = async (route, path) => {
    if (path !== '/rest/v1/rpc/admin_users') return false;
    await held;
    if (fail) return void (await route.fulfill({ status: 500, headers: CORS, json: { code: 'XX000', message: 'down' } })), true;
    return false;
  };
  await signInByStorage(page, admin);
  await expect(main(page).getByTestId('admin-state')).toHaveText('Loading the people who signed in...');
  release();
  await expect(main(page).getByTestId('admin-state')).toHaveText('Could not load the list. Try again');
  fail = false;
  await main(page).getByRole('button', { name: 'Try again', exact: true }).click();
  const rows = main(page).getByTestId('people').locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText(admin.email);
  await expect(rows.nth(1).locator('td')).toHaveText([other.email, 'Jo', /UTC$/, /UTC$/, '0']);
});

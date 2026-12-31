/**
 * Milestone 7 on the live build (deploy/target.yml's public values), with auth.hintwise.org answered by stubs and the
 * Data API by PGlite holding 0001 (e2e/stubs.ts), and `/api/answers` by the function's own logic over the same
 * database:
 * - AC-76: a whole walkthrough by keyboard alone: World 1 from `#/` to `world_done`, one level of World 2 and one of
 *   World 3, a rule run and submitted, a class joined; every control it presses shows its focus, and no console error.
 * - AC-77, in the browser: with the database and the function unreachable (every request to auth.hintwise.org and to
 *   `/api/answers` refused), every level and the rule world still play, each saying in words what is not available.
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ANN, backend, reset, serve, type Backend } from './stubs';
import { LEVELS, optimumOf, watchErrors } from './helpers';
import { expectPolicyOn, serveWithHeaders, violations } from './csp';
import { handle } from '../src/server/api';
import { restStore } from '../src/server/store';

let b: Backend;
test.beforeAll(async () => {
  b = await backend();
});

const S = 'app_line_break';

/** `/api/answers` by the function's own logic, its live store calling the stand-in database. */
async function liveAnswers(context: BrowserContext) {
  const store = restStore({ url: 'https://auth.hintwise.org', anonKey: 'anon', fetch: b.rest.fetch() });
  await context.route('**/api/answers*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const res = await handle({ method: req.method(), path: `${u.pathname}${u.search}`, body: req.postData() }, () => store);
    await route.fulfill({ status: res.status, headers: res.headers, body: res.body });
  });
}

/** What the focused element is called, and whether its focus can be seen (an outline of 2 px or more, or a ring). */
type Focus = { name: string; href: string | null; tag: string; visible: boolean };
const focused = (page: Page): Promise<Focus> =>
  page.evaluate(() => {
    let el = document.activeElement as HTMLElement | null;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
    if (!el || el === document.body) return { name: '', href: null, tag: 'BODY', visible: false };
    const host = (el.getRootNode() as ShadowRoot).host as HTMLElement | undefined;
    const cs = getComputedStyle(el);
    const ring = (s: CSSStyleDeclaration) => (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && s.outlineColor !== 'rgba(0, 0, 0, 0)') || (s.boxShadow !== 'none' && s.boxShadow !== '');
    const name = el.getAttribute('role') === 'application' ? 'paragraph' : (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
    return { name, href: el.getAttribute('href'), tag: el.tagName, visible: el.matches(':focus-visible') && (ring(cs) || (!!host && ring(getComputedStyle(host)))) };
  });

/**
 * Tabs (or, `back`, Shift-Tabs) until the focus is on what `want` names, then checks that its focus can be seen. The
 * rule editor's Tab indents, so passing through it takes Escape then Tab, as AC-65 says.
 */
async function focusTo(page: Page, want: { name?: string | RegExp; href?: string }, used: string[], back = false): Promise<void> {
  for (let i = 0; i < 120; i++) {
    const f = await focused(page);
    const hit = (want.href !== undefined && f.href === want.href) || (want.name !== undefined && (typeof want.name === 'string' ? f.name === want.name : want.name.test(f.name)));
    if (hit) {
      expect([f.name, f.visible]).toEqual([f.name, true]);
      used.push(f.name);
      return;
    }
    if (f.tag === 'TEXTAREA') await page.keyboard.press('Escape');
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
  }
  throw new Error(`no focus stop for ${JSON.stringify(want)}`);
}

/** Sets a level's optimum with the arrow keys and Enter in the paragraph, then presses "Set it". */
async function solveByKeys(page: Page, id: string, used: string[]) {
  await expect(page.locator('.play .editor')).toBeVisible();
  await focusTo(page, { name: 'paragraph' }, used);
  let at = 0;
  for (const k of optimumOf(id)) {
    for (; at < k - 1; at++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
  }
  await focusTo(page, { name: 'Set it' }, used);
  await page.keyboard.press('Enter');
  await expect(page.locator('#reveal-title')).toContainText('Optimal');
}

test.beforeEach(async () => {
  await reset(b);
  await b.rest.d.db.exec(`delete from ${S}.classes; delete from ${S}.answers; update ${S}.counters set n = 0;`);
});

test('AC-76: by keyboard alone, World 1 from #/ to world_done, a level of Worlds 2 and 3, a rule run and submitted, a class joined', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'live-desktop', 'a keyboard walkthrough; one project runs it');
  test.setTimeout(300_000);
  await serve(context, b);
  await liveAnswers(context);
  // The deploy's analytics tag, as a fake that keeps what the game sends (AC-36).
  await context.addInitScript(() => {
    (window as unknown as { hintwise: unknown }).hintwise = { track: (name: string, props: unknown) => ((window as unknown as { events: unknown[] }).events ||= []).push([name, props]) };
  });
  const errors = watchErrors(page);
  const used: string[] = [];
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Line Break' })).toBeVisible();
  await focusTo(page, { name: 'Play level 1' }, used);
  await page.keyboard.press('Enter');
  for (const l of LEVELS.filter((x) => x.world === 1)) {
    await expect(page).toHaveURL(new RegExp(`#/level/${l.id}$`));
    await solveByKeys(page, l.id, used);
    await focusTo(page, { name: 'Next level' }, used);
    await page.keyboard.press('Enter');
  }
  // The last level's "Next level" is the home screen; World 1 is done.
  await expect(page).toHaveURL(/#\/$/);
  const events = await page.evaluate(() => (window as unknown as { events: [string, Record<string, unknown>][] }).events);
  expect(events.filter(([n]) => n === 'world_done')).toEqual([['world_done', { world: 1 }]]);
  expect(events.filter(([n]) => n === 'level_solved')).toHaveLength(8);
  // One level of World 2 and one of World 3, each opened from the home screen.
  for (const id of ['w2-01', 'w3-01']) {
    await focusTo(page, { href: `#/level/${id}` }, used);
    await page.keyboard.press('Enter');
    await solveByKeys(page, id, used);
    await focusTo(page, { href: '#/' }, used, true);
    await page.keyboard.press('Enter');
  }
  // World 4: the starter rule, Run, then Submit; World 4's histogram.
  await focusTo(page, { href: '#/rules' }, used);
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Your rule')).toBeVisible();
  await focusTo(page, { name: 'Run' }, used);
  await page.keyboard.press('Enter');
  await expect(page.locator('.run-status')).toContainText('Done: 10 of 10 paragraphs allowed.', { timeout: 60_000 });
  await focusTo(page, { name: 'Submit' }, used);
  await page.keyboard.press('Enter');
  // The first result on the set key: World 4's histogram says so.
  await expect(page.locator('.set-histogram')).toContainText('You are the first to submit a result for World 4.');
  // A class link from an instructor: Join, by keyboard.
  const made = await b.rest.d.rpc<{ code: string }>(ANN.id, 'create_class', ['Period 6']);
  await page.goto(`/#/class/${made.code}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Period 6');
  await focusTo(page, { name: 'Join' }, used);
  await page.keyboard.press('Enter');
  await expect(page.locator('.class-bar')).toContainText('In class Period 6');
  const [{ n }] = await b.rest.d.su<{ n: number }>(`select count(*)::int as n from ${S}.class_members`);
  expect(n).toBe(1);
  // Every control pressed showed its focus (checked in focusTo); these are the kinds pressed.
  expect([...new Set(used)].sort()).toEqual(expect.arrayContaining(['Join', 'Next level', 'Play level 1', 'Run', 'Set it', 'Submit', 'paragraph']));
  errors.expectNone();
});

test('AC-77: with the database and the function unreachable, every level and the rule world still play', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'live-desktop', 'one project runs it');
  test.setTimeout(240_000);
  const refused: string[] = [];
  await context.route('https://auth.hintwise.org/**', (route) => {
    refused.push(route.request().url());
    return route.abort('connectionfailed');
  });
  await context.route('https://challenges.cloudflare.com/**', (route) => route.abort('connectionfailed'));
  await context.route('**/api/answers*', (route) => {
    refused.push(route.request().url());
    return route.abort('connectionfailed');
  });
  for (const l of LEVELS) {
    await page.goto(`/#/level/${l.id}`);
    for (const k of optimumOf(l.id)) await page.locator(`.play .editor .w[data-i="${k - 1}"]`).click();
    await page.getByRole('button', { name: 'Set it' }).click();
    await expect(page.locator('#reveal-title'), l.id).toContainText('Optimal');
    await expect(page.locator('.hist-slot:not(.class-slot)'), l.id).toContainText("Other players' results are not available right now.");
    await expect(page.locator('.hist-slot:not(.class-slot)').getByRole('button', { name: /Try again/ }), l.id).toBeVisible();
  }
  // The progress is kept in this browser all the same.
  await page.goto('/#/');
  await expect(page.locator('.level-link .mark-optimal')).toHaveCount(LEVELS.length);
  await page.goto('/#/rules');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.run-status')).toContainText('Done: 10 of 10 paragraphs allowed.', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.submit-view')).toContainText("Other players' results are not available right now.");
  await expect(page.locator('.submit-view').getByRole('button', { name: /Try again/ })).toBeVisible();
  // A class link says it could not reach the class, with Try again.
  await page.goto('/#/class/abcdefgh');
  await expect(page.locator('main')).toContainText('Could not reach the class. Try again.');
  expect(refused.some((u) => u.includes('/api/answers'))).toBe(true);
  expect(refused.some((u) => u.startsWith('https://auth.hintwise.org/rest/v1/rpc/class_info'))).toBe(true);
});

test('R7.1-6: signed in on the live build, served with public/_headers: no policy violation on the emailed code, any signed-in screen, a class or a rule submitted', async ({ page, context, baseURL }, info) => {
  test.skip(info.project.name !== 'live-desktop', 'one project walks every screen');
  test.setTimeout(180_000);
  await serveWithHeaders(context, new URL(baseURL as string).origin);
  await serve(context, b);
  await liveAnswers(context);
  const errors = watchErrors(page);
  await page.goto('/#/level/w1-03');
  // The emailed code's step (Turnstile's script is the stub's), then Google's sign-in.
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByLabel('Email for a sign-in code').fill('ann@example.com');
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(page.locator('#signin input.hw-signin-code-input')).toBeVisible();
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.getByRole('button', { name: /Sign out/ })).toBeVisible();
  // The sign-in came back through a redirect, which Playwright's routes do not see: load the page again under the
  // policy (the session is read from storage, as on any later visit), then check the policy is on.
  expect(await violations(page)).toEqual([]);
  const again = await page.reload();
  expect(again?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  await expect(page.getByRole('button', { name: /Sign out/ })).toBeVisible();
  // A level solved and saved, with the histogram; the account's screens.
  await page.goto('/#/level/w1-01');
  for (const k of optimumOf('w1-01')) await page.locator('.play .editor .w').nth(k - 1).click();
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('#reveal-title')).toContainText('Optimal');
  await page.goto('/#/me');
  await expect(page.locator('.solved-list li')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my data' }).click();
  await download;
  await page.goto('/#/teach');
  await page.getByLabel('Class name').fill('Period 7');
  await page.getByRole('button', { name: 'Make class link' }).click();
  const code = (await page.getByLabel('Link of Period 7').inputValue()).slice(-8);
  await page.goto(`/#/class/${code}`);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.locator('.class-bar')).toContainText('In class Period 7');
  await page.goto('/#/rules');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toContainText('Done: 10 of 10 paragraphs allowed.', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.set-histogram').first()).toBeVisible();
  for (const route of ['#/admin', '#/about', `#/teach`, '#/']) {
    await page.evaluate((h) => (location.hash = h), route);
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  expect(await violations(page)).toEqual([]);
  errors.expectNone();
  await expectPolicyOn(page);
});

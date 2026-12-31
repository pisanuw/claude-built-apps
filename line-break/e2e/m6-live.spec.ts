/**
 * Milestone 6's classes on the live build (deploy/target.yml's public values), with auth.hintwise.org answered by stubs
 * and the Data API by PGlite holding 0001 (e2e/stubs.ts), and `/api/answers` answered by the function's own logic with
 * its live store over the same database, so a class answer is recorded by `record_class_answer` and read back by
 * `class_level_answers` and `class_results`:
 * - AC-68: #/teach signed out, then signed in: make a class link, copy it, delete the class (its link then says "That
 *   class is not here.").
 * - AC-69: a class link with no sign-in: the name, a nickname, "Another name", Join, no text field; the line on every
 *   screen; "Leave class" removes the member and their class answers.
 * - AC-70: the class's fields and histogram in the reveal, `class_only`, no session token on any class request even
 *   signed in, and `not_member` after the instructor removes the member.
 * - AC-71: the instructor's table, Optimal, Remove, Download CSV, and the table's own scrolling box at 375 px.
 * - AC-30 and AC-33 for these screens: axe in both themes, no sideways scroll, only allowed hosts.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';
import fs from 'node:fs';
import { backend, BOB, reset, serve, type Backend } from './stubs';
import { greedyOf, noSidewaysScroll, optimumOf, tapWord, watchErrors } from './helpers';
import { handle } from '../src/server/api';
import { restStore } from '../src/server/store';
import { allowedHost } from '../src/core/hosts';
import { LEVELS, solutionOf } from '../src/levels/index';
import { nicknameOf } from '../src/core/nicknames';

let b: Backend;
test.beforeAll(async () => {
  b = await backend();
});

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

test.beforeEach(async ({ context }) => {
  await reset(b);
  await b.rest.d.db.exec('delete from app_line_break.classes; delete from app_line_break.answers; update app_line_break.counters set n = 0;');
  await serve(context, b);
  await liveAnswers(context);
});

const touch = (name: string) => name === 'live-phone';
const S = 'app_line_break';
const sql = <T = Record<string, unknown>>(q: string, p: unknown[] = []) => b.rest.d.su<T>(q, p);

async function axeBoth(page: Page, name: string) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    expect([name, theme, await noSidewaysScroll(page)]).toEqual([name, theme, true]);
    const result = await new AxeBuilder({ page }).analyze();
    const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect([name, theme, bad]).toEqual([name, theme, []]);
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
}

async function solve(page: Page, id: string, answer: readonly number[], isTouch: boolean) {
  await page.goto(`/#/level/${id}`);
  for (const k of answer) await tapWord(page, k - 1, isTouch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('#reveal-title')).toBeVisible();
}

/** Every request a page makes, with its headers. */
function record(page: Page) {
  const seen: Request[] = [];
  page.on('request', (r) => seen.push(r));
  return seen;
}

test('AC-68 to AC-71: an instructor makes a class link, a student joins with no account and plays, the table, Remove, Leave class and Delete', async ({ page, browser, context, baseURL }, info) => {
  test.setTimeout(180_000);
  const isTouch = touch(info.project.name);
  const origin = new URL(baseURL ?? '').origin;
  // ---- the instructor ----------------------------------------------------------------------------------------------
  const teacher = await browser.newContext({ viewport: page.viewportSize(), hasTouch: isTouch, baseURL });
  await serve(teacher, b);
  await liveAnswers(teacher);
  await teacher.grantPermissions(['clipboard-read', 'clipboard-write']);
  const t = await teacher.newPage();
  const tErrors = watchErrors(t);
  const tRequests = record(t);
  await t.goto('/#/teach');
  await expect(t.getByRole('heading', { level: 1, name: 'Teach with a class link' })).toBeVisible();
  await axeBoth(t, 'teach signed out');
  await t.locator('main').getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(t.getByRole('heading', { level: 1, name: 'Your classes' })).toBeVisible();
  expect(new URL(t.url()).hash).toBe('#/teach');
  await expect(t.getByText('No classes yet.')).toBeVisible();
  await t.getByLabel('Class name').fill('Period 3');
  await t.getByRole('button', { name: 'Make class link' }).click();
  const linkBox = t.getByLabel('Link of Period 3');
  await expect(linkBox).toHaveValue(new RegExp(`^${origin}/#/class/[23456789abcdefghjkmnpqrstuvwxyz]{8}$`));
  const link = await linkBox.inputValue();
  const code = link.slice(-8);
  await t.getByRole('button', { name: 'Copy link' }).click();
  await expect(t.locator('.link-row [role="status"]')).toHaveText('Copied');
  expect(await t.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await axeBoth(t, 'teach with a class');

  // ---- a student, no sign-in ---------------------------------------------------------------------------------------
  const sErrors = watchErrors(page);
  const sRequests = record(page);
  await page.goto(`/#/class/${code}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Join the class Period 3' })).toBeVisible();
  expect(await page.locator('main input, main textarea').count()).toBe(0);
  const first = await page.locator('.nickname').textContent();
  for (let k = 0; k < 5 && (await page.locator('.nickname').textContent()) === first; k++) await page.getByRole('button', { name: 'Another name' }).click();
  expect(await page.locator('.nickname').textContent()).not.toBe(first);
  const nickname = (await page.locator('.nickname').textContent()) ?? '';
  await axeBoth(page, 'class link');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.locator('.class-bar')).toContainText(`In class Period 3: ${nickname}`);
  const [member] = await sql<{ id: string; adjective: number; noun: number }>(`select id, adjective, noun from ${S}.class_members`);
  expect(nicknameOf(member.adjective, member.noun)).toBe(nickname);
  await page.goto('/#/');
  await expect(page.locator('.class-bar')).toContainText(`In class Period 3: ${nickname}`);
  // A first answer in the class, with the class's histogram beside everyone's.
  await solve(page, 'w1-01', optimumOf('w1-01'), isTouch);
  await expect(page.locator('.class-histogram')).toContainText('You are the first in your class to set this paragraph.');
  await expect(page.locator('.class-bar')).toContainText('In class Period 3');
  await axeBoth(page, 'reveal in a class');
  // A level this device answered before joining is posted for the class alone (class_only) ... after leaving and joining
  // again later; here, w1-02 is answered for everyone and the class at once, greedily.
  await solve(page, 'w1-02', greedyOf('w1-02'), isTouch);
  await expect(page.locator('.class-histogram h3')).toHaveText('Your class');
  const classRows = await sql<{ level_key: string }>(`select level_key from ${S}.class_answers order by created_at`);
  expect(classRows.map((r) => r.level_key)).toEqual([LEVELS[0].key, LEVELS[1].key]);
  // The class's requests: the class's fields go to /api/answers with no session token; the class calls use the anon key.
  const posts = sRequests.filter((r) => r.url().endsWith('/api/answers') && r.method() === 'POST');
  expect(posts.length).toBeGreaterThanOrEqual(2);
  for (const r of posts) {
    expect(Object.keys(JSON.parse(r.postData() ?? '{}') as object).sort()).toEqual(['answer', 'class_code', 'hash', 'key', 'member_hash', 'moves']);
    expect(await r.headerValue('authorization')).toBeNull();
  }
  const classCalls = sRequests.filter((r) => /\/rest\/v1\/rpc\/(class_info|join_class|leave_class)$/.test(r.url()));
  expect(classCalls.length).toBeGreaterThanOrEqual(2);
  for (const r of classCalls) expect(await r.headerValue('authorization')).toBe(`Bearer ${await r.headerValue('apikey')}`);

  // ---- signed in, the same browser: still no session token on a class request ---------------------------------------
  b.who = BOB;
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.locator('.class-bar')).toContainText(`In class Period 3: ${nickname}`);
  const before = sRequests.length;
  await solve(page, 'w1-03', optimumOf('w1-03'), isTouch);
  await expect(page.locator('.class-histogram h3')).toHaveText('Your class');
  const signedPosts = sRequests.slice(before).filter((r) => r.url().endsWith('/api/answers') && r.method() === 'POST');
  expect(signedPosts).toHaveLength(1);
  expect(await signedPosts[0].headerValue('authorization')).toBeNull();
  expect(JSON.parse(signedPosts[0].postData() ?? '{}')).toMatchObject({ class_code: code });

  // ---- the instructor's table ----------------------------------------------------------------------------------------
  // A second member with many levels, written straight to the database, so the table is wider than a phone.
  const [cls] = await sql<{ id: string }>(`select id from ${S}.classes where code = $1`, [code]);
  const [m2] = await sql<{ id: string }>(`insert into ${S}.class_members (class_id, member_hash, adjective, noun) values ($1, $2, 63, 63) returning id`, [cls.id, 'f'.repeat(64)]);
  for (const l of LEVELS.slice(3, 16)) {
    const a = solutionOf(l).greedyAnswer;
    await sql(`insert into ${S}.class_answers (member_id, level_key, answer, answer_md5, moves) values ($1, $2, $3, md5($3::jsonb::text), $4)`, [m2.id, l.key, JSON.stringify(a), a.length]);
  }
  await t.getByRole('link', { name: 'Results' }).click();
  await expect(t.getByRole('heading', { level: 1, name: 'Period 3' })).toBeVisible();
  const row = t.locator('.class-table tbody tr', { hasText: nickname });
  await expect(row.locator('td').first()).toHaveText(`${solutionOf(LEVELS[0]).optimum.total} ★ Optimal`);
  await expect(row.locator('td').nth(1)).toHaveText(solutionOf(LEVELS[1]).greedyTotal.toLocaleString('en-US'));
  await expect(t.locator('.class-table tbody tr')).toHaveCount(2);
  if (isTouch) {
    const sizes = await t.locator('.table-box').evaluate((e) => [e.scrollWidth, e.clientWidth]);
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
  }
  expect(await noSidewaysScroll(t)).toBe(true);
  await axeBoth(t, 'class results');
  const [download] = await Promise.all([t.waitForEvent('download'), t.getByRole('button', { name: 'Download CSV' }).click()]);
  const file = test.info().outputPath('class.csv');
  await download.saveAs(file);
  const csv = fs.readFileSync(file, 'utf8');
  expect(csv.split('\r\n')[0]).toMatch(/^Nickname,Joined \(UTC\),/);
  expect(csv).toContain(`${nickname},`);
  expect(csv).toContain(`${solutionOf(LEVELS[0]).optimum.total} (Optimal)`);
  // Remove the student: one confirmation.
  await t.getByRole('button', { name: `Remove ${nickname}` }).click();
  await t.getByRole('button', { name: `Yes, remove ${nickname}` }).click();
  await expect(t.locator('.class-table tbody tr')).toHaveCount(1);
  expect(await sql(`select 1 from ${S}.class_members where id = $1`, [member.id])).toHaveLength(0);
  expect(await sql(`select 1 from ${S}.class_answers where member_id = $1`, [member.id])).toHaveLength(0);

  // ---- the student, removed: not_member forgets the class ------------------------------------------------------------
  await solve(page, 'w1-04', optimumOf('w1-04'), isTouch);
  await expect(page.locator('.class-slot')).toContainText('You are no longer in this class.');
  await expect(page.locator('.class-bar')).toHaveText('You are no longer in this class.');
  // Joining again, then "Leave class": the member and their class answers go.
  await page.goto(`/#/class/${code}`);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.locator('.class-bar')).toContainText('In class Period 3');
  // w1-01 was answered on this device before (as Bob): it goes to the class alone.
  const mark = sRequests.length;
  await page.goto('/#/level/w1-01');
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.class-histogram h3')).toHaveText('Your class');
  const only = sRequests.slice(mark).filter((r) => r.url().endsWith('/api/answers') && r.method() === 'POST');
  expect(JSON.parse(only[0].postData() ?? '{}')).toMatchObject({ class_only: true });
  expect(await sql(`select 1 from ${S}.class_answers a join ${S}.class_members m on m.id = a.member_id where m.member_hash <> $1`, ['f'.repeat(64)])).toHaveLength(1);
  await page.getByRole('button', { name: 'Leave class' }).click();
  await page.getByRole('button', { name: 'Yes, leave the class' }).click();
  await expect(page.locator('.class-bar')).toHaveText('You left the class.');
  expect(await sql(`select 1 from ${S}.class_members where member_hash <> $1`, ['f'.repeat(64)])).toHaveLength(0);
  expect(await sql(`select 1 from ${S}.class_answers a join ${S}.class_members m on m.id = a.member_id where m.member_hash <> $1`, ['f'.repeat(64)])).toHaveLength(0);

  // ---- the instructor deletes the class: its link says "That class is not here." ------------------------------------
  await t.getByRole('link', { name: 'Your classes' }).click();
  await t.getByRole('button', { name: 'Delete class' }).click();
  await t.getByRole('button', { name: 'Yes, delete the class' }).click();
  await expect(t.getByText('No classes yet.')).toBeVisible();
  await page.goto(`/#/class/${code}`);
  await expect(page.getByRole('heading', { level: 1, name: 'That class is not here.' })).toBeVisible();

  // ---- AC-33: every request went to the app's origin or an allowed host ----------------------------------------------
  for (const list of [tRequests, sRequests]) {
    const others = list.map((r) => r.url()).filter((u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origin && !allowedHost(u));
    expect(others).toEqual([]);
  }
  tErrors.expectNone();
  sErrors.expectNone();
  await teacher.close();
  void context;
});

test('AC-53 with classes: the instructor’s “Download my data” holds the class with its members’ word numbers and answers', async ({ page }, info) => {
  await page.goto('/#/teach');
  await page.locator('main').getByRole('button', { name: 'Sign in with Google' }).click();
  await page.getByLabel('Class name').fill('Period 4');
  await page.getByRole('button', { name: 'Make class link' }).click();
  const code = (await page.getByLabel('Link of Period 4').inputValue()).slice(-8);
  await b.rest.d.rpc(null, 'join_class', [code, 'a'.repeat(64), 7, 9]);
  await b.rest.d.rpc(null, 'record_class_answer', [code, 'a'.repeat(64), LEVELS[0].key, JSON.stringify(optimumOf('w1-01')), 5, null]);
  await page.goto('/#/me');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  const file = info.outputPath('my-data.json');
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { email: string; export_my_data: { classes: { name: string; code: string; members: { adjective: number; noun: number; levels: { answer: number[] }[] }[] }[] } };
  expect(data.email).toBe('ann@example.com');
  expect(data.export_my_data.classes).toHaveLength(1);
  expect(data.export_my_data.classes[0]).toMatchObject({ name: 'Period 4', code, members: [{ adjective: 7, noun: 9, levels: [{ answer: [...optimumOf('w1-01')] }] }] });
});

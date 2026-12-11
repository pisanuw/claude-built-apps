import { createHash } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page, type Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { house, replayOf } from '../test/helpers';
import { auth, BOB, CORS, signIn, USER } from './stubs';

/**
 * Milestone 5's Playwright steps on the build with the production values: the Data API at auth.hintwise.org is
 * answered by test/pglite-rest.ts, a real Postgres (PGlite) holding migrations 0001 to 0003, each request as the
 * person whose token it carries; the hub's admin routes are a stub. AC-61 (both replay sentences, each for its own
 * case), AC-62 (a public match plays signed out), AC-85 (markup as every string a person writes, no dialog), AC-94
 * (a removed bot name cannot be put back, in the database's words, until the admin's "Allow a new one").
 */
const S = 'app_bot_ladder';
const HUMAN = '00000000-0000-4000-a000-000000000001';
const AGENT = '00000000-0000-4000-a000-000000000002';
const V = { rusher: '00000000-0000-4000-c000-000000000002', turtler: '00000000-0000-4000-c000-000000000003', scout: '00000000-0000-4000-c000-000000000004' };
const KEY = 'runner-key-for-tests-0123456789abcdef';
const XSS = '<img src=x onerror=alert(1)>';
const LOCKED = 'A HintWise admin removed this, and it cannot be changed until an admin allows a new one.';
const ADMIN = { ...USER, id: '00000000-0000-4000-8000-0000000000ad', email: 'admin@example.com', user_metadata: { full_name: 'Admin' } };

let rest: PgRest;
let replay: unknown;

async function asUser<R = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []): Promise<R[]> {
  return rest.db.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
    return (await tx.query<R>(sql, params)).rows;
  });
}
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

/** `aFirst` false: the record's `a` played as the replay's player B, as the hub records half of all matches (R5.1-2). */
async function round(ladder: string, matches: { a: string; b: string; map: string; replay: unknown; aFirst?: boolean }[]): Promise<string[]> {
  const r = (await su<{ r: { round_id: string } }>(`select ${S}.start_round_with_key($1, $2, $3) as r`, [KEY, ladder, matches.length]))[0].r;
  const ids: string[] = [];
  for (const m of matches) {
    await su(`select ${S}.record_match_with_key($1, $2, $3, $4, $5, 1, $7, 'a', 900, null, $6)`, [KEY, r.round_id, m.a, m.b, m.map, m.replay === null ? null : JSON.stringify(m.replay), m.aFirst ?? true]);
    ids.push((await su<{ id: string }>(`select id from ${S}.matches where round_id = $1 and map_id = $2`, [r.round_id, m.map]))[0].id);
  }
  await su(`select ${S}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
  return ids;
}

test.beforeAll(async () => {
  rest = await PgRest.start();
  for (const u of [USER, BOB, ADMIN]) await rest.addUser(u.id, u.email);
  await su('insert into platform.admins (user_id) values ($1)', [ADMIN.id]);
  await su(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY, 'utf8').digest('hex')]);
  replay = await replayOf(house('rusher'), house('turtler'), 'open-field', 1, { keepLogs: false });
});

async function serve(context: BrowserContext): Promise<string[]> {
  const hub: string[] = [];
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://backend-hub-wk2e.onrender.com/**', async (route: Route) => {
    hub.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 202, headers: CORS, json: { id: 'hub-1', roundId: null, ladderId: HUMAN, status: 'done', done: 0, total: 0, note: null } });
  });
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (!u.pathname.startsWith('/rest/v1/')) return auth(route);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
    return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
  });
  return hub;
}

async function personPage(browser: Browser, baseURL: string | undefined, who: typeof USER | null): Promise<{ page: Page; context: BrowserContext; dialogs: string[] }> {
  const context = await browser.newContext({ baseURL });
  await serve(context);
  const page = await context.newPage();
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    void d.accept();
  });
  if (who) await signIn(page, who);
  return { page, context, dialogs };
}

test('AC-60 to AC-62: a visitor reads the standings, opens a bot\'s matches and watches one; a mark and a removed replay each have their sentence', async ({ browser, baseURL }) => {
  const [watch, mark, gone] = await round(HUMAN, [
    { a: V.rusher, b: V.turtler, map: 'open-field', replay },
    { a: V.rusher, b: V.scout, map: 'corridor', replay: { tooLarge: true, bytes: 276_562 }, aFirst: false },
    { a: V.rusher, b: V.turtler, map: 'ore-rush', replay: null },
  ]);
  const { page, context } = await personPage(browser, baseURL, null);
  try {
    await page.goto('/ladder');
    await expect(page.locator('#standings')).toContainText('No bots have been entered yet.');
    await expect(page.locator('table.standings tbody tr')).toHaveCount(3);
    await page.locator('table.standings a.bot-link', { hasText: 'Rusher' }).click();
    const rows = page.locator('table.matches tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(page.locator(`tr[data-match="${mark}"]`)).toContainText('This replay was too large to keep');
    await expect(page.locator(`tr[data-match="${gone}"]`)).toContainText('This replay is no longer kept.');
    await expect(page.locator('table.matches a.watch')).toHaveCount(1);
    await page.locator(`tr[data-match="${watch}"] a.watch`).click();
    await expect(page.locator('#match-viewer canvas.viewer-canvas')).toBeVisible();
    await expect(page.locator('#match-line')).toContainText('Player A: Rusher (House bot). Player B: Turtler (House bot). On Open field');
    // The mark, opened by its address: the sentence, and no viewer. The Rusher played it as player B (R5.1-2).
    await page.goto(`/#/match/${HUMAN}/${mark}`);
    await expect(page.locator('#match-replay')).toContainText('This replay was too large to keep');
    await expect(page.locator('#match-line')).toContainText('Player A: Scout and counter (House bot). Player B: Rusher (House bot). On Corridor');
    await expect(page.locator('#match-replay canvas')).toHaveCount(0);
    await page.goto(`/#/match/${HUMAN}/${gone}`);
    await expect(page.locator('#match-replay')).toHaveText('This replay is no longer kept.');
  } finally {
    await context.close();
  }
});

test('AC-85: markup as a bot name, an agent note, a class ladder name, a saved replay label and an api.log line shows as text and opens no dialog; the handle\'s rule refuses it', async ({ browser, baseURL }) => {
  await asUser(USER.id, `insert into ${S}.players (handle) values ('Ann')`);
  const [{ id: bot }] = await asUser<{ id: string }>(USER.id, `insert into ${S}.bots (name) values ($1) returning id`, [XSS]);
  const [{ id: version }] = await asUser<{ id: string }>(USER.id, `insert into ${S}.bot_versions (bot_id, source) values ($1, 'function onTick(view, api) {}') returning id`, [bot]);
  await asUser(USER.id, `select ${S}.enter_ladder($1, $2, $3)`, [AGENT, version, XSS]);
  const [cls] = await asUser<{ ladder_id: string }>(USER.id, `select * from ${S}.create_class_ladder($1)`, [XSS]);
  await asUser(USER.id, `select ${S}.enter_ladder($1, $2, null)`, [cls.ladder_id, version]);
  await asUser(USER.id, `insert into ${S}.saved_replays (label, replay) values ($1, $2)`, [XSS, JSON.stringify(replay)]);
  const [match] = await round(AGENT, [{ a: version, b: V.rusher, map: 'open-field', replay }]);

  const ann = await personPage(browser, baseURL, USER);
  const admin = await personPage(browser, baseURL, ADMIN);
  try {
    const p = ann.page;
    for (const [hash, where] of [
      ['#/ladder/agent', '#standings'],
      [`#/bot/${AGENT}/${bot}`, '#other-page'],
      [`#/match/${AGENT}/${match}`, '#match-line'],
      ['#/classes', '#class-list'],
      [`#/class/${cls.ladder_id}`, '#class-heading'],
      ['#/my-bots', '#saved-replays'],
    ] as const) {
      await p.goto(`/${hash}`);
      await expect(p.locator(where)).toContainText(XSS);
      await expect(p.locator('#other-page img')).toHaveCount(0);
    }
    // An api.log line in a practice match.
    await p.goto('/');
    await p.locator('#bot-source').fill(`function onTick(view, api) { if (view.tick === 0) api.log(${JSON.stringify(XSS)}); }`);
    await p.locator('#opponent').selectOption('idle');
    await p.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(p.locator('.console')).toContainText(XSS, { timeout: 30_000 });
    // The handle: its rule (3 to 20 letters, digits, _ and -) refuses markup, and the refusal is text too.
    await p.locator('#bot-name').fill('Another');
    await p.locator('#new-bot').click().catch(() => {});
    await asUser(USER.id, `delete from ${S}.players`);
    await p.locator('#save').click();
    await p.locator('#display-name').fill(XSS.slice(0, 20));
    await p.locator('#save-display-name').click();
    await expect(p.locator('#display-name-error')).toContainText('A display name is 3 to 20 letters, digits, _ and -.');
    // The admin panel shows the bot name, the note and the class ladder's name as text.
    const a = admin.page;
    await a.goto('/#/admin');
    await expect(a.locator('#admin-ladders')).toContainText(XSS);
    await a.locator('.admin-ladder', { hasText: 'Agent bots' }).locator('.show-entries').click();
    await expect(a.locator('.admin-ladder', { hasText: 'Agent bots' })).toContainText(`${XSS} self-declared`);
    await expect(a.locator('#other-page img')).toHaveCount(0);
    expect(ann.dialogs).toEqual([]);
    expect(admin.dialogs.filter((d) => d.startsWith('alert'))).toEqual([]);
  } finally {
    await ann.context.close();
    await admin.context.close();
  }
});

test('AC-94 with AC-72: an admin renames a bot; its owner cannot put a name back and reads why beside the field; after "Allow a new one" the rename goes through', async ({ browser, baseURL }) => {
  await asUser(BOB.id, `insert into ${S}.players (handle) values ('Bob')`);
  const [{ id: bot }] = await asUser<{ id: string }>(BOB.id, `insert into ${S}.bots (name) values ('Rude bot') returning id`);
  const [{ id: version }] = await asUser<{ id: string }>(BOB.id, `insert into ${S}.bot_versions (bot_id, source) values ($1, 'function onTick(view, api) {}') returning id`, [bot]);
  await asUser(BOB.id, `select ${S}.enter_ladder($1, $2, null)`, [HUMAN, version]);
  const admin = await personPage(browser, baseURL, ADMIN);
  const bob = await personPage(browser, baseURL, BOB);
  try {
    const a = admin.page;
    await a.goto('/admin');
    const human = a.locator('.admin-ladder', { hasText: 'Human bots' });
    await human.locator('.show-entries').click();
    const row = human.locator('tr', { hasText: 'Rude bot' });
    await row.getByRole('button', { name: 'Remove name (admin): Rude bot' }).click();
    // The question is asked in the page, not in a dialog (in-app browsers answer confirm() "no" at once).
    await row.getByRole('button', { name: 'Remove name: Rude bot' }).click();
    await expect(a.locator('#admin-locks')).toContainText('The bot name now "Renamed bot"');

    const b = bob.page;
    await b.goto('/#/my-bots');
    const item = b.locator(`.bot-item[data-bot="${bot}"]`);
    await item.getByLabel('New name for Renamed bot', { exact: true }).fill('Rude bot');
    await item.locator('.rename').click();
    await expect(item.locator('.rename-error')).toHaveText(`The name of this bot: ${LOCKED}`);
    // Nothing else is disabled: Share source still changes.
    await item.getByLabel('Share source').check();
    await expect(item.locator('.share-link')).toBeVisible();

    await a.locator('#admin-locks button', { hasText: 'Allow a new one' }).click();
    await expect(a.locator('#admin-locks')).toContainText('Nothing is removed.');
    await item.getByLabel('New name for Renamed bot', { exact: true }).fill('Kind bot');
    await item.locator('.rename').click();
    await expect(item.locator('h3')).toHaveText('Kind bot');
    await expect(item.locator('.rename-error')).toBeHidden();
  } finally {
    await admin.context.close();
    await bob.context.close();
  }
});

test('AC-72: a person who is not an admin sees "Not found" at /admin; an admin\'s "Run round now" asks the hub', async ({ browser, baseURL }) => {
  const bob = await personPage(browser, baseURL, BOB);
  const admin = await personPage(browser, baseURL, ADMIN);
  try {
    await bob.page.goto('/admin');
    await expect(bob.page.locator('#not-found')).toHaveText('Not found');
    await expect(bob.page.locator('#admin-link')).toBeHidden();
    const a = admin.page;
    const hub: string[] = [];
    a.on('request', (r) => {
      if (r.url().startsWith('https://backend-hub-wk2e.onrender.com/')) hub.push(`${r.method()} ${new URL(r.url()).pathname}`);
    });
    await a.goto('/admin');
    await expect(a.locator('#admin-link')).toBeVisible();
    await a.locator('.admin-ladder', { hasText: 'Human bots' }).locator('.run-round').click();
    await expect(a.locator('.admin-ladder', { hasText: 'Human bots' }).locator('.round-progress')).toHaveText('Round done: 0 of 0 matches.');
    expect(hub).toContain('POST /bot-ladder/api/round');
  } finally {
    await bob.context.close();
    await admin.context.close();
  }
});

test('AC-72 by clicks (Manager\'s re-check at 9608ea4, probe 1): from the ladder to a withdrawn bot whose replays are gone, and "Remove name (admin)" on its page', async ({ browser, baseURL }) => {
  await asUser(BOB.id, `insert into ${S}.players (handle) values ('Bob') on conflict do nothing`);
  const [{ id: bot }] = await asUser<{ id: string }>(BOB.id, `insert into ${S}.bots (name) values ('Quiet bot') returning id`);
  const [{ id: version }] = await asUser<{ id: string }>(BOB.id, `insert into ${S}.bot_versions (bot_id, source) values ($1, 'function onTick(view, api) { /* quiet */ }') returning id`, [bot]);
  const [{ e }] = await asUser<{ e: string }>(BOB.id, `select ${S}.enter_ladder($1, $2, null) as e`, [HUMAN, version]);
  await round(HUMAN, [
    { a: V.rusher, b: version, map: 'open-field', replay: null },
    { a: V.rusher, b: version, map: 'corridor', replay: { tooLarge: true, bytes: 276_562 } },
  ]);
  await asUser(BOB.id, `select ${S}.withdraw_entry($1)`, [e]);
  await asUser(BOB.id, `update ${S}.bots set name = 'Rude later name' where id = $1`, [bot]);
  const admin = await personPage(browser, baseURL, ADMIN);
  try {
    const a = admin.page;
    await a.goto('/#/ladder');
    await a.locator('table.standings a.bot-link', { hasText: 'Rusher' }).click();
    const rows = a.locator('table.matches tbody tr', { hasText: 'Rude later name' });
    await expect(rows).toHaveCount(2);
    await expect(rows.locator('a.watch')).toHaveCount(0);
    await expect(rows.filter({ hasText: 'This replay was too large to keep' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'This replay is no longer kept.' })).toHaveCount(1);
    await rows.filter({ hasText: 'This replay was too large to keep' }).locator('a.bot-link', { hasText: 'Rude later name' }).click();
    await expect(a.locator('#bot-heading')).toHaveText('Rude later name');
    await a.locator('#bot-admin-name', { hasText: 'Remove name (admin)' }).click();
    await expect(a.locator('#bot-admin .ask-question')).toHaveText('Remove the name "Rude later name"? It becomes "Renamed bot" and its owner cannot choose another until you allow a new one.');
    await expect(a.locator('#bot-admin .ask-question')).toBeFocused();
    await a.keyboard.press('Escape');
    await expect(a.locator('#bot-admin .ask')).toHaveCount(0);
    await expect(a.locator('#bot-admin-name')).toBeFocused();
    await expect(a.locator('#bot-heading')).toHaveText('Rude later name');
    await a.locator('#bot-admin-name').click();
    await a.locator('#bot-admin .ask-yes').click();
    await expect(a.locator('#bot-heading')).toHaveText('Renamed bot');
    await expect(a.locator('#bot-admin-name')).toHaveText('Allow a new one');
    expect(admin.dialogs).toEqual([]);
  } finally {
    await admin.context.close();
  }
});

test('A bot\'s own page (2026-12-11): its owner, an admin too, renames it there with a field and Rename; the admin\'s removal is not offered on their own bot', async ({ browser, baseURL }) => {
  await asUser(ADMIN.id, `insert into ${S}.players (handle) values ('Admin') on conflict do nothing`);
  const [{ id: bot }] = await asUser<{ id: string }>(ADMIN.id, `insert into ${S}.bots (name) values ('Admins own') returning id`);
  const [{ id: version }] = await asUser<{ id: string }>(ADMIN.id, `insert into ${S}.bot_versions (bot_id, source) values ($1, 'function onTick(view, api) { /* own */ }') returning id`, [bot]);
  await asUser(ADMIN.id, `select ${S}.enter_ladder($1, $2, null)`, [HUMAN, version]);
  await round(HUMAN, [{ a: V.rusher, b: version, map: 'open-field', replay: null }]);
  const admin = await personPage(browser, baseURL, ADMIN);
  try {
    const a = admin.page;
    await a.goto(`/#/bot/${HUMAN}/${bot}`);
    await expect(a.getByLabel('New name for Admins own', { exact: true })).toHaveValue('Admins own');
    await a.getByLabel('New name for Admins own', { exact: true }).fill('Admins better');
    await a.getByRole('button', { name: 'Rename: Admins own' }).click();
    await expect(a.locator('#bot-heading')).toHaveText('Admins better');
    await expect(a.locator('#bot-rename-status')).toHaveText('Renamed to Admins better.');
    await expect(a.locator('#bot-admin-name')).toHaveCount(0);
    expect(admin.dialogs).toEqual([]);
    expect(await su(`select count(*)::int as n from ${S}.moderation_locks where bot_id = $1`, [bot])).toEqual([{ n: 0 }]);
  } finally {
    await admin.context.close();
  }
});

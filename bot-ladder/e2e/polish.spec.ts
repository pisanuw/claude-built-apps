import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test';
import { PgRest } from '../test/pglite-rest';
import { house, replayOf } from '../test/helpers';
import { axe, brokenWords, serious, sideways, smallControls } from './a11y';
import { auth, CORS, signIn, USER } from './stubs';

/**
 * Milestone 6, part m6b, on the build with the production values, the Data API answered by a real Postgres in PGlite
 * (test/pglite-rest.ts) and the hub by a stub:
 * - AC-80: one walkthrough from home, edit, Run, watch, scrub, sign in (mocked), save, enter the ladder, standings;
 * - AC-75: the main flow by keyboard alone (Tab and Enter, no clicks), and axe in both themes on every screen;
 * - AC-76: at 375 px the editor, viewer, standings, class page and admin panel do not scroll sideways, their
 *   controls are 44 by 44 px, and the main flow works;
 * - AC-77: each screen with its data empty, loading (the request held) and failing (a 500), in plain words with a
 *   way on (the table is build/states-m6b.md in the records).
 */
const S = 'app_bot_ladder';
const HUMAN = '00000000-0000-4000-a000-000000000001';
const V = { rusher: '00000000-0000-4000-c000-000000000002', turtler: '00000000-0000-4000-c000-000000000003' };
const KEY = 'runner-key-for-tests-0123456789abcdef';
const ADMIN = { ...USER, id: '00000000-0000-4000-8000-0000000000ad', email: 'admin@example.com', user_metadata: { full_name: 'Admin' } };
const TEACHER = { ...USER, id: '00000000-0000-4000-8000-0000000000ee', email: 'teacher@example.com', user_metadata: { full_name: 'Teacher' } };

let rest: PgRest;
let replay: unknown;
let matchId = '';
let classId = '';

const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;
async function asUser<R = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []): Promise<R[]> {
  return rest.db.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
    return (await tx.query<R>(sql, params)).rows;
  });
}

test.beforeAll(async () => {
  rest = await PgRest.start();
  for (const u of [USER, ADMIN, TEACHER]) await rest.addUser(u.id, u.email);
  await su('insert into platform.admins (user_id) values ($1)', [ADMIN.id]);
  for (const [u, h] of [[ADMIN, 'Admin'], [TEACHER, 'Teacher']] as const) await su(`insert into ${S}.players (user_id, handle) values ($1, $2) on conflict do nothing`, [u.id, h]);
  await su(`insert into ${S}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY, 'utf8').digest('hex')]);
  replay = await replayOf(house('rusher'), house('turtler'), 'open-field', 1, { keepLogs: false });
  const r = (await su<{ r: { round_id: string } }>(`select ${S}.start_round_with_key($1, $2, 1) as r`, [KEY, HUMAN]))[0].r;
  await su(`select ${S}.record_match_with_key($1, $2, $3, $4, 'open-field', 1, true, 'a', 900, null, $5)`, [KEY, r.round_id, V.rusher, V.turtler, JSON.stringify(replay)]);
  matchId = (await su<{ id: string }>(`select id from ${S}.matches where round_id = $1`, [r.round_id]))[0].id;
  await su(`select ${S}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
  classId = (await asUser<{ ladder_id: string }>(TEACHER.id, `select ladder_id from ${S}.create_class_ladder('Period 3')`))[0].ladder_id;
});

type Mode = 'db' | 'hold' | 'fail';

/**
 * The policy Netlify serves (AC-16), as scripts/csp.ts wrote it beside the live build (playwright.config.ts), put on
 * every page of these steps, so the signed-in screens, the email panel and the admin panel run under it too
 * (R6b.1-5 (6)). Every refusal the browser reports fails the step that caused it.
 */
function livePolicy(): string {
  const m = /Content-Security-Policy: (.+)/.exec(readFileSync('dist-live/_headers', 'utf8'));
  if (!m) throw new Error('dist-live/_headers holds no policy');
  return m[1].trim();
}
const refused: string[] = [];
test.afterEach(() => {
  expect(refused.splice(0), 'the content security policy refused something').toEqual([]);
});

/** The outside services; `mode` says how the Data API answers: the database, never (loading), or a 500 (failing). */
async function serve(context: BrowserContext, mode: () => Mode, baseURL: string | undefined): Promise<{ release: () => void }> {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const csp = livePolicy();
  await context.route(`${baseURL}/**`, async (route: Route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, headers: { ...r.headers(), 'content-security-policy': csp } });
  });
  context.on('console', (m) => {
    if (/content security policy|content-security-policy|refused to/i.test(m.text())) refused.push(m.text());
  });
  await context.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ status: 200, body: '', contentType: 'text/javascript' }));
  await context.route('https://backend-hub-wk2e.onrender.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 202, headers: CORS, json: { id: 'hub-1', roundId: null, ladderId: HUMAN, status: 'done', done: 0, total: 0, note: null } });
  });
  await context.route('https://auth.hintwise.org/**', async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    // Google's round trip, as it ends: back to the redirect address with a code (R6b.1-2).
    if (u.pathname === '/auth/v1/authorize') return route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_to')}?code=probe-code` } });
    if (!u.pathname.startsWith('/rest/v1/')) return auth(route);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const m = mode();
    if (m === 'hold') {
      await held;
      return route.abort().catch(() => {});
    }
    if (m === 'fail') return route.fulfill({ status: 500, headers: CORS, json: { message: 'The database is resting.', code: 'XX000' } });
    const r = await rest.handle({ method: req.method(), url: req.url(), headers: await req.allHeaders(), body: req.postData() });
    return route.fulfill({ status: r.status, headers: { ...CORS, ...r.headers }, body: r.body });
  });
  return { release: () => release() };
}

async function personPage(browser: Browser, baseURL: string | undefined, who: typeof USER | null, mode: () => Mode = () => 'db', o: { theme?: 'light' | 'dark'; width?: number } = {}) {
  const context = await browser.newContext({ baseURL, colorScheme: o.theme ?? 'light', viewport: { width: o.width ?? 1280, height: 900 } });
  const { release } = await serve(context, mode, baseURL);
  const page = await context.newPage();
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.accept();
  });
  if (who) await signIn(page, who);
  return { page, context, dialogs, release };
}

/** Presses Tab until `target` has the focus: a control the keyboard reaches (AC-75). */
async function tabTo(page: Page, target: Locator, max = 80): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((e) => e === document.activeElement).catch(() => false)) return;
    // In the editor Tab types; its hint says Escape first, as a keyboard user does.
    if (await page.evaluate(() => document.activeElement?.id === 'bot-source')) await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab did not reach ${target}`);
}

test('AC-80: the walkthrough: home, edit, Run, watch, scrub, sign in (mocked), save, enter the ladder, and the standings', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  await rest.addUser(USER.id, USER.email);
  const { page, context } = await personPage(browser, baseURL, null);
  try {
    await page.goto('/');
    await expect(page.locator('#bot-source')).toHaveValue(/function onTick\(view, api\)/);
    const source = (await page.locator('#bot-source').inputValue()).replace(/function onTick\(view, api\) \{\n/, (m) => `${m}  if (view.tick === 0) api.log("walkthrough");\n`);
    await page.locator('#bot-source').fill(source);
    await page.locator('#opponent').selectOption('idle');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 30_000 });
    await expect(page.locator('#bot-console')).toContainText('Tick 0: walkthrough');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect.poll(async () => Number(/Tick (\d+)/.exec((await page.locator('.viewer-tick').textContent()) ?? '')?.[1] ?? 0)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('slider', { name: 'Tick' }).fill('200');
    await expect(page.locator('.viewer-tick')).toHaveText(/^Tick 200 of \d+$/);
    // Sign in by the emailed code (the stub takes any code): the top bar's "Email code".
    await page.getByRole('button', { name: 'Email code' }).first().click();
    await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(USER.email);
    await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
    const code = page.getByRole('textbox', { name: 'Sign-in code', exact: true });
    await code.fill('123456');
    await code.press('Enter');
    await expect(page.locator('#my-bots-link')).toBeVisible();
    await expect(page.locator('#bot-source')).toHaveValue(source);
    // Save: a name, and the display name the first save asks for.
    await page.locator('#bot-name').fill('Walker');
    await page.locator('#save').click();
    await page.locator('#display-name').fill('Ann');
    await page.locator('#save-display-name').click();
    await expect(page.locator('#save-area')).toContainText('Saved Walker, version 1.');
    // Enter it in the ladder from My bots.
    await page.locator('#my-bots-link').click();
    const item = page.locator('.bot-item', { hasText: 'Walker' });
    await item.locator('.enter-ladder').click();
    await expect(page.locator('.entry-notice')).toContainText('Entered Walker version 1');
    // The standings list it, pending until its first round.
    await page.locator('#ladder-link').click();
    await expect(page.locator('table.standings')).toContainText('Walker');
    await expect(page.locator('table.standings tr', { hasText: 'Walker' })).toContainText('Walker v1 (new: plays in the next round)');
  } finally {
    await context.close();
  }
});

test('AC-75: the main flow by keyboard alone: edit, Run, watch, sign in, save, enter', async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  const { page, context } = await personPage(browser, baseURL, null);
  try {
    await page.goto('/');
    const ed = page.locator('#bot-source');
    await tabTo(page, ed);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('function onTick(view, api) {}');
    await page.keyboard.press('Escape');
    await tabTo(page, page.getByRole('button', { name: 'Run', exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 30_000 });
    await tabTo(page, page.locator('canvas.viewer-canvas'));
    await page.keyboard.press('End');
    await expect(page.locator('.viewer-tick')).toHaveText(/^Tick (\d+) of \1$/);
    // Sign in: the top bar's "Email code", the address, the code.
    await page.keyboard.press('Shift+Tab');
    const emailBtn = page.getByRole('button', { name: 'Email code' }).first();
    await tabTo(page, emailBtn);
    await page.keyboard.press('Enter');
    const email = page.getByRole('textbox', { name: 'Email for a sign-in code' });
    await tabTo(page, email);
    await page.keyboard.type(USER.email);
    await page.keyboard.press('Enter');
    const code = page.getByRole('textbox', { name: 'Sign-in code', exact: true });
    await tabTo(page, code);
    await page.keyboard.type('123456');
    await page.keyboard.press('Enter');
    await expect(page.locator('#my-bots-link')).toBeVisible();
    // Save: the name, Save, the display name.
    await tabTo(page, page.locator('#bot-name'));
    await page.keyboard.type('Keys only');
    await tabTo(page, page.locator('#save'));
    await page.keyboard.press('Enter');
    // The first save asks for a display name (the walkthrough may have set it already for this person).
    const display = page.locator('#display-name');
    if (await display.isVisible({ timeout: 2000 }).catch(() => false)) {
      await tabTo(page, display);
      await page.keyboard.type('Kay');
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('#save-area')).toContainText('Saved Keys only, version 1.');
    // Enter: My bots, then the bot's Enter.
    await tabTo(page, page.locator('#my-bots-link'));
    await page.keyboard.press('Enter');
    const enter = page.locator('.bot-item', { hasText: 'Keys only' }).locator('.enter-ladder');
    await tabTo(page, enter, 120);
    await page.keyboard.press('Enter');
    await expect(page.locator('.entry-notice')).toContainText('Entered Keys only version 1');
  } finally {
    await context.close();
  }
});

/** Every screen of the app with data in it, for axe and the phone checks. */
async function screens(page: Page, who: 'admin' | 'teacher'): Promise<[string, () => Promise<void>][]> {
  const there = (hash: string, ready: string) => async () => {
    await page.goto(`/${hash}`);
    await expect(page.locator(ready).first()).toBeVisible({ timeout: 15_000 });
  };
  const list: [string, () => Promise<void>][] = [
    [
      'home after a run',
      async () => {
        await page.goto('/');
        await page.locator('#opponent').selectOption('idle');
        await page.getByRole('button', { name: 'Run', exact: true }).click();
        await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 30_000 });
      },
    ],
    ['standings', there('#/ladder', 'table.standings')],
    ['agent standings', there('#/ladder/agent', 'table.standings')],
    [
      'a bot',
      async () => {
        await page.goto('/#/ladder');
        await page.locator('table.standings a.bot-link', { hasText: 'Rusher' }).click();
        await expect(page.locator('table.matches')).toBeVisible();
      },
    ],
    ['a match', there(`#/match/${HUMAN}/${matchId}`, '#match-viewer canvas')],
    ['docs', there('#/docs', '#docs-heading')],
    ['privacy', there('#/privacy', '#privacy-note')],
  ];
  if (who === 'teacher') list.push(['classes', there('#/classes', '.class-list')], ['a class', there(`#/class/${classId}`, 'table.standings')], ['my bots', there('#/my-bots', '#bots-list')]);
  else list.push(['admin', there('#/admin', '.admin-ladder')]);
  return list;
}

for (const theme of ['light', 'dark'] as const) {
  test(`AC-75: axe finds no serious issue on any screen in the ${theme} theme`, async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const found: Record<string, unknown> = {};
    for (const who of ['teacher', 'admin'] as const) {
      const { page, context } = await personPage(browser, baseURL, who === 'teacher' ? TEACHER : ADMIN, () => 'db', { theme });
      try {
        for (const [name, open] of await screens(page, who)) {
          await open();
          expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
          const s = serious(await axe(page));
          if (s.length) found[`${who}: ${name}`] = s;
        }
      } finally {
        await context.close();
      }
    }
    // Signed out: the top bar's two sign-in buttons, and the email panel open.
    const { page, context } = await personPage(browser, baseURL, null, () => 'db', { theme });
    try {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      let s = serious(await axe(page));
      if (s.length) found['signed out: home'] = s;
      await page.getByRole('button', { name: 'Email code' }).first().click();
      await expect(page.getByRole('textbox', { name: 'Email for a sign-in code' })).toBeVisible();
      s = serious(await axe(page));
      if (s.length) found['signed out: the sign-in panel'] = s;
    } finally {
      await context.close();
    }
    expect(found).toEqual({});
  });
}

test('AC-76: at 375 px the editor, viewer, standings, class page and admin panel do not scroll sideways, controls are 44 by 44 px, and the main flow works', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const at: Record<string, unknown> = {};
  for (const who of ['teacher', 'admin'] as const) {
    const { page, context } = await personPage(browser, baseURL, who === 'teacher' ? TEACHER : ADMIN, () => 'db', { width: 375 });
    try {
      for (const [name, open] of await screens(page, who)) {
        await open();
        const s = await sideways(page);
        const small = await smallControls(page);
        // Manager's re-check of m6b: a table keeps its words whole and scrolls in its own box.
        const broken = await brokenWords(page);
        if (s > 0 || small.length || broken.length) at[`${who}: ${name}`] = { sideways: s, small, broken };
      }
    } finally {
      await context.close();
    }
  }
  // Signed out at 375 px: the round icon buttons of the top bar, the email panel, and a run (the main flow).
  const { page, context } = await personPage(browser, baseURL, null, () => 'db', { width: 375 });
  try {
    await page.goto('/');
    // The name in the top bar reads on one line, not a letter a line (Reviewer's note of m6a round 1).
    const h1 = await page.locator('header.top-bar h1').evaluate((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height, line: parseFloat(getComputedStyle(e).lineHeight) || 30 }));
    expect(h1.w).toBeGreaterThan(100);
    expect(h1.h).toBeLessThan(h1.line * 1.6);
    await page.screenshot({ path: test.info().outputPath('home-375.png'), fullPage: false });
    let small = await smallControls(page);
    let s = await sideways(page);
    if (s > 0 || small.length) at['signed out: home'] = { sideways: s, small };
    await page.getByRole('button', { name: 'Email code' }).first().click();
    await expect(page.getByRole('textbox', { name: 'Email for a sign-in code' })).toBeVisible();
    small = await smallControls(page);
    s = await sideways(page);
    if (s > 0 || small.length) at['signed out: the sign-in panel'] = { sideways: s, small };
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  } finally {
    await context.close();
  }
  expect(at).toEqual({});
});

/** Each screen's three states (AC-77): what it says, and the way on it offers. */
const STATES: { screen: string; who: typeof USER | null; hash: string; box: string; empty?: { text: RegExp; way: string }; loading: RegExp; failing: RegExp }[] = [
  { screen: 'My bots', who: TEACHER, hash: '#/my-bots', box: '#bots-list', empty: { text: /^No bots yet\. Write one on the home page and press Save\.$/, way: 'a[href="#/"]' }, loading: /Loading your bots/, failing: /The database is resting/ },
  { screen: 'saved replays', who: TEACHER, hash: '#/my-bots', box: '#saved-replays', empty: { text: /^No saved replays yet\. Run a match on the home page, then press Save replay\.$/, way: 'a[href="#/"]' }, loading: /Loading your saved replays/, failing: /The database is resting/ },
  { screen: 'ladder', who: null, hash: '#/ladder/agent', box: '#standings', empty: { text: /No bots have been entered yet\. To enter one, save your bot, then use Enter on My bots\./, way: 'a[href="#/my-bots"]' }, loading: /Loading the standings/, failing: /Could not load the standings/ },
  { screen: 'match', who: null, hash: `#/match/${HUMAN}/MATCH`, box: '#match-replay', loading: /Loading the replay/, failing: /Could not load the replay/ },
  { screen: 'class ladder', who: TEACHER, hash: '#/class/CLASS', box: '#class-standings, #standings', empty: { text: /No bots have been entered yet\./, way: 'a[href="#/my-bots"]' }, loading: /Loading/, failing: /Could not load this class ladder/ },
  { screen: 'admin', who: ADMIN, hash: '#/admin', box: '#other-page', loading: /Loading/, failing: /Could not check whether you are a HintWise admin/ },
];

for (const st of STATES) {
  test(`AC-77: ${st.screen}: empty, loading and failing, each in plain words with a way on`, async ({ browser, baseURL }) => {
    test.setTimeout(120_000);
    let mode: Mode = 'hold';
    const { page, context, release } = await personPage(browser, baseURL, st.who, () => mode);
    const hash = st.hash.replace('MATCH', matchId).replace('CLASS', classId);
    const box = page.locator(st.box).first();
    try {
      // Loading: the request is held.
      await page.goto(`/${hash}`);
      await expect(box).toContainText(st.loading);
      // The way on while it loads is the top bar, there on every screen.
      await expect(page.locator('header nav a[href="#/"]')).toBeVisible();
      // Failing: a 500, with a Retry that asks again.
      mode = 'fail';
      release();
      await page.goto('/');
      await page.goto(`/${hash}`);
      await expect(box).toContainText(st.failing);
      const retry = box.getByRole('button', { name: /Retry|Try again/ }).first();
      await expect(retry).toBeVisible();
      mode = 'db';
      await retry.click();
      await expect(box).not.toContainText(st.failing);
      // Empty, for the screens that can be.
      if (st.empty) {
        await expect(box).toContainText(st.empty.text);
        await expect(box.locator(st.empty.way).first()).toBeVisible();
      }
    } finally {
      release();
      await context.close();
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`Polish: the Google button against BUILD_ROUTINE's branding rules, in the ${theme} theme`, async ({ browser, baseURL }) => {
    const { page, context } = await personPage(browser, baseURL, null, () => 'db', { theme });
    try {
      await page.goto('/');
      const g = page.getByRole('button', { name: 'Sign in with Google' });
      const mail = page.getByRole('button', { name: 'Email code' }).first();
      await expect(g).toHaveText('Sign in with Google');
      const look = await g.evaluate((b) => {
        const cs = getComputedStyle(b);
        const logo = b.querySelector('.hw-signin-google-logo') as HTMLElement;
        const label = b.querySelector('.hw-signin-label') as HTMLElement;
        const r = b.getBoundingClientRect();
        const lr = logo.getBoundingClientRect();
        const tr = label.getBoundingClientRect();
        return {
          fill: cs.backgroundColor,
          stroke: cs.borderTopColor,
          strokeWidth: cs.borderTopWidth,
          text: cs.color,
          size: cs.fontSize,
          line: cs.lineHeight,
          weight: cs.fontWeight,
          before: Math.round(lr.left - r.left - parseFloat(cs.borderLeftWidth)),
          after: Math.round(tr.left - lr.right),
          end: Math.round(r.right - parseFloat(cs.borderRightWidth) - tr.right),
          logo: [Math.round(lr.width), Math.round(lr.height)],
          colours: [...logo.querySelectorAll('[fill]')].map((p) => p.getAttribute('fill')),
          height: Math.round(r.height),
          width: Math.round(r.width),
        };
      });
      const want = theme === 'light' ? { fill: 'rgb(255, 255, 255)', stroke: 'rgb(116, 119, 117)', text: 'rgb(31, 31, 31)' } : { fill: 'rgb(19, 19, 20)', stroke: 'rgb(142, 145, 143)', text: 'rgb(227, 227, 227)' };
      expect({ fill: look.fill, stroke: look.stroke, text: look.text }).toEqual(want);
      expect(look.strokeWidth).toBe('1px');
      expect([look.size, look.line, look.weight]).toEqual(['14px', '20px', '500']);
      expect([look.before, look.after, look.end]).toEqual([12, 10, 12]);
      expect(look.logo).toEqual([20, 20]);
      // The standard multicolour G, unmodified: the asset's own mask colour is in it (its colours are a conic gradient).
      for (const c of ['#E94FFF']) expect(look.colours).toContain(c);
      const other = await mail.evaluate((b) => ({ h: Math.round(b.getBoundingClientRect().height), weight: getComputedStyle(b).fontWeight, size: getComputedStyle(b).fontSize }));
      // At least as prominent as "Email code": the same height, type and weight.
      expect([other.h, other.weight, other.size]).toEqual([look.height, look.weight, look.size]);
      expect(look.height).toBeGreaterThanOrEqual(44);
    } finally {
      await context.close();
    }
  });
}

test('R6b.1-2: the top bar\'s Google button keeps the route across the round trip; from Home nothing is kept', async ({ browser, baseURL }) => {
  const version = '2b1f0c3e-0000-4000-8000-000000000001';
  for (const [start, back] of [[`/#/version/${version}`, `#/version/${version}`], ['/#/ladder/agent', '#/ladder/agent'], ['/', '']] as const) {
    const { page, context } = await personPage(browser, baseURL, null);
    try {
      await page.goto(start);
      await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
      await Promise.all([page.waitForURL(/\?code=probe-code/), page.getByRole('button', { name: 'Sign in with Google' }).click()]);
      await expect.poll(() => new URL(page.url()).hash, { timeout: 5000 }).toBe(back);
      expect(new URL(page.url()).search).toBe('?code=probe-code');
      expect(await page.evaluate(() => sessionStorage.getItem('bot-ladder.returnRoute'))).toBeNull();
    } finally {
      await context.close();
    }
  }
});

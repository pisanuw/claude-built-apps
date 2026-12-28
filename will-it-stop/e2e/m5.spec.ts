/**
 * Milestone 5 in a real browser, with the real supabase-js: the sign-in buttons and the open panel in both themes
 * (AC-39, S3-3, with axe), a signed-in session (stored as supabase-js stores it) saving bets through a stand-in for
 * the Data API, the change of person at "Sign out", "My record" reading 1,001 rows in pages under a cap of 500 and
 * the download holding them all (AC-41, AC-42, S3-1), the privacy note (AC-44) and the admin page signed out (AC-45).
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { test, expect, CROWD_URL } from './fixtures';

const A = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com', token: 'e2e-token-ann' };
const B = { id: '22222222-2222-4222-8222-222222222222', email: 'bo@example.com', token: 'e2e-token-bo' };
/** Whose token a request carries (the Data API knows the person only by it). */
const whose = (auth: string | undefined) => (auth === `Bearer ${A.token}` ? A.id : auth === `Bearer ${B.token}` ? B.id : null);

interface Row {
  id: string;
  user_id: string;
  day: string;
  puzzle_id: number;
  mode: 'daily' | 'more';
  side: 'stops' | 'forever';
  stake: number;
  bonus: string | null;
  correct: boolean;
  bonus_correct: boolean | null;
  chips_delta: number;
  created_at: string;
}

/** A stand-in for the Data API and the sign-in service, for one signed-in person (or none), capped at `cap` rows. */
async function fakeApi(page: Page, opts: { cap?: number; rows?: Row[] } = {}) {
  const api = { rows: opts.rows ?? [], cap: opts.cap ?? 1000, session: null as string | null, calls: [] as { method: string; path: string; search: string; body: unknown; profile?: string; auth?: string }[] };
  let n = 0;
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(`${CROWD_URL}/**`, async (route) => {
    const r = route.request();
    const u = new URL(r.url());
    const body = r.postData() ? JSON.parse(r.postData()!) : null;
    const h = r.headers();
    api.calls.push({ method: r.method(), path: u.pathname, search: u.search, body, profile: h['content-profile'] ?? h['accept-profile'], auth: h['authorization'] });
    if (u.pathname === '/auth/v1/logout') {
      api.session = null;
      return route.fulfill({ status: 204, body: '' });
    }
    if (u.pathname.startsWith('/auth/')) return json(route, 200, { id: A.id, email: A.email, aud: 'authenticated', role: 'authenticated' });
    if (u.pathname === '/rest/v1/rpc/record_bet' || u.pathname === '/rest/v1/rpc/puzzle_tally') return json(route, 200, [{ stops: 1, forever: 1 }]);
    if (u.pathname.startsWith('/rest/v1/rpc/admin_')) return json(route, 403, { code: '42501', message: 'not_admin' });
    if (u.pathname.startsWith('/rest/v1/rpc/')) return json(route, 200, null);
    if (u.pathname === '/rest/v1/people') return json(route, 200, [{ first_seen: '2026-12-20T10:00:00+00:00', last_seen: '2026-12-26T10:00:00+00:00' }]);
    if (u.pathname !== '/rest/v1/results') return json(route, 404, { message: 'not here' });
    const user = whose(h['authorization']);
    if (!user) return json(route, 401, { code: 'PGRST301', message: 'JWT invalid' });
    if (r.method() === 'POST') {
      if (body.user_id !== user) return json(route, 403, { code: '42501', message: 'new row violates row-level security policy' });
      if (api.rows.some((o) => o.user_id === user && o.mode === body.mode && o.puzzle_id === body.puzzle_id && (body.mode === 'more' || o.day === body.day)))
        return json(route, 409, { code: '23505', message: 'duplicate key value violates unique constraint "results_once"' });
      api.rows.push({ ...body, id: `r${n}`, created_at: new Date(Date.UTC(2026, 11, 26, 12) + n++ * 1000).toISOString() });
      return route.fulfill({ status: 201, body: '' });
    }
    const filters = [...u.searchParams.entries()].filter(([k, v]) => !['select', 'order', 'offset', 'limit'].includes(k) && v.startsWith('eq.'));
    const mine = api.rows.filter((o) => o.user_id === user && filters.every(([k, v]) => String((o as unknown as Record<string, unknown>)[k]) === v.slice(3)));
    if (r.method() === 'DELETE') {
      api.rows = api.rows.filter((o) => !mine.includes(o));
      return route.fulfill({ status: 204, body: '' });
    }
    mine.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const offset = Number(u.searchParams.get('offset') ?? 0);
    const limit = Math.min(Number(u.searchParams.get('limit') ?? api.cap), api.cap);
    return json(route, 200, mine.slice(offset, offset + limit).map(({ user_id: _u, ...rest }) => rest));
  });
  return api;
}

/** What Google gives a Supabase sign-in, as supabase-js stores it with the session (R5.1-5: the note names it). */
const GOOGLE_METADATA = (a: { email: string }) => ({
  iss: 'https://accounts.google.com',
  sub: '104857600000000000000',
  provider_id: '104857600000000000000',
  name: 'Ann Example',
  full_name: 'Ann Example',
  email: a.email,
  email_verified: true,
  picture: 'https://lh3.googleusercontent.com/a/example',
  avatar_url: 'https://lh3.googleusercontent.com/a/example',
});

/** A signed-in session, stored where supabase-js keeps it for this build's address (sb-<first label>-auth-token). */
async function signedIn(page: Page, who: typeof A = A) {
  await page.addInitScript((a) => {
    if (sessionStorage.getItem('wis-e2e-signed-out')) return;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(
      'sb-crowd-auth-token',
      JSON.stringify({
        access_token: a.token,
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: exp,
        refresh_token: 'e2e-refresh',
        user: { id: a.id, email: a.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: a.meta, created_at: '2026-12-01T00:00:00Z' },
      }),
    );
  }, { ...who, meta: GOOGLE_METADATA(who) });
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const LIGHT = { fill: rgb('#FFFFFF'), stroke: rgb('#747775'), text: rgb('#1F1F1F') };
const DARK = { fill: rgb('#131314'), stroke: rgb('#8E918F'), text: rgb('#E3E3E3') };

/** Each sign-in button in the bar: its name, fill, stroke and text colour. */
const barButtons = (page: Page) =>
  page.locator('#signin .hw-signin-button').evaluateAll((bs) =>
    bs.filter((b) => !b.closest('.hw-signin-panel')).map((b) => {
      const s = getComputedStyle(b);
      return { name: (b.textContent ?? '').trim() || b.getAttribute('aria-label'), fill: s.backgroundColor, stroke: s.borderTopColor, text: s.color };
    }),
  );
const seriousAxe = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((nd) => nd.target.join(' ')).join(', ')}`);

for (const theme of ['light', 'dark'] as const) {
  for (const how of ['the switch', 'the device setting'] as const) {
    test(`AC-39 and S3-3, ${theme} by ${how}: every bar button takes Google's ${theme} values, the G for the theme, the open panel the page's colours; axe finds nothing serious`, async ({ page }) => {
      await fakeApi(page);
      await page.emulateMedia({ colorScheme: how === 'the device setting' ? theme : theme === 'dark' ? 'light' : 'dark' });
      if (how === 'the switch') await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('#signin .hw-signin-button').first()).toBeVisible();
      const want = theme === 'dark' ? DARK : LIGHT;
      const buttons = await barButtons(page);
      expect(buttons.map((b) => b.name)).toEqual(['Sign in with Google', 'Email code']);
      for (const b of buttons) expect({ fill: b.fill, stroke: b.stroke, text: b.text }, String(b.name)).toEqual(want);
      const g = page.locator('#signin .hw-signin-google-logo');
      await expect(g.locator('.hw-g-dark')).toBeVisible({ visible: theme === 'dark' });
      await expect(g.locator('.hw-g-light')).toBeVisible({ visible: theme === 'light' });

      await page.getByRole('button', { name: 'Email code' }).click();
      const panel = page.locator('.hw-signin-panel');
      await expect(panel).toBeVisible();
      const colours = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        const probe = document.createElement('div');
        probe.style.color = css.getPropertyValue('--surface');
        probe.style.backgroundColor = css.getPropertyValue('--text');
        document.body.append(probe);
        const want = { surface: getComputedStyle(probe).color, text: getComputedStyle(probe).backgroundColor };
        probe.remove();
        const p = getComputedStyle(document.querySelector('.hw-signin-panel')!);
        const input = getComputedStyle(document.querySelector('.hw-signin-panel input')!);
        return { want, panel: [p.backgroundColor, p.color], input: [input.backgroundColor, input.color] };
      });
      expect(colours.panel).toEqual([colours.want.surface, colours.want.text]);
      expect(colours.input).toEqual([colours.want.surface, colours.want.text]);
      expect(await seriousAxe(page)).toEqual([]);
    });
  }

  test(`AC-39 and S3-3, ${theme}, signed in: the person and "Sign out" take the same values; the person's panel passes axe`, async ({ page }) => {
    await fakeApi(page);
    await signedIn(page);
    await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
    await page.goto('/');
    await expect(page.locator('#signin')).toContainText('Sign out');
    const want = theme === 'dark' ? DARK : LIGHT;
    const buttons = await barButtons(page);
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    for (const b of buttons) expect({ fill: b.fill, stroke: b.stroke, text: b.text }, String(b.name)).toEqual(want);
    await page.locator('#signin .hw-signin-button').first().click();
    await expect(page.locator('.hw-signin-panel')).toBeVisible();
    expect(await seriousAxe(page)).toEqual([]);
  });
}

test('AC-40 end to end: signed in, a bet is saved with the account, through the app\'s schema; "Sign out" gives the guest a fresh page', async ({ page }) => {
  const api = await fakeApi(page);
  await signedIn(page);
  await page.goto('/');
  await expect(page.locator('#signin')).toContainText('Sign out');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
  expect(api.calls.some((c) => c.path === '/rest/v1/rpc/touch_person')).toBe(true);
  await page.getByRole('button', { name: 'It stops', exact: true }).click();
  await page.getByRole('button', { name: 'Just run it', exact: true }).click();
  await expect(page.locator('.result h3')).toBeVisible();
  await expect.poll(() => api.rows.length).toBe(1);
  const insert = api.calls.find((c) => c.method === 'POST' && c.path === '/rest/v1/results')!;
  expect(insert.profile).toBe('app_will_it_stop');
  expect(insert.auth).toBe(`Bearer ${A.token}`);
  expect(insert.body).toMatchObject({ user_id: A.id, mode: 'daily', side: 'stops', stake: 10 });
  // The page's daily read and the paged read went to the app's schema too.
  const reads = api.calls.filter((c) => c.method === 'GET' && c.path === '/rest/v1/results');
  expect(reads.map((c) => c.profile)).toEqual(reads.map(() => 'app_will_it_stop'));
  expect(reads.some((c) => /mode=eq\.daily/.test(c.search) && /order=created_at\.asc%2Cid\.asc/.test(c.search))).toBe(true);
  expect(reads.some((c) => /offset=0&limit=1000/.test(c.search))).toBe(true);

  await page.evaluate(() => sessionStorage.setItem('wis-e2e-signed-out', '1'));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#signin')).toContainText('Sign in with Google');
  await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
  await expect(page.locator('.result')).toHaveCount(0);
  await expect(page.locator('.balance')).toHaveText('100');
  const stored = await page.evaluate((id) => ({ mine: JSON.parse(localStorage.getItem(`wis.day.${id}`) ?? 'null'), guest: JSON.parse(localStorage.getItem('wis.day.guest') ?? 'null') }), A.id);
  expect(stored.mine.bets).toHaveLength(1);
  expect(stored.guest?.bets ?? []).toEqual([]);
  // The privacy note: the browser keeps the sign-in only until sign-out.
  expect(await page.evaluate(() => localStorage.getItem('sb-crowd-auth-token'))).toBeNull();
});

test('AC-41, AC-42 and S3-1 end to end: 1,001 rows read in pages under a cap of 500; the download holds every row', async ({ page }) => {
  const rows: Row[] = Array.from({ length: 1001 }, (_, i) => ({
    id: `seed-${String(i).padStart(4, '0')}`,
    user_id: A.id,
    day: '2026-12-20',
    puzzle_id: i + 1,
    mode: 'more',
    side: 'stops',
    stake: 0,
    bonus: null,
    correct: i % 2 === 0,
    bonus_correct: null,
    chips_delta: 0,
    created_at: new Date(Date.UTC(2026, 11, 20) + i * 1000).toISOString(),
  }));
  rows.push({ ...rows[0], id: 'other', user_id: '22222222-2222-4222-8222-222222222222', puzzle_id: 4999 });
  const api = await fakeApi(page, { cap: 500, rows });
  await signedIn(page);
  await page.goto('/#/stats');
  const more = page.locator('.record-numbers dt', { hasText: 'Bets on "More programs"' }).locator('xpath=following-sibling::dd[1]');
  await expect(more).toHaveText('1001, 50% right');
  const pages = api.calls.filter((c) => c.method === 'GET' && c.path === '/rest/v1/results' && /offset=/.test(c.search)).map((c) => new URLSearchParams(c.search).get('offset'));
  expect(pages).toEqual(expect.arrayContaining(['0', '500', '1000', '1001']));
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  expect(download.suggestedFilename()).toBe('will-it-stop-my-data.json');
  const file = JSON.parse(await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(file.email).toBe(A.email);
  expect(file.first_seen).toBe('2026-12-20T10:00:00+00:00');
  expect(file.results).toHaveLength(1001);
  expect(file.results.some((r: Row) => r.puzzle_id === 4999)).toBe(false);
});

test('AC-44 and AC-45: the privacy note from the menu; #/admin signed out says so and calls no admin function', async ({ page }) => {
  const api = await fakeApi(page);
  await page.goto('/#/admin');
  await expect(page.locator('.admin-only')).toHaveText('This page is for HintWise admins');
  await page.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.locator('#privacy-heading')).toHaveText('Privacy');
  await expect(page.locator('.privacy')).toContainText('counted without cookies');
  await page.getByRole('link', { name: 'My record' }).click();
  await expect(page.locator('.record-empty')).toHaveText('No bets yet.');
  expect(api.calls.filter((c) => c.path.startsWith('/rest/v1/rpc/admin_'))).toEqual([]);
});

test('Another tab signs A out and B in: A\'s page sends nothing with B\'s token, A\'s bet stays A\'s, and the page becomes B\'s', async ({ page }) => {
  const api = await fakeApi(page);
  await signedIn(page);
  await page.goto('/');
  await expect(page.locator('#signin')).toContainText('Sign out');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeVisible();
  // Another tab of this browser stores B's session; this tab has not heard of it yet when A bets.
  await page.evaluate((b) => {
    const s = JSON.parse(localStorage.getItem('sb-crowd-auth-token')!);
    localStorage.setItem('sb-crowd-auth-token', JSON.stringify({ ...s, access_token: b.token, user: { ...s.user, id: b.id, email: b.email } }));
  }, B);
  await page.getByRole('button', { name: 'It stops', exact: true }).click();
  await page.getByRole('button', { name: 'Just run it', exact: true }).click();
  await expect(page.locator('.result h3')).toBeVisible();
  // Wait for a condition, not a time (R5.1-8 (b)): My record's read goes through the same person's client after the
  // save, so once its refusal shows, the save has been refused too; neither reaches the network.
  await page.goto('/#/stats');
  await expect(page.locator('.record-error')).toHaveText('Your record could not be read.');
  expect(api.calls.filter((c) => c.method !== 'GET' && c.auth === `Bearer ${B.token}` && c.path === '/rest/v1/results')).toEqual([]);
  expect(api.rows.filter((r) => r.user_id === B.id)).toEqual([]);
  const queue = await page.evaluate((id) => JSON.parse(localStorage.getItem(`wis.saves.${id}`) ?? '[]'), A.id);
  expect(queue.map((r: Row) => r.user_id ?? A.id)).toEqual([A.id]);
  // The other tab tells this one, as supabase-js does: the page becomes B's, with nothing of A's.
  await page.evaluate(() => new BroadcastChannel('sb-crowd-auth-token').postMessage({ event: 'SIGNED_IN', session: JSON.parse(localStorage.getItem('sb-crowd-auth-token')!) }));
  await expect(page.locator('#signin')).toContainText(B.email);
  await page.goto('/#/');
  await expect(page.locator('#program-heading')).toHaveText('Program 1 of 5');
  await expect(page.locator('.result')).toHaveCount(0);
  expect(api.rows.filter((r) => r.user_id === B.id)).toEqual([]);
});

test('R5.1-4: with a sign-in stored and the sign-in code slow to load, the first page waits, takes no guest bet, then is the person\'s', async ({ page }) => {
  const api = await fakeApi(page);
  await signedIn(page);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((ok) => (release = ok));
  await page.route(/signin-boot-.*\.js$/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.locator('.checking-record')).toHaveText('Checking your record...');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toHaveCount(0);
  await expect(page.locator('#signin')).toBeEmpty();
  release();
  await expect(page.locator('#signin')).toContainText('Sign out');
  await page.getByRole('button', { name: 'It stops', exact: true }).click();
  await page.getByRole('button', { name: 'Just run it', exact: true }).click();
  await expect.poll(() => api.rows.length).toBe(1);
  const stored = await page.evaluate((id) => ({ guest: JSON.parse(localStorage.getItem('wis.day.guest') ?? 'null')?.bets ?? [], mine: JSON.parse(localStorage.getItem(`wis.day.${id}`) ?? 'null')?.bets ?? [] }), A.id);
  expect(stored.guest).toEqual([]);
  expect(stored.mine).toHaveLength(1);
  await expect(page.locator('.guest-offer')).toHaveCount(0);
});

test('R5.1-4, nearest case: no sign-in stored, the side buttons are live at once, with the sign-in code still loading', async ({ page }) => {
  await fakeApi(page);
  await page.route(/signin-boot-.*\.js$/, () => undefined); // never answered
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'It stops', exact: true })).toBeEnabled();
  await expect(page.locator('.checking-record')).toHaveCount(0);
});

test('R5.1-1: "Delete my history" in one tab, the other tab of the same guest bets on: only the new bet is stored', async ({ context }) => {
  const p1 = await context.newPage();
  const p2 = await context.newPage();
  await p2.goto('/');
  for (let k = 0; k < 2; k++) {
    await p2.getByRole('button', { name: 'It stops', exact: true }).click();
    await p2.getByRole('button', { name: 'Just run it', exact: true }).click();
    await p2.getByRole('button', { name: 'Next program' }).click();
  }
  await p1.goto('/#/stats');
  await p1.getByRole('button', { name: 'Delete my history' }).click();
  await p1.locator('.delete-confirm').click();
  await expect(p1.locator('.record-empty')).toHaveText('No bets yet.');
  // Tab 2 heard the deletion: a fresh day.
  await expect(p2.locator('#program-heading')).toHaveText('Program 1 of 5');
  await p2.getByRole('button', { name: 'It stops', exact: true }).click();
  await p2.getByRole('button', { name: 'Just run it', exact: true }).click();
  await expect(p2.locator('.result h3')).toBeVisible();
  const bets = await p1.evaluate(() => JSON.parse(localStorage.getItem('wis.day.guest') ?? 'null')?.bets ?? []);
  expect(bets).toHaveLength(1);
  await p1.reload();
  await expect(p1.locator('.record-numbers')).toContainText("Bets on today's programs1,");
});

test('AC-42: a signed-in person with no saved bet gets "Download my data": the file has the email, the two times and no rows', async ({ page }) => {
  await fakeApi(page);
  await signedIn(page);
  await page.goto('/#/stats');
  await expect(page.locator('.record-empty')).toHaveText('No bets yet.');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  const file = JSON.parse(await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(file).toMatchObject({ email: A.email, first_seen: '2026-12-20T10:00:00+00:00', last_seen: '2026-12-26T10:00:00+00:00', results: [] });
  await expect(page.getByRole('button', { name: 'Delete my history' })).toBeVisible();
});

/** The guest's stored day: the ids bet, or null. */
const storedIds = (p: Page) => p.evaluate(() => (JSON.parse(localStorage.getItem('wis.day.guest') ?? 'null')?.bets ?? null)?.map((b: { id: number }) => b.id) ?? null);
async function betOne(p: Page, next = true) {
  await p.getByRole('button', { name: 'It stops', exact: true }).click();
  await p.getByRole('button', { name: 'Just run it', exact: true }).click();
  if (next) await p.getByRole('button', { name: 'Next program' }).click();
}
async function deleteHere(p: Page) {
  // Through Today, so that My record reads afresh even when the tab was already on it.
  await p.evaluate(() => (location.hash = '#/'));
  await p.evaluate(() => (location.hash = '#/stats'));
  await p.getByRole('button', { name: 'Delete my history' }).click();
  await p.locator('.delete-confirm').click();
  await expect(p.locator('.record-empty')).toHaveText('No bets yet.');
}

for (const between of ['follows', 'bets'] as const) {
  test(`R5.1-1, round 2: tab 2 ${between === 'follows' ? 'only follows tab 1\'s bets' : 'bets itself'} between two deletes in tab 1: the second delete holds`, async ({ context }) => {
    const p1 = await context.newPage();
    const p2 = await context.newPage();
    await p2.goto('/');
    await betOne(p2);
    await p1.goto('/');
    await deleteHere(p1);
    await expect(p2.locator('#program-heading')).toHaveText('Program 1 of 5');
    if (between === 'follows') {
      await p1.evaluate(() => (location.hash = '#/'));
      await betOne(p1);
      await betOne(p1);
      await expect(p2.locator('#program-heading')).toHaveText('Program 3 of 5');
    } else {
      await betOne(p2);
    }
    await deleteHere(p1);
    await expect(p2.locator('#program-heading')).toHaveText('Program 1 of 5');
    await betOne(p2, false);
    await expect(p2.locator('.result h3')).toBeVisible();
    expect(await storedIds(p1)).toHaveLength(1);
  });
}

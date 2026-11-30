import { expect, test, type Route } from '@playwright/test';
import { CORS, HEALTH, signIn, USER } from './stubs';

/**
 * AC-63 on the built page with the production values: person A (Ann, a
 * stored session) sees her document and her API key, signs out, and person B
 * (Bob) signs in on the same tab with an emailed code. A fake Supabase keeps
 * each person's rows apart by the token's subject, as row level security
 * does. No document, run or key label of Ann's is left in Bob's page, and
 * Bob's new key goes in as Bob's.
 */
const BOB = { ...USER, id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
const HUB = 'https://backend-hub-wk2e.onrender.com/heard-as-check';

function jwt(sub: string, email: string): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp, email })}.c2ln`;
}
const subOf = (auth: string | undefined) => {
  const part = auth?.replace(/^Bearer /, '').split('.')[1];
  try {
    return (JSON.parse(Buffer.from(part ?? '', 'base64url').toString()) as { sub?: string }).sub ?? null;
  } catch {
    return null;
  }
};

/** The Data API and Auth of auth.hintwise.org, in memory, per person. */
function fakeSupabase() {
  const rows: Record<string, Record<string, unknown>[]> = {
    documents: [{ id: 'doc-ann', user_id: USER.id, name: "Ann's report", keep_text: false, created_at: '2026-11-30T09:00:00Z' }],
    runs: [],
    api_keys: [{ id: 'key-ann', user_id: USER.id, label: "Ann's repo key", prefix: 'hac_Ann1', key_hash: 'a'.repeat(64), created_at: '2026-11-30T09:00:00Z', last_used_at: null, revoked_at: null }],
  };
  const seen: { method: string; table: string; user: string | null }[] = [];
  /** A DELETE of this table waits until `release` is called (a slow connection). */
  const hold: { table: string | null; held: () => void; release: Promise<void> } = { table: null, held: () => {}, release: Promise.resolve() };
  const handle = async (route: Route) => {
    const req = route.request();
    const u = new URL(req.url());
    const headers = { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (u.pathname.endsWith('/functions/v1/sign-in-link')) {
      const body = JSON.parse(req.postData() ?? '{}') as { action?: string };
      return route.fulfill({ json: body.action === 'verify' ? { status: 'verified', tokenHash: 'token-hash-bob' } : { status: 'sent', withCode: true }, headers });
    }
    if (u.pathname === '/auth/v1/verify') {
      const exp = Math.floor(Date.now() / 1000) + 3600;
      return route.fulfill({ json: { access_token: jwt(BOB.id, BOB.email), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'refresh-bob', user: BOB }, headers });
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
    if (u.pathname.startsWith('/auth/v1/user')) {
      const sub = subOf(req.headers().authorization);
      return route.fulfill({ json: sub === BOB.id ? BOB : USER, headers });
    }
    const m = /^\/rest\/v1\/(documents|runs|api_keys)$/.exec(u.pathname);
    if (m) {
      const table = m[1];
      const user = subOf(req.headers().authorization);
      seen.push({ method: req.method(), table, user });
      const mine = rows[table].filter((r) => r.user_id === user);
      if (req.method() === 'GET') {
        const eq = [...u.searchParams.entries()].filter(([k, v]) => k !== 'select' && k !== 'order' && k !== 'limit' && k !== 'offset' && v.startsWith('eq.'));
        // key_hash is never readable by the browser (0001's column grant).
        const found = mine.filter((r) => eq.every(([k, v]) => String(r[k]) === v.slice(3))).map((r) => {
          const out = { ...r };
          delete out.key_hash;
          return out;
        });
        const single = (req.headers().accept ?? '').includes('vnd.pgrst.object');
        return route.fulfill({ json: single ? found[0] ?? null : found, headers });
      }
      if (req.method() === 'POST') {
        const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>;
        const row: Record<string, unknown> = { id: `${table}-${rows[table].length + 1}`, created_at: new Date().toISOString(), last_used_at: null, revoked_at: null, ...body, user_id: user };
        rows[table].push(row);
        const out = { ...row };
        delete out.key_hash;
        const single = (req.headers().accept ?? '').includes('vnd.pgrst.object');
        return route.fulfill({ status: 201, json: single ? out : [out], headers });
      }
      if (req.method() === 'DELETE') {
        // Row level security: the token's own rows, and the request's eq filters.
        const eq = [...u.searchParams.entries()].filter(([, v]) => v.startsWith('eq.'));
        if (!eq.length && ![...u.searchParams.keys()].length) return route.fulfill({ status: 400, json: { code: '21000', message: 'DELETE requires a WHERE clause' }, headers });
        if (hold.table === table) {
          hold.table = null;
          hold.held();
          await hold.release;
        }
        // The token is read when the request is answered here, as the held request's was when it went out.
        rows[table] = rows[table].filter((r) => !(r.user_id === user && eq.every(([k, v]) => String(r[k]) === v.slice(3))));
        return route.fulfill({ status: 204, headers });
      }
      return route.fulfill({ status: 204, headers });
    }
    return route.fulfill({ status: 200, json: null, headers });
  };
  return { rows, seen, handle, hold };
}

test('AC-63: A signs out and B signs in on the same tab: nothing of A\'s documents, runs or key labels stays, and B\'s key is B\'s', async ({ page }) => {
  const db = fakeSupabase();
  await signIn(page);
  await page.route('https://auth.hintwise.org/**', db.handle);
  await page.route(`${HUB}/**`, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ json: HEALTH, headers: CORS })));
  await page.goto('/');

  // Ann's page: her document and her key.
  await page.locator('details.history summary').click();
  await expect(page.locator('details.history .documents')).toContainText("Ann's report");
  await page.locator('details.keys summary').click();
  await expect(page.locator('details.keys .key-list')).toContainText("Ann's repo key");

  // Ann signs out.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('details.keys')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText("Ann's");

  // Bob signs in on the same tab with an emailed code.
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(BOB.email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  // The panel draws the code box again once the code is sent: fill it only then.
  await expect(page.getByText(`We sent a 6-digit code to ${BOB.email}`)).toBeVisible();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByLabel('Sign-in code')).toHaveValue('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /bob@example\.com/ })).toBeVisible();

  // Bob's page: none of Ann's rows, in any screen or in the page's text.
  await page.locator('details.history summary').click();
  await expect(page.locator('details.history')).toContainText('No documents yet. Check a PDF and save it.');
  await page.locator('details.keys summary').click();
  await expect(page.locator('details.keys .key-list')).toHaveText('No API keys yet.');
  const text = await page.locator('body').innerText();
  expect(text).not.toContain("Ann's");
  // Bob's reads were made with Bob's token only.
  const bobReads = db.seen.filter((s) => s.method === 'GET' && s.user === BOB.id);
  expect(bobReads.map((s) => s.table)).toEqual(expect.arrayContaining(['documents', 'api_keys']));

  // Bob's new key goes in as Bob's; Ann's rows are as they were.
  await page.getByLabel(/Label for a new key/).fill("Bob's key");
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.locator('.new-key input')).toHaveValue(/^hac_[A-Za-z0-9]{32}$/);
  await expect(page.locator('details.keys .key-list')).toContainText("Bob's key");
  expect(db.rows.api_keys.map((r) => [r.label, r.user_id])).toEqual([
    ["Ann's repo key", USER.id],
    ["Bob's key", BOB.id],
  ]);
  const inserted = db.rows.api_keys[1];
  expect(inserted.key_hash).toMatch(/^[0-9a-f]{64}$/);
  expect(String(inserted.prefix)).toHaveLength(8);
});

async function bobSignsIn(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(BOB.email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${BOB.email}`)).toBeVisible();
  await page.getByLabel('Sign-in code').fill('123456');
  await expect(page.getByLabel('Sign-in code')).toHaveValue('123456');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: /bob@example\.com/ })).toBeVisible();
}

test('R6.1-1 and AC-62: Ann\'s "Delete all my data", held on the way while Bob signs in on the tab, deletes nothing of Bob\'s', async ({ page }) => {
  const db = fakeSupabase();
  db.rows.documents.push({ id: 'doc-bob', user_id: BOB.id, name: "Bob's report", keep_text: false, created_at: '2026-11-30T09:30:00Z' });
  db.rows.runs.push({ id: 'run-bob', user_id: BOB.id, document_id: 'doc-bob', created_at: '2026-11-30T09:30:00Z' });
  db.rows.api_keys.push({ id: 'key-bob', user_id: BOB.id, label: "Bob's repo key", prefix: 'hac_Bob1', key_hash: 'b'.repeat(64), created_at: '2026-11-30T09:30:00Z', last_used_at: null, revoked_at: null });
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (db.hold.held = r));
  db.hold.release = new Promise<void>((r) => (release = r));
  db.hold.table = 'api_keys';
  await signIn(page);
  await page.route('https://auth.hintwise.org/**', db.handle);
  await page.route(`${HUB}/**`, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ json: HEALTH, headers: CORS })));
  await page.goto('/');
  const data = page.locator('details.data');
  await data.locator('summary').click();
  await data.getByLabel('Type DELETE to delete all your data').fill('DELETE');
  const del = data.getByRole('button', { name: 'Delete all my data' });
  // Ann's button, kept after her card leaves the page: it is enabled again only once her deleteAll has settled (R6.2-3).
  const annDelete = await del.elementHandle();
  await del.click();
  await held;
  await page.getByRole('button', { name: 'Sign out' }).click();
  await bobSignsIn(page);
  release();
  // The held delete was Ann's and named her; nothing more is sent once the person has changed.
  await expect.poll(() => db.rows.api_keys.map((r) => r.label)).toEqual(["Bob's repo key"]);
  // A condition, not the clock: after deleteAll settles no further step can be sent.
  await expect.poll(() => annDelete!.evaluate((b) => (b as HTMLButtonElement).disabled)).toBe(false);
  const deletes = db.seen.filter((x) => x.method === 'DELETE');
  expect(deletes).toEqual([{ method: 'DELETE', table: 'api_keys', user: USER.id }]);
  expect(db.rows.documents.map((r) => r.id)).toEqual(['doc-ann', 'doc-bob']);
  expect(db.rows.runs.map((r) => r.id)).toEqual(['run-bob']);
  // Bob's page says nothing of Ann's delete.
  await expect(page.locator('main')).not.toContainText('All your documents, runs and API keys are deleted.');
  await expect(page.locator('main')).not.toContainText('stopped when you signed out');
  // R6.2-2: Ann back on this tab (a reload restores her stored session) is told what was and was not deleted.
  await page.reload();
  await expect(page.getByRole('button', { name: /ann@example\.com/ })).toBeVisible();
  await expect(page.locator('details.data')).toHaveAttribute('open', '');
  await expect(page.locator('details.data [role="status"]')).toHaveText(
    'Your last “Delete all my data” stopped when you signed out. Your API keys are deleted; your saved runs and documents are still saved. Delete again below to finish.',
  );
});

test('Manager\'s M6 note 1: with every screen open at 375 px, the page does not scroll sideways', async ({ page }) => {
  const db = fakeSupabase();
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page);
  await page.route('https://auth.hintwise.org/**', db.handle);
  await page.route(`${HUB}/**`, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: CORS }) : r.fulfill({ json: HEALTH, headers: CORS })));
  await page.goto('/');
  for (const c of ['details.history', 'details.keys', 'details.data']) await page.locator(`${c} summary`).click();
  // Every other one too ("What we keep", the how-to), as a person could open them.
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
  await expect(page.locator('pre.workflow')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // The workflow scrolls in its own box, which the keyboard reaches.
  expect(await page.locator('pre.workflow').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await expect(page.locator('pre.workflow')).toHaveAttribute('tabindex', '0');
});

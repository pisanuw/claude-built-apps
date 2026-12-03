import { expect, test, type Page } from '@playwright/test';
import { fakeHub, fakeSupabase, pdf, useFakes } from './fakes';
import { signIn } from './stubs';

/**
 * AC-74: every screen of SPEC section 4 in its loading, empty and error
 * states, with the service answering 503, the network failing, the session
 * ended (401) and the list empty; each state in plain words with a way
 * forward. The built page with the production values, every outside service
 * a fake (e2e/fakes.ts).
 */
// A read that fails on the network is tried 3 times by supabase-js (1, 2 and 4 s apart): give the steps room.
test.describe.configure({ timeout: 90_000 });

const NOT_AVAILABLE = 'The checker is not available yet.';
const SIGN_IN_AGAIN = 'Your session has ended. Sign in again.';
const JWT_EXPIRED = { status: 401, body: { code: 'PGRST303', message: 'JWT expired' } };
const UNAVAILABLE = { status: 503, body: { code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' } };

/** Holds every request of `pattern` until the returned release is called, then lets the fakes answer it. */
async function hold(page: Page, pattern: string) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'OPTIONS') await gate;
    await route.fallback();
  });
  return release;
}

test.describe('Home and Check', () => {
  test('the checker unreachable or answering 503: "not available yet" and "Ask again", which opens the box once it answers', async ({ page }) => {
    await signIn(page);
    const { hub } = await useFakes(page);
    for (const fail of ['network', '503'] as const) {
      if (fail === 'network') hub.health.network = true;
      else hub.health.status = 503;
      await page.goto('/');
      const status = page.locator('#check-area .check-body > [role="status"]');
      await expect(status).toHaveText(NOT_AVAILABLE);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      hub.health.network = false;
      hub.health.status = 200;
      await page.locator('#check-area').getByRole('button', { name: 'Ask again' }).click();
      await expect(page.locator('input[type="file"]')).toBeVisible();
    }
  });

  test('while the health answer is on its way: the loading words', async ({ page }) => {
    await signIn(page);
    await useFakes(page);
    const release = await hold(page, '**/heard-as-check/api/health');
    await page.goto('/');
    await expect(page.locator('#check-area .check-body > [role="status"]')).toHaveText('Asking whether the checker is ready…');
    release();
    await expect(page.locator('input[type="file"]')).toBeVisible();
  });

  test('an upload answered 503 (busy), failing on the network, or 401: the words, and the box ready for another try', async ({ page }) => {
    await signIn(page);
    const { hub } = await useFakes(page);
    await page.goto('/');
    const input = page.locator('input[type="file"]');
    const error = page.locator('.dropzone + .progress + .notice.error');
    const cases: [() => void, string][] = [
      [() => Object.assign(hub.submit, { status: 503, body: { error: 'The checker is busy, try again in a minute.' }, network: false }), 'The checker is busy, try again in a minute.'],
      [() => Object.assign(hub.submit, { status: 202, body: null, network: true }), 'The checker could not be reached. Check your connection and try again.'],
      [() => Object.assign(hub.submit, { status: 401, body: {}, network: false }), 'Your session has ended. Sign in again; your result is still here.'],
    ];
    for (const [set, words] of cases) {
      set();
      await input.setInputFiles(pdf('report.pdf'));
      await expect(error).toHaveText(words);
      await expect(page.locator('#check-status')).toHaveText(words);
      await expect(input).toBeEnabled();
    }
    // The way forward works: the next try goes through.
    Object.assign(hub.submit, { status: 202, body: null, network: false });
    await input.setInputFiles(pdf('report.pdf'));
    await expect(page.locator('#result-heading')).toHaveText('Reading of report.pdf');
    await expect(error).toBeHidden();
  });
});

test('Example: a recorded example that cannot be loaded says so; the other examples still open', async ({ page }) => {
  await useFakes(page);
  await page.route(/\/assets\/no-alt-[^/]*\.js$/, (r) => r.abort('failed'));
  await page.goto('/');
  await page.getByRole('button', { name: 'A figure with no description', exact: true }).click();
  await expect(page.locator('#result-area [role="alert"]')).toHaveText('This example could not be shown.');
  await page.getByRole('button', { name: 'A table tagged with header cells', exact: true }).click();
  await expect(page.locator('#result-heading')).toHaveText('Example: A table tagged with header cells');
});

test('Result: "Save to history" answered 503, failing on the network, or 401 says so and keeps the result', async ({ page }) => {
  await signIn(page);
  const { db } = await useFakes(page);
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles(pdf('report.pdf'));
  const result = page.locator('#result-area .result');
  await expect(result.locator('#result-heading')).toHaveText('Reading of report.pdf');
  await result.getByRole('button', { name: 'Save to history' }).click();
  await result.getByLabel(/Document name/).fill('Report');
  const status = result.locator('.save [role="status"]');
  for (const [fail, words] of [
    [{ table: 'documents', ...UNAVAILABLE }, 'Could not save this run. Try again.'],
    [{ table: 'documents', network: true }, 'Could not save this run. Try again.'],
    [{ table: 'documents', ...JWT_EXPIRED }, 'Your session has ended. Sign in again; your result is still here.'],
  ] as const) {
    db.failures.splice(0, db.failures.length, { ...fail });
    await result.getByRole('button', { name: 'Save', exact: true }).click();
    // supabase-js tries a failed read 3 times (1, 2 and 4 s apart on the network) before the words show.
    await expect(status).toHaveText(words, { timeout: 15_000 });
    await expect(result.locator('#result-heading')).toHaveText('Reading of report.pdf');
  }
  db.failures.splice(0);
  await result.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status).toHaveText('Saved to "Report".');
});

test.describe('Documents, Document, Keys and CI', () => {
  test('empty: the words of section 4', async ({ page }) => {
    await signIn(page);
    await useFakes(page, fakeSupabase({ documents: [{ id: 'd1', user_id: '00000000-0000-4000-8000-0000000000aa', name: 'Empty one', keep_text: false, created_at: '2026-11-30T09:00:00Z' }] }));
    await page.goto('/');
    const history = page.locator('details.history');
    await history.locator('summary').click();
    await expect(history.locator('.documents')).toContainText('Empty one');
    await expect(history.locator('.documents')).toContainText('No runs yet. Check a PDF and save it here.');
    await history.getByRole('button', { name: 'Empty one', exact: true }).click();
    await expect(history.locator('.document')).toContainText('No runs yet. Check a PDF and save it here.');
    const keys = page.locator('details.keys');
    await keys.locator('summary').click();
    await expect(keys.locator('.key-list')).toHaveText('No API keys yet.');
  });

  test('no documents at all: "No documents yet. Check a PDF and save it."', async ({ page }) => {
    await signIn(page);
    await useFakes(page);
    await page.goto('/');
    await page.locator('details.history summary').click();
    await expect(page.locator('details.history')).toContainText('No documents yet. Check a PDF and save it.');
  });

  test('loading: the placeholders while the lists are on their way', async ({ page }) => {
    await signIn(page);
    await useFakes(page, fakeSupabase({ documents: [{ id: 'd1', user_id: '00000000-0000-4000-8000-0000000000aa', name: 'One', keep_text: false, created_at: '2026-11-30T09:00:00Z' }] }));
    const docs = await hold(page, '**/rest/v1/documents?**');
    const keysGate = await hold(page, '**/rest/v1/api_keys?**');
    await page.goto('/');
    await page.locator('details.history summary').click();
    await expect(page.locator('details.history [role="status"]')).toHaveText('Loading your documents…');
    await page.locator('details.keys summary').click();
    await expect(page.locator('details.keys .key-list')).toHaveText('Loading your API keys…');
    docs();
    keysGate();
    await expect(page.locator('details.history .documents')).toContainText('One');
    const runs = await hold(page, '**/rest/v1/runs?**document_id=eq.d1**order=seq.desc**offset=**');
    await page.locator('details.history').getByRole('button', { name: 'One', exact: true }).click();
    await expect(page.locator('details.history .document [role="status"]')).toHaveText('Loading runs…');
    runs();
    await expect(page.locator('details.history .document')).toContainText('No runs yet.');
  });

  for (const [name, fail, words, retry] of [
    ['503', UNAVAILABLE, null, true],
    ['the network failing', { network: true }, null, true],
    ['401 (the session ended)', JWT_EXPIRED, SIGN_IN_AGAIN, false],
  ] as const) {
    test(`answered ${name}: the words, and ${retry ? '"Try again", which loads the list' : 'no button: signing in again is the way'}`, async ({ page }) => {
      await signIn(page);
      const db = fakeSupabase({
        documents: [{ id: 'd1', user_id: '00000000-0000-4000-8000-0000000000aa', name: 'One', keep_text: false, created_at: '2026-11-30T09:00:00Z' }],
        api_keys: [{ id: 'k1', user_id: '00000000-0000-4000-8000-0000000000aa', label: 'repo key', prefix: 'hac_Abc1', key_hash: 'a'.repeat(64), created_at: '2026-11-30T09:00:00Z', last_used_at: null, revoked_at: null }],
      });
      await useFakes(page, db);
      // The documents are read at sign-in (D-155): their failure is in place before the page loads.
      db.failures.push({ table: 'documents', method: 'GET', ...fail });
      await page.goto('/');
      // `read`: the table "Try again" reads; `summary`: the card's summary; `rests`: where the focus is once the list is drawn.
      type Where = { read: string; summary: ReturnType<Page['locator']>; rests: ReturnType<Page['locator']> };
      const check = async (box: ReturnType<Page['locator']>, open: () => Promise<void>, general: string, ok: string, { read, summary, rests }: Where) => {
        await open();
        await expect(box.locator('[role="alert"]')).toHaveText(words ?? general, { timeout: 15_000 });
        const again = box.getByRole('button', { name: 'Try again' });
        if (!retry) {
          await expect(again).toHaveCount(0);
          return;
        }
        db.failures.splice(0);
        // The retry's read is held until the focus is checked: once the answer is in, a document's runs move the
        // focus on to the document's heading, so a quick answer left no summary focused to see (acceptance/m7.md).
        const answer = await hold(page, `**/rest/v1/${read}?**`);
        await again.click();
        // R7.1-2: while the list loads again, the focus is on the card (its summary), not the page's body.
        await expect(summary).toBeFocused();
        answer();
        await expect(box).toContainText(ok);
        await expect(rests).toBeFocused();
      };
      const documents = page.locator('details.history > summary');
      await check(page.locator('details.history'), () => page.locator('details.history summary').click(), 'Could not load your documents. Try again.', 'One', { read: 'documents', summary: documents, rests: documents });
      if (retry) {
        db.failures.push({ table: 'runs', method: 'GET', ...fail });
        const opened = page.locator('details.history .document');
        await check(opened, () => page.locator('details.history').getByRole('button', { name: 'One', exact: true }).click(), 'Could not load your documents. Try again.', 'No runs yet.', { read: 'runs', summary: documents, rests: opened.getByRole('heading', { name: 'One', level: 3 }) });
      }
      db.failures.push({ table: 'api_keys', method: 'GET', ...fail });
      const keys = page.locator('details.keys > summary');
      await check(page.locator('details.keys .key-list'), () => page.locator('details.keys summary').click(), 'Could not load your API keys. Try again.', 'repo key: hac_Abc1', { read: 'api_keys', summary: keys, rests: keys });
    });
  }
});

test('Settings: export and "Delete all my data" answered 503, failing on the network, or 401 say so; nothing is claimed done', async ({ page }) => {
  await signIn(page);
  const { db } = await useFakes(page, fakeSupabase({ documents: [{ id: 'd1', user_id: '00000000-0000-4000-8000-0000000000aa', name: 'One', keep_text: false, created_at: '2026-11-30T09:00:00Z' }] }), fakeHub());
  await page.goto('/');
  const data = page.locator('details.data');
  await data.locator('summary').click();
  const status = data.locator('[role="status"]');
  for (const [fail, exportWords, deleteWords] of [
    [UNAVAILABLE, 'Could not export your data. Try again.', 'Could not delete your data. Try again.'],
    [{ network: true }, 'Could not export your data. Try again.', 'Could not delete your data. Try again.'],
    [JWT_EXPIRED, SIGN_IN_AGAIN, SIGN_IN_AGAIN],
  ] as const) {
    db.failures.splice(0);
    db.failures.push({ table: 'documents', method: 'GET', ...fail }, { table: 'api_keys', method: 'DELETE', ...fail });
    await data.getByRole('button', { name: 'Export my data' }).click();
    await expect(status).toHaveText(exportWords, { timeout: 15_000 });
    await data.getByLabel('Type DELETE to delete all your data').fill('DELETE');
    await data.getByRole('button', { name: 'Delete all my data' }).click();
    await expect(status).toHaveText(deleteWords, { timeout: 15_000 });
    await expect(data.getByRole('button', { name: 'Delete all my data' })).toBeEnabled();
  }
  expect(db.rows.documents).toHaveLength(1);
});

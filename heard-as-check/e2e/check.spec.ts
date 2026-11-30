import { expect, test } from '@playwright/test';
import { auth, capture, CORS, HEALTH, signIn } from './stubs';

/**
 * The Check screen against stubs of the capture mount, on the build with the
 * production values (the page's own origin served by `vite preview`):
 * - AC-13: the upload box only for payloadVersion 1, and the raw reading of
 *   basic.pdf with "pdf.js <version> in Chromium <version>";
 * - AC-36: the stage words (uploading, reading, validating) and then the
 *   done sentence in one polite live region, read in order through
 *   Playwright's ARIA snapshot, each step held until the test has read it;
 * - AC-35: a transcript of more than 5000 lines is cut, each line shows its
 *   page, and "Copy transcript" puts the shown text on a stubbed clipboard.
 */
const HUB = 'https://backend-hub-wk2e.onrender.com/heard-as-check';

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await page.route('https://auth.hintwise.org/**', auth);
});

test('AC-13: another payload version: "The checker is not available yet." and no upload box', async ({ page }) => {
  await page.route(`${HUB}/api/health`, (r) => r.fulfill({ json: { ...HEALTH, payloadVersion: 2 }, headers: CORS }));
  await page.goto('/');
  await expect(page.locator('#check-area').getByRole('status')).toHaveText('The checker is not available yet.');
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
});

test('AC-13 and AC-36: the stages in a polite live region, in order, then the reading of basic.pdf', async ({ page }) => {
  let stage: 'reading' | 'validating' | 'done' = 'reading';
  let releaseUpload: () => void = () => {};
  const uploadHeld = new Promise<void>((r) => (releaseUpload = r));
  await page.route(`${HUB}/**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (path.endsWith('/api/health')) return route.fulfill({ json: HEALTH, headers: CORS });
    if (path.endsWith('/api/jobs') && req.method() === 'POST') {
      expect(req.headers().authorization).toMatch(/^Bearer /);
      await uploadHeld;
      return route.fulfill({ status: 202, json: { id: 'b'.repeat(32), status: 'running' }, headers: CORS });
    }
    if (path.endsWith('/result')) return route.fulfill({ body: capture('basic'), contentType: 'application/json', headers: CORS });
    return route.fulfill({ json: { id: 'b'.repeat(32), status: stage === 'done' ? 'done' : 'running', stage: stage === 'done' ? null : stage, failure: null }, headers: CORS });
  });
  await page.goto('/');
  const live = page.locator('#check-status');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  // Manager's minor (acceptance/m3.md): before any check the progress row, with "Cancel", is not shown.
  const cancel = page.locator('.progress').getByRole('button', { name: 'Cancel', exact: true });
  await expect(page.locator('input[type="file"]')).toBeVisible();
  await expect(cancel).toBeHidden();
  await page.locator('input[type="file"]').setInputFiles({ name: 'basic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  const heard: string[] = [];
  const read = async (words: string) => {
    await expect(live).toMatchAriaSnapshot(`- paragraph: ${words}`);
    heard.push((await live.ariaSnapshot()).replace(/^- paragraph: /, ''));
  };
  await read('Uploading the file.');
  // While a check runs, "Cancel" is there.
  await expect(cancel).toBeVisible();
  releaseUpload();
  await read('Reading the file with pdf.js in Chromium.');
  stage = 'validating';
  await read('Validating the file with veraPDF.');
  stage = 'done';
  // The verdict follows the last stage in the same region (AC-36, AC-52).
  await read('The check is done. The reading is shown below. Passes the validator, reads as intended.');
  expect(heard).toEqual(['Uploading the file.', 'Reading the file with pdf.js in Chromium.', 'Validating the file with veraPDF.', 'The check is done. The reading is shown below. Passes the validator, reads as intended.']);
  // The counter is shown but not announced.
  const result = page.locator('.result');
  await expect(result.locator('.viewer')).toHaveText('pdf.js 6.5.438 in Chromium 158.0.8127.36');
  await expect(result.locator('.transcript li').nth(2)).toHaveText(/p\. 1\s*heading level 1/);
  await expect(result.locator('.transcript-note')).toContainText('On this viewer pair no tag is heard with its text');
  await expect(page.locator('#result-heading')).toBeFocused();
  await expect(cancel).toBeHidden();
});

test('AC-35: more than 5000 lines are cut, each line shows its page, and Copy transcript copies the shown text', async ({ page }) => {
  // A result whose text layer holds 6000 blocks on one page.
  const base = JSON.parse(capture('basic')) as Record<string, unknown>;
  const heard: unknown[] = [{ p: 1, i: 'root', r: 'RootWebArea', c: Array.from({ length: 6000 }, (_, k) => `b${k}`) }];
  for (let k = 0; k < 6000; k++) heard.push({ p: 1, i: `b${k}`, r: 'generic', c: [`s${k}`] }, { p: 1, i: `s${k}`, r: 'StaticText', n: `line ${k}`, c: [] });
  const long = JSON.stringify({ ...base, heard, structTrees: [], runs: [] });
  await page.route(`${HUB}/**`, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (path.endsWith('/api/health')) return route.fulfill({ json: HEALTH, headers: CORS });
    if (req.method() === 'POST') return route.fulfill({ status: 202, json: { id: 'c'.repeat(32) }, headers: CORS });
    if (path.endsWith('/result')) return route.fulfill({ body: long, contentType: 'application/json', headers: CORS });
    return route.fulfill({ json: { id: 'c'.repeat(32), status: 'done', stage: null, failure: null }, headers: CORS });
  });
  await page.addInitScript(() => {
    (window as unknown as { __copied: string[] }).__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (window as unknown as { __copied: string[] }).__copied.push(t) }, configurable: true });
  });
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  const result = page.locator('.result');
  await expect(result.locator('.cut')).toHaveText('Transcript cut after 5000 lines of 6003.');
  await expect(result.locator('.transcript li')).toHaveCount(5000);
  await expect(result.locator('.transcript li').last()).toHaveText(/p\. 1\s*line 4996/);
  await result.getByRole('button', { name: 'Copy transcript', exact: true }).click();
  await expect(result.locator('.copy-status')).toHaveText('Copied.');
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toHaveLength(1);
  const lines = copied[0].trimEnd().split('\n');
  expect(lines).toHaveLength(5001);
  expect(lines[0]).toBe('p. 1  Language in the structure tree: none');
  expect(lines[4999]).toBe('p. 1  line 4996');
  expect(lines[5000]).toBe('Transcript cut after 5000 lines of 6003.');
});

test('a failed check shows the mount\'s words in the live region and keeps the box', async ({ page }) => {
  await page.route(`${HUB}/**`, (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (new URL(req.url()).pathname.endsWith('/api/health')) return route.fulfill({ json: HEALTH, headers: CORS });
    return route.fulfill({ status: 503, json: { error: 'The checker is busy, try again in a minute.', reason: 'busy' }, headers: { ...CORS, 'retry-after': '60' } });
  });
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({ name: 'basic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n') });
  await expect(page.locator('#check-status')).toHaveText('The checker is busy, try again in a minute.');
  await expect(page.locator('input[type="file"]')).toBeEnabled();
});

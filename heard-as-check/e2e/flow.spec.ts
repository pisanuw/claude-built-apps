import { expect, test, type Page } from '@playwright/test';
import { ANN, emailCodeSignIn, fakeHub, fakeSupabase, pdf, useFakes } from './fakes';

/**
 * AC-78: the main flow of SPEC section 4 on the built page (`vite preview`
 * of the build with the production values), every outside service a fake:
 * the recorded example, sign-in with an emailed code, upload, the result,
 * Differences, veraPDF beside it, save, a second run, compare, an API key,
 * the sample workflow and the export.
 */
async function check(page: Page, name: string) {
  await page.locator('input[type="file"]').setInputFiles(pdf(name));
  await expect(page.locator('#check-status')).toHaveText(/^The check is done\. The reading is shown below\./);
  await expect(page.locator('#result-heading')).toHaveText(`Reading of ${name}`);
}

test('AC-78: example, sign-in, upload, result, diff, veraPDF, save, a second run, compare, a key and the export', async ({ page }) => {
  const db = fakeSupabase();
  const hub = fakeHub(['good-table', 'no-alt']);
  await useFakes(page, db, hub);
  await page.addInitScript(() => {
    (window as unknown as { __copied: string[] }).__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (window as unknown as { __copied: string[] }).__copied.push(t) }, configurable: true });
  });
  await page.goto('/');

  // A visitor opens a recorded example.
  await page.getByRole('button', { name: 'A figure with no description', exact: true }).click();
  await expect(page.locator('#result-heading')).toHaveText('Example: A figure with no description');
  await expect(page.locator('.result .viewer')).toHaveText(/^Recorded on \d{4}-\d{2}-\d{2} with pdf\.js /);
  expect(hub.uploads).toHaveLength(0);

  // Sign in (a fake): the emailed code.
  await emailCodeSignIn(page, ANN.email);
  await expect(page.locator('.dropzone')).toContainText('Drop a tagged PDF here (up to 10 MB).');

  // Upload; the result; Differences; veraPDF beside it.
  await check(page, 'annual-report.pdf');
  expect(hub.uploads[0].auth).toMatch(/^Bearer /);
  const result = page.locator('#result-area .result');
  await expect(result.locator('.verdict')).toHaveText('Verdict: Passes the validator, reads as intended');
  await expect(result.locator('.transcript li').first()).toContainText('Language in the structure tree');
  await result.getByRole('tab', { name: 'Differences', exact: true }).click();
  await expect(result.locator('#panel-differences > p.notice')).toHaveText('No differences found. This does not mean a listener hears the file as intended: see Not covered.');
  await result.getByRole('tab', { name: 'veraPDF', exact: true }).click();
  await expect(result.locator('#panel-verapdf')).toContainText('veraPDF');
  await expect(result.locator('#panel-verapdf')).toContainText('PDF/UA');

  // Save as a named document.
  await result.getByRole('button', { name: 'Save to history' }).click();
  await result.getByLabel(/Document name/).fill('Annual report');
  await result.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(result.locator('.save [role="status"]')).toHaveText('Saved to "Annual report".');

  // The next version of the file: a second run, with a fault, saved to the same document.
  await check(page, 'annual-report.pdf');
  await expect(result.locator('.verdict')).toHaveText('Verdict: Fails the validator and the reading');
  await result.getByRole('tab', { name: 'Differences (1)', exact: true }).click();
  await expect(result.locator('#panel-differences')).toContainText('Figure with no description (error), page 1');
  await result.getByRole('button', { name: 'Save to history' }).click();
  await result.getByLabel(/Document name/).fill('Annual report');
  await result.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(result.locator('.save [role="status"]')).toHaveText('Saved to "Annual report".');
  expect(db.rows.documents.map((d) => d.name)).toEqual(['Annual report']);
  expect(db.rows.runs).toHaveLength(2);

  // Compare the two runs.
  const history = page.locator('details.history');
  await history.locator('summary').click();
  await history.getByRole('button', { name: 'Annual report', exact: true }).click();
  await expect(history.locator('.runs > li')).toHaveCount(2);
  for (const box of await history.locator('.compare-pick').all()) await box.check();
  await history.getByRole('button', { name: 'Compare the two chosen runs' }).click();
  const cmp = history.locator('.comparison');
  await expect(cmp.locator('h5').first()).toHaveText('New (1)');
  await expect(cmp).toContainText('Figure with no description (error), page 1');
  await expect(cmp.locator('h5').nth(1)).toHaveText('Fixed (0)');

  // An API key for CI, shown once; the sample workflow copied.
  const keys = page.locator('details.keys');
  await keys.locator('summary').click();
  await expect(keys.locator('.key-list')).toHaveText('No API keys yet.');
  await keys.getByLabel(/Label for a new key/).fill('docs-site repo');
  await keys.getByRole('button', { name: 'Create key' }).click();
  await expect(keys.locator('.new-key input')).toHaveValue(/^hac_[A-Za-z0-9]{32}$/);
  await expect(keys.locator('.key-list')).toContainText('docs-site repo: hac_');
  await keys.getByRole('button', { name: 'Copy workflow' }).click();
  await expect(keys.locator('.ci-howto [role="status"]')).toHaveText('Copied.');
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied[0]).toContain('HEARD_AS_CHECK_KEY');
  await keys.getByRole('button', { name: 'I have copied it' }).click();
  await expect(keys.locator('.new-key input')).toHaveCount(0);

  // Export: one JSON file with the document, its two runs and the key's label and dates.
  const data = page.locator('details.data');
  await data.locator('summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), data.getByRole('button', { name: 'Export my data' }).click()]);
  expect(download.suggestedFilename()).toBe('heard-as-check-data.json');
  const file = JSON.parse(Buffer.concat((await (await download.createReadStream()).toArray()) as Buffer[]).toString('utf8')) as { documents: unknown[]; runs: unknown[]; apiKeys: { label: string }[] };
  expect(file.documents).toHaveLength(1);
  expect(file.runs).toHaveLength(2);
  expect(file.apiKeys.map((k) => k.label)).toEqual(['docs-site repo']);
  expect(JSON.stringify(file)).not.toMatch(/hac_[A-Za-z0-9]{32}|key_hash/);
  await expect(data.locator('[role="status"]')).toHaveText('Exported 1 document, 2 runs and 1 API key to heard-as-check-data.json.');
});

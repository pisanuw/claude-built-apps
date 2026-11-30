import { expect, test, type Request } from '@playwright/test';

// The main-flow walkthrough (AC-78 grows it milestone by milestone). It runs
// against `vite preview` built without Supabase values (playwright.config.ts),
// so the page is in preview mode and reaches no network.
test('the page renders the promise and the Simulated line', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Heard-As Check' })).toBeVisible();
  await expect(page.getByText('Simulated from pdf.js in Chromium; evaluation, not certification.')).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark mode' }).or(page.getByRole('button', { name: 'Switch to light mode' })).click();
});

// AC-27: a visitor opens each recorded example; the page shows the result
// screen, "Recorded on <date> with pdf.js <version> in Chromium <version>"
// and the Transcript tab's note, and makes no request to the capture
// service (every request is recorded: only the page's own origin is asked).
test('AC-27: the three recorded examples, with no request to the capture service', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).origin;
  const asked: string[] = [];
  page.on('request', (r: Request) => {
    const u = new URL(r.url());
    if (u.protocol === 'http:' || u.protocol === 'https:') asked.push(u.origin);
  });
  await page.goto('/');
  const examples = page.getByRole('region', { name: 'See an example' });
  for (const title of ['A table tagged with header cells', 'Hebrew stored in visual order, with no ActualText', 'A figure with no description']) {
    await examples.getByRole('button', { name: title, exact: true }).click();
    const result = page.locator('#result-area .result');
    await expect(result.locator('#result-heading')).toHaveText(`Example: ${title}`);
    await expect(result.locator('.viewer')).toHaveText(/^Recorded on \d{4}-\d{2}-\d{2} with pdf\.js 6\.5\.438 in Chromium 158\.0\.8127\.36$/);
    await expect(result.getByRole('tabpanel', { name: 'Transcript' }).locator('.transcript-note')).toHaveText(
      'On this viewer pair no tag is heard with its text: headings, list items and table cells are announced first, and their words follow as plain text. This is how the viewer reads the file, not a fault in it.',
    );
    await expect(result.locator('.transcript li').first()).toContainText('Language in the structure tree');
  }
  await expect(page.locator('#result-area .transcript')).toContainText('figure, no description');
  expect([...new Set(asked)]).toEqual([own]);
});

// AC-34 and AC-35 on an example: the two downloads, and Copy transcript with a clipboard stub.
test('AC-34 and AC-35: Download report gives two files; Copy transcript copies the shown lines', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __copied: string[] }).__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void (window as unknown as { __copied: string[] }).__copied.push(t) }, configurable: true });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'A table tagged with header cells', exact: true }).click();
  const result = page.locator('#result-area .result');
  await result.locator('summary', { hasText: 'Download report' }).click();
  for (const [link, name] of [['JSON file: good-table.heard-as.json', 'good-table.heard-as.json'], ['Markdown file: good-table.heard-as.md', 'good-table.heard-as.md']]) {
    const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('link', { name: link, exact: true }).click()]);
    expect(download.suggestedFilename()).toBe(name);
    const body = await (await download.createReadStream()).toArray();
    const text = Buffer.concat(body as Buffer[]).toString('utf8');
    expect(text).toContain('pdf.js 6.5.438 in Chromium 158.0.8127.36');
    expect(text).toContain('Simulated from pdf.js in Chromium; evaluation, not certification.');
    if (name.endsWith('.json')) expect(JSON.parse(text)).toMatchObject({ schema: 1, file: { name: 'good-table.pdf' }, recordedAt: expect.any(String) });
  }
  await result.getByRole('button', { name: 'Copy transcript', exact: true }).click();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  const shown = await result.locator('.transcript li').evaluateAll((lis) => lis.map((li) => `${li.querySelector('.page')?.textContent}  ${li.querySelector('.line')?.textContent}`));
  expect(copied).toEqual([`${shown.join('\n')}\n`]);
});

// AC-49: the Differences tab of an example, reached and read by keyboard alone: the result's heading takes focus,
// Tab reaches the selected tab, the arrow key selects Differences, and Tab enters its panel.
test('AC-49: the Differences tab by keyboard alone, with its two labelled groups', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'A figure with no description', exact: true }).focus();
  await page.keyboard.press('Enter');
  const result = page.locator('#result-area .result');
  await expect(result.locator('#result-heading')).toBeFocused();
  for (let i = 0; i < 6 && !(await result.locator('#tab-transcript').evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(result.locator('#tab-transcript')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  const tab = result.getByRole('tab', { name: 'Differences (1)', exact: true });
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(result.locator('#panel-transcript')).toBeHidden();
  await page.keyboard.press('Tab');
  const panel = result.getByRole('tabpanel', { name: 'Differences (1)' });
  await expect(panel).toBeFocused();
  await expect(panel.getByRole('region', { name: 'File faults (1)' }).locator('.fault-head')).toHaveText('Figure with no description (error), page 1');
  await expect(panel.getByRole('region', { name: 'File faults (1)' }).locator('dd').first()).toHaveText('figure, no description');
  await expect(panel.getByRole('region', { name: 'Reading differences (0)' })).toContainText('None found.');
  // The Hebrew example: a warning, said in words; no sentence says the line is read backwards (AC-50).
  await page.getByRole('button', { name: 'Hebrew stored in visual order, with no ActualText', exact: true }).click();
  await result.getByRole('tab', { name: 'Differences (1)', exact: true }).click();
  await expect(result.locator('#panel-differences .fault-group:not(.quirks) .fault-head')).toHaveText('Right-to-left text stored reversed (warning), page 1');
  await expect(result.locator('#panel-differences')).not.toContainText(/backward/i);
  // The table example: nothing found, in the words of section 4.
  await page.getByRole('button', { name: 'A table tagged with header cells', exact: true }).click();
  await result.getByRole('tab', { name: 'Differences', exact: true }).click();
  await expect(result.locator('#panel-differences > p.notice')).toHaveText('No differences found. This does not mean a listener hears the file as intended: see Not covered.');
});

// AC-51 to AC-53, AC-55, AC-56 on the recorded examples, in a real browser: the verdict with its warning listed, the
// veraPDF tab, the viewer quirks set apart, and the Not covered panel reached by keyboard; nothing sideways at 375 px.
test('AC-51 to AC-56: the verdict, veraPDF, the viewer quirks and Not covered on the examples', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const result = page.locator('#result-area .result');
  await page.getByRole('button', { name: 'Hebrew stored in visual order, with no ActualText', exact: true }).click();
  await expect(result.locator('.verdict')).toHaveText('Verdict: Passes the validator, reads as intended');
  await expect(result.locator('.warnings li')).toHaveText(['Warning: Right-to-left text stored reversed, page 1']);
  await result.getByRole('tab', { name: 'Differences (1)', exact: true }).click();
  await expect(result.getByRole('region', { name: 'Viewer quirks (not counted against your file) (1)' })).toContainText('No tag is heard with its text: 4 elements, first on page 1');
  await page.getByRole('button', { name: 'A figure with no description', exact: true }).click();
  await expect(result.locator('.verdict')).toHaveText('Verdict: Fails the validator and the reading');
  const vera = result.getByRole('tab', { name: 'veraPDF', exact: true });
  await vera.focus();
  await page.keyboard.press('Enter');
  await expect(result.locator('#panel-verapdf')).toContainText('1 rule of the profile failed');
  await expect(result.locator('#panel-verapdf .clauses li')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  const nc = result.getByRole('tab', { name: 'Not covered', exact: true });
  await expect(nc).toBeFocused();
  await expect(result.locator('#panel-not-covered li').first()).toContainText('Acrobat');
  await expect(result.locator('#panel-not-covered')).toContainText('mozilla/pdf.js#22597');
  await expect(result.locator('#panel-not-covered')).not.toContainText(/\b(compliant|conformant|certified)\b/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

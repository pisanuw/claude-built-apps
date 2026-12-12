import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { MONOREPO, NOT_IN_MIRROR } from './monorepo';
import { openStartFrom, pickSample } from './start-from';

/**
 * The main flow of milestone 1 on `vite preview` (no Supabase values, so no
 * sign-in and no network): AC-11 (pick a sample, "Make bricks" within 5
 * seconds, the downloads equal the golden files, no request leaves the page),
 * AC-12 (the drawn colours change with the theme), AC-13 (the states and the
 * pair of model and tiling) and AC-16 (the deploy's footer below the app at
 * 375 and 1280 px).
 */

const golden = (f: string) => fs.readFileSync(`test/golden/${f}`, 'utf8');
const make = (page: Page) => page.getByRole('button', { name: 'Make bricks', exact: true });

async function downloaded(page: Page, name: string): Promise<{ file: string; text: string }> {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()]);
  const p = await d.path();
  return { file: d.suggestedFilename(), text: fs.readFileSync(p, 'utf8') };
}

test('AC-11: a visitor picks a sample, makes bricks within 5 seconds, reads the parts and downloads both files; nothing leaves the page', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  // CR-5, from M7: "Start from" is one pull-down, closed by default (AC-84).
  await expect(page.getByRole('heading', { name: 'Start from' })).toBeVisible();
  await expect(page.locator('#start-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.promise')).toContainText('No sign-in needed.');
  await expect(page.locator('#layer-text')).toHaveValue('');
  await expect(make(page)).toBeDisabled();
  await expect(page.locator('#model-status')).toHaveText('Pick a sample, open a file or draw a shape to start.');
  await expect(page.locator('#results-status')).toHaveText('No bricks yet. Press Make bricks.');
  await openStartFrom(page);
  for (const name of ['Pyramid', 'Arch', 'Mushroom', 'Tower with a window', 'Floating bit', 'Letter F', 'Open a .vox file', 'Open a picture', 'Draw']) await expect(page.locator('#start-list').getByRole('button', { name, exact: true })).toBeVisible();

  await pickSample(page, 'Pyramid');
  await expect(page.locator('#layer-text')).toHaveValue(fs.readFileSync('src/samples/pyramid.txt', 'utf8'));
  await expect(page.locator('#model-status')).toHaveText('8 wide, 8 deep, 4 layers, 120 cells');
  // From M2 the pick makes the bricks (AC-81); "Make bricks" makes them again.
  await expect(page.locator('#results-status')).toHaveText('Pyramid: made 10 bricks. Holds together.');
  const started = Date.now();
  await make(page).click();
  await expect(page.locator('#results-status')).toHaveText('Made 10 bricks. Holds together.', { timeout: 5000 });
  expect(Date.now() - started).toBeLessThan(5000);
  await expect(page.locator('#results-status')).toHaveText('Made 10 bricks. Holds together.');
  await expect(page.getByRole('img', { name: /^Layer 1 of 4/ })).toBeVisible();
  await expect(page.locator('table.parts tbody tr')).toHaveCount(4);

  const ldr = await downloaded(page, 'LDraw file');
  expect(ldr.file).toBe('Pyramid.ldr');
  expect(ldr.text).toBe(golden('pyramid.ldr'));
  const csv = await downloaded(page, 'Parts list (CSV)');
  expect(csv.file).toBe('Pyramid-parts.csv');
  expect(csv.text).toBe(golden('pyramid-parts.csv'));
  // The list in the page has the CSV's rows.
  const shown = await page.locator('table.parts tbody tr').evaluateAll((rows) => rows.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent).join(',')));
  expect(shown).toEqual(csv.text.trim().split('\r\n').slice(1));

  // Every request went to the page's own origin (SPEC section 6; the preview has no sign-in).
  const origin = new URL(baseURL!).origin;
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('AC-12: the layer view moves by its controls and keys, and its drawn colours change with the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await pickSample(page, 'Letter F');
  await make(page).click();
  const canvas = page.locator('.layer-view canvas');
  await expect(canvas).toBeVisible();
  await expect(page.locator('.layer-line')).toHaveText('Layer 1 of 4: 3 bricks');
  await page.locator('.layer-view').getByRole('button', { name: 'Layer up', exact: true }).click();
  await expect(page.locator('.layer-line')).toHaveText('Layer 2 of 4: 1 brick');
  await canvas.focus();
  await page.keyboard.press('PageUp');
  await expect(page.locator('.layer-line')).toHaveText('Layer 3 of 4: 1 brick');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  await expect(page.locator('.layer-line')).toHaveText('Layer 1 of 4: 3 bricks');
  await page.locator('.layer-view input[type="range"]').fill('4');
  await expect(page.locator('.layer-line')).toHaveText('Layer 4 of 4: 1 brick');

  // The background pixel and the outline of a brick, before and after the switch.
  const pixel = (x: number, y: number) =>
    canvas.evaluate((c: HTMLCanvasElement, [px, py]) => [...c.getContext('2d')!.getImageData(px, py, 1, 1).data].slice(0, 3).join(','), [x, y] as [number, number]);
  const bgLight = await pixel(1, 1);
  await page.locator('header hw-theme-toggle').locator('button').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  await expect.poll(() => pixel(1, 1)).not.toBe(bgLight);
  const bgDark = await pixel(1, 1);
  const token = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)).join(',');
  expect(bgDark).toBe(hex(await token('--canvas-bg')));
  await page.locator('header hw-theme-toggle').locator('button').click();
  await expect.poll(() => pixel(1, 1)).toBe(bgLight);
});

test('AC-13: an error keeps the model and the typed text; typing clears the bricks, the parts and the downloads; another sample replaces them (AC-81)', async ({ page }) => {
  await page.goto('/');
  await pickSample(page, 'Arch');
  await make(page).click();
  await page.getByRole('tab', { name: 'Parts', exact: true }).click();
  await expect(page.locator('table.parts')).toBeVisible();
  // Typing clears the result.
  await page.locator('#layer-text').press('End');
  await page.locator('#layer-text').pressSequentially('\n# a note');
  await expect(page.locator('table.parts')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'LDraw file' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Parts list (CSV)' })).toHaveCount(0);
  await expect(page.locator('#results-status')).toHaveText('No bricks yet. Press Make bricks.');
  // Bricks again, then another sample replaces them with its own (AC-81 amends AC-13's sample clause from M2).
  await make(page).click();
  await page.getByRole('tab', { name: 'Parts', exact: true }).click();
  await expect(page.locator('table.parts')).toBeVisible();
  await pickSample(page, 'Mushroom');
  await expect(page.locator('#results-status')).toHaveText('Mushroom: made 14 bricks. Holds, with notes.');
  await expect(page.locator('table.parts tfoot td')).toHaveText('14');
  await expect(page.locator('.layer-line')).toHaveText(/^Layer 1 of 5: /);
  // An error: the line number, the sentence, "Your current model is unchanged.", and the box keeps what was typed.
  const typed = 'layer 0\n11\n1z\n';
  await page.locator('#layer-text').fill(typed);
  await expect(page.locator('#model-status')).toHaveText('Line 3: "z" is not a colour. Use . for an empty cell, and 1 to 9 or a to g for a colour. Your current model is unchanged.');
  await expect(page.locator('#layer-text')).toHaveValue(typed);
  await expect(make(page)).toBeDisabled();
});

for (const width of [375, 1280]) {
  test(`AC-16: the deploy's footer sits below the app at ${width} px`, async ({ page, context, baseURL }) => {
    test.skip(!MONOREPO, NOT_IN_MIRROR);
    const { footerHtml } = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { footerHtml: (app: string) => string };
    await context.route(`${baseURL}/`, async (route) => {
      const r = await route.fetch();
      const html = (await r.text()).replace('</body>', `${footerHtml('brick-by-constraint')}</body>`);
      await route.fulfill({ response: r, body: html });
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await pickSample(page, 'Pyramid');
    await make(page).click();
    await page.getByRole('tab', { name: 'Parts', exact: true }).click();
    await expect(page.locator('table.parts')).toBeVisible();
    const footer = page.locator('site-footer');
    await expect(footer).toHaveCount(1);
    const [app, foot] = await Promise.all([page.locator('#app').boundingBox(), footer.boundingBox()]);
    expect(foot!.y).toBeGreaterThanOrEqual(app!.y + app!.height - 1);
    // No sideways scroll at this width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

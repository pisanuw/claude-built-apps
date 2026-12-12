import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { improve } from '../src/core/improve';
import { parseLayerText } from '../src/core/layer-text';
import { brickText, tileGreedy } from '../src/core/tiling';

/**
 * AC-47: the same model, tiling, seed and effort give the same layout, by
 * SHA-256, in Node and in the page's Web Worker. This file is the step every
 * engine runs: Chromium always, Firefox and WebKit in CI (playwright.config.ts,
 * D-60). The fixture is Mushroom, from the greedy tiler, seed 1, Quick (the
 * same as test/m4-core.test.ts's golden hash), and the wall of AC-48 from its
 * twenty aligned 1x2 bricks, seed 7, Normal.
 */

const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const status = (page: import('@playwright/test').Page) => page.locator('#results-status');

/** Runs "Improve the layout" with this seed and effort, and returns the layout the page then holds (its draft). */
async function improveOnPage(page: import('@playwright/test').Page, seed: number, effort: string): Promise<string> {
  await page.locator('#improve-effort').selectOption(effort);
  await page.locator('#improve-seed').fill(String(seed));
  await page.getByRole('button', { name: 'Improve the layout', exact: true }).click();
  await expect(status(page)).toHaveText(/^(Bricks|No better layout)/, { timeout: 60_000 });
  return page.evaluate(() => JSON.parse(localStorage.getItem('brick-by-constraint.draft') ?? '{}').bricks as string);
}

test('AC-47: Mushroom, seed 1, Quick: the Web Worker gives the layout Node gives', async ({ page }) => {
  const text = fs.readFileSync('src/samples/mushroom.txt', 'utf8');
  const r = parseLayerText(text);
  if (!r.ok) throw new Error('Mushroom');
  const node = improve(r.model, tileGreedy(r.model), 1, 'quick');
  expect(sha(brickText(node.bricks))).toBe('310944c163919834283600cb42f5b7e7ae3688e0e62159d6313ffc1ad37b974f');
  await page.goto('/');
  await page.locator('.samples').getByRole('button', { name: 'Mushroom', exact: true }).click();
  const onPage = await improveOnPage(page, 1, 'quick');
  expect(sha(onPage)).toBe(sha(brickText(node.bricks)));
});

test('AC-47: the wall of AC-48 from aligned 1x2 bricks, seed 7, Normal: the same in the Web Worker and in Node', async ({ page }) => {
  const text = 'layer 0\n1111111111\nlayer 1\n1111111111\nlayer 2\n1111111111\nlayer 3\n1111111111\n';
  const start = [0, 1, 2, 3].flatMap((z) => [0, 2, 4, 6, 8].map((x) => ({ x, y: 0, z, w: 2, d: 1, c: 1 })));
  const r = parseLayerText(text);
  if (!r.ok) throw new Error('wall');
  const node = improve(r.model, start, 7, 'normal');
  await page.addInitScript(
    ([t, b]) => localStorage.setItem('brick-by-constraint.draft', JSON.stringify({ v: 1, text: t, bricks: b, settings: {}, name: 'Wall', source: 'drawn', sampleId: null, at: 1 })),
    [text, brickText(start)] as [string, string],
  );
  await page.goto('/');
  await expect(page.locator('.summary-card dd').first()).toHaveText('20');
  const onPage = await improveOnPage(page, 7, 'normal');
  expect(sha(onPage)).toBe(sha(brickText(node.bricks)));
  expect(node.bricks).toHaveLength(8);
});

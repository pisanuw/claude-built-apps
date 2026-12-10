/**
 * Milestone 7: the measure of AC-76's tables (R6b.2-3 (1), Manager's minor (d) of m6b). A browser breaks a line after
 * a hyphen ("self-" / "declared", "Ann-" / "Marie"), which reads well and is not a broken word; a word laid out a
 * letter a line still is.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { brokenWords } from './a11y';

test('R6b.2-3 (1): brokenWords passes a break after a hyphen and still reports a word broken letter by letter', async ({ page }) => {
  await page.setContent(`<!doctype html><style>
    table { table-layout: fixed; border-collapse: collapse; font: 16px sans-serif; }
    td { overflow-wrap: normal; word-break: normal; vertical-align: top; }
    .narrow { width: 60px; }
    .letters { width: 12px; word-break: break-all; }
  </style>
  <table><tr><td class="narrow">self-declared</td><td class="narrow">Ann-Marie</td><td class="letters">1000</td></tr></table>`);
  // Each hyphenated name is on two lines, broken right after its hyphen.
  const lines = await page.evaluate(() => [...document.querySelectorAll('td.narrow')].map((td) => {
    const r = document.createRange();
    r.selectNodeContents(td);
    return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
  }));
  expect(lines).toEqual([2, 2]);
  expect(await brokenWords(page)).toEqual(['"1000" over 4 lines']);
});

/**
 * R7.1-2: the `.wasm` arrives with its full Content-Length, but the connection is cut after half its body, which a
 * bad connection does more often than refusing it outright. route.fulfill cannot cut a body, so the request goes to a
 * small server of the test's own that does.
 */
test('R7.1-2: a .wasm download cut part-way has the plain words of a failed download, and Run again works', async ({ page }) => {
  let cut = true;
  const server: Server = createServer((_req, res) => {
    const size = 600_000;
    res.writeHead(200, { 'Content-Type': 'application/wasm', 'Content-Length': String(size), 'Access-Control-Allow-Origin': '*' });
    res.write(Buffer.alloc(size / 2));
    setTimeout(() => res.destroy(), 50);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  try {
    await page.route('**/*.wasm', (r) => (cut ? r.continue({ url: `http://127.0.0.1:${port}/cut.wasm` }) : r.continue()));
    await page.goto('/');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    const status = page.locator('.viewer-status-text');
    await expect(status).toHaveText('The match could not start: the program that runs bots could not be downloaded. Check your connection and press Run again.', { timeout: 15_000 });
    cut = false;
    await page.getByRole('button', { name: 'Run again' }).click();
    await expect(page.locator('canvas.viewer-canvas')).toBeVisible({ timeout: 15_000 });
  } finally {
    await new Promise((r) => server.close(r));
  }
});

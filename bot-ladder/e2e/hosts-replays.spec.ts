import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { AC42_CASES } from '../test/ac42-cases.ts';

/**
 * AC-42, the page's half: each of the 22 cases played by the page's own match worker (the built script, in the
 * browser, with the interpreter it downloads) gives the answer whose SHA-256 test/fixtures/ac42-hashes.json holds,
 * which the hub's runner gives too (bot-ladder-worker/test/ac42.test.ts). The worker is the one the page starts on
 * Run; the test starts its own copies of it with the same request the page sends.
 */
const HASHES = JSON.parse(fs.readFileSync('test/fixtures/ac42-hashes.json', 'utf8')) as Record<string, { hash: string; result: string }>;

test('AC-42: the page\'s worker gives the hub\'s answer, byte for byte, in each of the 22 cases', async ({ page }) => {
  test.setTimeout(240_000);
  let workerUrl = '';
  page.on('request', (r) => {
    if (/match\.worker[^/]*\.js/.test(r.url())) workerUrl = r.url();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('#result')).toContainText(/wins|draw/, { timeout: 20_000 });
  expect(workerUrl).not.toBe('');
  for (const c of AC42_CASES) {
    const hash = await page.evaluate(
      async ({ url, req }) => {
        const w = new Worker(url, { type: 'module' });
        const answer = await new Promise<unknown>((resolve) => {
          w.onmessage = (e: MessageEvent<{ type: string }>) => {
            if (e.data.type !== 'ready' && e.data.type !== 'progress') resolve(e.data);
          };
          w.postMessage(req);
        });
        w.terminate();
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(answer)));
        return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
      },
      { url: workerUrl, req: { type: 'run', mapId: c.mapId, seed: c.seed, source: c.source, opponent: c.opponent } },
    );
    expect(hash, `${c.name} (${HASHES[c.name].result})`).toBe(HASHES[c.name].hash);
  }
});

/**
 * Milestone 6 on the preview build (AC-72 to AC-74, with the growing AC-30 and AC-33): "Share" opens the device's share
 * sheet or copies the text with "Copied"; "Save picture" downloads a 1200 x 630 PNG drawn in the page with no request
 * to another host; the header's sound button is off at first, makes no audio context while off, plays short sounds
 * made in the browser once on, and is remembered. Classes need the live site's database: e2e/m6-live.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import { fakeAnswers, greedyOf, setOptimum, tapWord, watchErrors } from './helpers';
import { allowedHost } from '../src/core/hosts';

const isPhone = (name: string) => name === 'phone';

test.beforeEach(async ({ context }) => {
  await fakeAnswers(context);
});

/** Sets w1-01 greedily and presses "Set it"; waits for the histogram. */
async function revealGreedy(page: Page, touch: boolean) {
  await page.goto('/#/level/w1-01');
  for (const k of greedyOf('w1-01')) await tapWord(page, k - 1, touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.histogram .hist-facts')).toContainText('Better than');
}

test('AC-72: Share opens the share sheet with the text, or copies it with “Copied”; no break position or word of the paragraph', async ({ page, context }, info) => {
  const errors = watchErrors(page);
  // A share sheet that keeps what it was given.
  await page.addInitScript(() => {
    (window as unknown as { shared: unknown[] }).shared = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => void (window as unknown as { shared: unknown[] }).shared.push(d) });
  });
  await revealGreedy(page, isPhone(info.project.name));
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.locator('.share-status')).toHaveText('Shared.');
  const shared = (await page.evaluate(() => (window as unknown as { shared: { text: string }[] }).shared)) as { text: string }[];
  expect(shared).toHaveLength(1);
  const text = shared[0].text;
  expect(text).toMatch(/^Line Break, World 1, level 1: 179; the best possible is 85\. Better than \d+% of players\. https:\/\/line-break\.hintwise\.org\/#\/level\/w1-01$/);
  expect(text).not.toMatch(/Clarissa|flowers|Dalloway/);
  // No share sheet: copied, with "Copied".
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => delete (navigator as unknown as { share?: unknown }).share);
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.locator('.share-status')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  errors.expectNone();
});

test('AC-73: Save picture downloads a 1200 x 630 PNG drawn in the page, with no request to another host', async ({ page, baseURL }, info) => {
  const errors = watchErrors(page);
  await revealGreedy(page, isPhone(info.project.name));
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  expect(download.suggestedFilename()).toBe('line-break-world-1-level-1.png');
  const file = test.info().outputPath('picture.png');
  await download.saveAs(file);
  const png = fs.readFileSync(file);
  expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  await expect(page.locator('.share-status')).toHaveText('Picture saved.');
  const origin = new URL(baseURL ?? '').origin;
  expect(requests.filter((u) => !u.startsWith('data:') && new URL(u).origin !== origin && !allowedHost(u))).toEqual([]);
  expect(requests.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:') && new URL(u).origin !== origin)).toEqual([]);
  errors.expectNone();
});

test('AC-74: the sound button is off at first and no audio context is made; on, a break, an overfull line, Set it and Optimal play short sounds; the choice is remembered', async ({ page }, info) => {
  const errors = watchErrors(page);
  // Counts every AudioContext made and every sound's length.
  await page.addInitScript(() => {
    const w = window as unknown as { audio: { contexts: number; sounds: number[] }; AudioContext: typeof AudioContext };
    w.audio = { contexts: 0, sounds: [] };
    const Real = w.AudioContext;
    w.AudioContext = class extends Real {
      constructor() {
        super();
        w.audio.contexts++;
        const make = this.createOscillator.bind(this);
        this.createOscillator = () => {
          const o = make();
          let t0 = 0;
          const start = o.start.bind(o);
          const stop = o.stop.bind(o);
          o.start = (t?: number) => { t0 = t ?? 0; start(t); };
          o.stop = (t?: number) => { w.audio.sounds.push((t ?? 0) - t0); stop(t); };
          return o;
        };
      }
    } as typeof AudioContext;
  });
  const touch = isPhone(info.project.name);
  await page.goto('/#/level/w1-01');
  const button = page.getByRole('button', { name: 'Sound' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  const box = await button.boundingBox();
  expect(box && box.width >= 44 && box.height >= 44).toBe(true);
  const audio = () => page.evaluate(() => (window as unknown as { audio: { contexts: number; sounds: number[] } }).audio);
  await tapWord(page, 4, touch);
  await tapWord(page, 4, touch);
  expect((await audio()).contexts).toBe(0);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect((await audio()).contexts).toBe(1);
  await setOptimum(page, 'w1-01', touch);
  await page.getByRole('button', { name: 'Set it' }).click();
  await expect(page.locator('.reveal h2')).toHaveText('★ Optimal');
  const a = await audio();
  expect(a.contexts).toBe(1);
  // the tick of turning it on, five breaks, then "Set it" (two notes) and Optimal (three notes)
  expect(a.sounds.length).toBe(1 + 5 + 2 + 3);
  for (const s of a.sounds) expect(s).toBeLessThanOrEqual(0.3 + 1e-9);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'true');
  expect((await audio()).contexts).toBe(0);
  await page.getByRole('button', { name: 'Sound' }).click();
  await expect(page.getByRole('button', { name: 'Sound' })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('line-break:sound'))).toBeNull();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Sound' })).toBeHidden();
  errors.expectNone();
});

/**
 * R3.1-1, round 3 (D-61), in Chromium with the back/forward cache on, as every browser has it by default. Playwright
 * launches Chromium with --disable-back-forward-cache; with that switch left out, the full Chromium (not the headless
 * shell) keeps a page in the cache, and Back shows it again with only a pageshow whose persisted is true. Its own file:
 * the launch options and the channel apply to the whole file (Playwright refuses them in a describe group).
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ channel: 'chromium', launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } });

const WAY = 'tr.2-sq-sk-pk-sk-so-u13-tm.1-sm-si-pi-sd-pd-s9-p9-ud-p5-u0';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** The real puzzle at "/", How it works, then the warm-up as its own page; `moves` of its 5 made; Back twice. */
async function warmUpOnItsOwnPageThenBack(page: Page, moves: number) {
  await page.addInitScript(() => {
    const w = window as unknown as { shows: boolean[] };
    w.shows = [];
    window.addEventListener('pageshow', (e) => w.shows.push(e.persisted));
  });
  await page.goto('/');
  await expect(page.locator('.count')).toHaveText('11');
  await page.evaluate(() => ((window as unknown as { pageA: boolean }).pageA = true)); // kept only by the cache
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL(/about\.html$/);
  await page.goto('/#w');
  await expect(page.locator('.count')).toHaveText('6');
  for (const token of WAY.split('-').slice(13, 13 + moves)) await page.locator(`.move[data-token="${token}"]`).click();
  if (moves === 5) await expect(page.locator('#win-title')).toHaveText('Untied.');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tangle.warmup.v1') as string).replay.split('-').length)).toBe(moves);
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL(/about\.html$/);
  await page.goBack({ waitUntil: 'commit' });
  await expect(page).toHaveURL(/\/$/);
  // page A came back from the cache: its own memory is there, and its last pageshow says persisted
  await expect.poll(() => page.evaluate(() => (window as unknown as { pageA?: boolean }).pageA ?? false)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { shows: boolean[] }).shows)).toEqual([false, true]);
  await expect(page.locator('.count')).toHaveText('11');
}

test('R3.1-1 (round 3): Back to the real puzzle from the cache removes a finished warm-up, and the next one starts fresh', async ({ page }) => {
  const errors = watchErrors(page);
  await warmUpOnItsOwnPageThenBack(page, 5);
  expect(await page.evaluate(() => localStorage.getItem('tangle.warmup.v1'))).toBeNull();
  await page.getByRole('link', { name: 'Warm up (1 minute)' }).click();
  await expect(page.locator('.count')).toHaveText('6');
  await expect(page.locator('.status')).toHaveText('Warm-up: a smaller loop that lit moves alone untie. 6 crossings: tap a lit region.');
  expect(errors).toEqual([]);
});

test('R3.1-1 (round 3), the nearest case: Back from the cache keeps an unfinished warm-up', async ({ page }) => {
  const errors = watchErrors(page);
  await warmUpOnItsOwnPageThenBack(page, 2);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tangle.warmup.v1') as string).replay)).toBe(WAY.split('-').slice(13, 15).join('-'));
  await page.getByRole('link', { name: 'Warm up (1 minute)' }).click();
  await expect(page.locator('.count')).toHaveText('4');
  await expect(page.locator('.status')).toHaveText(/^Your warm-up is back: 4 crossings/);
  expect(errors).toEqual([]);
});

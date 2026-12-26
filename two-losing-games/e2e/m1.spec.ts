/**
 * Milestone 1 in a real browser (`vite preview`, no Supabase env): what is in view after each press at 375 x 667 and
 * 1280 x 800 (AC-5, AC-6 with S2-2, AC-7, AC-11), the box messages (AC-8), the result and its 2-second bound (AC-9),
 * the chart (AC-10), the reveal (AC-12) and the theme (AC-40).
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const SIZES = [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
] as const;
const SECRET = /multiple of 3|(?<![\d.])9\.5%|74\.5%/i;

/** The whole box of `loc` is inside the viewport. */
async function inView(page: Page, loc: Locator, what: string) {
  const box = await loc.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, `${what} has a box`).not.toBeNull();
  expect(box!.y, `${what}: top ${box!.y}`).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${what}: bottom ${box!.y + box!.height} of ${vp.height}`).toBeLessThanOrEqual(vp.height + 0.5);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 0.5);
}

const verdict = (page: Page) => page.locator('.result .verdict');
const chart = (page: Page) => page.locator('.chart-svg');
const average = async (page: Page) => Number((await page.locator('.result-average').textContent())!.match(/after 1,000 turns: (\d+) chips/)![1]);

for (const size of SIZES) {
  test.describe(`at ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size });

    test('AC-5 the first screen: name, sentence, play chips, two buttons, nothing first, no sideways scroll', async ({ page }) => {
      await page.goto('/');
      await inView(page, page.getByRole('heading', { level: 1, name: 'Two Losing Games' }), 'the name');
      await inView(page, page.getByText('Two games. Each one loses chips. Mix them so your chips climb.'), 'the sentence');
      await inView(page, page.getByText('Play chips only. No money.'), 'the play-chips words');
      await inView(page, page.getByRole('button', { name: 'Play game A' }), 'Play game A');
      await inView(page, page.getByRole('button', { name: 'Play game B' }), 'Play game B');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /sign in/i })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('AC-6, S2-2, AC-11: A then B sink, each with its chart in view; B stays in view after A; then "Run ABB"', async ({ page }) => {
      await page.goto('/');
      const playA = page.getByRole('button', { name: 'Play game A' });
      const playB = page.getByRole('button', { name: 'Play game B' });
      await inView(page, playA, 'Play game A before the press');
      await playA.click();
      await expect(verdict(page)).toHaveText('Sinks');
      await expect(page.locator('.result')).toContainText('-10.0');
      await expect(page.locator('.result')).toContainText(/Average of 1,000 players after 1,000 turns: \d+ chips/);
      expect(await average(page)).toBeLessThan(100);
      await inView(page, verdict(page), "A's verdict");
      await inView(page, chart(page), "A's chart");
      await inView(page, playB, 'Play game B after A');
      await playB.click();
      await expect(page.locator('.result-pattern')).toHaveText('B');
      await expect(verdict(page)).toHaveText('Sinks');
      await expect(page.locator('.result')).toContainText('-8.7');
      expect(await average(page)).toBeLessThan(100);
      await inView(page, verdict(page), "B's verdict");
      await inView(page, chart(page), "B's chart");
      await expect(page.locator('.chart polyline')).toHaveCount(2);
      // AC-11: the nudge's button is in view together with B's verdict.
      await expect(page.getByText('Now mix them. Try ABB.')).toBeVisible();
      const runABB = page.getByRole('button', { name: 'Run ABB' });
      await inView(page, runABB, 'Run ABB');
      await inView(page, verdict(page), "B's verdict beside Run ABB");
      await runABB.click();
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
      await expect(verdict(page)).toHaveText('Climbs');
      await inView(page, verdict(page), "ABB's verdict");
      await inView(page, chart(page), "ABB's chart");
      await expect(page.getByText('Now mix them. Try ABB.')).toBeHidden();
    });

    test('R1.1-2, R1.1-3: with the numbers open, runs from the box keep the verdict and chart in view, and the page never scrolls sideways', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Play game A' }).click();
      await page.getByRole('button', { name: 'Play game B' }).click();
      await expect(page.locator('.result-pattern')).toHaveText('B');
      await page.getByRole('button', { name: 'Show the numbers' }).click();
      await expect(page.locator('.chart table')).toBeVisible();
      const box = page.getByLabel('Your pattern');
      const run = page.getByRole('button', { name: 'Run', exact: true });
      for (const p of ['AAB', 'AABBAB', 'ABABBABABBABABBABBAB', 'AABBABAABBABAABBABAB']) {
        await run.scrollIntoViewIfNeeded();
        await inView(page, run, `Run before ${p}`);
        await box.fill(p);
        await run.click();
        await expect(page.locator('.result-pattern')).toHaveText(p);
        await inView(page, verdict(page), `the verdict of ${p} with the numbers open`);
        await inView(page, chart(page), `the chart of ${p} with the numbers open`);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `sideways scroll after ${p}`).toBeLessThanOrEqual(size.width);
      }
      // The table scrolls inside its own region when it is wider than the screen, and it holds every line.
      await expect(page.locator('.chart table thead th')).toHaveCount(5);
      await expect(page.getByRole('region', { name: 'The numbers of the chart' })).toBeVisible();
    });

    test('R1.1-4: "Run ABB" pressed with the keyboard hands the focus to the result', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Play game A' }).click();
      await page.getByRole('button', { name: 'Play game B' }).click();
      const runABB = page.getByRole('button', { name: 'Run ABB' });
      await runABB.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
      await expect(page.locator('section.outcome')).toBeFocused();
      await inView(page, verdict(page), "ABB's verdict after the keyboard press");
      // Milestone 2 puts "Why does that work?" under a climb's verdict (AC-53): the next Tab reaches it.
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Why does that work?' })).toBeFocused();
    });

    test('AC-7 typed "a b b" and Enter, then the on-screen keys and Run: ABB climbs by +57.4 with its chart in view', async ({ page }) => {
      await page.goto('/');
      await page.getByRole('button', { name: 'Play game A' }).click();
      await expect(verdict(page)).toHaveText('Sinks');
      const box = page.getByLabel('Your pattern');
      await box.scrollIntoViewIfNeeded();
      await inView(page, box, 'the pattern box');
      await box.fill('');
      await box.pressSequentially('a b b');
      await box.press('Enter');
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
      await expect(verdict(page)).toHaveText('Climbs');
      await expect(page.locator('.result-drift')).toContainText('+57.4');
      const n = await average(page);
      expect(n).toBeGreaterThanOrEqual(152);
      expect(n).toBeLessThanOrEqual(162);
      await inView(page, verdict(page), 'the verdict after Enter');
      await inView(page, chart(page), 'the chart after Enter');
      await expect(box).toHaveValue('ABB');

      // The keys: Clear, A, B, B, Delete, B, then Run.
      const run = page.getByRole('button', { name: 'Run', exact: true });
      await run.scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Clear' }).click();
      await expect(box).toHaveValue('');
      await page.getByRole('button', { name: 'Play game B' }).click();
      await expect(page.locator('.result-pattern')).toHaveText('B');
      await run.scrollIntoViewIfNeeded();
      for (const k of ['A', 'B', 'B']) await page.getByRole('button', { name: k, exact: true }).click();
      await page.getByRole('button', { name: 'Delete' }).click();
      await expect(box).toHaveValue('AB');
      await page.getByRole('button', { name: 'B', exact: true }).click();
      await inView(page, run, 'Run before the press');
      await run.click();
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
      await inView(page, verdict(page), 'the verdict after Run');
      await inView(page, chart(page), 'the chart after Run');
    });
  });
}

test('AC-8 the box messages: nothing runs, and the alert says why', async ({ page }) => {
  await page.goto('/');
  const box = page.getByLabel('Your pattern');
  const run = page.getByRole('button', { name: 'Run', exact: true });
  const alert = page.getByRole('alert');
  for (const [text, words] of [
    ['', 'Type a pattern, such as AB.'],
    ['ABC', 'Use only the letters A and B.'],
    ['A'.repeat(21), 'Use at most 20 letters.'],
  ]) {
    await box.fill(text);
    await run.click();
    await expect(alert).toHaveText(words);
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('.result')).toHaveText('');
    await expect(page.locator('.chart')).toBeHidden();
  }
});

test('AC-9 the result: labels, the luck sentence, a status region, and shown within 2 seconds of the press', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const box = page.getByLabel('Your pattern');
  await box.fill('AABBB');
  // The 2-second bound is the criterion itself (DECISIONS.md D-12): measured in the page, from the press to the verdict.
  const ms = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const result = document.querySelector('.result')!;
        const t0 = performance.now();
        const obs = new MutationObserver(() => {
          if (result.querySelector('.verdict')) {
            obs.disconnect();
            resolve(performance.now() - t0);
          }
        });
        obs.observe(result, { childList: true, subtree: true });
        (document.querySelector('form button[type="submit"]') as HTMLButtonElement).click();
      }),
  );
  expect(ms).toBeLessThan(2000);
  const result = page.locator('.result');
  await expect(result).toHaveAttribute('role', 'status');
  await expect(result).toContainText('AABBB');
  await expect(result.locator('.verdict')).toHaveText('Climbs');
  await expect(result.locator('.result-drift')).toHaveText('Drift: +1.0 chips (exact, per 1,000 turns)');
  await expect(result.locator('.result-average')).toContainText('(a simulation of 1,000 players)');
  await expect(result.locator('.result-luck')).toHaveText("The drift is small; this run's luck hides it.");
});

test('AC-10 the chart: an inline SVG, a labelled dashed line per pattern from 100, and the table on request', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play game A' }).click();
  await page.getByRole('button', { name: 'Play game B' }).click();
  await expect(page.locator('.chart polyline')).toHaveCount(2);
  await page.getByRole('button', { name: 'Run ABB' }).click();
  await expect(page.locator('.chart polyline')).toHaveCount(3);
  const lines = await page.locator('.chart polyline').evaluateAll((els) =>
    els.map((e) => ({ pattern: e.getAttribute('data-pattern'), dash: getComputedStyle(e).strokeDasharray, colour: getComputedStyle(e).stroke })),
  );
  expect(lines.map((l) => l.pattern)).toEqual(['A', 'B', 'ABB']);
  expect(new Set(lines.map((l) => l.dash)).size).toBe(3);
  expect(new Set(lines.map((l) => l.colour)).size).toBe(3);
  await expect(page.locator('.legend li')).toHaveText(['A: game A alone', 'B: game B alone', 'ABB: this run']);
  await expect(page.getByRole('img', { name: /^Average chips over 1,000 turns, all starting at 100/ })).toBeVisible();
  const table = page.locator('.chart table');
  await expect(table).toBeHidden();
  await page.getByRole('button', { name: 'Show the numbers' }).click();
  await expect(table).toBeVisible();
  await expect(table.locator('thead th')).toHaveText(['Turn', 'A', 'B', 'ABB']);
  await expect(table.locator('tbody th')).toHaveText(['0', '250', '500', '750', '1,000']);
  await expect(table.locator('tbody tr').first().locator('td')).toHaveText(['100.0', '100.0', '100.0']);
});

test('AC-12 B keeps its secret until a pattern climbs, then "Why does that work?" says it whole', async ({ page }) => {
  await page.goto('/');
  for (const p of ['A', 'B', 'AB']) {
    await page.getByLabel('Your pattern').fill(p);
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('.result-pattern')).toHaveText(p);
  }
  const readable = () =>
    page.evaluate(() => {
      const names = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join(' ');
      return `${document.body.innerText} ${names}`;
    });
  expect(await readable()).not.toMatch(SECRET);
  await expect(page.getByText('Has a secret.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Why does that work?' })).toHaveCount(0);
  await page.getByLabel('Your pattern').fill('ABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const why = page.locator('.reveal');
  await expect(page.getByRole('heading', { name: 'Why does that work?' })).toBeVisible();
  await expect(why).toContainText('multiple of 3');
  await expect(why).toContainText('9.5%');
  await expect(why).toContainText('74.5%');
  await expect(why).toContainText('49.5%');
  await expect(why.locator('.dial .dial-part')).toHaveCount(3);
  await expect(why).toContainText('Game B used its bad coin on 30.7% of its turns with ABB, against 38.4% when played alone.');
  await expect(why).toContainText('This needs a game whose odds depend on your chips. It is not a way to beat a casino.');
});

test.describe('AC-40 light and dark', () => {
  test('the first visit follows the device; the button switches the page, the chart and the dial at once; a reload keeps it', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByLabel('Your pattern').fill('ABB');
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(page.locator('.reveal')).toBeVisible();
    const colours = () =>
      page.evaluate(() => ({
        bg: getComputedStyle(document.body).backgroundColor,
        line: getComputedStyle(document.querySelector('.chart polyline')!).stroke,
        dial: getComputedStyle(document.querySelector('.dial-bad path')!).fill,
        chartBg: getComputedStyle(document.querySelector('.chart-svg')!).backgroundColor,
      }));
    const dark = await colours();
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const light = await colours();
    expect(light.bg).not.toBe(dark.bg);
    expect(light.line).not.toBe(dark.line);
    expect(light.dial).not.toBe(dark.dial);
    expect(light.chartBg).not.toBe(dark.chartBg);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
  });

  test('a light device starts light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });
});

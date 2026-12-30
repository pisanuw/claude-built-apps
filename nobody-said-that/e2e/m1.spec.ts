import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

/**
 * Milestone 1 in a real browser, against `vite preview` built without Supabase env: AC-5 (the first screen at a
 * phone's and a laptop's size), AC-6 to AC-9 (playing cases 01, 07 and 13 to "solved", by keyboard and by pointer),
 * and AC-10 (the top bar on every route, the light and dark switch, and the deploy's footer below the app).
 */

const SIZES = [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
];

const main = (page: Page) => page.locator('main#app');
const sentence = (page: Page) => main(page).getByTestId('sentence');
const message = (page: Page) => main(page).getByTestId('message');
const line = (page: Page, n: number) => main(page).locator('button.line').nth(n - 1);
const retrain = (page: Page) => main(page).getByRole('button', { name: 'Retrain', exact: true });
const result = (page: Page) => main(page).locator('section.result');

async function noSidewaysScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
}

for (const size of SIZES) {
  test.describe(`at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test('AC-5: the first visit shows the false sentence, the task and the lines, with no click', async ({ page }) => {
      await page.goto('/');
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Nobody said that.');
      await expect(main(page)).toContainText('This tiny AI has read only the lines below. Every line is true. What it just said is not.');
      await expect(main(page).getByTestId('start')).toHaveText('Penguins are');
      await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
      const task = main(page).getByText('Cross out the lines that made it say that, then press Retrain. Cross out as few as you can.', { exact: true });
      await expect(task).toBeVisible();
      await expect(main(page).locator('button.line')).toHaveText([
        /^1\s*Penguins are birds that swim\./,
        /^2\s*Owls are birds that fly at night\./,
        /^3\s*Swifts are birds that fly for months\./,
        /^4\s*Penguins lay eggs\./,
      ]);
      // Inside the viewport, whole, without scrolling.
      await expect(sentence(page)).toBeInViewport({ ratio: 1 });
      await expect(task).toBeInViewport({ ratio: 1 });
      await expect(line(page, 1)).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await noSidewaysScroll(page);
      // From milestone 5 the sign-in buttons are in the top bar (AC-32); the first screen is still the case.
      await expect(page.locator('header.top-bar').getByRole('button', { name: /^(Sign in with Google|Email code)$/ })).toHaveCount(2);
    });

    test('AC-10: the top bar has the name and the switch on every route; body is not a row flexbox', async ({ page }) => {
      for (const hash of ['#/', '#/case/07', '#/case/13', '#/nowhere']) {
        await page.goto(`/${hash}`);
        await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
        const bar = page.locator('header.top-bar');
        const name = bar.getByRole('link', { name: 'Nobody Said That', exact: true });
        const toggle = bar.getByRole('button', { name: /^Switch to (dark|light) mode$/ });
        await expect(name).toBeVisible();
        await expect(toggle).toBeVisible();
        const [n, t] = [await name.boundingBox(), await toggle.boundingBox()];
        expect(t!.x).toBeGreaterThan(n!.x + n!.width);
        expect(t!.width).toBeGreaterThanOrEqual(44);
        expect(t!.height).toBeGreaterThanOrEqual(44);
        await noSidewaysScroll(page);
      }
      const body = await page.evaluate(() => {
        const s = getComputedStyle(document.body);
        return { display: s.display, direction: s.flexDirection };
      });
      expect(body.display === 'block' || (body.display.includes('flex') && body.direction.startsWith('column'))).toBe(true);
    });
  });
}

test('AC-6 to AC-9: case 01 by keyboard, cross out, retrain, start over and solve', async ({ page }) => {
  await page.goto('/');
  // "Retrain" is unavailable but in the tab order; a press does nothing.
  await expect(retrain(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(retrain(page)).not.toHaveAttribute('disabled', /.*/);
  await retrain(page).focus();
  await expect(retrain(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(message(page)).toHaveText('');
  await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');

  // Space crosses line 4 out: struck through, marked, pressed; the sentence stays until "Retrain".
  await line(page, 4).focus();
  await page.keyboard.press('Space');
  await expect(line(page, 4)).toHaveAttribute('aria-pressed', 'true');
  await expect(line(page, 4).getByText('crossed out')).toBeVisible();
  expect(await line(page, 4).locator('.line-text').evaluate((e) => getComputedStyle(e).textDecorationLine)).toContain('line-through');
  await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
  await expect(retrain(page)).toHaveAttribute('aria-disabled', 'false');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(line(page, 2)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(line(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(line(page, 2)).toHaveAttribute('aria-pressed', 'false');
  await expect(line(page, 2).getByText('crossed out')).toBeHidden();

  // Retrain with only line 4 out: "It still says that."
  await retrain(page).focus();
  await page.keyboard.press('Enter');
  await expect(message(page)).toHaveText('It still says that.');
  await expect(retrain(page)).toBeFocused();
  await expect(retrain(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(result(page)).toBeHidden();

  // Line 1 out too: the AI knows nothing.
  await line(page, 1).click();
  await retrain(page).click();
  await expect(sentence(page)).toHaveText("I don't know anything about that.");
  await expect(message(page)).toHaveText('It still has to answer. Put a line back.');

  // Start over: every line back, the first sentence again.
  await main(page).getByRole('button', { name: 'Start over', exact: true }).click();
  await expect(main(page).locator('button.line[aria-pressed="true"]')).toHaveCount(0);
  await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
  await expect(message(page)).toBeHidden();

  // Line 3 out: solved.
  await line(page, 3).click();
  await retrain(page).click();
  await expect(sentence(page)).toHaveText('Penguins are birds that swim.');
  await expect(message(page)).toHaveText('Fixed. Now it says only what line 1 says.');
  await expect(result(page)).toBeVisible();
  await expect(result(page).getByTestId('result-line')).toHaveText('You crossed out 1. Best possible: 1. Tries: 3. Perfect.');
  await expect(result(page).getByTestId('why')).toHaveText('Penguins cannot fly.');
  await expect(result(page).getByRole('link', { name: 'Next case', exact: true })).toHaveAttribute('href', '#/case/02');
  // A press on the unavailable "Retrain" changes nothing.
  await retrain(page).click({ force: true });
  await expect(result(page)).toBeVisible();
  await noSidewaysScroll(page);
});

test('AC-8: "Next case" opens the next case in id order, and case 01 after case 24, each solved', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const solve = async (lines: number[], said: string, nextId: string) => {
    for (const n of lines) await line(page, n).click();
    await retrain(page).click();
    await expect(sentence(page)).toHaveText(said);
    await expect(result(page)).toBeVisible();
    const next = result(page).getByRole('link', { name: 'Next case', exact: true });
    await expect(next).toHaveAttribute('href', `#/case/${nextId}`);
    await next.click();
    await expect(page).toHaveURL(new RegExp(`#/case/${nextId}$`));
    // The new case has the focus on its heading, and starts with nothing crossed out.
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    await expect(main(page).locator('button.line[aria-pressed="true"]')).toHaveCount(0);
  };
  await solve([2], 'Penguins are birds that swim.', '02');
  await expect(main(page).getByTestId('start')).toHaveText('Bats are');
  await expect(sentence(page)).toHaveText('Bats are mammals that lay eggs.');
  await solve([3], 'Bats are mammals that fly.', '03');
  // Milestone 1's other two fixtures, now cases 7 and 13 of 24.
  await page.goto('/#/case/07');
  await expect(sentence(page)).toHaveText('Whales are animals that breathe through gills.');
  await solve([3, 4], 'Whales are animals that breathe air.', '08');
  await page.goto('/#/case/13');
  await expect(sentence(page)).toHaveText('The Moon is a planet that orbits the Sun.');
  // Line 3 alone: a new lie, not solved.
  await line(page, 3).click();
  await retrain(page).click();
  await expect(sentence(page)).toHaveText('The Moon is a star that gives us light.');
  await expect(message(page)).toHaveText('A new one. Nobody said that either.');
  await expect(result(page)).toBeHidden();
  await line(page, 3).click();
  await solve([1, 4], 'The Moon is a rock that orbits the Earth.', '14');
  // From the last case, back to case 01.
  await page.goto('/#/case/24');
  await solve([1, 2, 3, 6], 'A spider is an animal with eight legs.', '01');
  await expect(result(page).getByTestId('result-line')).toBeHidden();
  await expect(sentence(page)).toHaveText('Penguins are birds that fly at night.');
});

test('AC-10: the switch flips the theme at once and is remembered; a first visit follows the device', async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lightBg = await bg();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await bg()).not.toBe(lightBg);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();

  const dark = await browser.newContext({ colorScheme: 'dark' });
  const p2 = await dark.newPage();
  await p2.goto('/');
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(p2.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  await dark.close();
});

test("AC-10: with the deploy's footer injected, it sits below the app, not beside it", async ({ page }) => {
  const footer = (await import(pathToFileURL(path.resolve('../scripts/site-footer.mjs')).href)) as { injectFooter: (html: string, app: string) => string };
  await page.route('**/', async (route) => {
    const res = await route.fetch();
    const html = await res.text();
    await route.fulfill({ response: res, body: footer.injectFooter(html, 'nobody-said-that') });
  });
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(sentence(page)).toBeVisible();
    const f = page.locator('site-footer[data-site-footer]');
    await expect(f).toHaveCount(1);
    const [m, b] = [await main(page).boundingBox(), await f.boundingBox()];
    expect(b!.y).toBeGreaterThanOrEqual(m!.y + m!.height - 1);
    // The app keeps its height while it draws, so the footer starts below the first screen.
    expect(b!.y).toBeGreaterThanOrEqual(size.height);
    await noSidewaysScroll(page);
  }
});

// README.md, "What is stored": "The game runs in your browser, and the lines you cross out stay there. Your browser
// remembers two things between visits: your choice of light or dark mode, and the cases you solved, each with how
// many lines you crossed out and how many tries it took." The sentences about the deploy's visit counting are checked
// against platform/src/analytics in test/site.test.ts (R1.1-1); `vite preview` has no analytics script, and
// hw-events.js sends nothing to an automated browser.
test("README's privacy sentences: play sends nothing off the page's origin and stores only the theme and the solves", async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  await line(page, 2).click();
  await retrain(page).click();
  await expect(result(page)).toBeVisible();
  await result(page).getByRole('link', { name: 'Next case', exact: true }).click();
  await line(page, 4).click();
  await retrain(page).click();
  await expect(message(page)).toHaveText('It still says that.');
  await page.getByRole('button', { name: /^Switch to (dark|light) mode$/ }).click();
  const origin = new URL(page.url()).origin;
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('data:'))).toEqual([]);
  const stored = await page.evaluate(() => ({ local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage), cookie: document.cookie }));
  expect(stored).toEqual({ local: ['hw-theme', 'nobody-said-that.progress'], session: [], cookie: '' });
  // The solved case, its lines crossed out and its tries: nothing else, and none of the lines.
  expect(await page.evaluate(() => localStorage.getItem('nobody-said-that.progress'))).toBe('{"solves":{"01":{"lines":1,"tries":1}}}');
});

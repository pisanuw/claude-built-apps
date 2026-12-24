/**
 * Milestone 1 in a real browser, against `vite preview` built without Supabase env: AC-5 (a round at 375 x 667 with
 * the clock controlled), AC-4 (the pause), AC-6 (the routes and Back), AC-7 (the sign-in buttons), AC-8 (the theme
 * switch), AC-9 (the layout) and AC-20 (every request goes to the page's own origin).
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';

const starters = JSON.parse(readFileSync('src/data/starters.json', 'utf8')) as { decks: { id: string; title: string; cards: { t: string }[] }[] };

const ANIMALS = starters.decks.find((d) => d.id === 'animals')!.cards.map((c) => c.t);
const PHONE = { width: 375, height: 667 };

async function hide(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

const word = (page: Page) => page.getByRole('region', { name: 'Word' });

test.describe('AC-5 a round on a phone', () => {
  test.use({ viewport: PHONE });

  test('Animals: the countdown, Correct twice, Pass once, 60 seconds, then the results', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await page.getByRole('button', { name: /^Animals/ }).click();
    await expect(page).toHaveURL(/#\/starter\/animals$/);
    await page.getByRole('button', { name: 'Play on a phone' }).click();
    await page.getByRole('button', { name: 'Start round' }).click();
    await expect(page.locator('.countdown')).toHaveText('3');
    await page.clock.runFor(1000);
    await expect(page.locator('.countdown')).toHaveText('2');
    await page.clock.runFor(1000);
    await expect(page.locator('.countdown')).toHaveText('1');
    await page.clock.runFor(1000);
    const shown: string[] = [];
    for (const name of ['Correct', 'Correct', 'Pass']) {
      const w = (await word(page).textContent())!.trim();
      expect(ANIMALS).toContain(w);
      shown.push(w);
      await page.getByRole('button', { name, exact: true }).click();
      await expect(word(page)).not.toHaveText(w);
    }
    expect(ANIMALS).toContain((await word(page).textContent())!.trim());
    await page.clock.runFor(60_000);
    await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
    await expect(page.getByText('Correct: 2', { exact: true })).toBeVisible();
    await expect(page.getByText('Passed: 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Correct words' }).getByRole('listitem')).toHaveText(shown.slice(0, 2));
    await expect(page.getByRole('list', { name: 'Passed words' }).getByRole('listitem')).toHaveText(shown.slice(2));
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.countdown')).toHaveText('3');
    await page.clock.runFor(3000);
    await expect(page.locator('.score')).toHaveText('Score: 0');
    await page.getByRole('button', { name: 'Choose another deck' }).count();
  });

  test('Enter held on Correct as the time runs out, or pressed after, keeps the results (R1.1-3)', async ({ page }) => {
    await page.clock.install();
    await page.goto('/#/starter/animals/phone');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000 + 59_850);
    await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeFocused();
    await page.keyboard.down('Enter');
    await page.clock.runFor(300);
    await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
    // Held: the browser repeats the keydown; each repeat lands on the result line.
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
    await expect(page.locator('.countdown')).toHaveCount(0);
    // Tab to "Play again" and press Enter: that starts the next round.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.countdown')).toHaveText('3');
  });

  test('"Choose another deck" goes back to the decks', async ({ page }) => {
    await page.clock.install();
    await page.goto('/#/starter/space/phone');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(63_100);
    await page.getByRole('button', { name: 'Choose another deck' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
  });
});

test.describe('AC-4 the pause', () => {
  test.use({ viewport: PHONE });

  test('the round pauses when the page is hidden, keeps its time until Resume, and ends once', async ({ page }) => {
    await page.clock.install();
    await page.goto('/#/starter/food/phone');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000 + 10_000);
    await expect(page.locator('.time')).toHaveText('Time left: 50');
    await hide(page, true);
    await expect(page.locator('p.paused')).toBeVisible();
    await page.clock.runFor(30_000);
    await hide(page, false);
    await expect(page.locator('p.paused')).toBeVisible();
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.locator('.time')).toHaveText('Time left: 50');
    await page.clock.runFor(50_000);
    await expect(page.getByText('Time is up', { exact: true })).toHaveCount(1);
    await page.clock.runFor(5_000);
    await expect(page.getByText('Time is up', { exact: true })).toHaveCount(1);
  });
});

test.describe('AC-6 the routes', () => {
  test('each built route opens its screen, an unknown one says so, and Back returns', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
    for (const [hash, h1] of [
      ['#/starter/jobs/screen', 'Jobs'],
      ['#/starter/jobs/imposter', 'Jobs'],
      ['#/starter/jobs/print', 'Jobs'],
      ['#/starter/jobs', 'Jobs'],
      ['#/starter/jobs/phone', 'Jobs'],
      ['#/make', 'Make a deck'],
      ['#/edit/new', 'Edit your deck'],
      ['#/nowhere', 'That page is not here'],
      ['#/starter/none', 'That page is not here'],
      ['#/d/!!', 'That page is not here'],
    ]) {
      await page.evaluate((h) => (location.hash = h), hash);
      await expect(page.getByRole('heading', { level: 1 }), hash).toHaveText(h1);
    }
    await expect(page.getByRole('link', { name: 'Back to the decks' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('That page is not here');
    await page.goBack();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck');
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make a deck');
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Play on a phone' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('button', { name: 'Show my word' }).or(page.getByRole('heading', { name: 'The imposter game' }))).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Classroom screen' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
    await page.goto('/#/nowhere');
    await page.getByRole('link', { name: 'Back to the decks' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
  });
});

test.describe('AC-7 and AC-9 the top bar and the layout', () => {
  for (const width of [320, 375, 1280]) {
    test(`at ${width} px: sign-in at the right of the bar, the switch beside it, no sideways scroll`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const google = page.getByRole('button', { name: 'Sign in with Google' });
      const email = page.getByRole('button', { name: 'Email code' });
      await expect(google).toBeVisible();
      await expect(email).toBeVisible();
      const [g, e, t, bar] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('hw-theme-toggle').boundingBox(), page.locator('header.top-bar').boundingBox()]);
      expect(e!.x + e!.width).toBeGreaterThan(bar!.x + bar!.width - 40);
      expect(t!.x).toBeLessThan(g!.x);
      // The switch sits beside the sign-in buttons, not in the middle of the bar.
      expect(g!.x - (t!.x + t!.width)).toBeLessThanOrEqual(16);
      expect(t!.width).toBeGreaterThanOrEqual(44);
      expect(t!.height).toBeGreaterThanOrEqual(44);
      if (width < 640) {
        for (const b of [g!, e!]) expect(Math.abs(b.width - b.height)).toBeLessThanOrEqual(1);
        // The label is visually hidden and stays the accessible name.
        for (const b of [g!, e!]) expect(b.width).toBeLessThanOrEqual(44);
        expect((await page.locator('.hw-signin-google .hw-signin-label').boundingBox())!.width).toBeLessThanOrEqual(1);
      } else {
        await expect(google).toContainText('Sign in with Google', { useInnerText: true });
      }
      const layout = await page.evaluate(() => {
        const body = getComputedStyle(document.body);
        const app = document.getElementById('app')!;
        return {
          display: body.display,
          direction: body.flexDirection,
          appHeight: app.getBoundingClientRect().height,
          vh: window.innerHeight,
          scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          title: document.title,
        };
      });
      if (layout.display.includes('flex')) expect(layout.direction).not.toBe('row');
      expect(layout.appHeight).toBeGreaterThanOrEqual(layout.vh);
      expect(layout.scroll).toBe(0);
      expect(layout.title).toBe('Share-a-Deck');
    });
  }

  test('at 375 px a round and its results do not scroll sideways', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.clock.install();
    await page.goto('/#/starter/things-that-go/phone');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    for (let i = 0; i < 40; i++) await page.getByRole('button', { name: 'Correct', exact: true }).click();
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scroll).toBe(0);
  });
});

test.describe('AC-8 the theme switch', () => {
  test('the first visit follows the device; a press switches the page and its label, and is remembered', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('button', { name: 'Switch to dark mode' })).toBeVisible();
    const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgLight).not.toBe(bgDark);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const box = await page.getByRole('button', { name: 'Switch to dark mode' }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test('the light device setting gives the light page, and the stored choice is applied before the first paint', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.evaluate(() => localStorage.setItem('hw-theme', 'dark'));
    // The head snippet sets the attribute before any stylesheet or script of the page runs.
    await page.addInitScript(() => {
      new MutationObserver((_, o) => {
        if (document.body) {
          (window as unknown as { firstBodyTheme: string }).firstBodyTheme = document.documentElement.getAttribute('data-theme') ?? '';
          o.disconnect();
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    expect(await page.evaluate(() => (window as unknown as { firstBodyTheme: string }).firstBodyTheme)).toBe('dark');
  });

  test('the switch is hidden in print', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('hw-theme-toggle')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('hw-theme-toggle')).toBeHidden();
  });

  test('with localStorage throwing the page still renders and plays', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new Error('blocked');
        },
      });
    });
    await page.clock.install();
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
    await page.getByRole('button', { name: /Switch to (dark|light) mode/ }).click();
    await page.getByRole('button', { name: /^Weather and nature/ }).click();
    await page.getByRole('button', { name: 'Play on a phone' }).click();
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeVisible();
  });
});

test.describe('AC-20 no other host', () => {
  test('a visit of every built route and a round ask only the page’s own origin', async ({ page, baseURL }) => {
    const requests: string[] = [];
    page.on('request', (r: Request) => requests.push(r.url()));
    await page.clock.install();
    await page.goto('/');
    for (const d of starters.decks) {
      await page.evaluate((h) => (location.hash = h), `#/starter/${d.id}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(d.title);
    }
    await page.evaluate(() => (location.hash = '#/nowhere'));
    await page.evaluate(() => (location.hash = '#/starter/school/phone'));
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await page.getByRole('button', { name: 'Pass', exact: true }).click();
    await page.clock.runFor(60_000);
    await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
    // Milestone 3's routes: the classroom screen with a round, an imposter deal, the print sheet, and the draft's.
    await page.evaluate(() => {
      window.print = () => undefined;
      sessionStorage.setItem('share-a-deck.draft', JSON.stringify({ title: 'Draft', cards: ['a', 'b', 'c', 'd', 'e', 'f'].map((t) => ({ t, h: `clue ${t}` })) }));
      location.hash = '#/starter/space/screen';
    });
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(60_000);
    await expect(page.locator('.result-reason')).toHaveText('Time is up');
    await page.evaluate(() => (location.hash = '#/starter/space/imposter'));
    await page.getByRole('button', { name: 'Start game' }).click();
    await page.clock.runFor(600);
    await page.getByRole('button', { name: 'Show my word' }).click();
    await page.evaluate(() => (location.hash = '#/starter/space/print'));
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    for (const m of ['', '/phone', '/screen', '/imposter', '/print']) {
      await page.evaluate((h) => (location.hash = h), `#/draft${m}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText('Draft');
    }
    // Milestone 4's routes: "Make a deck" (signed out, so it asks nothing), a pasted list, and the editor.
    await page.evaluate(() => (location.hash = '#/make'));
    await page.getByLabel('Your list: one card a line, or cards separated by commas').fill('One, Two, Three, Four, Five');
    await page.getByRole('button', { name: 'Use this list' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck');
    await page.getByRole('button', { name: 'Remove card 1' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.evaluate(() => (location.hash = '#/'));
    await page.getByRole('button', { name: 'Sign in with Google' }).click();
    await page.getByRole('button', { name: 'Email code' }).click();
    const own = new URL(baseURL!).origin;
    const network = requests.filter((u) => !u.startsWith('data:'));
    expect(network.length).toBeGreaterThan(2);
    for (const u of network) expect([own, 'https://share-a-deck.hintwise.org'], u).toContain(new URL(u).origin);
  });
});

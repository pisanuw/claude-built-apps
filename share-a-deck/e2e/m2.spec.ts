/**
 * Milestone 2 in Chromium, against `vite preview` built without Supabase env: AC-24 (a round by tilt, with readings
 * dispatched by the test), AC-25 (the listener only while tilt is on; buttons of at least 44 x 44 px), AC-27 (text
 * sizes, wrapping, right-to-left words), AC-31 (the card themes' colours, reduced motion), AC-33 (teams), S3-4's
 * held-key step, the focus during the countdown (Manager's note on M1) and TR-sad-5 (a failed sign-in's address).
 */
import { expect, test, type Page } from '@playwright/test';

const PHONE = { width: 375, height: 667 };

/** A reading as the browser sends it. */
async function orient(page: Page, beta: number, gamma = 0) {
  await page.evaluate(([b, g]) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: b, gamma: g })), [beta, gamma]);
}

/** Counts the page's deviceorientation listeners: added, and live now. */
async function countListeners(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __tilt: { added: number; live: Set<unknown> } };
    w.__tilt = { added: 0, live: new Set() };
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    window.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => {
      if (type === 'deviceorientation') {
        w.__tilt.added++;
        w.__tilt.live.add(fn);
      }
      add(type, fn, o);
    }) as typeof window.addEventListener;
    window.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => {
      if (type === 'deviceorientation') w.__tilt.live.delete(fn);
      remove(type, fn, o);
    }) as typeof window.removeEventListener;
  });
  return async () =>
    page.evaluate(() => {
      const t = (window as unknown as { __tilt: { added: number; live: Set<unknown> } }).__tilt;
      return { added: t.added, live: t.live.size };
    });
}

/** Opens a deck's round setup afresh: a goto to the URL already open would not draw it again. */
async function setup(page: Page, deck = 'animals') {
  await page.goto('/#/');
  await page.goto(`/#/starter/${deck}/phone`);
  await expect(page.getByRole('button', { name: /^Start (round|game)$/ })).toBeVisible();
}

const feedback = (page: Page) => page.locator('.word-card .feedback');
const score = (page: Page) => page.locator('.score');

test.describe('AC-24 and AC-25 a round by tilt', () => {
  // This Chromium has DeviceOrientationEvent.requestPermission (it answers "prompt" without these, "granted" with them).
  test.use({ viewport: PHONE, permissions: ['accelerometer', 'gyroscope', 'magnetometer'] });

  test('3 down tilts, 2 up tilts and 1 press: Correct 4, Passed 2; each tilt once, its colour and words for 700 ms', async ({ page }) => {
    const listeners = await countListeners(page);
    await page.clock.install();
    await setup(page, 'animals');
    // The clock stands still between the test's steps, so 699 ms and 700 ms are exact.
    await page.clock.pauseAt(Date.now() + 10_000);
    await expect(page.locator('.tilt-mode')).toHaveText('Buttons only');
    expect(await listeners()).toEqual({ added: 0, live: 0 });
    await page.getByRole('button', { name: 'Turn on tilt' }).click();
    await expect(page.locator('.tilt-words')).toHaveText('Tilt is on. Hold the phone to your forehead.');
    expect(await listeners()).toEqual({ added: 1, live: 1 });
    await orient(page, 90);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await orient(page, 90);
    const colours = await page.evaluate(() => {
      const s = getComputedStyle(document.documentElement);
      return { correct: s.getPropertyValue('--correct').trim(), pass: s.getPropertyValue('--pass').trim() };
    });
    const rgbOf = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
    const tilt = async (beta: number, words: 'Correct' | 'Pass') => {
      // The phone held past the threshold sends many readings: one answer.
      for (let i = 0; i < 4; i++) await orient(page, beta + i);
      await expect(feedback(page)).toBeVisible();
      await expect(feedback(page)).toHaveText(words);
      await expect(feedback(page).locator('svg')).toHaveCount(1);
      expect(await feedback(page).evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(rgbOf(words === 'Correct' ? colours.correct : colours.pass));
      // The word is hidden under the feedback; the buttons stay on the screen.
      await expect(page.locator('.word-region')).toHaveCSS('visibility', 'hidden');
      await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeVisible();
      await page.clock.runFor(699);
      await expect(feedback(page)).toBeVisible();
      await page.clock.runFor(1);
      await expect(feedback(page)).toBeHidden();
      await expect(page.locator('.word-region')).toHaveCSS('visibility', 'visible');
      await orient(page, 90);
    };
    await tilt(140, 'Correct');
    await expect(score(page)).toHaveText('Score: 1');
    await tilt(130, 'Correct');
    await tilt(40, 'Pass');
    await tilt(150, 'Correct');
    await tilt(30, 'Pass');
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await expect(score(page)).toHaveText('Score: 4');
    // Every action tilt does is a visible button of at least 44 x 44 px (WCAG 2.5.1, 2.5.4).
    for (const name of ['Correct', 'Pass', 'Turn off tilt']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.width, name).toBeGreaterThanOrEqual(44);
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
    expect(await listeners()).toEqual({ added: 1, live: 1 });
    await page.clock.runFor(60_000);
    await expect(page.getByText('Correct: 4', { exact: true })).toBeVisible();
    await expect(page.getByText('Passed: 2', { exact: true })).toBeVisible();
  });

  test('Buttons only: no listener in a round; turned off during a round, the listener goes at once', async ({ page }) => {
    const listeners = await countListeners(page);
    await page.clock.install();
    await setup(page, 'space');
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await page.clock.runFor(60_000);
    expect(await listeners()).toEqual({ added: 0, live: 0 });
    await page.getByRole('button', { name: 'Play again' }).click();
    await setup(page, 'food');
    await page.getByRole('button', { name: 'Turn on tilt' }).click();
    await expect(page.locator('.tilt-words')).toHaveText('Tilt is on. Hold the phone to your forehead.');
    await orient(page, 90);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    expect((await listeners()).live).toBe(1);
    await page.getByRole('button', { name: 'Turn off tilt' }).click();
    expect((await listeners()).live).toBe(0);
    await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeFocused();
    await orient(page, 90);
    await orient(page, 150);
    await expect(score(page)).toHaveText('Score: 0');
  });

  test('"Resume" with tilt on answers nothing until the phone is held upright again (R2.1-1)', async ({ page }) => {
    await page.clock.install();
    await setup(page, 'animals');
    await page.clock.pauseAt(Date.now() + 10_000);
    await page.getByRole('button', { name: 'Turn on tilt' }).click();
    await expect(page.locator('.tilt-words')).toHaveText('Tilt is on. Hold the phone to your forehead.');
    await orient(page, 90);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await orient(page, 90);
    const w = await page.getByRole('region', { name: 'Word' }).textContent();
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.getByRole('button', { name: 'Resume' }).click();
    // In the hand, screen up, then face down: nothing.
    await orient(page, 45);
    await orient(page, 180);
    await expect(score(page)).toHaveText('Score: 0');
    await expect(page.getByRole('region', { name: 'Word' })).toHaveText(w!);
    await expect(page.locator('.passes')).toHaveCount(0);
    // Back at the forehead, then a real down tilt.
    await orient(page, 90);
    await page.clock.runFor(600);
    await orient(page, 140);
    await expect(score(page)).toHaveText('Score: 1');
  });

  test('with no reading in 2 seconds, the page says so and tilt goes off', async ({ page }) => {
    await page.clock.install();
    await setup(page, 'space');
    await page.getByRole('button', { name: 'Turn on tilt' }).click();
    await page.clock.runFor(2000);
    await expect(page.locator('.tilt-words')).toHaveText('This device did not send tilt readings. Use the buttons.');
    await expect(page.locator('.tilt-mode')).toHaveText('Buttons only');
  });
});

test.describe('AC-27 text sizes and words', () => {
  test.use({ viewport: PHONE });

  test('Normal, Large and Huge give at least 32, 48 and 72 px; 40 characters wrap in the card; Arabic runs right to left', async ({ page }) => {
    await page.clock.install();
    for (const [size, px] of [
      ['normal', 32],
      ['large', 48],
      ['huge', 72],
    ] as const) {
      await setup(page, 'animals');
      await page.getByLabel('Text size', { exact: true }).selectOption(size);
      await page.getByLabel('Countdown', { exact: true }).selectOption('0');
      await page.getByRole('button', { name: 'Start round' }).click();
      // Until a card of 12 characters or fewer is on show.
      for (let i = 0; i < 40 && ((await page.locator('.word').textContent()) ?? '').length > 12; i++) await page.getByRole('button', { name: 'Pass', exact: true }).click();
      const short = await page.locator('.word').evaluate((e) => ({ text: e.textContent!, px: parseFloat(getComputedStyle(e).fontSize) }));
      expect(short.text.length).toBeLessThanOrEqual(12);
      expect(short.px, `${size}: "${short.text}"`).toBeGreaterThanOrEqual(px);
      // A 40-character card, written into the word as the page writes it (the class for a long card included).
      for (const forty of ['Pneumonoultramicroscopicsilicovolcanoco', 'The quick brown fox jumps over a lazy dog']) {
        const m = await page.locator('.word').evaluate((e, t) => {
          e.textContent = t;
          e.classList.add('long');
          const card = e.closest('.word-card')!;
          const wr = e.getBoundingClientRect();
          const cr = card.getBoundingClientRect();
          return { len: t.length, inside: wr.left >= cr.left - 0.5 && wr.right <= cr.right + 0.5, overflow: card.scrollWidth - card.clientWidth, lines: Math.round(wr.height / parseFloat(getComputedStyle(e).lineHeight)), page: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        }, forty);
        expect(m.len).toBeGreaterThanOrEqual(39);
        expect(m.inside, `${size}: ${forty}`).toBe(true);
        expect(m.overflow).toBeLessThanOrEqual(0);
        expect(m.page).toBe(0);
        expect(m.lines).toBeGreaterThanOrEqual(2);
      }
      const rtl = await page.locator('.word').evaluate((e) => {
        e.textContent = 'قطة';
        return { dir: e.getAttribute('dir'), direction: getComputedStyle(e).direction };
      });
      expect(rtl).toEqual({ dir: 'auto', direction: 'rtl' });
    }
  });
});

test.describe('AC-31 card themes and motion', () => {
  test.use({ viewport: PHONE });

  test('the word meets 4.5:1 on every card theme in both page themes, as the browser computes them', async ({ page }) => {
    await page.clock.install();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await setup(page, 'animals');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await page.getByLabel('Countdown', { exact: true }).selectOption('0');
      await page.getByRole('button', { name: 'Start round' }).click();
      const ratios = await page.evaluate(() => {
        const parse = (c: string) => c.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
        const lum = (c: number[]) => {
          const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const card = document.querySelector<HTMLElement>('.word-card')!;
        const word = document.querySelector<HTMLElement>('.word')!;
        const out: Record<string, number> = {};
        for (const t of ['sunrise', 'ocean', 'meadow', 'midnight']) {
          card.dataset.card = t;
          const [a, b] = [lum(parse(getComputedStyle(word).color)), lum(parse(getComputedStyle(card).backgroundColor))].sort((x, y) => y - x);
          out[t] = (a + 0.05) / (b + 0.05);
        }
        return out;
      });
      for (const [t, r] of Object.entries(ratios)) expect(r, `${scheme} ${t}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('the feedback flashes and the countdown pulses; with reduced motion, by the device or the setting, no animation runs', async ({ page }) => {
    await page.clock.install();
    const animations = async () => {
      await page.getByRole('button', { name: 'Start round' }).click();
      const pulse = await page.locator('.countdown').evaluate((e) => getComputedStyle(e).animationName);
      await page.clock.runFor(3000);
      await page.getByRole('button', { name: 'Pass', exact: true }).click();
      const flash = await feedback(page).evaluate((e) => getComputedStyle(e).animationName);
      await expect(feedback(page)).toHaveText('Pass');
      return [pulse, flash];
    };
    await setup(page, 'animals');
    expect(await animations()).toEqual(['sad-pulse', 'sad-flash']);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await setup(page, 'animals');
    expect(await animations()).toEqual(['none', 'none']);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await setup(page, 'animals');
    await page.getByLabel('Reduce motion', { exact: true }).check();
    expect(await animations()).toEqual(['none', 'none']);
  });
});

test.describe('AC-33 teams', () => {
  test.use({ viewport: PHONE });

  test('3 teams, 2 rounds each, the pass-the-phone screens, the winner, play again, new game; names kept nowhere', async ({ page }) => {
    const bodies: string[] = [];
    page.on('request', (r) => bodies.push(`${r.url()} ${r.postData() ?? ''}`));
    await page.clock.install();
    await setup(page, 'animals');
    await page.getByLabel('Teams', { exact: true }).selectOption('3');
    await page.getByLabel('Team 1 name', { exact: true }).fill('Red');
    await page.getByLabel('Team 2 name', { exact: true }).fill('Blue');
    await page.getByLabel('Game ends', { exact: true }).selectOption('rounds:2');
    await page.getByRole('button', { name: 'Start game' }).click();
    const order = ['Red', 'Blue', 'Team 3'];
    const scores = [1, 3, 0, 2, 1, 1];
    const totals = [0, 0, 0];
    for (let r = 0; r < 6; r++) {
      const team = order[r % 3];
      await expect(page.locator('.up-next')).toHaveText(`${team} is up next`);
      await expect(page.locator('.scoreboard tbody tr')).toHaveText(order.map((n, i) => new RegExp(`^${n}\\s*${Math.floor((r + 2 - i) / 3)}\\s*${totals[i]}$`)));
      await page.getByRole('button', { name: 'Start round' }).click();
      await page.clock.runFor(3000);
      await expect(page.locator('.team-turn')).toHaveText(`${team} is playing`);
      for (let i = 0; i < scores[r]; i++) await page.getByRole('button', { name: 'Correct', exact: true }).click();
      await page.clock.runFor(60_000);
      totals[r % 3] += scores[r];
    }
    await expect(page.locator('.winner')).toHaveText('Blue wins');
    await expect(page.locator('.winner')).toBeFocused();
    await expect(page.locator('.scoreboard tbody tr')).toHaveText([/^Red\s*2\s*3$/, /^Blue\s*2\s*4$/, /^Team 3\s*2\s*1$/]);
    await page.getByRole('button', { name: 'Play again with the same teams' }).click();
    await expect(page.locator('.up-next')).toHaveText('Red is up next');
    await expect(page.locator('.scoreboard tbody tr')).toHaveText([/^Red\s*0\s*0$/, /^Blue\s*0\s*0$/, /^Team 3\s*0\s*0$/]);
    await page.getByRole('button', { name: 'New game' }).click();
    await expect(page.getByRole('button', { name: 'Start game' })).toBeVisible();
    const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    expect(stored).not.toMatch(/Red|Blue|Team 3/);
    for (const b of bodies) expect(b).not.toMatch(/Red|Blue/);
  });

  test('a 20-letter name with no space does not scroll the page sideways at 320 px (R2.1-8)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.clock.install();
    await setup(page, 'animals');
    await page.getByLabel('Teams', { exact: true }).selectOption('2');
    await page.getByLabel('Team 1 name', { exact: true }).fill('W'.repeat(20));
    await page.getByLabel('Team 2 name', { exact: true }).fill('THUNDERBOLTWARRIORS!');
    await page.getByLabel('Game ends', { exact: true }).selectOption('rounds:1');
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.getByRole('button', { name: 'Start game' }).click();
    await expect(page.locator('.up-next')).toHaveText(`${'W'.repeat(20)} is up next`);
    expect(await sideways()).toBe(0);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await expect(page.locator('.team-turn')).toHaveText(`${'W'.repeat(20)} is playing`);
    expect(await sideways()).toBe(0);
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await page.clock.runFor(60_000);
    expect(await sideways()).toBe(0);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(63_000);
    await expect(page.locator('.winner')).toHaveText(`${'W'.repeat(20)} wins`);
    expect(await sideways()).toBe(0);
  });

  test('a tie names the tied teams and plays one more round for them', async ({ page }) => {
    await page.clock.install();
    await setup(page, 'animals');
    await page.getByLabel('Teams', { exact: true }).selectOption('2');
    await page.getByLabel('Game ends', { exact: true }).selectOption('rounds:1');
    await page.getByRole('button', { name: 'Start game' }).click();
    for (let r = 0; r < 2; r++) {
      await page.getByRole('button', { name: 'Start round' }).click();
      await page.clock.runFor(3000);
      await page.getByRole('button', { name: 'Correct', exact: true }).click();
      await page.clock.runFor(60_000);
    }
    await expect(page.locator('.winner')).toHaveText('A tie between Team 1 and Team 2');
    await page.getByRole('button', { name: 'Play one more round' }).click();
    await expect(page.locator('.up-next')).toHaveText('Team 1 is up next');
  });
});

test.describe('S3-4 held keys, and the focus', () => {
  test.use({ viewport: PHONE });

  test('Enter or Space held on Correct or Pass answers once; held on the screen between rounds it starts nothing', async ({ page }) => {
    await page.clock.install();
    await setup(page, 'animals');
    await page.getByRole('button', { name: 'Start round' }).click();
    // The countdown keeps the focus on the heading, not on the page.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('H1');
    await page.clock.runFor(3000);
    await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeFocused();
    for (let i = 0; i < 6; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(score(page)).toHaveText('Score: 1');
    await page.getByRole('button', { name: 'Pass', exact: true }).focus();
    for (let i = 0; i < 6; i++) await page.keyboard.down(' ');
    await page.keyboard.up(' ');
    await page.clock.runFor(60_000);
    await expect(page.getByText('Correct: 1', { exact: true })).toBeVisible();
    await expect(page.getByText('Passed: 1', { exact: true })).toBeVisible();

    // Teams: Enter held as a round ends lands on the result line; the next round does not start.
    await setup(page, 'animals');
    await page.getByLabel('Teams', { exact: true }).selectOption('2');
    await page.getByRole('button', { name: 'Start game' }).click();
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000 + 59_850);
    await page.keyboard.down('Enter');
    await page.clock.runFor(300);
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(page.locator('.up-next')).toHaveText('Team 2 is up next');
    await expect(page.locator('.countdown')).toHaveCount(0);
  });
});

test.describe('TR-sad-5 a failed sign-in', () => {
  test('comes back to home with a sentence, and the address is cleaned', async ({ page }) => {
    await page.goto('/?error=access_denied&error_code=403#error=access_denied&error_code=403&error_description=Denied');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
    await expect(page.locator('.notice')).toHaveText('The sign-in did not finish. Try again.');
    expect(new URL(page.url()).hash).toBe('#/');
    expect(new URL(page.url()).search).toBe('');
  });
});

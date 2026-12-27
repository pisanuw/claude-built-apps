/**
 * Milestone 6 on the preview build (no sign-in): axe-core on every route and every state shown after a press, in both
 * themes, at 375 px and the default width (AC-43); a keyboard-only walkthrough (AC-44); no sideways scroll and 44 px
 * targets at 375 x 667 and 320 x 568, the states after a press included (AC-45, S2-8); reduced motion (AC-46); and the
 * first-time visitor's walkthrough at 375 x 667 (AC-51). The sign-in panel, My data signed in and the admin's table
 * with rows are in e2e/m6-live.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { allStrategyForms } from '../src/core/strategy';
import { axeIssues, landmarks, sideways, smallTargets } from './a11y';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function run(page: Page, pattern: string) {
  await page.getByLabel('Your pattern').fill(pattern);
  await button(page, 'Run').click();
  await expect(page.locator('.result-pattern')).toHaveText(pattern);
}

/** Each state of AC-43 and AC-45: a name, and how to reach it from a fresh page. */
const STATES: { name: string; reach: (page: Page) => Promise<void> }[] = [
  { name: 'home', reach: async (page) => void (await page.goto('/')) },
  { name: 'an unknown route (the home screen)', reach: async (page) => void (await page.goto('/#/nowhere')) },
  {
    name: '#/p/ABB with the reveal open',
    reach: async (page) => {
      await page.goto('/#/p/ABB');
      await button(page, 'Why does that work?').click();
    },
  },
  {
    name: "the chart's table",
    reach: async (page) => {
      await page.goto('/#/p/ABB');
      await button(page, 'Show the numbers').click();
    },
  },
  {
    name: 'an open hint',
    reach: async (page) => {
      await page.goto('/');
      await page.getByRole('button', { name: /^Hint: / }).first().click();
    },
  },
  {
    name: 'the single players',
    reach: async (page) => {
      await page.goto('/#/p/ABB');
      await button(page, 'Show 5 single players').click();
    },
  },
  {
    name: "the seeing player's line",
    reach: async (page) => {
      await page.goto('/#/p/ABB');
      await button(page, 'Run that player').click();
    },
  },
  {
    name: 'the step-by-step player after a toss',
    reach: async (page) => {
      await page.goto('/#/p/ABB');
      await button(page, 'Toss A').click();
    },
  },
  {
    name: 'the full-list message',
    reach: async (page) => {
      await page.goto('/');
      const forms = allStrategyForms(12).filter((f) => f.length >= 9).slice(0, 500);
      await page.evaluate((f) => localStorage.setItem('two-losing-games.patterns', JSON.stringify(f)), forms);
      await page.reload();
      await run(page, 'ABB');
      await expect(page.locator('.result-full')).toBeVisible();
    },
  },
  {
    name: 'the link shown to copy by hand',
    reach: async (page) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
      await page.goto('/#/p/ABB');
      await button(page, 'Copy link to this pattern').click();
    },
  },
  { name: '#/data', reach: async (page) => void (await page.goto('/#/data')) },
  { name: '#/admin', reach: async (page) => void (await page.goto('/#/admin')) },
  { name: '#/about', reach: async (page) => void (await page.goto('/#/about')) },
];

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-43 (${scheme}, ${width} px): axe-core finds no serious or critical issue on any route or state; one main and one h1 each`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      await page.emulateMedia({ colorScheme: scheme });
      const found: Record<string, string[]> = {};
      for (const s of STATES) {
        await s.reach(page);
        expect(await landmarks(page), s.name).toEqual([1, 1]);
        const issues = await axeIssues(page);
        if (issues.length) found[s.name] = issues;
      }
      expect(found).toEqual({});
      // An unknown route shows the home screen.
      await page.goto('/#/nowhere');
      await expect(page.getByText('Two games. Each one loses chips. Mix them so your chips climb.')).toBeVisible();
    });
  }
}

for (const [width, height] of [
  [375, 667],
  [320, 568],
] as const) {
  test(`AC-45 (${width} x ${height}): no sideways scroll, and every button and input at least 44 x 44 px, the states after a press included`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const found: Record<string, string[]> = {};
    for (const s of STATES) {
      await s.reach(page);
      const small = await smallTargets(page);
      if (await sideways(page)) small.push('sideways scroll');
      if (small.length) found[s.name] = small;
    }
    expect(found).toEqual({});
  });
}

test('AC-44: by keyboard alone, the walkthrough plays A and B, runs ABB, uses the step player, asks a hint and copies a link; focus is visible on every control; the chart\'s figures are reachable as text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  /** Presses Tab until the control named `name` has the focus, checking that each control reached shows it. */
  const tabTo = async (name: string | RegExp) => {
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        // Into a shadow root (the theme switch's button lives in one).
        let e = document.activeElement as HTMLElement | null;
        while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement as HTMLElement;
        if (!e || e === document.body) return null;
        const s = getComputedStyle(e);
        const visible = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow !== 'none' && s.boxShadow !== '');
        return { name: e.id === 'pattern' ? '#pattern' : (e.getAttribute('aria-label') ?? e.textContent ?? '').trim(), tag: e.tagName, visible };
      });
      if (!f) continue;
      expect(f.visible, `focus visible on ${f.tag} "${f.name}"`).toBe(true);
      if (typeof name === 'string' ? f.name === name : name.test(f.name)) return;
    }
    throw new Error(`never reached ${name}`);
  };
  await tabTo('Play game A');
  await page.keyboard.press('Enter');
  await expect(page.locator('.result-pattern')).toHaveText('A');
  await tabTo('Play game B');
  await page.keyboard.press('Enter');
  await expect(page.locator('.result-pattern')).toHaveText('B');
  await tabTo('Run ABB');
  await page.keyboard.press('Enter');
  await expect(page.locator('.result-pattern')).toHaveText('ABB');
  // The pattern box by keys: type and Enter.
  await tabTo('#pattern');
  await page.keyboard.type('aab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.result-pattern')).toHaveText('AAB');
  // The chart's figures as text.
  await tabTo('Show the numbers');
  await page.keyboard.press('Enter');
  await expect(page.locator('.chart table')).toBeVisible();
  await expect(page.locator('.chart table')).toContainText('1,000');
  // The step-by-step player.
  await tabTo('Next turn');
  await page.keyboard.press('Enter');
  await expect(page.locator('.step-status')).not.toHaveText('');
  // A hint.
  await tabTo(/^Hint: /);
  await page.keyboard.press('Enter');
  await expect(page.locator('.hint:not([hidden])').first()).toBeVisible();
  // Copy a link: Shift+Tab back up the page to it.
  for (let i = 0; i < 120; i++) {
    await page.keyboard.press('Shift+Tab');
    if ((await page.evaluate(() => document.activeElement?.textContent?.trim())) === 'Copy link to this pattern') break;
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('.share-pattern .copy-status')).toHaveText('Copied.');
});

for (const motion of ['reduce', 'no-preference'] as const) {
  test(`AC-46 (${motion}): the lines and the dial are drawn at once, with no animation, and the exact drift is shown with them`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.goto('/');
    await run(page, 'ABB');
    const state = await page.evaluate(() => ({
      animations: document.getAnimations().length,
      lines: document.querySelectorAll('.chart svg path, .chart svg polyline').length,
      drift: document.querySelector('.result-drift')?.textContent ?? '',
      dial: document.querySelectorAll('.reveal svg *').length,
    }));
    expect(state.animations).toBe(0);
    expect(state.lines).toBeGreaterThan(0);
    expect(state.drift).toContain('+57.4');
    expect(state.dial).toBeGreaterThan(0);
  });
}

test('AC-51: a first-time visitor at 375 x 667 goes from the first screen through A, B, ABB, the reveal and a second goal, each next step in view', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const inView = async (name: string) => {
    const b = button(page, name).first();
    await expect(b).toBeInViewport();
    return b;
  };
  await (await inView('Play game A')).click();
  await expect(page.locator('.verdict')).toHaveText('Sinks');
  await (await inView('Play game B')).click();
  await expect(page.locator('.verdict')).toHaveText('Sinks');
  await (await inView('Run ABB')).click();
  await expect(page.locator('.verdict')).toHaveText('Climbs');
  await expect(page.locator('.goal-count')).toHaveText('1 of 6 solved');
  await (await inView('Why does that work?')).click();
  await expect(page.locator('#reveal-heading, .reveal h2').first()).toBeFocused();
  await expect(page.locator('.reveal h2').first()).toBeInViewport();
  // A second goal: the hint of "Use more A than B, and still climb" leads to a pattern; the box is reached and run.
  await page.getByRole('button', { name: 'Hint: Use more A than B, and still climb' }).click();
  await expect(page.locator('#hint-G2')).toBeVisible();
  await page.getByLabel('Your pattern').fill('AAB');
  await button(page, 'Run').click();
  await expect(page.locator('.verdict')).toHaveText('Climbs');
  await expect(page.locator('.goal-status')).toHaveText('Goal solved: Use more A than B, and still climb.');
  await expect(page.locator('.goal-count')).toHaveText('2 of 6 solved');
  await expect(page.locator('.verdict')).toBeInViewport();
});

for (const width of [320, 375, 1280]) {
  test(`the links under the game (${width} px): "About" and "My data" stand apart, never read as one word, each 44 px high`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    const [about, data] = await Promise.all([page.locator('.links a', { hasText: 'About' }).boundingBox(), page.locator('.links a', { hasText: 'My data' }).boundingBox()]);
    const apart = data!.y >= about!.y + about!.height || data!.x - (about!.x + about!.width) >= 16;
    expect(apart).toBe(true);
    expect(Math.min(about!.height, data!.height)).toBeGreaterThanOrEqual(44);
    expect(await page.locator('.links').innerText()).not.toContain('AboutMy data');
  });
}

/**
 * Milestone 6 on the build without Supabase env (project "preview"): `#/how` as a visitor reads it (AC-38), the game's
 * events in a real browser (AC-39), axe on every signed-out route and state at 375 and 1280 in both themes with no
 * sideways scroll (AC-40), and the layout shift of the home page with the scripts held until the first paint and the
 * deploy's footer injected (AC-41). The signed-in states are in e2e/m6-account.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { encodeNotebook } from '../src/core/link';
import { SPEC_PRIVACY } from '../test/spec-privacy';
import { axe, serious, setTheme, sideways } from './a11y';
import { FOOTER_FOUND, shiftsOf } from './shift';

const main = (page: Page) => page.locator('main#app');
const line = (page: Page, n: number) => main(page).locator(`button.line[data-line="${n}"]`);
const retrain = (page: Page) => main(page).getByRole('button', { name: 'Retrain', exact: true });

/** A friend's notebook whose AI, with lines 2 and 3 crossed out, loops and is cut at 20 words ("It stopped after 20 words."). */
const LOOP = encodeNotebook('red fox', ['red fox red fox red fox runs.', 'the red fox.', 'a red fox.', 'my red fox.', 'red fox runs.']);
const FRIEND = encodeNotebook('Penguins are', ['Owls are birds that fly at night.', 'Swifts are birds that fly for months.', 'Penguins are birds that swim.']);

test('AC-38: #/how explains the rule with the Penguins, holds the three sentences and P-1 to P-7 word for word, and is linked from the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/#/');
  await page.locator('header .top-links').getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(main(page).locator('h1')).toHaveText('How it works');
  await expect(main(page).locator('h1')).toBeFocused();
  const body = main(page);
  for (const s of [
    'This AI looks at its last two words and picks the word that came after them most often in its notebook.',
    'Large chatbots are far bigger and built differently.',
    'They too are built to produce likely words, and likely is not the same as checked.',
    'After "birds that" it counted "fly" 2 times and "swim" 1 time, so it wrote "fly".',
  ])
    await expect(body).toContainText(s);
  const kept = body.getByTestId('kept').locator('p');
  for (const [i, p] of SPEC_PRIVACY.entries()) await expect(kept.nth(i)).toHaveText(p);
  expect(await body.innerText()).not.toMatch(/no tracking|nothing is sent anywhere/i);
  expect(await sideways(page)).toBe(0);
});

test('AC-39: the six events reach window.hintwise.track with props only from case and perfect, and never a line', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete (navigator as unknown as { share?: unknown }).share;
    const w = window as unknown as { __events: unknown[]; hintwise: unknown };
    w.__events = [];
    w.hintwise = { track: (name: string, props: unknown) => w.__events.push([name, props]) };
  });
  const events = () => page.evaluate(() => (window as unknown as { __events: [string, Record<string, unknown>][] }).__events);
  await page.goto('/#/case/01');
  await line(page, 2).click();
  await retrain(page).click();
  await main(page).getByRole('button', { name: 'Send to a friend', exact: true }).click();
  await expect(main(page).getByTestId('share-status')).toHaveText('Copied');
  await page.evaluate(() => (location.hash = '#/make'));
  await main(page).getByRole('button', { name: 'Show me an example', exact: true }).click();
  await main(page).locator('button.untold-item').first().click();
  await main(page).getByRole('button', { name: 'Make a link', exact: true }).click();
  await expect(main(page).getByTestId('share-status').last()).toHaveText('Copied');
  await page.evaluate((c) => (location.hash = `#/p/${c}`), FRIEND);
  await line(page, 1).click();
  await line(page, 2).click();
  await retrain(page).click();
  await expect(main(page).getByTestId('result-line')).toBeVisible();
  const got = await events();
  expect(got).toEqual([
    ['case_opened', { case: '01' }],
    ['retrained', { case: '01' }],
    ['solved', { case: '01', perfect: true }],
    ['shared', { case: '01' }],
    ['link_made', { case: 'own' }],
    ['link_opened', { case: 'own' }],
    ['retrained', { case: 'own' }],
    ['solved', { case: 'own', perfect: true }],
  ]);
  expect(JSON.stringify(got)).not.toMatch(/penguin|owl|swift|bird/i);
});

/** Every signed-out route and state of AC-40, drawn on the page; each returns once the state is on screen. */
/** Opens `url` afresh: a hash the page is already on would otherwise keep its state. */
async function visit(p: Page, url: string) {
  await p.goto(url);
  // The notebook draft of an earlier state would make "Show me an example" ask first (AC-54).
  await p.evaluate(() => sessionStorage.clear());
  await p.reload();
}

const STATES: { name: string; draw: (page: Page) => Promise<void> }[] = [
  { name: 'home', draw: async (p) => (await visit(p, '/#/'), await expect(main(p).getByTestId('sentence')).toBeVisible()) },
  { name: 'a case (07)', draw: async (p) => (await visit(p, '/#/case/07'), await expect(main(p).getByTestId('sentence')).toBeVisible()) },
  {
    name: 'a solved case, the memory control open',
    draw: async (p) => {
      await visit(p, '/#/case/01');
      await line(p, 2).click();
      await retrain(p).click();
      await main(p).locator('details.memory summary').click();
      await expect(main(p).getByTestId('memory')).toBeVisible();
    },
  },
  {
    name: 'the word panel with its tie line',
    draw: async (p) => {
      await visit(p, '/#/case/01');
      await main(p).getByRole('button', { name: 'Why "at"?', exact: true }).click();
      await expect(main(p).getByTestId('panel-note')).toHaveText('A tie: the line higher up wins.');
    },
  },
  {
    name: 'the word panel with "It stopped after 20 words."',
    draw: async (p) => {
      await visit(p, `/#/p/${LOOP}`);
      await line(p, 2).click();
      await line(p, 3).click();
      await retrain(p).click();
      await main(p).getByRole('button', { name: 'Why does it stop here?', exact: true }).click();
      await expect(main(p).getByTestId('panel-note')).toHaveText('It stopped after 20 words.');
    },
  },
  { name: 'the case list', draw: async (p) => (await visit(p, '/#/cases'), await expect(main(p).getByTestId('solved-count')).toBeVisible()) },
  { name: 'make', draw: async (p) => (await visit(p, '/#/make'), await expect(main(p).getByTestId('notebook-box')).toBeVisible()) },
  {
    name: 'make with a rule error',
    draw: async (p) => {
      await visit(p, '/#/make');
      await main(p).getByTestId('notebook-box').fill('Cats <b> purr.\nDogs bark loudly.\nCows eat grass.');
      await expect(main(p).getByTestId('problems')).toBeVisible();
    },
  },
  {
    name: 'make with "Things nobody said" and a sentence chosen',
    draw: async (p) => {
      await visit(p, '/#/make');
      await main(p).getByRole('button', { name: 'Show me an example', exact: true }).click();
      await main(p).locator('button.untold-item').first().click();
      await expect(main(p).getByTestId('fewest')).toBeVisible();
    },
  },
  { name: "a friend's link", draw: async (p) => (await visit(p, `/#/p/${FRIEND}`), await expect(main(p).getByTestId('banner')).toBeVisible()) },
  { name: 'a broken link', draw: async (p) => (await visit(p, '/#/p/broken'), await expect(main(p).locator('h1')).toHaveText('This link is broken. Ask for a new one.')) },
  { name: 'not found', draw: async (p) => (await visit(p, '/#/nowhere'), await expect(main(p).locator('h1')).toHaveText('Nothing here.')) },
  { name: 'data', draw: async (p) => (await visit(p, '/#/data'), await expect(main(p).getByTestId('kept')).toBeVisible()) },
  {
    name: "data's confirmation (signed out)",
    draw: async (p) => {
      await visit(p, '/#/data');
      await main(p).getByRole('button', { name: 'Clear progress on this device', exact: true }).click();
      await expect(main(p).getByTestId('confirm')).toBeVisible();
    },
  },
  { name: 'admin', draw: async (p) => (await visit(p, '/#/admin'), await expect(main(p).getByTestId('admin-state')).toBeVisible()) },
  { name: 'how', draw: async (p) => (await visit(p, '/#/how'), await expect(main(p).getByTestId('kept')).toBeVisible()) },
  {
    name: 'the email-code panel open',
    draw: async (p) => {
      await visit(p, '/#/case/01');
      await p.locator('#signin').getByRole('button', { name: 'Email code', exact: true }).click();
      await expect(p.locator('#signin .hw-signin-panel')).toBeVisible();
    },
  },
];

for (const width of [375, 1280]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`AC-40 at ${width}, ${theme}: axe finds no serious or critical violation on any signed-out route or state, and nothing scrolls sideways`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: width < 640 ? 667 : 800 });
      await page.goto('/#/');
      await setTheme(page, theme);
      const found: string[] = [];
      for (const s of STATES) {
        await s.draw(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.locator('#signin .hw-signin-google').waitFor({ state: 'attached' });
        for (const v of serious(await axe(page))) found.push(`${s.name}: ${v.id} (${v.impact}) ${v.nodes.join(' | ')}`);
        const side = await sideways(page);
        if (side > 0) found.push(`${s.name}: scrolls sideways by ${side}px`);
      }
      expect(found).toEqual([]);
    });
  }
}

// ---- AC-41: the layout shift with the scripts held until the first paint, and the deploy's footer injected ----

for (const vp of [
  { width: 412, height: 823 },
  { width: 1280, height: 800 },
]) {
  test(`AC-41 at ${vp.width}: the home page's layout shift is at most 0.1 with the scripts held until the first paint and the footer injected`, async ({ page }) => {
    test.skip(!FOOTER_FOUND, 'the deploy\'s footer script is in the monorepo only');
    await page.setViewportSize(vp);
    const { total, entries } = await shiftsOf(page, '/#/', async (p) => {
      await expect(main(p).getByTestId('sentence')).toBeVisible();
      await p.locator('#signin .hw-signin-google').waitFor();
    });
    test.info().annotations.push({ type: 'cls', description: JSON.stringify({ total, entries }) });
    expect(total, JSON.stringify(entries)).toBeLessThanOrEqual(0.1);
  });
}

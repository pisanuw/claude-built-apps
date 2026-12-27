/**
 * Milestone 6 on the build with the production URL (the "live-build" project), with e2e/stubs.ts and the real Postgres
 * of test/pglite-rest.ts: axe-core on the states only a build with sign-in has (the email-code panel and its code box,
 * the question about this browser's patterns, My data signed in, the admin's table with rows), in both themes at 375 px
 * and the default width (AC-43); their sizes at 375 x 667 and 320 x 568 (AC-45; the sign-in panel's own buttons keep the
 * template's size below 640 px); and every request of a game played signed out and then signed in (AC-48).
 */
import { expect, test, type Page } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { axeIssues, landmarks, sideways, smallTargets } from './a11y';
import { ANN, serve, signedIn, signInByCode } from './stubs';

let rest: PgRest;
test.beforeAll(async () => {
  rest = await PgRest.start();
});
test.beforeEach(async () => {
  await rest.db.exec(`delete from ${SCHEMA}.patterns; delete from ${SCHEMA}.visits; delete from platform.admins;`);
});

const bar = (page: Page) => page.locator('.signin-slot');

/** The states of a build with sign-in, each reached from a fresh page. */
const STATES: { name: string; reach: (page: Page) => Promise<void> }[] = [
  {
    name: 'the email-code panel',
    reach: async (page) => {
      await page.goto('/');
      await bar(page).getByRole('button', { name: 'Email code', exact: true }).click();
      await expect(bar(page).getByRole('textbox', { name: 'Email for a sign-in code', exact: true })).toBeVisible();
    },
  },
  {
    name: 'the code box after an email is sent',
    reach: async (page) => {
      await page.goto('/');
      await bar(page).getByRole('button', { name: 'Email code', exact: true }).click();
      await bar(page).getByRole('textbox', { name: 'Email for a sign-in code', exact: true }).fill(ANN.email);
      await bar(page).getByRole('button', { name: 'Email me a sign-in code', exact: true }).click();
      await expect(bar(page).getByRole('textbox', { name: 'Sign-in code', exact: true })).toBeVisible();
    },
  },
  {
    name: "the question about this browser's patterns",
    reach: async (page) => {
      await page.goto('/');
      await page.evaluate(() => localStorage.setItem('two-losing-games.patterns', '["AAB","ABB"]'));
      await signedIn(page, rest, ANN);
      await expect(page.locator('.browser-question')).not.toHaveText('');
    },
  },
  {
    name: 'My data signed in',
    reach: async (page) => {
      await signedIn(page, rest, ANN, '/#/data');
      await expect(page.locator('.data-summary')).toHaveText(/You have|no saved/);
    },
  },
  {
    name: "the admin's table with rows",
    reach: async (page) => {
      await rest.addUser(ANN.id, ANN.email);
      await rest.db.query('insert into platform.admins (user_id) values ($1) on conflict do nothing', [ANN.id]);
      await signedIn(page, rest, ANN, '/#/admin');
      await expect(page.locator('.admin-table')).toBeVisible();
    },
  },
];

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`AC-43 (${scheme}, ${width} px): the states of a build with sign-in have no serious or critical issue; one main and one h1 each`, async ({ page }) => {
      await serve(page, rest);
      await page.setViewportSize({ width, height: width === 375 ? 667 : 800 });
      await page.emulateMedia({ colorScheme: scheme });
      const found: Record<string, string[]> = {};
      for (const s of STATES) {
        await page.evaluate(() => localStorage.clear()).catch(() => undefined);
        await s.reach(page);
        expect(await landmarks(page), s.name).toEqual([1, 1]);
        const issues = await axeIssues(page);
        if (issues.length) found[s.name] = issues;
      }
      expect(found).toEqual({});
    });
  }
}

for (const [width, height] of [
  [375, 667],
  [320, 568],
] as const) {
  test(`AC-45 (${width} x ${height}): the states of a build with sign-in: no sideways scroll, 44 px targets outside the sign-in panel`, async ({ page }) => {
    await serve(page, rest);
    await page.setViewportSize({ width, height });
    const found: Record<string, string[]> = {};
    for (const s of STATES) {
      await page.evaluate(() => localStorage.clear()).catch(() => undefined);
      await s.reach(page);
      const small = await smallTargets(page);
      if (await sideways(page)) small.push('sideways scroll');
      if (small.length) found[s.name] = small;
    }
    expect(found).toEqual({});
  });
}

test('AC-48: every request of a game played signed out, then signed in by code, goes to this origin, auth.hintwise.org or Cloudflare\'s challenge hosts', async ({ page, baseURL }) => {
  await serve(page, rest);
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play game A' }).click();
  await page.getByRole('button', { name: 'Play game B' }).click();
  await page.getByRole('button', { name: 'Run ABB' }).first().click();
  await page.getByRole('button', { name: 'Why does that work?' }).click();
  await page.getByRole('button', { name: 'Next turn' }).click();
  await page.goto('/#/about');
  await page.goto('/#/');
  await signInByCode(page, ANN.email);
  await page.getByRole('button', { name: 'Add them', exact: true }).click();
  await page.getByLabel('Your pattern').fill('ABABB');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.locator('.tried-list li[data-form="ABABB"]')).toBeVisible();
  await page.goto('/#/data');
  await expect(page.locator('.data-summary')).toHaveText(/You have/);
  const own = new URL(String(baseURL)).host;
  const allowed = (h: string) => h === own || h === 'auth.hintwise.org' || h === 'challenges.cloudflare.com' || h.endsWith('.challenges.cloudflare.com');
  expect([...hosts].filter((h) => !allowed(h))).toEqual([]);
  expect(hosts).toContain('auth.hintwise.org');
});

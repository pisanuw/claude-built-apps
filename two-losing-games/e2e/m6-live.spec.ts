/**
 * Milestone 6 on the build with the production URL (the "live-build" project), with e2e/stubs.ts and the real Postgres
 * of test/pglite-rest.ts: axe-core on the states only a build with sign-in has (the email-code panel and its code box,
 * the question about this browser's patterns, My data signed in, the admin's table with rows), in both themes at 375 px
 * and the default width (AC-43); their sizes at 375 x 667 and 320 x 568 (AC-45; the sign-in panel's own buttons keep the
 * template's size below 640 px); and every request of a game played signed out and then signed in (AC-48).
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { axeIssues, landmarks, sideways, smallTargets } from './a11y';
import { canShape, shapedSite } from './shaped';
import { ANN, BOB, personOf, serve, session, SESSION_KEY, signedIn, signInByCode } from './stubs';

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
    name: "the person's menu with \"Delete my account\" open",
    reach: async (page) => {
      await signedIn(page, rest, ANN);
      await bar(page).locator('.hw-signin-person').click();
      await bar(page).locator('.hw-account-delete summary').click();
      await expect(bar(page).locator('.hw-account-delete input')).toBeVisible();
    },
  },
  {
    name: 'My data signed in, "Delete my account" open',
    reach: async (page) => {
      await signedIn(page, rest, ANN, '/#/data');
      await page.locator('.data .hw-account-delete summary').click();
      await expect(page.locator('.data .hw-account-delete input')).toBeVisible();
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

/** Sums every layout shift of the page from its first paint, and notes the pattern box's first and last top. */
const SHIFTS = () => {
  const w = window as unknown as { __cls: number; __boxTops: number[] };
  w.__cls = 0;
  w.__boxTops = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
  }).observe({ type: 'layout-shift', buffered: true });
  const watch = () => {
    const box = document.querySelector('section.box');
    if (box) w.__boxTops.push(Math.round(box.getBoundingClientRect().top + window.scrollY));
    if (w.__boxTops.length < 400) requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
};

for (const address of ['/#/p/ABB', '/#/p/aab/7', '/#/p/ABABBABABBABABBABABB']) {
  test(`R6.1-1 and AC-47 (${address}): with the processor slowed six times, opening a run's address moves nothing already drawn`, async ({ page }) => {
    await serve(page, rest);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.addInitScript(SHIFTS);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    await page.goto(address);
    await expect(page.locator('.result .verdict')).toBeVisible();
    await page.waitForTimeout(1500);
    const { cls, tops } = await page.evaluate(() => {
      const w = window as unknown as { __cls: number; __boxTops: number[] };
      return { cls: w.__cls, tops: w.__boxTops };
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    expect(cls).toBeLessThanOrEqual(0.01);
    // The pattern box is drawn once, where it stays.
    expect(tops.length).toBeGreaterThan(0);
    expect(new Set(tops).size).toBe(1);
  });
}


test('R6.1-6: both copies of "Delete my account" keep their disclosure triangle (a list item) and are 44 px high, on My data and in the person\'s menu', async ({ page }) => {
  await serve(page, rest);
  await page.setViewportSize({ width: 375, height: 667 });
  await signedIn(page, rest, ANN, '/#/data');
  await bar(page).locator('.hw-signin-person').click();
  for (const sel of ['.data .hw-account-delete summary', '.signin-slot .hw-account-delete summary']) {
    const s = page.locator(sel);
    await expect(s).toBeVisible();
    expect(await s.evaluate((e) => getComputedStyle(e).display), sel).toBe('list-item');
    expect((await s.boundingBox())!.height, sel).toBeGreaterThanOrEqual(44);
  }
});

/**
 * RTR-1 and RTR-2 (D-81): two tabs of one browser; a sign-in in the second reaches the first as a change of the stored
 * session and as the library's broadcast, in either order. Each request of the first tab must carry the token of the
 * person it was told about, and show that person's patterns, count and dates: the emailed link's "Switch to another
 * account?" (Ann to Bob), a sign-in from signed out (nobody to Ann), and the same switch with My data open.
 *
 * The order is a race between the two, and it shows only in a real window: headless Chromium (as in CI) gave the
 * right order every time in the recheck, so here this step guards the plain path and every request's person. Run it
 * headed under Xvfb, with TLG_TABS_N raised, to test the race itself (`xvfb-run -a npx playwright test --headed -g
 * RTR-1`); the recheck saw 1 in 5 wrong before the fix (review-m4-m6-toprecheck.md).
 */
test('RTR-1 and RTR-2: with two tabs, the tab that did not act asks with the token of the person it was told about, and shows that person\'s data (repeated)', async ({ browser }) => {
  const N = Number(process.env.TLG_TABS_N ?? 15);
  test.setTimeout(60_000 + N * 12_000);
  const rows = async () => {
    await rest.db.exec(`delete from ${SCHEMA}.patterns; delete from ${SCHEMA}.visits;`);
    await rest.addUser(ANN.id, ANN.email);
    await rest.addUser(BOB.id, BOB.email);
    await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'AAB'), ($1, 'ABB')`, [ANN.id]);
    await rest.db.query(`insert into ${SCHEMA}.patterns (user_id, pattern) values ($1, 'B')`, [BOB.id]);
  };
  const entries = (page: Page) => page.locator('.tried-list li').evaluateAll((lis) => lis.map((li) => (li as HTMLElement).dataset.form).sort().join(','));
  /** The person each Data API request of `page` went as, from now on. */
  const watch = (page: Page) => {
    const seen: string[] = [];
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (!u.pathname.startsWith('/rest/v1/') || req.method() === 'OPTIONS') return;
      // The template's own `ensure_profile` takes the stored session (D-81, not this app's to change).
      if (u.pathname.endsWith('/ensure_profile')) return;
      seen.push(personOf(req.headers()['authorization'])?.email ?? 'nobody');
    });
    return seen;
  };
  const showing = (page: Page, who: string) => page.waitForFunction((w) => new RegExp(w).test(document.querySelector('.signin-slot')?.textContent ?? ''), who);
  const loaded = (page: Page, sel = 'main') => page.waitForFunction((s) => !/Loading/.test(document.querySelector(s)?.textContent ?? ''), sel);
  const asAnn = async (page: Page, hash = '') => {
    await serve(page, rest);
    await page.goto('/');
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SESSION_KEY, JSON.stringify(session(ANN))] as const);
    await page.reload();
    if (hash) await page.evaluate((h) => (location.hash = h), hash);
  };
  for (let i = 0; i < N; i++) {
    // Ann to Bob, on the game.
    await rows();
    let ctx = await browser.newContext();
    let one = await ctx.newPage();
    await asAnn(one);
    await expect.poll(() => entries(one)).toBe('AAB,ABB');
    let two = await ctx.newPage();
    await serve(two, rest);
    let seen = watch(one);
    await two.goto(`/?token_hash=hash-${BOB.id}&type=email`);
    await two.locator('.hw-signin-switch').click();
    await showing(one, 'bob');
    await loaded(one);
    await expect.poll(() => entries(one), `round ${i + 1}, Ann to Bob`).toBe('B');
    expect(seen, `round ${i + 1}, Ann to Bob`).not.toContain(ANN.email);
    expect(seen).not.toContain('nobody');
    await ctx.close();

    // Nobody to Ann, on the game.
    await rows();
    ctx = await browser.newContext();
    one = await ctx.newPage();
    await serve(one, rest);
    await one.goto('/');
    await bar(one).getByRole('button', { name: 'Sign in with Google', exact: true }).waitFor();
    two = await ctx.newPage();
    await serve(two, rest);
    seen = watch(one);
    await two.goto(`/?token_hash=hash-${ANN.id}&type=email`);
    await two.getByRole('button', { name: 'Finish signing in' }).click();
    await showing(one, 'ann');
    await loaded(one);
    await expect.poll(() => entries(one), `round ${i + 1}, nobody to Ann`).toBe('AAB,ABB');
    await expect(one.locator('.account-note')).toHaveText('');
    expect(seen, `round ${i + 1}, nobody to Ann`).not.toContain('nobody');
    await ctx.close();

    // Ann to Bob, with My data open: Bob's count, read as Bob.
    await rows();
    ctx = await browser.newContext();
    one = await ctx.newPage();
    await asAnn(one, '#/data');
    await expect(one.locator('.data-summary')).toContainText('You have 2 patterns saved.');
    two = await ctx.newPage();
    await serve(two, rest);
    seen = watch(one);
    await two.goto(`/?token_hash=hash-${BOB.id}&type=email`);
    await two.locator('.hw-signin-switch').click();
    await showing(one, 'bob');
    await loaded(one, '.data-body');
    await expect(one.locator('.data-summary'), `round ${i + 1}, My data`).toContainText('You have 1 pattern saved.');
    expect(seen, `round ${i + 1}, My data`).not.toContain(ANN.email);
    await ctx.close();
  }
});

test.describe('L-1 (D-82): events on a deploy-shaped copy, with the real hw-events.js loading after the page', () => {
  test.skip(() => !canShape(), "the monorepo's scripts/ (and its hw-events.js) are not beside the app");

  /**
   * A fresh page on the shaped copy that records what the deploy's script would send. The script is silent when
   * `navigator.webdriver` is true, so that is hidden; `navigator.sendBeacon` is replaced by a recorder, so nothing
   * leaves. `sent()` makes the script flush (a `pagehide`) and lists the events with their props.
   */
  async function recorder(browser: Browser) {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
    await ctx.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      const w = window as unknown as { __sent: Promise<string>[] };
      w.__sent = [];
      navigator.sendBeacon = (_u: string | URL, data?: BodyInit | null) => {
        w.__sent.push(new Response(data ?? '').text());
        return true;
      };
    });
    const sent = (page: Page) =>
      page.evaluate(async () => {
        window.dispatchEvent(new Event('pagehide'));
        const bodies = await Promise.all((window as unknown as { __sent: Promise<string>[] }).__sent);
        return bodies.flatMap((b) => (JSON.parse(b).e as { n: string; x?: Record<string, unknown> }[]).map((e) => `${e.n}${e.x ? JSON.stringify(e.x) : ''}`));
      });
    return { ctx, sent };
  }
  const count = (events: string[], name: string) => events.filter((e) => e === name || e.startsWith(`${name}{`)).length;

  test('a pattern link opened as a fresh page sends pattern_run and why_shown once each; a run by its button still does; a reload with a climber in the list sends why_shown; no pattern, seed or email', async ({ browser }) => {
    const site = await shapedSite();
    try {
      const html = fs.readFileSync(path.join(site.dir, 'index.html'), 'utf8');
      expect(html.indexOf('/hw-events.js')).toBeGreaterThan(html.indexOf('type="module"')); // the deploy's order
      // The case named: #/p/ABB, a fresh page.
      let r = await recorder(browser);
      let page = await r.ctx.newPage();
      await page.goto(`${site.base}/#/p/ABB`);
      await expect(page.locator('.result-pattern')).toHaveText('ABB');
      await expect(page.locator('.reveal')).toBeVisible();
      let ev = await r.sent(page);
      expect(ev.filter((e) => e.startsWith('pattern_run'))).toEqual(['pattern_run{"length":3,"verdict":"Climbs"}']);
      expect(count(ev, 'why_shown')).toBe(1);
      expect(ev.indexOf('pageview')).toBeLessThan(ev.indexOf('pattern_run{"length":3,"verdict":"Climbs"}'));
      // Another form: a seeded link, its run sent without the seed or the pattern.
      const seeded = await r.ctx.newPage();
      await seeded.goto(`${site.base}/#/p/AAB/7`);
      await expect(seeded.locator('.result-pattern')).toHaveText('AAB');
      const ev2 = await r.sent(seeded);
      expect(count(ev2, 'pattern_run')).toBe(1);
      expect([...ev, ...ev2].filter((e) => /ABB|AAB|"7"|seed|@/.test(e))).toEqual([]);
      await r.ctx.close();
      // The nearest case: a run by its button after the page has loaded.
      r = await recorder(browser);
      page = await r.ctx.newPage();
      await page.goto(`${site.base}/`);
      await page.getByRole('button', { name: 'Play game A', exact: true }).click();
      await expect(page.locator('.result-pattern')).toHaveText('A');
      ev = await r.sent(page);
      expect(ev.filter((e) => e.startsWith('pattern_run'))).toEqual(['pattern_run{"length":1,"verdict":"Sinks"}']);
      // Another form: a reload with a climbing pattern in the list sends why_shown once.
      await page.evaluate(() => localStorage.setItem('two-losing-games.patterns', '["ABB"]'));
      const again = await r.ctx.newPage();
      await again.goto(`${site.base}/`);
      await expect(again.locator('.reveal')).toBeVisible();
      ev = await r.sent(again);
      expect(count(ev, 'why_shown')).toBe(1);
      expect(count(ev, 'pattern_run')).toBe(0);
      await r.ctx.close();
    } finally {
      await site.close();
    }
  });
});

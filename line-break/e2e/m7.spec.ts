/**
 * Milestone 7 in Chromium against `vite preview`:
 * - AC-78: with `prefers-reduced-motion: reduce` nothing animates while breaks move and results appear; with no
 *   preference every transition and animation ends within 400 ms, and a press takes effect in the same task.
 * - R3.1-11: the Google button is Light on the light page and Dark (#131314, stroke #8E918F, text #E3E3E3, the Dark G)
 *   on the dark page.
 * - R2.F1-3 and M4-O1: from 290 px nothing scrolls sideways and no word is cut; at 320 px World 2 and 3's numbers stay
 *   left of the ruled edge; at 375 px the DP table shows the position, word and total first (the path next), and World 4's
 *   results table its Result column, without a sideways scroll.
 * The keyboard walkthrough (AC-76) and the states with the database and the function unreachable (AC-77) are in
 * e2e/m7-live.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { fakeAnswers, greedyOf, noSidewaysScroll, optimumOf, seededSets, seededStore, setOptimum, settled, watchErrors } from './helpers';
import { expectPolicyOn, MONOREPO, serveWithHeaders, violations } from './csp';

const isPhone = (name: string) => name === 'phone';

test.beforeEach(async ({ context }) => {
  const fake = await fakeAnswers(context, seededStore());
  seededSets(fake.store);
});

/** Every element's longest transition and animation (duration plus delay, in ms), shadow roots included, and the running animations. */
const motion = (page: Page) =>
  page.evaluate(() => {
    const ms = (list: string) => Math.max(0, ...list.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) : parseFloat(t) * 1000)));
    let longest = 0;
    let where = '';
    const visit = (root: Document | ShadowRoot) => {
      for (const e of root.querySelectorAll('*')) {
        for (const pseudo of [null, '::before', '::after']) {
          const cs = getComputedStyle(e, pseudo);
          const t = (cs.transitionProperty === 'none' ? 0 : ms(cs.transitionDuration) + ms(cs.transitionDelay));
          const a = (cs.animationName === 'none' ? 0 : ms(cs.animationDuration) + ms(cs.animationDelay));
          if (Math.max(t, a) > longest) {
            longest = Math.max(t, a);
            where = `${e.tagName.toLowerCase()}.${e.className}${pseudo ?? ''}`;
          }
        }
        if (e.shadowRoot) visit(e.shadowRoot);
      }
    };
    visit(document);
    const running = document.getAnimations().map((x) => {
      const t = x.effect?.getComputedTiming();
      return { name: x instanceof CSSAnimation ? x.animationName : x instanceof CSSTransition ? x.transitionProperty : 'script', ms: Number(t?.endTime ?? 0) };
    });
    return { longest, where, running };
  });

/** The steps of AC-78: breaks placed, moved and undone; "Set it"; the reveal, its histogram and the DP table; home. */
async function walk(page: Page, isTouch: boolean, check: (label: string) => Promise<void>) {
  await page.goto('/#/level/w1-01');
  await check('level opened');
  const o = optimumOf('w1-01');
  for (const k of o) {
    // A press takes effect in the same task: the line is set when the click returns, with no wait for a frame.
    const setNow = await page.evaluate((i) => {
      const before = document.querySelectorAll('.play .editor .end').length;
      (document.querySelector(`.play .editor .w[data-i="${i}"]`) as HTMLElement).click();
      return document.querySelectorAll('.play .editor .end').length - before;
    }, k - 1);
    expect(setNow).toBe(1);
    await check(`break at ${k}`);
  }
  await page.locator(`.play .editor .w[data-i="${o[0] - 1}"]`).click();
  await page.locator(`.play .editor .w[data-i="${o[0] - 1}"]`).click();
  await page.getByRole('button', { name: 'Move left' }).click();
  await check('break moved');
  await page.getByRole('button', { name: 'Undo' }).click();
  await check('undone');
  if (isTouch) await page.getByRole('button', { name: 'Set it' }).tap();
  else await page.getByRole('button', { name: 'Set it' }).click();
  await check('reveal');
  await expect(page.locator('.score-bars')).toBeVisible();
  await check('histogram');
  await page.getByRole('button', { name: 'Show how it was found' }).click();
  await page.getByRole('button', { name: 'Step' }).click();
  await check('DP table stepped');
  await page.goto('/#/');
  await check('home');
}

test('AC-78: with prefers-reduced-motion: reduce, nothing animates when breaks move and results appear', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await walk(page, isPhone(info.project.name), async (label) => {
    const m = await motion(page);
    expect([label, m.longest, m.where, m.running]).toEqual([label, 0, '', []]);
  });
  errors.expectNone();
});

test('AC-78: with no preference, every transition and animation ends within 400 ms, and a press is not delayed', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await walk(page, isPhone(info.project.name), async (label) => {
    const m = await motion(page);
    expect([label, m.longest <= 400, m.where]).toEqual([label, true, m.where]);
    for (const r of m.running) expect([label, r.name, r.ms <= 400]).toEqual([label, r.name, true]);
  });
  errors.expectNone();
});

test('R3.1-11: the Google button is Light on the light page and Dark, with the Dark G, on the dark page', async ({ page }, info) => {
  await page.goto('/#/');
  const google = page.locator('#signin .hw-signin-google');
  await expect(google).toBeVisible();
  const look = () =>
    google.evaluate((b) => {
      const cs = getComputedStyle(b);
      const shown = [...b.querySelectorAll<HTMLElement>('.hw-signin-google-logo')].filter((l) => getComputedStyle(l).display !== 'none');
      return { bg: cs.backgroundColor, border: cs.borderTopColor, color: cs.color, width: cs.borderTopWidth, logos: shown.map((l) => l.className), fill: shown[0]?.querySelector('svg path')?.getAttribute('fill') ?? '' };
    });
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    const l = await look();
    if (theme === 'light') expect(l).toEqual({ bg: 'rgb(255, 255, 255)', border: 'rgb(116, 119, 117)', color: 'rgb(31, 31, 31)', width: '1px', logos: ['hw-signin-google-logo hw-g-light'], fill: 'white' });
    else expect(l).toEqual({ bg: 'rgb(19, 19, 20)', border: 'rgb(142, 145, 143)', color: 'rgb(227, 227, 227)', width: '1px', logos: ['hw-signin-google-logo hw-g-dark'], fill: '#131314' });
    // "Email code" has the same look, so neither option is more prominent.
    const magic = await page.locator('#signin .hw-signin-magic').evaluate((b) => [getComputedStyle(b).backgroundColor, getComputedStyle(b).height]);
    expect(magic).toEqual([l.bg, '40px']);
  }
  // The accessible name stays "Sign in with Google" at every width (round icon buttons below 640 px).
  await expect(google).toHaveAccessibleName(isPhone(info.project.name) ? /Sign in with Google/ : 'Sign in with Google');
});

test('R2.F1-3 and M4-O1: from 290 px nothing scrolls sideways or is cut; at 320 px the numbers stay left of the ruled edge', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'the widths are set here; one project runs them');
  for (const width of [290, 320]) {
    await page.setViewportSize({ width, height: 700 });
    for (const route of ['#/', '#/about', '#/rules']) {
      await page.goto(`/${route}`);
      await expect(page.locator('main h1')).toBeVisible();
      expect([width, route, await noSidewaysScroll(page)]).toEqual([width, route, true]);
    }
    for (const id of ['w1-01', 'w2-01', 'w3-05']) {
      await page.goto(`/#/level/${id}`);
      for (const k of greedyOf(id)) await page.locator(`.play .editor .w[data-i="${k - 1}"]`).tap();
      await settled(page);
      const m = await page.evaluate(() => {
        const pg = document.querySelector('.play .page') as HTMLElement;
        const pr = pg.getBoundingClientRect();
        const cut = [...document.querySelectorAll('.play .editor .w')].filter((w) => {
          const r = w.getBoundingClientRect();
          return r.left < pr.left || r.right > pr.right;
        }).length;
        let crossed = 0;
        for (const row of document.querySelectorAll<HTMLElement>('.play .editor .row')) {
          const x = row.getBoundingClientRect().left + parseFloat(getComputedStyle(row, '::after').left);
          for (const item of row.querySelectorAll('.cost > *')) {
            const r = item.getBoundingClientRect();
            if (r.width && r.left < x + 2 && r.right > x) crossed++;
          }
        }
        return { cut, crossed, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth };
      });
      expect([width, id, m]).toEqual([width, id, { cut: 0, crossed: 0, sideways: false }]);
    }
  }
});

test('M4-O1 and M5-O1: at 375 px the DP table shows position, word and total first, and the results table its Result column, without a sideways scroll', async ({ page }, info) => {
  test.skip(!isPhone(info.project.name), 'a phone width');
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto('/#/level/w3-05');
  for (const k of optimumOf('w3-05')) await page.locator(`.play .editor .w[data-i="${k - 1}"]`).tap();
  await page.getByRole('button', { name: 'Set it' }).tap();
  await page.getByRole('button', { name: 'Show how it was found' }).tap();
  const inBox = (box: string, cells: string) =>
    page.evaluate(([b, c]) => {
      const r = document.querySelector(b)!.getBoundingClientRect();
      return [...document.querySelectorAll(c)].map((e) => {
        const x = e.getBoundingClientRect();
        return `${e.textContent}: ${x.left >= r.left - 0.5 && x.right <= r.right + 0.5 ? 'in view' : 'off'}`;
      });
    }, [box, cells] as const);
  const heads = await inBox('.dp-box', '.dp-table thead th');
  // The position, its word and its best total in view; the path next, then where it came from, World 3's two last.
  expect(heads.slice(0, 3)).toEqual(['Position: in view', 'Word: in view', 'Best total: in view']);
  expect(heads.map((x) => x.split(':')[0])).toEqual(['Position', 'Word', 'Best total', 'On the best path', 'From', 'Fitness', 'Hyphen']);
  await page.goto('/#/rules');
  await page.getByRole('button', { name: 'Run', exact: true }).tap();
  await expect(page.locator('.run-status')).toContainText('Done', { timeout: 60_000 });
  const results = await inBox('.table-box', 'table.results thead th');
  expect(results.slice(0, 2)).toEqual(['Paragraph: in view', 'Result: in view']);
  const first = await inBox('.table-box', 'table.results tbody tr:first-child td.result');
  expect(first[0]).toMatch(/: in view$/);
  errors.expectNone();
});

test('R7.1-6: served with public/_headers (and the deploy’s footer and analytics tag): no policy violation on any screen, the sign-in panel, a reveal, a rule run or a picture', async ({ page, context, baseURL }, info) => {
  test.skip(isPhone(info.project.name), 'one project walks every screen');
  test.setTimeout(120_000);
  await serveWithHeaders(context, new URL(baseURL as string).origin);
  const errors = watchErrors(page);
  const res = await page.goto('/#/');
  expect(res?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(res?.headers()['x-content-type-options']).toBe('nosniff');
  expect(res?.headers()['x-frame-options']).toBe('DENY');
  expect(res?.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
  if (MONOREPO) {
    await expect(page.locator('site-footer')).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('site-footer')!.shadowRoot!.querySelector('aside')!).textAlign)).toBe('center');
  }
  // Both themes, so both Gs are drawn; the Email code panel.
  for (const theme of ['dark', 'light'] as const) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await expect(page.locator('#signin .hw-signin-google')).toBeVisible();
  }
  await page.locator('#signin .hw-signin-magic').click();
  await expect(page.locator('.hw-signin-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  // A level of each world: set, the reveal with its histogram, the DP steps, sound on, the picture.
  await page.getByRole('button', { name: 'Sound' }).click();
  for (const id of ['w1-01', 'w2-01', 'w3-01']) {
    await page.goto(`/#/level/${id}`);
    await settled(page);
    await setOptimum(page, id, false);
    await page.getByRole('button', { name: 'Set it' }).click();
    await expect(page.locator('#reveal-title')).toContainText('Optimal');
    await expect(page.locator('.histogram').first()).toBeVisible();
  }
  await page.getByRole('button', { name: /Show how it was found/ }).click();
  await expect(page.locator('.dp-body table').first()).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  // World 4: the rule runs in its worker, and Submit draws the histogram.
  await page.goto('/#/rules');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.run-status')).toContainText('Done: 10 of 10 paragraphs allowed.', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.locator('.set-histogram')).toBeVisible();
  for (const route of ['#/about', '#/me', '#/teach', '#/class/abcdefgh', '#/admin', '#/nowhere', '#/']) {
    await page.evaluate((h) => (location.hash = h), route);
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  expect(await violations(page)).toEqual([]);
  errors.expectNone();
  await expectPolicyOn(page);
});

test('Manager m7, Observation 6: with the typeface refused, a World 2 level says why its lines stop short; with it, nothing is said', async ({ page, context }, info) => {
  test.skip(isPhone(info.project.name), 'one project');
  await page.goto('/#/level/w2-01');
  await settled(page);
  await expect(page.locator('.play .editor')).toBeVisible();
  await expect(page.locator('.font-failed')).toHaveCount(0);
  await context.route('**/*.woff2', (r) => r.abort('connectionfailed'));
  const fresh = await context.newPage();
  await fresh.goto('/#/level/w2-01');
  await expect(fresh.locator('.font-failed')).toHaveText('The game’s typeface did not load, so the lines may not meet the ruled edge; the scores are still right. Reload the page to try again.');
  await fresh.close();
});

/**
 * Milestone 6 in Chromium, against `vite preview` built without Supabase env (the fixture decks of section 4 are in
 * page memory): AC-76 with S3-5 (every route at 375 x 667 and 320 x 568, the Email code panel and the report dialog
 * open; what the helper excuses is printed), AC-77 (axe on every route in both themes; a keyboard-only phone round and
 * imposter deal from the home page, a focus ring at every stop, ordered headings and one `main`), AC-79 (the four mode
 * chunks are not requested by the home page; the layout shift with the scripts held until after first paint), AC-80
 * (the sign-in buttons at 1280 and 375 px, Google's light and dark values), AC-84 (every browser feature missing) and
 * the content security policy of public/_headers in the browser (RC-2). The signed-in screens are in e2e/m6-live.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, excusedLinks, focusRing, headingProblems, serious, sideways, smallControls, smallText, unlabelledFields, unnamedControls } from './a11y';

const ROUTES = [
  '#/',
  '#/starter/animals',
  '#/starter/animals/phone',
  '#/starter/animals/screen',
  '#/starter/animals/imposter',
  '#/starter/animals/print',
  '#/make',
  '#/edit/new',
  '#/draft',
  '#/draft/phone',
  '#/mine',
  '#/data',
  '#/admin',
  '#/privacy',
  '#/d/ember777cake',
  '#/d/ember777cake/phone',
  '#/d/ember777cake/screen',
  '#/d/ember777cake/imposter',
  '#/d/ember777cake/print',
  '#/d/zebra2345gem',
  '#/nowhere',
];
const DRAFT = JSON.stringify({ title: 'Our class words', topic: 'Week 3', cards: ['apple', 'river', 'pencil', 'cloud', 'garden', 'violin', 'tiger'].map((t) => ({ t })), source: 'pasted' });

/** Opens a route afresh, with a draft in the tab so the draft's routes draw a deck. */
async function open(page: Page, route: string) {
  await page.goto('/#/');
  await page.evaluate((d) => sessionStorage.setItem('share-a-deck.draft', d), DRAFT);
  await page.goto(`/${route}`);
  await expect(page.locator('main h1').first()).toBeVisible();
  await expect(page.locator('main [role="status"]', { hasText: /^(Opening the deck|Loading the admin panel)\.\.\.$/ })).toHaveCount(0);
}

test.describe('AC-76 and S3-5 every route on a phone', () => {
  for (const size of [
    { width: 375, height: 667 },
    { width: 320, height: 568 },
  ]) {
    test(`${size.width} x ${size.height}: no sideways scroll, 44 px targets, 16 px text, round sign-in icons; the Email code panel and the report dialog too`, async ({ page }) => {
      await page.setViewportSize(size);
      const excused: string[] = [];
      const check = async (what: string) => {
        expect(await sideways(page), `${what} sideways`).toBe(0);
        expect(await smallControls(page), `${what} small controls`).toEqual([]);
        expect(await smallText(page), `${what} small text`).toEqual([]);
        for (const e of await excusedLinks(page)) excused.push(`${what}: ${e}`);
      };
      for (const r of ROUTES) {
        await open(page, r);
        await check(r);
      }
      // The sign-in buttons are round icons below 640 px, with their names kept.
      await open(page, '#/');
      for (const name of ['Sign in with Google', 'Email code']) {
        const b = (await page.getByRole('button', { name }).boundingBox())!;
        expect(Math.abs(b.width - b.height), name).toBeLessThanOrEqual(1);
        expect(b.width, name).toBeGreaterThanOrEqual(44);
      }
      // S3-5: the Email code panel, opened, is measured too.
      await page.getByRole('button', { name: 'Email code' }).click();
      await expect(page.locator('.hw-signin-panel')).toBeVisible();
      await check('#/ with the Email code panel');
      // S3-5: a dialog, opened, is measured too (the report's; the signed-in dialogs are in m6-live.spec.ts).
      await open(page, '#/d/ember777cake');
      await page.getByRole('button', { name: 'Report this deck' }).click();
      await expect(page.getByRole('dialog', { name: 'Report this deck' })).toBeVisible();
      await check('#/d/ember777cake with the report dialog');
      // The imposter's reveal question is a dialog of its own.
      await open(page, '#/starter/animals/imposter');
      await page.clock.install();
      await page.getByRole('button', { name: 'Start game' }).click();
      for (let i = 0; i < 4; i++) {
        await page.clock.runFor(600);
        await page.getByRole('button', { name: 'Show my word' }).click();
        await page.getByRole('button', { name: 'Hide and pass on' }).click();
      }
      await page.getByRole('button', { name: 'Reveal' }).click();
      await check('the imposter reveal question');
      // Observation 1 of m6's acceptance: the classroom screen during a round (its counters were 7.7 to 9 px on a phone).
      await open(page, '#/starter/animals/screen');
      await page.getByRole('button', { name: 'Start round' }).click();
      await expect(page.locator('.stage-score')).toBeVisible();
      await expect(page.locator('.stage-word')).toBeVisible();
      await check('the classroom screen during a round');
      // S3-5: print what the helper let through as running text.
      test.info().annotations.push({ type: 'excused links', description: excused.join('\n') || 'none' });
      console.log(`AC-76 ${size.width}: links excused as running text: ${excused.length ? `\n${excused.join('\n')}` : 'none'}`);
    });
  }
});

test.describe('AC-77 accessibility', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`axe finds no serious or critical issue on any route in the ${theme} theme; one main, ordered headings, names and labels`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await page.addInitScript((t) => localStorage.setItem('hw-theme', t), theme);
      const scan = async (what: string) => {
        expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), what).toBe(theme);
        expect(serious(await axe(page)), what).toEqual([]);
        expect(await page.locator('main').count(), `${what} main`).toBe(1);
        expect(await headingProblems(page), `${what} headings`).toEqual([]);
        expect(await unlabelledFields(page), `${what} labels`).toEqual([]);
        expect(await unnamedControls(page), `${what} names`).toEqual([]);
      };
      for (const r of ROUTES) {
        await open(page, r);
        await scan(r);
      }
      await open(page, '#/');
      await page.getByRole('button', { name: 'Email code' }).click();
      await scan('the Email code panel');
      await open(page, '#/d/ember777cake');
      await page.getByRole('button', { name: 'Report this deck' }).click();
      await scan('the report dialog');
      await open(page, '#/starter/animals/phone');
      await page.clock.install();
      await page.getByRole('button', { name: 'Start round' }).click();
      await scan('the countdown');
      await page.clock.runFor(3000);
      await scan('the play screen');
      await page.clock.runFor(60_000);
      await scan('the results');
    });
  }

  test('a keyboard-only phone round and imposter deal from the home page: a focus ring at every stop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.install();
    await page.goto('/#/');
    const ring = async (what: string) => {
      const r = await focusRing(page);
      expect(r.what, `${what}: focus`).not.toBe('body');
      expect(r.style, `${what}: ${r.what}`).not.toBe('none');
      expect(r.width, `${what}: ${r.what}`).toBeGreaterThanOrEqual(2);
    };
    /** Presses Tab until the focus is on the control named `name`, checking the ring at every stop on the way. */
    const tabTo = async (name: string | RegExp) => {
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        await ring(`Tab ${i} towards ${name}`);
        const at = await page.evaluate(() => {
          const e = document.activeElement as HTMLElement;
          return (e.getAttribute('aria-label') || e.textContent || '').trim();
        });
        if (typeof name === 'string' ? at === name || at.startsWith(name) : name.test(at)) return;
      }
      throw new Error(`never reached ${name}`);
    };
    await tabTo(/^Animals/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Animals' })).toBeFocused();
    await tabTo('Play on a phone');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Start round' })).toBeFocused();
    await ring('Start round');
    await page.keyboard.press('Enter');
    await page.clock.runFor(3000);
    await expect(page.getByRole('button', { name: 'Correct', exact: true })).toBeFocused();
    await ring('Correct');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await ring('Pass');
    await page.keyboard.press('Enter');
    await page.clock.runFor(60_000);
    await expect(page.getByText('Correct: 1', { exact: true })).toBeVisible();
    await tabTo('Choose another deck');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Share-a-Deck' })).toBeFocused();
    await tabTo(/^Food/);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Food' })).toBeFocused();
    await tabTo('Play the imposter game');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Start game' })).toBeFocused();
    await ring('Start game');
    await page.keyboard.press('Enter');
    for (let i = 0; i < 4; i++) {
      await expect(page.getByRole('button', { name: 'Show my word' })).toBeFocused();
      await ring('Show my word');
      await page.clock.runFor(600);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Hide and pass on' })).toBeFocused();
      await ring('Hide and pass on');
      await page.keyboard.press('Enter');
    }
    await expect(page.getByRole('button', { name: 'Reveal' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Yes, show them' })).toBeFocused();
    await ring('Yes, show them');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('The word was ');
    expect(await headingProblems(page)).toEqual([]);
  });
});

test.describe('AC-79 the chunks and the layout shift', () => {
  test('the home page requests no chunk of the classroom screen, imposter, print or admin; each mode requests its own once', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(new URL(r.url()).pathname);
    });
    await page.goto('/#/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Share-a-Deck');
    await page.waitForLoadState('networkidle');
    const chunk = (name: string) => scripts.filter((s) => new RegExp(`/assets/${name}-[\\w-]+\\.js$`).test(s));
    for (const name of ['classroom', 'imposter', 'print', 'admin']) expect(chunk(name), name).toEqual([]);
    for (const [route, name] of [
      ['#/starter/animals/screen', 'classroom'],
      ['#/starter/animals/imposter', 'imposter'],
      ['#/starter/animals/print', 'print'],
      ['#/admin', 'admin'],
    ] as const) {
      await page.evaluate((h) => (location.hash = h), route);
      await expect(page.locator('main h1')).toBeVisible();
      await expect(page.getByText(/^(Opening the deck|Loading the admin panel)\.\.\.$/)).toHaveCount(0);
      expect(chunk(name), name).toHaveLength(1);
    }
  });

  for (const route of ['#/', '#/d/ember777cake']) {
    test(`${route}: the layout shift is at most 0.1 with the scripts held until after first paint, the footer added`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      // The deploy adds its footer after #app; a stand-in of its height does the same here.
      await page.addInitScript(() => {
        const w = window as unknown as { __cls: number };
        w.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        document.addEventListener('DOMContentLoaded', () => {
          const f = document.createElement('footer');
          f.style.cssText = 'height:220px';
          f.textContent = 'A footer the deploy adds';
          document.body.append(f);
        });
      });
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      await page.route('**/assets/*.js', async (r) => {
        await held;
        await r.continue();
      });
      await page.goto(`/${route}`, { waitUntil: 'commit' });
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
      release();
      await expect(page.locator('main h1')).toBeVisible();
      await page.waitForLoadState('networkidle');
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      console.log(`AC-79 CLS ${route}: ${cls}`);
      expect(cls).toBeLessThanOrEqual(0.1);
    });
  }
});

test.describe('AC-80 the sign-in buttons', () => {
  for (const width of [1280, 375]) {
    test(`at ${width} px: two separate buttons at the right of the bar, the same size and weight, Google's type and colours, light and dark`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const theme of ['light', 'dark'] as const) {
        await page.goto('/#/');
        await page.evaluate((t) => localStorage.setItem('hw-theme', t), theme);
        await page.reload();
        expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
        const google = page.getByRole('button', { name: 'Sign in with Google' });
        const email = page.getByRole('button', { name: 'Email code' });
        const [g, e, bar] = await Promise.all([google.boundingBox(), email.boundingBox(), page.locator('header.top-bar').boundingBox()]);
        expect(g!.x).toBeLessThan(e!.x);
        expect(e!.x + e!.width).toBeGreaterThan(bar!.x + bar!.width - 40);
        expect(g!.x).toBeGreaterThan(bar!.x + bar!.width / 2);
        expect(Math.abs(g!.height - e!.height)).toBeLessThanOrEqual(1);
        if (width < 640) expect(Math.abs(g!.width - e!.width)).toBeLessThanOrEqual(1);
        else expect(Math.max(g!.width, e!.width) / Math.min(g!.width, e!.width)).toBeLessThan(1.6);
        const style = (l: typeof google) =>
          l.evaluate((b) => {
            const s = getComputedStyle(b);
            return { bg: s.backgroundColor, border: s.borderTopColor, color: s.color, weight: s.fontWeight, family: s.fontFamily, size: s.fontSize, borderWidth: s.borderTopWidth };
          });
        const [gs, es] = await Promise.all([style(google), style(email)]);
        const want = theme === 'light' ? { bg: 'rgb(255, 255, 255)', border: 'rgb(116, 119, 117)', color: 'rgb(31, 31, 31)' } : { bg: 'rgb(19, 19, 20)', border: 'rgb(142, 145, 143)', color: 'rgb(227, 227, 227)' };
        for (const s of [gs, es]) {
          expect({ bg: s.bg, border: s.border, color: s.color }, `${theme}`).toEqual(want);
          expect(s.weight).toBe('500');
          expect(s.family).toMatch(/^"?Google Sans"?, Roboto, Arial, sans-serif$/);
          expect(s.size).toBe('14px');
          expect(s.borderWidth).toBe('1px');
        }
        // Google's multicolour G, unmodified, inside the Google button only.
        const svg = readFileSync('src/lib/google-g-light.svg', 'utf8');
        const pathCount = (svg.match(/<path/g) ?? []).length;
        expect(await google.locator('svg path').count()).toBe(pathCount);
        expect(await email.locator('.hw-signin-google-logo').count()).toBe(0);
        if (width >= 640) await expect(google).toContainText('Sign in with Google', { useInnerText: true });
      }
    });
  }
});

test.describe('AC-84 every browser feature missing', () => {
  test.use({ viewport: { width: 375, height: 667 } });
  test('storage throwing, no AudioContext, Wake Lock, vibrate, DeviceOrientationEvent or Fullscreen: a starter round, a pasted deck from #/draft and the imposter game work with buttons, and no error is shown', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const thrower = { get: () => { throw new DOMException('blocked', 'SecurityError'); } };
      Object.defineProperty(window, 'localStorage', thrower);
      Object.defineProperty(window, 'sessionStorage', thrower);
      for (const k of ['AudioContext', 'webkitAudioContext', 'DeviceOrientationEvent']) delete (window as unknown as Record<string, unknown>)[k];
      Object.defineProperty(navigator, 'wakeLock', { value: undefined });
      Object.defineProperty(navigator, 'vibrate', { value: undefined });
      Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false });
      Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined });
    });
    await page.clock.install();
    await page.goto('/#/');
    expect(await page.evaluate(() => typeof (window as unknown as { AudioContext?: unknown }).AudioContext)).toBe('undefined');
    // A starter deck's round with buttons.
    await page.getByRole('button', { name: /^Animals/ }).click();
    await page.getByRole('button', { name: 'Play on a phone' }).click();
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await page.getByRole('button', { name: 'Pass', exact: true }).click();
    await page.clock.runFor(60_000);
    await expect(page.getByText('Correct: 1', { exact: true })).toBeVisible();
    // A pasted deck, kept in page memory, played from #/draft.
    await page.evaluate(() => (location.hash = '#/make'));
    await page.getByRole('textbox', { name: /^Your list/ }).fill('apple\nriver\npencil\ncloud\ngarden\nviolin\ntiger');
    await page.getByRole('button', { name: 'Use this list' }).click();
    await expect(page.locator('.card-count')).toHaveText('7 cards');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page).toHaveURL(/#\/draft\/phone$/);
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3000);
    expect(['apple', 'river', 'pencil', 'cloud', 'garden', 'violin', 'tiger']).toContain((await page.locator('.word').textContent())!.trim());
    await page.getByRole('button', { name: 'Correct', exact: true }).click();
    await page.clock.runFor(60_000);
    await expect(page.getByText('Correct: 1', { exact: true })).toBeVisible();
    // The imposter game, and the classroom screen with no full-screen button.
    await page.evaluate(() => (location.hash = '#/starter/food/imposter'));
    await page.getByRole('button', { name: 'Start game' }).click();
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(600);
      await page.getByRole('button', { name: 'Show my word' }).click();
      await page.getByRole('button', { name: 'Hide and pass on' }).click();
    }
    await page.getByRole('button', { name: 'Reveal' }).click();
    await page.getByRole('button', { name: 'Yes, show them' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('The word was ');
    await page.evaluate(() => (location.hash = '#/starter/food/screen'));
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
    await expect(page.getByRole('button', { name: /full screen/i })).toHaveCount(0);
    expect(errors).toEqual([]);
    await expect(page.getByText(/error|exception|undefined/i)).toHaveCount(0);
  });
});

test.describe('RC-2 the content security policy in the browser', () => {
  test('served with public/_headers, the footer and the analytics script added as the deploy adds them: no violation on any mode, the Email code panel, or a deck made with an own key', async ({ page, context }) => {
    test.skip(!(await import('node:fs')).existsSync('../scripts/site-footer.mjs'), 'needs the monorepo’s deploy scripts');
    const headers = readFileSync('public/_headers', 'utf8');
    const csp = headers.match(/Content-Security-Policy: (.+)/)![1];
    const footer = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { injectFooter: (h: string, app: string) => string };
    const analytics = (await import(new URL('../../scripts/site-analytics.mjs', import.meta.url).href)) as { injectAnalytics: (h: string, app: string) => string; ANALYTICS_SRC: string };
    await context.route(/\/(\?.*)?(#.*)?$/, async (r) => {
      if (r.request().resourceType() !== 'document') return r.continue();
      const res = await r.fetch();
      const html = analytics.injectAnalytics(footer.injectFooter(await res.text(), 'share-a-deck'), 'share-a-deck');
      await r.fulfill({ response: res, body: html, headers: { ...res.headers(), 'content-security-policy': csp } });
    });
    await context.route('**/hw-events.js', (r) => r.fulfill({ body: readFileSync(analytics.ANALYTICS_SRC, 'utf8'), contentType: 'text/javascript' }));
    // A deck from a topic with an own key, answered by a stand-in for api.anthropic.com.
    await context.route('https://api.anthropic.com/**', (r) =>
      r.request().method() === 'OPTIONS'
        ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } })
        : r.fulfill({ headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ refused: false, cards: ['Lion', 'Tiger', 'Zebra', 'Giraffe', 'Hippo', 'Rhino', 'Monkey', 'Parrot', 'Eagle', 'Shark', 'Whale', 'Panda'].map((t) => ({ t })) }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }) }),
    );
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample} at ${e.sourceFile}:${e.lineNumber} on ${location.hash}`));
    });
    const violations = () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    await page.clock.install();
    await page.goto('/');
    await expect(page.locator('site-footer')).toHaveCount(1);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('site-footer')!).display)).toBe('block');
    await page.getByRole('button', { name: 'Email code' }).click();
    await expect(page.locator('.hw-signin-panel')).toBeVisible();
    // The G's style attributes are allowed by hash: its gradient is drawn.
    for (const route of ['#/starter/animals/phone', '#/starter/animals/screen', '#/starter/animals/imposter', '#/starter/animals/print', '#/d/ember777cake', '#/privacy']) {
      await page.evaluate((h) => (location.hash = h), route);
      await expect(page.locator('main h1').first()).toBeVisible();
    }
    await page.evaluate(() => (location.hash = '#/starter/animals/phone'));
    await page.getByRole('button', { name: 'Start round' }).click();
    await page.clock.runFor(3500);
    await page.evaluate(() => (location.hash = '#/make'));
    await page.getByRole('button', { name: 'Use my own key' }).click();
    await page.getByLabel('Anthropic API key').fill('sk-ant-api03-test-key-0000');
    await page.getByRole('button', { name: 'Save key' }).click();
    await page.getByLabel('Topic', { exact: true }).fill('zoo animals');
    await page.getByRole('button', { name: 'Make a deck' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck', { timeout: 15_000 });
    expect(await violations()).toEqual([]);
    // The policy is on: an inline script the page did not ship is refused.
    await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.__ran = true';
      document.body.append(s);
    });
    expect(await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran)).toBeUndefined();
    expect((await violations()).some((v) => v.startsWith('script-src'))).toBe(true);
  });
});

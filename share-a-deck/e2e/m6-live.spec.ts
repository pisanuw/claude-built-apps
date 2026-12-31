/**
 * Milestone 6's signed-in steps in Chromium, on the stand-in build (playwright.config.ts, project "stand-in"; every
 * request to auth.hintwise.org answered by e2e/stand-in.ts, the Data API by a real Postgres holding migration 0001):
 * - AC-85, the first-time walkthrough at 375 x 667: sign in with the emailed code, paste 12 words, save (the adult
 *   question), share (its question), open the link signed out in the same page, play a round with buttons; each step
 *   by a visible button, under the content security policy of public/_headers (D-151: the stand-in's Postgres stands
 *   for the in-memory repository, as D-126 did for AC-67);
 * - AC-78, every network call failing: each screen that reads data says so in words with "Try again", never a trace;
 * - AC-87, every destructive or public action by keyboard: a labelled dialog, the focus in it, and back on the button
 *   that opened it on Escape and on Cancel, with action names that say what happens;
 * - AC-77, a share done with the keyboard alone, a focus ring at every stop, and axe on the signed-in screens and their
 *   dialogs in both themes; AC-76 on the same screens at 375 x 667 and 320 x 568.
 */
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, excusedLinks, focusRing, headingProblems, serious, sideways, smallControls, smallText, unlabelledFields, unnamedControls } from './a11y';
import { person, serve, signInByStorage, world, type Person, type World } from './stand-in';
import { L2_SIZES, lastButtonByMouse } from './dialog-sizes';

let w: World;
test.beforeEach(async ({ context }) => {
  w = await world();
  await serve(context, w);
});

const words = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

/** A shared deck of `p`, with its code. */
async function sharedDeck(p: Person, title: string, n = 8) {
  const id = await w.deck(p, title, words(n, title.split(' ')[0]));
  return { id, code: await w.share(p, id) };
}

test('AC-85: a first-time person signs in, pastes 12 words, saves, shares, opens the link signed out and plays a round, by visible buttons, under the page’s content security policy', async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const csp = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy: (.+)/)![1];
  await context.route(/\/(\?.*)?(#.*)?$/, async (r) => {
    if (r.request().resourceType() !== 'document') return r.continue();
    const res = await r.fetch();
    await r.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
  });
  await page.addInitScript(() => {
    const x = window as unknown as { __csp: string[] };
    x.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => x.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const visible = async (l: Locator) => {
    await expect(l).toBeVisible();
    await expect(l).toBeInViewport({ ratio: 0.5 }).catch(async () => l.scrollIntoViewIfNeeded());
  };
  const press = async (l: Locator) => {
    await visible(l);
    await l.click();
  };
  const fresh = await w.add(person('Tess'));
  w.next = fresh;
  await page.clock.install();
  await page.goto('/');
  await expect(h1(page)).toHaveText('Share-a-Deck');
  // Sign in with the emailed code.
  await press(page.getByRole('button', { name: 'Email code' }));
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(fresh.email);
  await press(page.getByRole('button', { name: 'Email me a sign-in code' }));
  // As e2e/m5.spec.ts does: the code is typed once the send has answered, and checked before Sign in (under load the
  // box could be typed into before the send answered, and Sign in found it empty).
  await expect(page.locator('#signin').getByRole('status')).toContainText(`We sent a 6-digit code to ${fresh.email}`);
  await page.getByRole('textbox', { name: 'Sign-in code' }).fill('123456');
  await expect(page.getByRole('textbox', { name: 'Sign-in code' })).toHaveValue('123456');
  await press(page.locator('#signin').getByRole('button', { name: 'Sign in', exact: true }));
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${fresh.email}`);
  // Make a deck: paste 12 words.
  await press(page.getByRole('link', { name: 'Make a deck' }));
  await expect(h1(page)).toHaveText('Make a deck');
  const twelve = ['apple', 'banana', 'cherry', 'grape', 'lemon', 'mango', 'orange', 'peach', 'pear', 'plum', 'kiwi', 'melon'];
  await page.getByRole('textbox', { name: /^Your list/ }).fill(twelve.join('\n'));
  await press(page.getByRole('button', { name: 'Use this list' }));
  await expect(h1(page)).toHaveText('Edit your deck');
  await expect(page.locator('.card-count')).toHaveText('12 cards');
  await page.getByRole('textbox', { name: 'Title' }).fill('Fruit');
  // Save, confirming the adult question.
  await press(page.getByRole('button', { name: 'Save', exact: true }));
  const adult = page.getByRole('dialog', { name: 'Accounts are for adults. Are you 18 or older?' });
  await adult.getByLabel('I am 18 or older').check();
  await press(adult.getByRole('button', { name: 'Confirm and save' }));
  await expect(page.getByText('Saved to My decks.')).toBeVisible();
  // Share, confirming its question.
  await press(page.getByRole('button', { name: 'Share', exact: true }));
  await press(page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }));
  const link = page.locator('.share-link');
  await expect(link).toHaveValue(/^https:\/\/share-a-deck\.hintwise\.org\/#\/d\/[23456789a-z]{12}$/);
  const code = (await link.inputValue()).slice(-12);
  await visible(page.getByRole('button', { name: 'Copy link' }));
  // Signed out, the link opened in the same page.
  await press(page.locator('.hw-signin-signout'));
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await hash(page, `#/d/${code}`);
  await expect(h1(page)).toHaveText('Fruit');
  await expect(page.getByText('12 cards')).toBeVisible();
  // One round with buttons, to its results.
  await press(page.getByRole('button', { name: 'Play on a phone' }));
  await press(page.getByRole('button', { name: 'Start round' }));
  await page.clock.runFor(3000);
  await press(page.getByRole('button', { name: 'Correct', exact: true }));
  await press(page.getByRole('button', { name: 'Pass', exact: true }));
  await page.clock.runFor(60_000);
  await expect(page.getByText('Time is up', { exact: true })).toBeVisible();
  await expect(page.getByText('Correct: 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Passed: 1', { exact: true })).toBeVisible();
  await visible(page.getByRole('button', { name: 'Play again' }));
  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
});

test('AC-78: with every network call failing, each screen that reads data says so in words with "Try again", never a trace', async ({ page, context }) => {
  const a = await w.add(person('Una'), true);
  const admin = await w.add(person('Abe'), true);
  await w.rest.su('insert into platform.admins (user_id) values ($1)', [admin.id]);
  const saved = await w.deck(a, 'Saved deck', words(6));
  const { code } = await sharedDeck(a, 'Shared deck');
  await page.goto('/#/');
  await signInByStorage(page, a);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  // From here every call to auth.hintwise.org fails (the session stays in the page).
  await context.unroute('https://auth.hintwise.org/**');
  await context.route('https://auth.hintwise.org/**', (r) => r.abort('failed'));
  const noTrace = async (where: string) => {
    const text = await page.locator('main').innerText();
    expect(text, where).not.toMatch(/TypeError|Error:|Failed to fetch|at \w+ \(|stack|undefined|\{"/);
  };
  const failed = async (where: string, sentence: string) => {
    await expect(page.getByText(sentence), where).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Try again' }).first(), where).toBeVisible();
    await noTrace(where);
  };
  await hash(page, '#/mine');
  await failed('My decks', 'We could not load your decks. Check your connection and try again.');
  await hash(page, `#/edit/${saved}`);
  await failed('the editor', 'We could not open the deck');
  await hash(page, `#/mine/${saved}`);
  await failed('a saved deck’s page', 'We could not open the deck');
  await hash(page, `#/d/${code}`);
  await failed('the shared deck', 'We could not open the deck');
  await hash(page, '#/data');
  await page.getByRole('button', { name: 'Download my decks' }).click();
  await failed('My data', 'We could not reach your data. Check your connection and try again.');
  await hash(page, '#/make');
  await page.getByLabel('Topic', { exact: true }).fill('farm animals');
  await page.getByRole('button', { name: 'Make a deck' }).click();
  await failed('Make a deck', 'We could not reach the deck maker. Check your connection and try again.');
  // "Try again" tries again, and still says so in words.
  await page.getByRole('button', { name: 'Try again' }).click();
  await failed('Make a deck, again', 'We could not reach the deck maker. Check your connection and try again.');
  // The admin's page, for an admin.
  await context.unroute('https://auth.hintwise.org/**');
  await serve(context, w);
  await signInByStorage(page, admin);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${admin.email}`);
  await context.unroute('https://auth.hintwise.org/**');
  await context.route('https://auth.hintwise.org/**', (r) => r.abort('failed'));
  await hash(page, '#/admin');
  await failed('the admin page', 'We could not load the admin panel. Check your connection and try again.');
  // Home reads nothing it can lose (its decks are bundled): it draws them, with no error.
  await hash(page, '#/');
  await expect(page.locator('.deck-list button')).toHaveCount(10);
  await noTrace('home');
});

/** AC-87: `open` opens a dialog named `name` from `opener` by keyboard; Escape, then Cancel, put the focus back. */
async function asksAndReturns(page: Page, opener: Locator, name: string, confirm: string) {
  for (const close of ['Escape', 'Cancel'] as const) {
    await opener.focus();
    await page.keyboard.press('Enter');
    const d = page.getByRole('dialog', { name });
    await expect(d, name).toBeVisible();
    await expect(d).toHaveAttribute('aria-modal', 'true');
    expect(await d.evaluate((x) => x.contains(document.activeElement)), `${name}: focus in the dialog`).toBe(true);
    await expect(d.getByRole('button', { name: confirm, exact: true })).toBeVisible();
    if (close === 'Escape') await page.keyboard.press('Escape');
    else {
      await d.getByRole('button', { name: 'Cancel' }).focus();
      await page.keyboard.press('Enter');
    }
    await expect(d).toHaveCount(0);
    await expect(opener, `${name}: ${close} gives the focus back`).toBeFocused();
  }
}

test('AC-87: Delete deck, Share, Stop sharing, Delete all my decks, Report this deck and the admin’s actions each ask in a labelled dialog; Escape and Cancel give the focus back', async ({ page }) => {
  const a = await w.add(person('Kim'), true);
  await w.deck(a, 'Plain deck', words(6));
  const { id: sharedId } = await sharedDeck(a, 'Class deck');
  const other = await w.add(person('Oli'), true);
  const { code: otherCode } = await sharedDeck(other, 'Neighbour deck');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/');
  await signInByStorage(page, a);
  await hash(page, '#/mine');
  await expect(page.locator('.saved-deck')).toHaveCount(2);
  await asksAndReturns(page, page.getByRole('button', { name: 'Delete deck: Plain deck' }), 'Delete deck', 'Delete deck');
  await asksAndReturns(page, page.getByRole('button', { name: 'Share: Plain deck' }), 'Share this deck?', 'Share deck');
  await asksAndReturns(page, page.getByRole('button', { name: 'Stop sharing: Class deck' }), 'Stop sharing', 'Stop sharing');
  await hash(page, `#/edit/${sharedId}`);
  await asksAndReturns(page, page.getByRole('button', { name: 'Stop sharing', exact: true }), 'Stop sharing', 'Stop sharing');
  await hash(page, '#/data');
  await asksAndReturns(page, page.getByRole('button', { name: 'Delete all my decks' }), 'Delete all my decks', 'Delete all my decks');
  await hash(page, `#/d/${otherCode}`);
  await asksAndReturns(page, page.getByRole('button', { name: 'Report this deck' }), 'Report this deck', 'Send report');
  // The admin's actions.
  const admin = await w.add(person('Ada'), true);
  await w.rest.su('insert into platform.admins (user_id) values ($1)', [admin.id]);
  await w.rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', null)`, [otherCode, 'b'.repeat(32)]);
  await page.locator('.hw-signin-signout').click();
  await signInByStorage(page, admin);
  await hash(page, '#/admin');
  await expect(h1(page)).toHaveText('Admin');
  for (const [label, confirm] of [
    ['Hide', 'Hide'],
    ['Delete deck', 'Delete deck'],
    ['Dismiss reports', 'Dismiss reports'],
    ["Block this person's sharing", "Block this person's sharing"],
  ] as const) {
    await asksAndReturns(page, page.getByRole('button', { name: `${label}: Neighbour deck` }), confirm, confirm);
  }
  // Nothing was done by any of them.
  const rows = await w.rest.su<{ n: number }>(`select count(*)::int as n from app_share_a_deck.decks where share_code is not null and status = 'ok'`);
  expect(rows[0].n).toBe(2);
});

test('AC-77: a share with the keyboard alone, from My decks to the link, with a focus ring at every stop', async ({ page }) => {
  const a = await w.add(person('Lou'), true);
  await w.deck(a, 'Spelling words', words(8, 'Spell'));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/');
  await signInByStorage(page, a);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${a.email}`);
  const ring = async (what: string) => {
    const r = await focusRing(page);
    expect(r.what, what).not.toBe('body');
    expect(r.style, `${what}: ${r.what}`).not.toBe('none');
    expect(r.width, `${what}: ${r.what}`).toBeGreaterThanOrEqual(2);
  };
  const tabTo = async (name: string) => {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      await ring(`Tab ${i} towards ${name}`);
      const at = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement;
        return (e.getAttribute('aria-label') || e.textContent || '').trim();
      });
      if (at === name) return;
    }
    throw new Error(`never reached ${name}`);
  };
  await tabTo('My decks');
  await page.keyboard.press('Enter');
  await expect(h1(page)).toHaveText('My decks');
  await expect(page.locator('.saved-deck')).toHaveCount(1);
  await tabTo('Share: Spelling words');
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'Share this deck?' });
  await expect(d).toBeVisible();
  await expect(d.getByRole('button', { name: 'Share deck' })).toBeFocused();
  await ring('Share deck');
  await page.keyboard.press('Enter');
  await expect(page.locator('.share-link')).toHaveValue(/#\/d\/[23456789a-z]{12}$/);
  await expect(page.locator('.share-link')).toBeFocused();
  await ring('the link');
  await page.keyboard.press('Tab');
  await ring('Copy link');
  expect(await headingProblems(page)).toEqual([]);
  expect(await page.locator('main').count()).toBe(1);
});

test.describe('AC-76 and AC-77 on the signed-in screens and their dialogs', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: My decks, a saved deck, its editor, My data and the admin panel, with each dialog open, at 375 and 320 px`, async ({ page }) => {
      test.setTimeout(120_000);
      const a = await w.add(person('Mia'), true);
      await w.rest.su('insert into platform.admins (user_id) values ($1)', [a.id]);
      await w.deck(a, 'Plain deck', words(6));
      const { id: sharedId, code } = await sharedDeck(a, 'Class deck');
      await w.rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', 'A note')`, [code, 'c'.repeat(32)]);
      await page.setViewportSize({ width: 375, height: 667 });
      await page.goto('/#/');
      await page.evaluate((t) => localStorage.setItem('hw-theme', t), theme);
      await signInByStorage(page, a);
      const excused: string[] = [];
      const check = async (what: string) => {
        expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme);
        expect(serious(await axe(page)), what).toEqual([]);
        expect(await headingProblems(page), `${what} headings`).toEqual([]);
        expect(await unlabelledFields(page), `${what} labels`).toEqual([]);
        expect(await unnamedControls(page), `${what} names`).toEqual([]);
        for (const width of [375, 320]) {
          await page.setViewportSize({ width, height: width === 375 ? 667 : 568 });
          expect(await sideways(page), `${what} ${width} sideways`).toBe(0);
          expect(await smallControls(page), `${what} ${width} small controls`).toEqual([]);
          expect(await smallText(page), `${what} ${width} small text`).toEqual([]);
          for (const e of await excusedLinks(page)) excused.push(`${what} ${width}: ${e}`);
        }
        await page.setViewportSize({ width: 375, height: 667 });
      };
      const dialogOf = async (what: string, opener: Locator, name: string) => {
        await opener.click();
        await expect(page.getByRole('dialog', { name })).toBeVisible();
        await check(`${what} with "${name}" open`);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      };
      await hash(page, '#/mine');
      await expect(page.locator('.saved-deck')).toHaveCount(2);
      await check('My decks');
      await dialogOf('My decks', page.getByRole('button', { name: 'Delete deck: Plain deck' }), 'Delete deck');
      await dialogOf('My decks', page.getByRole('button', { name: 'Share: Plain deck' }), 'Share this deck?');
      await dialogOf('My decks', page.getByRole('button', { name: 'Stop sharing: Class deck' }), 'Stop sharing');
      await hash(page, `#/mine/${sharedId}`);
      await expect(h1(page)).toHaveText('Class deck');
      await check('a saved deck’s page');
      await hash(page, `#/edit/${sharedId}`);
      await expect(page.locator('.share-link')).toBeVisible();
      await check('the editor of a shared deck');
      await hash(page, '#/data');
      await expect(h1(page)).toHaveText('My data');
      await check('My data');
      await dialogOf('My data', page.getByRole('button', { name: 'Delete all my decks' }), 'Delete all my decks');
      await hash(page, '#/admin');
      await expect(h1(page)).toHaveText('Admin');
      await expect(page.locator('.admin-report')).toHaveCount(1);
      await check('the admin panel');
      await dialogOf('the admin panel', page.getByRole('button', { name: 'Hide: Class deck' }), 'Hide');
      // The adult question, for a person who has not confirmed.
      const b = await w.add(person('Ned'));
      await page.locator('.hw-signin-signout').click();
      await signInByStorage(page, b);
      await page.evaluate(() => sessionStorage.setItem('share-a-deck.draft', JSON.stringify({ title: 'Mine', topic: '', cards: ['a1', 'b2', 'c3', 'd4', 'e5'].map((t) => ({ t })), source: 'typed' })));
      await hash(page, '#/edit/new');
      await dialogOf('the editor', page.getByRole('button', { name: 'Save', exact: true }), 'Accounts are for adults. Are you 18 or older?');
      console.log(`AC-76 signed in (${theme}): links excused as running text: ${excused.length ? `\n${excused.join('\n')}` : 'none'}`);
    });
  }
});

/**
 * RTT-1 (D-169), the probe's natural order on the stand-in build: two tabs of one browser, Ann signed in, signed out in
 * tab 2, and Bob signed in there with the emailed code; tab 1, left on My decks, is told of Bob by the library. Every
 * Data API request of the app's own that tab 1 makes after that carries Bob's token (the template's `ensure_profile`
 * left out, below), and none of Ann's decks is on it. In headless Chromium the
 * two notices of another tab's sign-in come in the harmless order, so this step passes on c73de73 too (the Reviewer's
 * probe, build/probes/two-tab/, measures the race in a real window); it guards the result, and test/two-tab.test.ts
 * holds the token choice in both orders.
 */
test('RTT-1: after a sign-in in another tab, this tab reads only the new person’s decks, with their token', async ({ page, context }) => {
  const ann = await w.add(person('Ann'), true);
  const bob = await w.add(person('Bob'), true);
  await w.deck(ann, 'Ann deck 1', words(6, 'Ann'));
  await w.deck(bob, 'Bob deck 1', words(6, 'Bob'));
  await page.goto('/#/mine');
  await signInByStorage(page, ann);
  await expect(page.locator('.saved-deck h2')).toHaveText(['Ann deck 1']);
  const tokens: string[] = [];
  page.on('request', (r) => {
    if (!r.url().includes('/rest/v1/')) return;
    // R6.F4-3: the template's own `ensure_profile` at a sign-in takes the stored session, which in a real window can
    // still be empty when the broadcast arrives (8 of 40 headed runs in review-m6-fix4.md; RTT-4, PManager's platform
    // item). It is not one of the app's requests, so it is left out of this check; every request of the app's own is in.
    if (r.url().includes('/rest/v1/rpc/ensure_profile')) return;
    const m = /^Bearer [^.]+\.([^.]+)\./i.exec(r.headers()['authorization'] ?? '');
    const sub = m ? (JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as { sub?: string }).sub : 'anon';
    tokens.push(sub === bob.id ? 'bob' : sub === ann.id ? 'ann' : 'other');
  });
  const tab2 = await context.newPage();
  await tab2.goto('/#/');
  await expect(tab2.locator('.hw-signin-user')).toHaveText(`Signed in as ${ann.email}`);
  await tab2.locator('.hw-signin-signout').click();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  tokens.length = 0;
  w.next = bob;
  await tab2.getByRole('button', { name: 'Email code' }).click();
  await tab2.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(bob.email);
  await tab2.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(tab2.getByText(`We sent a 6-digit code to ${bob.email}`, { exact: false })).toBeVisible();
  await tab2.getByRole('textbox', { name: 'Sign-in code' }).fill('123456');
  await tab2.locator('#signin').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(tab2.locator('.hw-signin-user')).toHaveText(`Signed in as ${bob.email}`);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${bob.email}`);
  await expect(page.locator('.saved-deck h2')).toHaveText(['Bob deck 1']);
  await expect(page.getByText('Ann deck 1')).toHaveCount(0);
  expect(tokens.length).toBeGreaterThan(0);
  expect(tokens.filter((t) => t !== 'bob')).toEqual([]);
});

/**
 * L-2 (D-174): the signed-in dialogs at the live check's window sizes, each closed with a mouse press on its last
 * button: the adult question, "Share this deck?", "Delete deck", "Stop sharing", "Delete all my decks" and an admin's
 * action. Nothing is done by any of them.
 */
test('L-2: every signed-in dialog ends with a button the mouse reaches, at 1366 x 625, 1280 x 720, 667 x 375 and 375 x 553', async ({ page }) => {
  const a = await w.add(person('Lena'), false);
  await w.deck(a, 'Plain deck', words(6));
  const admin = await w.add(person('Abe'), true);
  await w.rest.su('insert into platform.admins (user_id) values ($1)', [admin.id]);
  const { code } = await sharedDeck(admin, 'Reported deck');
  await w.rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', null)`, [code, 'c'.repeat(32)]);
  await page.goto('/#/');
  await signInByStorage(page, a);
  for (const size of L2_SIZES) {
    await page.setViewportSize(size);
    await hash(page, '#/mine');
    await expect(page.locator('.saved-deck')).toHaveCount(1);
    // Not yet confirmed as an adult: Share asks that first.
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Share: Plain deck' }), 'Accounts are for adults. Are you 18 or older?');
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Delete deck: Plain deck' }), 'Delete deck');
  }
  await w.rest.su('update app_share_a_deck.people set adult_confirmed_at = now() where user_id = $1', [a.id]);
  const { id: sharedId } = await sharedDeck(a, 'Class deck');
  await page.reload();
  for (const size of L2_SIZES) {
    await page.setViewportSize(size);
    await hash(page, '#/mine');
    await expect(page.locator('.saved-deck')).toHaveCount(2);
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Share: Plain deck' }), 'Share this deck?');
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Stop sharing: Class deck' }), 'Stop sharing');
    await hash(page, `#/edit/${sharedId}`);
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Stop sharing', exact: true }), 'Stop sharing');
    await hash(page, '#/data');
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Delete all my decks' }), 'Delete all my decks');
  }
  await page.locator('.hw-signin-signout').click();
  await signInByStorage(page, admin);
  for (const size of L2_SIZES) {
    await page.setViewportSize(size);
    await hash(page, '#/admin');
    await expect(h1(page)).toHaveText('Admin');
    await lastButtonByMouse(page, page.getByRole('button', { name: 'Hide: Reported deck' }), 'Hide');
  }
  const rows = await w.rest.su<{ n: number }>(`select count(*)::int as n from app_share_a_deck.decks where share_code is not null and status = 'ok'`);
  expect(rows[0].n).toBe(2);
  expect((await w.rest.su('select 1 from app_share_a_deck.decks where user_id = $1', [a.id])).length).toBe(2);
});

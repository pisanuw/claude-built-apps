import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { puzzleByKey } from '../src/engine';
import { PgRest } from '../test/pglite-rest';
import { focusRing, headingProblems, unlabelledFields, unnamedControls } from './a11y';
import { person, serveAuth, type Person, type Serve } from './stubs';

/**
 * AC-52 in Chromium: the main flow with the keyboard alone (sign in, make a group, join, open a puzzle, answer, see the
 * board). On each screen the test presses Tab from the top and lists what takes the focus: every stop shows a focus
 * ring, the stops come in the page's reading order (each after the one before it in the document), and they are the
 * ones listed. Each screen also has one h1 and ordered headings, a `main`, a label on every field, and no button or link
 * without a name in Chromium's accessibility tree; the answer box points at its result, a polite live region; the board
 * has `scope` on its headers and marks the player's row in words.
 */
let rest: PgRest;
const people: Person[] = [];

test.beforeAll(async () => {
  rest = await PgRest.start();
});

async function open(browser: Browser, serve: Serve): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await serveAuth(context, rest, people, serve);
  return { context, page: await context.newPage() };
}

interface Stop {
  name: string;
  ring: { style: string; width: number };
  after: boolean;
}

/** Puts the keyboard's starting point at the top of the page, as a fresh load does: the next Tab goes to the first stop. */
async function toTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.body.setAttribute('tabindex', '-1');
    document.body.focus();
    document.body.removeAttribute('tabindex');
  });
}

/** Presses Tab `n` times from the top of the page and says where the focus went each time. */
async function tabFromTop(page: Page, n: number): Promise<Stop[]> {
  await toTop(page);
  const stops: Stop[] = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const w = window as unknown as { __last?: Element };
      const host = document.activeElement as HTMLElement;
      // The theme switch is a button inside the element's shadow root: its name is the inner button's.
      const e = (host.shadowRoot?.activeElement as HTMLElement | null) ?? host;
      const name = (e.getAttribute('aria-label') || (e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement ? `[${e.labels?.[0]?.textContent ?? e.id}]` : '') || e.textContent || e.tagName).trim().replace(/\s+/g, ' ');
      // In reading order: this stop comes after the last one in the document (the first stop has nothing before it).
      const after = !w.__last || !!(w.__last.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING);
      w.__last = host;
      return { name, after };
    });
    stops.push({ ...at, ring: await focusRing(page) });
  }
  await page.evaluate(() => delete (window as unknown as { __last?: Element }).__last);
  return stops;
}

/** Checks a screen: the listed stops in order, each with a ring, and the page's structure. */
async function checkScreen(page: Page, what: string, expected: string[]): Promise<void> {
  const stops = await tabFromTop(page, expected.length);
  expect(stops.map((s) => s.name), what).toEqual(expected);
  for (const s of stops) {
    expect(s.after, `${what}: ${s.name} in reading order`).toBe(true);
    expect(s.ring.style, `${what}: ${s.name} has a focus ring`).not.toBe('none');
    expect(s.ring.width, `${what}: ${s.name} has a focus ring`).toBeGreaterThanOrEqual(2);
  }
  expect(await headingProblems(page), what).toEqual([]);
  expect(await page.locator('main').count(), what).toBe(1);
  expect(await unlabelledFields(page), what).toEqual([]);
  expect(await unnamedControls(page), what).toEqual([]);
}

/** Tabs forward until the focus is on `name` (at most 60 presses), as a person moving through the page would. */
async function tabTo(page: Page, name: string | RegExp): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const here = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      return (e.getAttribute('aria-label') || e.textContent || e.id || '').trim().replace(/\s+/g, ' ');
    });
    if (typeof name === 'string' ? here === name : name.test(here)) return;
  }
  throw new Error(`the focus never reached ${String(name)}`);
}

/** The signed-in top bar's stops: the person (initial, then the hidden "Signed in as") and "Sign out". */
const bar = (p: Person) => [`${p.name[0]}Signed in as ${p.email}`, 'Sign out'];

/** Signs in with "Sign in with Google" from the keyboard (the stand-in finishes Google's round trip). */
async function signInByKeyboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('#signin').getByRole('button', { name: 'Sign in with Google', exact: true })).toBeVisible();
  await toTop(page);
  await tabTo(page, 'Sign in with Google');
  await Promise.all([page.waitForURL(/\?code=fake/), page.keyboard.press('Enter')]);
  await expect(page.locator('#groups-heading, #make-heading').first()).toBeVisible({ timeout: 30_000 });
}

test('AC-52: the main flow with the keyboard alone, in reading order with a visible focus ring, on pages a screen reader can read', async ({ browser }) => {
  const ann = person('Ann');
  const ben = person('Ben');
  people.push(ann, ben);

  // Signed out: the top bar, the link to the About page, then the join code box, then the links below the page (D-125).
  const a = await open(browser, { next: ann });
  await a.page.goto('/');
  await expect(a.page.locator('#pending-code')).toBeVisible();
  await checkScreen(a.page, 'home, signed out', ['Term Puzzle Season', 'Switch to dark mode', 'Sign in with Google', 'Email code', 'About Term Puzzle Season', '[Join code]', 'About', 'Privacy']);

  // Ann signs in and makes a group.
  await signInByKeyboard(a.page);
  await checkScreen(a.page, 'home, signed in', [
    'Term Puzzle Season',
    'Switch to dark mode',
    ...bar(ann),
    '[Group name]',
    '[Time zone]',
    '[I am 13 or older and I run this group]',
    'Make the group',
    '[Join code]',
    '[Nickname]',
    '[I am 13 or older]',
    'Join the group',
    'Export my data',
    'Delete my data',
    'About',
    'Privacy',
  ]);
  await toTop(a.page);
  await tabTo(a.page, 'make-name');
  await a.page.keyboard.type('Keys club');
  await a.page.keyboard.press('Tab');
  await a.page.keyboard.press('Tab');
  await a.page.keyboard.press('Space');
  await expect(a.page.locator('#make-age')).toBeChecked();
  await a.page.keyboard.press('Tab');
  await a.page.keyboard.press('Enter');
  await expect(a.page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await a.page.locator('#join-code-value').textContent()) ?? '';
  await checkScreen(a.page, 'group, organiser', [
    'Term Puzzle Season',
    'Switch to dark mode',
    ...bar(ann),
    'Copy code',
    'Copy invite link',
    'New code',
    'Warm-up',
    'Lantern Row',
    'Set up Warm-up',
    'Start another season',
    'Back to your groups',
    'About',
    'Privacy',
  ]);

  // Ben signs in, types the code, and joins.
  const b = await open(browser, { next: ben });
  await signInByKeyboard(b.page);
  await toTop(b.page);
  await tabTo(b.page, 'join-code');
  await b.page.keyboard.type(code);
  await b.page.keyboard.press('Tab');
  await b.page.keyboard.type('Benkeys');
  await b.page.keyboard.press('Tab');
  await b.page.keyboard.press('Space');
  await b.page.keyboard.press('Tab');
  await b.page.keyboard.press('Enter');
  await expect(b.page.locator('main')).toContainText('You joined as Benkeys.', { timeout: 30_000 });

  // Ben opens Lantern Row from the group page.
  await toTop(b.page);
  await tabTo(b.page, 'Lantern Row');
  await b.page.keyboard.press('Enter');
  await expect(b.page.locator('#puzzle-input')).toBeVisible({ timeout: 30_000 });
  await checkScreen(b.page, 'puzzle', ['Term Puzzle Season', 'Switch to dark mode', ...bar(ben), '[Your input]', 'Copy', 'Download', '[Your answer for stage 1]', 'Check', 'Back to Warm-up', 'Back to Keys club', 'About', 'Privacy']);
  // The answer box points at its result, a polite live region.
  const answer = b.page.locator('#answer');
  await expect(answer).toHaveAttribute('aria-describedby', 'answer-result');
  await expect(b.page.locator('#answer-result')).toHaveAttribute('aria-live', 'polite');
  await expect(b.page.locator('#answer-result')).toHaveAttribute('role', 'status');

  // A wrong answer, then the right one, from the keyboard; the reveal of stage 2 is said in the live region.
  const input = await b.page.locator('#puzzle-input').inputValue();
  const [right] = puzzleByKey('p01')!.solve(input);
  await toTop(b.page);
  await tabTo(b.page, 'Check');
  await b.page.keyboard.press('Shift+Tab');
  await b.page.keyboard.type('0');
  await b.page.keyboard.press('Enter');
  await expect(b.page.locator('#answer-result')).toHaveText('Not this one. Try again.');
  await expect(b.page.locator('#answer')).toBeFocused();
  await b.page.keyboard.press('ControlOrMeta+a');
  await b.page.keyboard.type(right);
  await b.page.keyboard.press('Enter');
  await expect(b.page.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');
  // The focus moves to the stage 2 heading, so a screen reader reads on from the new stage.
  await expect(b.page.locator('#stage-heading')).toBeFocused();
  await expect(b.page.locator('#stage-heading')).toHaveText('Stage 2');

  // Ben goes to the board.
  await tabTo(b.page, 'Back to Warm-up');
  await b.page.keyboard.press('Enter');
  await expect(b.page.locator('table.board tbody tr')).toHaveCount(1, { timeout: 30_000 });
  // The board: a caption, headers with scope, and the player's own row marked in words, not only in bold.
  await expect(b.page.locator('table.board thead th')).toHaveCount(6);
  for (const th of await b.page.locator('table.board thead th').all()) await expect(th).toHaveAttribute('scope', 'col');
  for (const th of await b.page.locator('table.board tbody th').all()) await expect(th).toHaveAttribute('scope', 'row');
  await expect(b.page.locator('table.board tbody tr').first()).toContainText('Benkeys (you)');
  await checkScreen(b.page, 'season and board', ['Term Puzzle Season', 'Switch to dark mode', ...bar(ben), 'Lantern Row', /* the board's own region */ 'Warm-up', 'Back to Keys club', 'About', 'Privacy']);
  await a.context.close();
  await b.context.close();
});

import { expect, test, type Page } from '@playwright/test';
import { PgRest, SCHEMA } from '../test/pglite-rest';
import { person, serveAuth, signInByStorage, type Person } from './stubs';

/**
 * Milestone 5 in Chromium, on the same build and stand-ins as e2e/m1.spec.ts, at 375 px: "Add my own puzzle" with every
 * request body recorded, none holding a plain answer (AC-46); a statement with `<script>` and `<img onerror>` shown as
 * text, in the preview (AC-49) and to a player, and running nothing; " 007 " accepted for "7". Also review R4.1-3 (the
 * result of "Add to the season" is in the window, beside the button, at 375 and 1280 px) and R4.F1-1 (the focus ring
 * of an end's move button is not dimmed).
 */
let rest: PgRest;
const people: Person[] = [];

test.beforeAll(async () => {
  rest = await PgRest.start();
});

const main = (page: Page) => page.locator('main');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);
/** True when the element is inside the window, top to bottom (to a pixel: scrolling leaves fractions). */
const inWindow = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.top >= -1 && r.bottom <= window.innerHeight + 1;
  });

test('AC-46 and AC-49: an own puzzle, hashed in the page, previewed and played; reviews R4.1-3 and R4.F1-1', async ({ browser }) => {
  const ann = person('Ann');
  const ben = person('Ben');
  people.push(ann, ben);
  const context = await browser.newContext({ colorScheme: 'light' });
  await serveAuth(context, rest, people, { next: null });
  const page = await context.newPage();
  // Every body sent to auth.hintwise.org (the Data API and the rest), and anything a statement might run.
  const bodies: string[] = [];
  /** Every request that writes a table (not a function call): CR-6's refusals send none. */
  const tableWrites: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('https://auth.hintwise.org/')) return;
    bodies.push(`${r.url()} ${r.postData() ?? ''}`);
    if (r.method() !== 'GET' && r.method() !== 'OPTIONS' && r.url().includes('/rest/v1/') && !r.url().includes('/rest/v1/rpc/')) tableWrites.push(`${r.method()} ${r.url()}`);
  });
  /**
   * The bodies holding an answer (review R5.1-5): an answer of digits only is looked for as a JSON string value ("007",
   * "7"), since salts, hashes and ids are random hex in which "007" turns up about one run in eleven.
   */
  const leaks = (ans: string) => bodies.filter((b) => (/^\d+$/.test(ans) ? b.includes(`"${ans}"`) : b.includes(ans)));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await signInByStorage(page, ann);
  await page.getByLabel('Group name', { exact: true }).fill('Own club');
  await page.getByLabel('Time zone', { exact: true }).selectOption('America/Los_Angeles');
  await page.getByLabel('I am 13 or older and I run this group', { exact: true }).check();
  await page.getByRole('button', { name: 'Make the group', exact: true }).click();
  await expect(page.locator('#join-code-value')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 30_000 });
  const code = (await page.locator('#join-code-value').textContent()) ?? '';
  await main(page).getByRole('link', { name: 'Set up Warm-up', exact: true }).click();
  await expect(page.locator('#setup-save')).toBeVisible();

  // Review R4.1-3: with the button in view, what "Add to the season" did is in the window too, at both widths.
  for (const [width, key] of [
    [375, 'p06'],
    [1280, 'p04'],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.locator(`#pick-add-${key}`).scrollIntoViewIfNeeded();
    await page.locator(`#pick-add-${key}`).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`#pick-in-${key}`)).toHaveText(/^In this season: puzzle \d+\.$/);
    expect(await inWindow(page, `#pick-in-${key}`)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page.locator(`#pick-in-${key}`)).toHaveText(/^That puzzle is already in this season\. It is puzzle \d+\.$/);
    expect(await inWindow(page, `#pick-in-${key}`)).toBe(true);
  }
  await page.setViewportSize({ width: 375, height: 800 });

  // Review R4.F1-1: the end's "Move down" keeps a full-strength focus ring (the theme's accent), in light and dark.
  await page.locator('#order-up-p04').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#order-down-p04')).toBeFocused();
  await expect(page.locator('#order-down-p04')).toHaveAttribute('aria-disabled', 'true');
  const ring = () => page.locator('#order-down-p04').evaluate((el) => ({ opacity: getComputedStyle(el).opacity, outline: getComputedStyle(el).outlineColor, style: getComputedStyle(el).outlineStyle }));
  expect(await ring()).toEqual({ opacity: '1', outline: 'rgb(29, 78, 216)', style: 'solid' });
  await page.emulateMedia({ colorScheme: 'dark' });
  // The page keeps data-theme="light" from its first paint until hw-theme.js hears the device's change, which Chromium
  // reports on a later frame, not before emulateMedia returns: wait for that, then read the ring.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await ring()).toEqual({ opacity: '1', outline: 'rgb(141, 180, 255)', style: 'solid' });
  await page.emulateMedia({ colorScheme: 'light' });
  // Back to the season as it was: Lantern Row only.
  for (const key of ['p06', 'p04']) await page.locator(`#order-remove-${key}`).click();
  // Manager's observation 1 at m4: after "Save season" with the keyboard, the focus is on it and its sentence is in
  // the window (it was 3,560 px down the page, with the focus on the body).
  await page.getByLabel('AI help is allowed', { exact: true }).check();
  await page.locator('#setup-save').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#setup-status')).toHaveText('Season saved.', { timeout: 30_000 });
  await expect(page.locator('#setup-save')).toBeFocused();
  expect(await inWindow(page, '#setup-status')).toBe(true);

  // CR-6 (AC-46): a file saved in Windows-1252 and a file with semicolons are refused beside the file, and nothing is written.
  await page.getByLabel('Title (1 to 80 characters)', { exact: true }).fill('Refused files');
  tableWrites.length = 0;
  await page.locator('#own-file').setInputFiles({ name: 'legacy.csv', mimeType: 'text/csv', buffer: Buffer.from('input,answer1\r\n"Paris 21°C, café crème",café\r\n', 'latin1') });
  await page.locator('#own-save').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#own-status')).toHaveText(
    'Line 2: the file is not saved as UTF-8, so some of its characters cannot be read. Save it as UTF-8 ("CSV UTF-8" in Excel; Google Sheets\' CSV download already is) and choose it again.',
  );
  expect(await inWindow(page, '#own-status')).toBe(true);
  await page.locator('#own-file').setInputFiles({ name: 'semicolons.csv', mimeType: 'text/csv', buffer: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('input;answer1\r\n"a;b";1\r\n', 'utf8')]) });
  await page.locator('#own-save').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#own-status')).toHaveText("Line 1: the file has semicolons between its fields. Save it with commas between the fields (Google Sheets' CSV download has them) and choose it again.");
  expect(tableWrites).toEqual([]);

  // AC-46: "Add my own puzzle", from the keyboard, with a file chosen.
  const statement = 'Add up the numbers.\n<script>window.__tpsRan = 1</script>\n<img src=x onerror="window.__tpsRan = 2">\nThat is all.';
  const csv = 'input,answer1,answer2\n"4 1 2\n9 9",007,Ostrich Feather\n"second, input",Pelican-41,Albatross Wing\n';
  const answers = ['007', '7', 'Ostrich Feather', 'ostrich feather', 'Pelican-41', 'pelican-41', 'Albatross Wing', 'albatross wing'];
  await page.getByLabel('Title (1 to 80 characters)', { exact: true }).fill('Bird count');
  await page.getByLabel('Statement (up to 4,000 characters)', { exact: true }).fill(statement);
  await page.getByLabel('Two stages: two answers a row', { exact: true }).check();
  await page.locator('#own-file').setInputFiles({ name: 'birds.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  bodies.length = 0;
  await page.locator('#own-save').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#own-status')).toHaveText(/^Bird count is puzzle 2 of this season, with 2 inputs\. It opens \w{3} \d{1,2} \w{3,4}, \d\d:\d\d \(America\/Los_Angeles\)\.$/, { timeout: 30_000 });
  await expect(page.locator('#own-save')).toBeFocused();
  expect(await inWindow(page, '#own-status')).toBe(true);
  // The requests went out (the puzzle and its pool rows), and no body holds a plain answer.
  expect(bodies.some((b) => b.includes('/rest/v1/season_puzzles'))).toBe(true);
  expect(bodies.some((b) => b.includes('/rest/v1/pool'))).toBe(true);
  for (const ans of answers) expect(leaks(ans), ans).toEqual([]);
  const sp = (
    await rest.db.query<{ id: string; position: number; kind: string }>(
      `select sp.id, sp.position, sp.kind from ${SCHEMA}.season_puzzles sp join ${SCHEMA}.seasons s on s.id = sp.season_id join ${SCHEMA}.groups g on g.id = s.group_id where g.name = 'Own club' and sp.kind = 'upload'`,
    )
  ).rows[0];
  expect(sp.position).toBe(2);
  const pool = (await rest.db.query<{ idx: number; input_text: string; seed: number | null }>(`select idx, input_text, seed from ${SCHEMA}.pool where season_puzzle_id = $1 order by idx`, [sp.id])).rows;
  expect(pool).toEqual([
    { idx: 0, input_text: '4 1 2\n9 9', seed: null },
    { idx: 1, input_text: 'second, input', seed: null },
  ]);
  await expect(page.locator(`#own-used-${sp.id}`)).toHaveText('0 of 2 inputs used');
  await expect(page.locator(`#setup-order li[data-key="u-${sp.id}"]`)).toContainText('Bird count (Your own puzzle)');

  // AC-49: the preview, with the statement as text and the first pair's answers only when asked for.
  bodies.length = 0;
  await page.locator(`#own-preview-${sp.id}`).click();
  await expect(page.locator(`#own-preview-statement-${sp.id}`)).toHaveText(statement, { useInnerText: false });
  await expect(page.locator(`#own-preview-statement-${sp.id} script, #own-preview-statement-${sp.id} img`)).toHaveCount(0);
  await expect(page.locator(`#own-preview-input-${sp.id}`)).toHaveValue('4 1 2\n9 9');
  await expect(page.locator(`#own-preview-answers-${sp.id}`)).toBeHidden();
  await page.getByRole('button', { name: 'Show the answer', exact: true }).click();
  await expect(page.locator(`#own-preview-answers-${sp.id}`)).toHaveText('Stage 1: 007Stage 2: Ostrich Feather');
  for (const ans of answers) expect(leaks(ans), ans).toEqual([]);
  expect(await noSideScroll(page)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __tpsRan?: number }).__tpsRan)).toBeUndefined();

  // A player: the puzzle opens now; Ben joins by the invite link and gets the first pair.
  await rest.db.query(`update ${SCHEMA}.season_puzzles set open_at = now() - interval '1 hour', close_at = now() + interval '23 hours' where id = $1`, [sp.id]);
  const bctx = await browser.newContext();
  await serveAuth(bctx, rest, people, { next: null });
  const bp = await bctx.newPage();
  await bp.setViewportSize({ width: 375, height: 800 });
  await bp.goto('/');
  await signInByStorage(bp, ben);
  await bp.goto(`/#/join/${code}`);
  await bp.getByLabel('Nickname', { exact: true }).fill('Ben');
  await bp.getByLabel('I am 13 or older', { exact: true }).check();
  await bp.getByRole('button', { name: 'Join the group', exact: true }).click();
  await expect(main(bp).locator('ul.players')).toContainText('Ben: ');
  await main(bp).getByRole('link', { name: 'Bird count', exact: true }).click();
  await expect(bp.locator('#puzzle-statement')).toHaveText(statement, { useInnerText: false });
  await expect(bp.locator('#puzzle-statement script, #puzzle-statement img')).toHaveCount(0);
  await expect(bp.locator('#puzzle-input')).toHaveValue('4 1 2\n9 9');
  // " 007 " and "7" are one answer; stage 2 is then open, with its heading focused.
  await bp.locator('#answer').fill(' 7 ');
  await bp.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(bp.locator('#answer-result')).toHaveText('Correct. Stage 1 is done. Stage 2 is now open.');
  await expect(bp.locator('#stage-heading')).toBeFocused();
  await bp.locator('#answer').fill('  OSTRICH   feather ');
  await bp.getByRole('button', { name: 'Check', exact: true }).click();
  await expect(bp.locator('#answer-result')).toHaveText('Correct. Stage 2 is done.');
  expect(await bp.evaluate(() => (window as unknown as { __tpsRan?: number }).__tpsRan)).toBeUndefined();
  expect(await noSideScroll(bp)).toBe(true);

  // Back on the organiser's page: one input used.
  await page.reload();
  await expect(page.locator(`#own-used-${sp.id}`)).toHaveText('1 of 2 inputs used', { timeout: 30_000 });
  // After the reload, the preview's pairs need the file again.
  await page.locator(`#own-preview-${sp.id}`).click();
  await expect(page.locator(`#own-preview-need-${sp.id}`)).toHaveText('Previews of the pairs need the file again.');
  await bctx.close();
  await context.close();
});

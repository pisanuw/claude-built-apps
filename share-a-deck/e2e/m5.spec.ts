/**
 * Milestone 5a in Chromium, on the stand-in build (playwright.config.ts, project "stand-in"): the page calls the real
 * Supabase client, and every request to auth.hintwise.org is answered by e2e/stand-in.ts, the Data API by a real
 * Postgres holding migration 0001. AC-58 (the adult question once), AC-59 (save, edit, the 51st deck, a shared deck's
 * edit on its link, a refusal the browser's list could not see), AC-60 (My decks), AC-61 (a signed-out Save through
 * Google's round trip and a reload at `/?code=fake`), AC-62 (A signs out and B signs in on the same page with the
 * emailed code) and AC-70 (the download and "Delete all my decks").
 */
import { expect, test, type Page } from '@playwright/test';
import { person, serve, signInByStorage, world, type World } from './stand-in';

test.use({ viewport: { width: 375, height: 667 } });

let w: World;
test.beforeEach(async ({ context }) => {
  w = await world();
  await serve(context, w);
});

const words = (n: number, p = 'Word') => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
async function setDraft(page: Page, d: { title: string; topic?: string; cards: { t: string; h?: string }[]; source?: string }) {
  await page.evaluate((x) => sessionStorage.setItem('share-a-deck.draft', JSON.stringify({ topic: '', source: 'pasted', ...x })), d);
}
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
const decksOf = (id: string) => w.rest.su<{ id: string; title: string; cards: { t: string }[]; share_code: string | null }>(`select id, title, cards, share_code from app_share_a_deck.decks where user_id = $1 order by created_at`, [id]);
const calls = (fn: string) => w.seen.filter((s) => s === `POST /rest/v1/rpc/${fn}`).length;
const adultDialog = (page: Page) => page.getByRole('dialog', { name: 'Accounts are for adults. Are you 18 or older?' });

test('AC-58, AC-59: the adult question once, then save and edit; the children line', async ({ page }) => {
  const a = await w.add(person('Ada'));
  await page.goto('/#/');
  await expect(page.getByText('Children should not sign in', { exact: false })).toBeVisible();
  await signInByStorage(page, a);
  await expect(page.locator('.hw-signin-user')).toHaveText('Signed in as ada@example.com');
  await setDraft(page, { title: 'Planets', cards: words(6, 'Planet') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(adultDialog(page)).toBeVisible();
  await expect(adultDialog(page).getByLabel('I am 18 or older')).not.toBeChecked();
  await adultDialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(adultDialog(page)).toHaveCount(0);
  expect(await decksOf(a.id)).toHaveLength(0);
  expect(calls('confirm_adult')).toBe(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await adultDialog(page).getByLabel('I am 18 or older').check();
  await adultDialog(page).getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page).toHaveURL(/#\/edit\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Saved to My decks.')).toBeVisible();
  expect(calls('confirm_adult')).toBe(1);
  expect((await decksOf(a.id)).map((d) => d.title)).toEqual(['Planets']);
  await page.getByRole('textbox', { name: 'Card 1', exact: true }).fill('Mercury');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  expect((await decksOf(a.id))[0].cards[0].t).toBe('Mercury');
  // A reload: the confirmation is read from the person's row, so the question never comes again.
  await page.reload();
  await page.getByRole('textbox', { name: 'Card 2', exact: true }).fill('Venus');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  await expect(adultDialog(page)).toHaveCount(0);
  expect(calls('confirm_adult')).toBe(1);
});

test('AC-59: the 51st deck, a shared deck’s edit on its link, and a refusal only the database could make', async ({ page }) => {
  const a = await w.add(person('Ben'), true);
  const shared = await w.deck(a, 'Class deck', words(6));
  for (let i = 0; i < 49; i++) await w.deck(a, `Deck ${i}`, words(1));
  await page.goto('/#/');
  await signInByStorage(page, a);
  await setDraft(page, { title: 'One too many', cards: words(6) });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.save-outcome')).toHaveText('You have 50 saved decks. Delete one to save another.');
  // Share the class deck from its editor: the link, then an edit that shows on it at once.
  await hash(page, `#/edit/${shared}`);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  const link = page.locator('.share-link');
  await expect(link).toHaveValue(/^https:\/\/share-a-deck\.hintwise\.org\/#\/d\/[23456789a-z]{12}$/);
  const code = (await link.inputValue()).slice(-12);
  await expect(page.getByText('Changes show on your link right away')).toBeVisible();
  await page.getByRole('textbox', { name: 'Card 1', exact: true }).fill('Changed card');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  const [{ r }] = await w.rest.su<{ r: { cards: { t: string }[] } }>(`select app_share_a_deck.shared_deck($1) as r`, [code]);
  expect(r.cards[0].t).toBe('Changed card');
  // An admin adds a term after the deploy: the browser's list does not know it, the database refuses the edit.
  await w.rest.su(`insert into app_share_a_deck.blocked_terms (term, category) values ('zorblax', 'profanity')`);
  await page.getByRole('textbox', { name: 'Card 2', exact: true }).fill('Zorblax');
  await expect(page.locator('.card-row.marked')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const out = page.locator('.save-outcome');
  await expect(out).toContainText('Some of this deck is not kid-safe. Change or remove these, then try again:');
  await expect(out.locator('li')).toHaveText(['Card 2: Zorblax (rude words)Edit']);
  await out.getByRole('button', { name: 'Edit Card 2' }).click();
  await expect(page.getByRole('textbox', { name: 'Card 2', exact: true })).toBeFocused();
});

test('AC-60: My decks with three decks, Duplicate, Delete asks first, Stop sharing', async ({ page }) => {
  const a = await w.add(person('Cy'), true);
  const typed = await w.deck(a, 'Typed deck', words(6));
  const made = await w.deck(a, 'Made deck', words(30), { source: 'generated', topic: 'Planets' });
  const hidden = await w.deck(a, 'Hidden deck', words(12), { source: 'copied' });
  await w.rest.su(`update app_share_a_deck.decks set share_code = 'ember777cake', shared_at = now(), status = 'hidden', hidden_reason = 'reports' where id = $1`, [hidden]);
  await w.rest.su(`update app_share_a_deck.decks set share_code = 'zebra2345gem', shared_at = now() where id = $1`, [made]);
  // Last changed: made, then hidden, then typed (set here, so the order does not hang on how fast the inserts ran).
  for (const [id, at] of [[typed, '2026-12-01T10:00:00Z'], [hidden, '2026-12-01T11:00:00Z'], [made, '2026-12-01T12:00:00Z']]) {
    await w.rest.su(`update app_share_a_deck.decks set updated_at = $2 where id = $1`, [id, at]);
  }
  await page.goto('/#/mine');
  await expect(page.getByText('Sign in to see your saved decks')).toBeVisible();
  await signInByStorage(page, a);
  const rows = page.locator('.saved-deck');
  await expect(rows).toHaveCount(3);
  await expect(rows.locator('h2')).toHaveText(['Made deck', 'Hidden deck', 'Typed deck']);
  await expect(rows.locator('.deck-meta')).toHaveText(['30 cards · Made from a topic · Shared', '12 cards · Copied · Hidden', '6 cards · Typed · Not shared']);
  await expect(rows.nth(1).locator('.hidden-reason')).toHaveText('Hidden for review after reports from people with the link. The old link no longer plays.');
  await expect(rows.nth(1).getByRole('button', { name: /^Share/ })).toHaveCount(0);
  await expect(rows.nth(2).getByRole('button')).toHaveText(['Play', 'Edit', 'Duplicate', 'Share', 'Delete deck']);
  await page.getByRole('button', { name: 'Duplicate: Hidden deck' }).click();
  await expect(page.getByText('Made Copy of Hidden deck.')).toBeVisible();
  await expect(rows).toHaveCount(4);
  const copy = (await decksOf(a.id)).find((d) => d.title === 'Copy of Hidden deck')!;
  expect(copy.share_code).toBeNull();
  await page.getByRole('button', { name: 'Delete deck: Typed deck' }).click();
  await page.getByRole('dialog', { name: 'Delete deck' }).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Delete deck: Typed deck' })).toBeFocused();
  await page.getByRole('button', { name: 'Delete deck: Typed deck' }).click();
  await page.getByRole('dialog', { name: 'Delete deck' }).getByRole('button', { name: 'Delete deck' }).click();
  await expect(page.getByText('Deleted Typed deck.')).toBeVisible();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Stop sharing: Made deck' }).click();
  await page.getByRole('dialog', { name: 'Stop sharing' }).getByRole('button', { name: 'Stop sharing' }).click();
  await expect(page.getByText('Sharing stopped. The old link no longer works.')).toBeVisible();
  const [{ r }] = await w.rest.su<{ r: { status: string } }>(`select app_share_a_deck.shared_deck('zebra2345gem') as r`);
  expect(r.status).toBe('not_found');
  await page.getByRole('button', { name: 'Play: Made deck' }).click();
  await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
});

test('AC-61: a signed-out Save goes through Google’s round trip, survives a reload at /?code=fake, and completes', async ({ page }) => {
  const g = await w.add(person('Grace'));
  w.next = g;
  await page.goto('/#/');
  await setDraft(page, { title: 'Google deck', cards: words(7, 'Moon') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Sign in to save your deck.' })).toBeVisible();
  await expect(page.locator('.signin-needed')).toContainText('Sign in to save your deck.');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.waitForURL(/\?code=fake/);
  await expect(page).toHaveURL(/#\/edit\/new$/);
  await expect(adultDialog(page)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Card 7', exact: true })).toHaveValue('Moon 7');
  // A reload at the address Google came back to: the draft and the pending save are both still there.
  await page.goto('/?code=fake');
  await expect(page).toHaveURL(/#\/edit\/new$/);
  expect(await page.evaluate(() => [sessionStorage.getItem('share-a-deck.pending'), JSON.parse(sessionStorage.getItem('share-a-deck.draft')!).title])).toEqual(['save', 'Google deck']);
  await expect(adultDialog(page)).toBeVisible();
  await adultDialog(page).getByLabel('I am 18 or older').check();
  await adultDialog(page).getByRole('button', { name: 'Confirm and save' }).click();
  await expect(page.getByText('Saved to My decks.')).toBeVisible();
  expect((await decksOf(g.id)).map((d) => d.title)).toEqual(['Google deck']);
  expect(await page.evaluate(() => sessionStorage.getItem('share-a-deck.pending'))).toBeNull();
});

test('AC-62: A signs out and B signs in with the emailed code on the same page; nothing of A’s is left', async ({ page }) => {
  const a = await w.add(person('Alice'), true);
  const b = await w.add(person('Bob'), true);
  await w.deck(a, 'Alice private deck', words(6, 'Alfa'));
  await w.deck(b, 'Bob deck', words(6));
  await page.goto('/#/');
  await signInByStorage(page, a);
  await setDraft(page, { title: 'Alice draft', cards: words(8, 'Secret') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Remove card 1' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('aria-disabled', 'true');
  await page.locator('.hw-signin-signout').click();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  w.next = b;
  await page.getByRole('button', { name: 'Email code' }).click();
  await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(b.email);
  await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${b.email}`, { exact: false })).toBeVisible();
  await page.getByRole('textbox', { name: 'Sign-in code' }).fill('123456');
  await expect(page.getByRole('textbox', { name: 'Sign-in code' })).toHaveValue('123456');
  await page.locator('#signin').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${b.email}`);
  const inPage = await page.evaluate(() => ({ text: document.body.innerText, html: document.body.innerHTML, session: JSON.stringify({ ...sessionStorage }) }));
  for (const s of ['Secret', 'Alice draft', 'Alfa']) {
    expect(inPage.text).not.toContain(s);
    expect(inPage.html).not.toContain(s);
    expect(inPage.session).not.toContain(s);
  }
  expect(inPage.session).not.toContain(a.id);
  await page.getByRole('button', { name: 'Undo' }).click({ force: true });
  await expect(page.locator('.card-text')).toHaveCount(0);
  await hash(page, '#/mine');
  await expect(page.locator('.saved-deck h2')).toHaveText(['Bob deck']);
});

test('AC-70: My data downloads the decks and deletes them all after DELETE; Delete my account is on the page', async ({ page }) => {
  const a = await w.add(person('Dee'), true);
  for (const t of ['One', 'Two', 'Three']) await w.deck(a, t, words(6));
  await page.goto('/#/data');
  await expect(page.getByText('Sign in to download or delete your saved decks.')).toBeVisible();
  await signInByStorage(page, a);
  await expect(page.locator('main summary', { hasText: 'Delete my account' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download my decks' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('share-a-deck-decks.json');
  const data = JSON.parse(await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  expect(data.format).toBe('share-a-deck-export-1');
  // Decks inserted in one quick run can share a creation time, so the export's order is not compared here.
  expect(data.decks.map((d: { title: string }) => d.title).sort()).toEqual(['One', 'Three', 'Two']);
  await page.getByRole('button', { name: 'Delete all my decks' }).click();
  const dlg = page.getByRole('dialog', { name: 'Delete all my decks' });
  await dlg.getByLabel('Type DELETE to confirm').fill('DELETE');
  await dlg.getByRole('button', { name: 'Delete all my decks' }).click();
  await expect(page.getByText('3 decks deleted.')).toBeVisible();
  expect(await decksOf(a.id)).toHaveLength(0);
  await hash(page, '#/mine');
  await expect(page.getByText('No decks yet')).toBeVisible();
});

test('R5a.1-1 (M5a-D1): a Share refused after the save keeps one deck, also after Save and Share again', async ({ page }) => {
  const a = await w.add(person('Eve'), true);
  await w.rest.su(`update app_share_a_deck.people set share_blocked_at = now() where user_id = $1`, [a.id]);
  await page.goto('/#/');
  await signInByStorage(page, a);
  await setDraft(page, { title: 'Planets', cards: words(6, 'Planet') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  await expect(page).toHaveURL(/#\/edit\/[0-9a-f-]{36}$/);
  await expect(page.locator('.save-outcome')).toContainText('A HintWise admin has turned off sharing for your account');
  await expect(page.getByText('Saved to My decks.')).toBeVisible();
  expect(await decksOf(a.id)).toHaveLength(1);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  await expect(page.locator('.save-outcome')).toContainText('turned off sharing');
  expect(await decksOf(a.id)).toHaveLength(1);
});

test('R5a.1-2 (AC-48): Play in a saved deck’s editor plays that deck, with no other draft and with one; unsaved changes wait for Save', async ({ page }) => {
  const a = await w.add(person('Fay'), true);
  const id = await w.deck(a, 'Saved planets', words(6, 'Planet'));
  await page.goto('/#/');
  await signInByStorage(page, a);
  for (const other of [false, true]) {
    if (other) await setDraft(page, { title: 'Other deck', cards: words(6, 'Other') });
    await hash(page, `#/edit/${id}`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/mine/${id}/phone$`));
    await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
    await expect(page.locator('main')).toContainText('Saved planets');
    await expect(page.locator('main')).not.toContainText('Other deck');
  }
  await hash(page, `#/edit/${id}`);
  await page.getByRole('button', { name: 'More ways to play' }).click();
  await expect(page).toHaveURL(new RegExp(`#/mine/${id}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Saved planets');
  await hash(page, `#/edit/${id}`);
  await page.getByRole('textbox', { name: 'Card 1', exact: true }).fill('Mercury');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Save your changes to play them.')).toBeVisible();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Your changes are saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/mine/${id}/phone$`));
});

test('R5a.1-3 (M5a-D2): the editor of a deck hidden with its code says it is hidden, not shared', async ({ page }) => {
  const a = await w.add(person('Gus'), true);
  const id = await w.deck(a, 'Reported deck', words(6));
  await w.rest.su(`update app_share_a_deck.decks set share_code = 'abcdefghjkmn', shared_at = now(), status = 'hidden', hidden_reason = 'reports' where id = $1`, [id]);
  await page.goto('/#/');
  await signInByStorage(page, a);
  await hash(page, `#/edit/${id}`);
  await expect(page.getByText('Hidden for review after reports from people with the link. The old link no longer plays.')).toBeVisible();
  await expect(page.getByText('Duplicate it to share a copy.', { exact: false })).toBeVisible();
  await expect(page.getByText('Shared. Anyone with the link', { exact: false })).toHaveCount(0);
  await expect(page.locator('.share-link')).toHaveCount(0);
  await expect(page.getByText('Changes show on your link right away')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
  const [{ r }] = await w.rest.su<{ r: { status: string } }>(`select app_share_a_deck.shared_deck('abcdefghjkmn') as r`);
  expect(r.status).toBe('hidden');
});

test('R5a.2-1: a Share whose next read is lost hands nothing to another deck’s editor; Try again there shows the link', async ({ page }) => {
  test.setTimeout(60_000);
  const a = await w.add(person('Hal'), true);
  const other = await w.deck(a, 'Other deck', words(6, 'Other'));
  let losing = true;
  // The connection drops after share_deck: every read of one deck fails, past postgrest-js's three retries.
  await page.route(/\/rest\/v1\/decks\?.*id=eq\./, (route) => (losing && route.request().method() === 'GET' && !route.request().url().includes(other) ? route.abort('internetdisconnected') : route.fallback()));
  await page.goto('/#/');
  await signInByStorage(page, a);
  await setDraft(page, { title: 'Planets', cards: words(6, 'Planet') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  await expect(page.getByText('We could not open the deck')).toBeVisible({ timeout: 20_000 });
  const [planets] = (await decksOf(a.id)).filter((d) => d.title === 'Planets');
  expect(planets.share_code).toMatch(/^[23456789a-z]{12}$/);
  await hash(page, '#/mine');
  await page.getByRole('button', { name: 'Edit: Other deck' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Other deck');
  await expect(page.locator('.share-link')).toHaveCount(0);
  await expect(page.getByText('Shared. Anyone with the link', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Saved to My decks.')).toHaveCount(0);
  expect(await page.locator('main').innerHTML()).not.toContain(planets.share_code!);
  // The same loss, and "Try again" once the connection is back: the new deck's editor, with its link.
  await hash(page, '#/make');
  await setDraft(page, { title: 'Moons', cards: words(6, 'Moon') });
  await hash(page, '#/edit/new');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  await expect(page.getByText('We could not open the deck')).toBeVisible({ timeout: 20_000 });
  losing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Moons');
  const [moons] = (await decksOf(a.id)).filter((d) => d.title === 'Moons');
  await expect(page.locator('.share-link')).toHaveValue(new RegExp(`#/d/${moons.share_code}$`));
});

test('R5a.2-2 (M5a-D4): Share in a saved deck’s editor saves the change, and Play plays it at once', async ({ page }) => {
  const a = await w.add(person('Ida'), true);
  const id = await w.deck(a, 'Saved planets', words(6, 'Planet'));
  await page.goto('/#/');
  await signInByStorage(page, a);
  await hash(page, `#/edit/${id}`);
  await page.getByRole('textbox', { name: 'Card 1', exact: true }).fill('Mercury');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  await expect(page.getByText('Shared. Anyone with the link', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Save your changes to play them.')).toBeHidden();
  expect((await decksOf(a.id))[0].cards[0].t).toBe('Mercury');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`#/mine/${id}/phone$`));
  await expect(page.getByRole('button', { name: 'Start round' })).toBeVisible();
});

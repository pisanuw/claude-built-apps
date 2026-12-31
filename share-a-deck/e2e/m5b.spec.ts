/**
 * Milestone 5b in Chromium, on the stand-in build (playwright.config.ts, project "stand-in"): the page calls the real
 * Supabase client, and every request to auth.hintwise.org is answered by e2e/stand-in.ts, the Data API by a real
 * Postgres holding migration 0001. AC-64 (the shared page from one `shared_deck` call, nothing else asked), AC-65
 * (every mode from it), AC-66 (the report and what it carries), AC-67 (the fixtures, an unknown and a removed deck,
 * the owner's My decks), AC-68 (Make my own copy, signed in and through Google's round trip), AC-69 (plays counted),
 * AC-71 to AC-73 (the admin page), AC-74 (markup as text) and AC-75 (the events and every request).
 */
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { person, serve, signInByStorage, world, type Person, type World } from './stand-in';

test.use({ viewport: { width: 375, height: 667 } });

let w: World;
test.beforeEach(async ({ context }) => {
  w = await world();
  await serve(context, w);
});

const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFya3R4bHJseWNlZmZ5b3pkd2hxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4ODEwMTAsImV4cCI6MjA5MjQ1NzAxMH0.Vuku-irT3kAHZYibK23q6dpyOEqV_Eg5zB78I3dyshE';
const words = (n: number, p = 'Word'): { t: string; h?: string }[] => Array.from({ length: n }, (_, i) => ({ t: `${p} ${i + 1}` }));
const hash = (page: Page, h: string) => page.evaluate((x) => (location.hash = x), h);
const calls = (fn: string) => w.seen.filter((s) => s === `POST /rest/v1/rpc/${fn}`).length;
const h1 = (page: Page) => page.getByRole('heading', { level: 1 });
const ask = (page: Page) => page.getByRole('dialog');

/** A deck of `p`, shared; its id and code. */
async function sharedDeck(p: Person, title: string, cards = words(8), topic?: string) {
  const id = await w.deck(p, title, cards, { topic });
  return { id, code: await w.share(p, id) };
}

test('AC-64: a visitor opens a shared link: "Opening the deck...", one shared_deck call, no author, no sign-in request, no other host', async ({ page, baseURL }) => {
  const owner = await w.add(person('Olga'), true);
  const { code } = await sharedDeck(owner, 'Sample class deck', words(12, 'Thing'), 'Things in a classroom');
  const requests: Request[] = [];
  page.on('request', (r) => requests.push(r));
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  w.rest.hold = (path) => (path === '/rest/v1/rpc/shared_deck' ? held : undefined);
  await page.goto(`/#/d/${code}`);
  await expect(page.getByText('Opening the deck...')).toBeVisible();
  release();
  await expect(h1(page)).toHaveText('Sample class deck');
  await expect(page.getByText('12 cards')).toBeVisible();
  await expect(page.getByText('Things in a classroom')).toBeVisible();
  for (const b of ['Play on a phone', 'Play on the classroom screen', 'Play the imposter game', 'Print cards', 'Make my own copy', 'Report this deck']) await expect(page.getByRole('button', { name: b })).toBeVisible();
  const text = await page.locator('main').innerText();
  expect(text).not.toContain(owner.email);
  expect(text).not.toContain('Olga');
  const api = requests.filter((r) => new URL(r.url()).host === 'auth.hintwise.org' && r.method() !== 'OPTIONS');
  expect(api.map((r) => `${r.method()} ${new URL(r.url()).pathname}`)).toEqual(['POST /rest/v1/rpc/shared_deck']);
  expect(await api[0].headerValue('authorization')).toBe(`Bearer ${ANON}`);
  const hosts = new Set(requests.map((r) => new URL(r.url()).host));
  for (const h of hosts) expect([new URL(baseURL!).host, 'auth.hintwise.org']).toContain(h);
});

test('AC-65 and AC-69: every mode plays the shared deck without signing in; each round start counts once, the page does not', async ({ page }) => {
  const owner = await w.add(person('Pia'), true);
  const { id, code } = await sharedDeck(owner, 'Moons', words(6, 'Moon'));
  await page.goto(`/#/d/${code}`);
  await expect(h1(page)).toHaveText('Moons');
  expect(calls('count_play')).toBe(0);
  await page.getByRole('button', { name: 'Play on a phone' }).click();
  await page.getByRole('button', { name: 'Start round' }).click();
  await expect(page.locator('.word')).toHaveText(/^Moon \d$/, { timeout: 6_000 });
  await page.getByRole('button', { name: 'Correct' }).click();
  await expect.poll(() => calls('count_play')).toBe(1);
  await hash(page, `#/d/${code}/screen`);
  await page.getByRole('button', { name: 'Start round' }).click();
  await expect(page.locator('.stage-word')).toHaveText(/^Moon \d$/);
  await expect.poll(() => calls('count_play')).toBe(2);
  await hash(page, `#/d/${code}/imposter`);
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(page.getByRole('button', { name: 'Show my word' })).toBeVisible();
  await expect.poll(() => calls('count_play')).toBe(3);
  await hash(page, `#/d/${code}/print`);
  await expect(page.locator('.print-card').first()).toContainText('Moon');
  expect(calls('count_play')).toBe(3);
  expect(w.seen.some((s) => s.startsWith('POST /auth/v1') || s.startsWith('GET /auth/v1'))).toBe(false);
  // count_play ignores a call less than a second after the last counted one (AC-13), so at least one was counted.
  const plays = (await w.rest.su<{ plays: number }>('select plays from app_share_a_deck.decks where id = $1', [id]))[0].plays;
  expect(plays).toBeGreaterThanOrEqual(1);
  await w.rest.su('update app_share_a_deck.decks set plays = 7 where id = $1', [id]);
  await page.goto('/#/');
  await signInByStorage(page, owner);
  await hash(page, '#/mine');
  await expect(page.locator('.saved-deck .plays')).toHaveText('Played 7 times (counted per round, approximate)');
});

test('AC-66: a report carries the code, a new device id, the reason and the note, with the anon key only; a second one sends nothing', async ({ page }) => {
  const owner = await w.add(person('Rita'), true);
  const { id, code } = await sharedDeck(owner, 'Reported deck');
  const signedIn = await w.add(person('Sam'), true);
  const bodies: { body: string; auth: string | null }[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/rpc/report_deck')) bodies.push({ body: r.postData() ?? '', auth: r.headers().authorization ?? null });
  });
  await page.goto('/#/');
  // Signed in: the report still carries no person (the link calls use the anon key only).
  await signInByStorage(page, signedIn);
  await hash(page, `#/d/${code}`);
  expect(await page.evaluate(() => localStorage.getItem('share-a-deck.reporter'))).toBeNull();
  await page.getByRole('button', { name: 'Report this deck' }).click();
  await expect(page.getByText('Please do not write names or contact details')).toBeVisible();
  await page.getByLabel('Spam').check();
  await page.getByLabel('Note (optional, at most 200 characters)').fill('Same card twice');
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Thank you. The deck will be checked.')).toBeVisible();
  const reporter = await page.evaluate(() => localStorage.getItem('share-a-deck.reporter'));
  expect(reporter).toMatch(/^[0-9a-f]{32}$/);
  expect(bodies).toHaveLength(1);
  expect(JSON.parse(bodies[0].body)).toEqual({ code, reporter, reason: 'spam', note: 'Same card twice' });
  expect(bodies[0].auth).toBe(`Bearer ${ANON}`);
  await page.getByRole('button', { name: 'Report this deck' }).click();
  await expect(page.getByText('You already reported this deck.')).toBeVisible();
  expect(bodies).toHaveLength(1);
  // After a reload the database answers for this device.
  await page.reload();
  await page.getByRole('button', { name: 'Report this deck' }).click();
  await page.getByLabel('Other').check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('You already reported this deck.')).toBeVisible();
  const rows = await w.rest.su<{ reporter: string; note: string }>('select reporter, note from app_share_a_deck.reports where deck_id = $1', [id]);
  expect(rows).toHaveLength(1);
  expect(rows[0].reporter).not.toContain(reporter!);
  // Two more devices: hidden; this page's next report says it is under review.
  for (const r of ['b'.repeat(32), 'c'.repeat(32)]) await w.rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', null)`, [code, r]);
  await page.evaluate(() => localStorage.removeItem('share-a-deck.reporter'));
  await page.reload();
  await expect(h1(page)).toHaveText('This deck is under review and cannot be played right now');
});

test('AC-67: the hidden fixture, an unknown code and a deck shared then deleted; the owner’s My decks shows the hidden one with no Share', async ({ page }) => {
  const owner = await w.fixtures();
  await page.goto('/#/d/zebra2345gem');
  await expect(h1(page)).toHaveText('This deck is under review and cannot be played right now');
  await expect(page.getByRole('link', { name: 'Back to the decks' })).toHaveAttribute('href', '#/');
  await hash(page, '#/d/zzzzzzzzzzzz');
  await expect(h1(page)).toHaveText('This deck is not here. The link may be wrong, or the owner may have removed it');
  await hash(page, '#/d/ember777cake');
  await expect(h1(page)).toHaveText('Sample class deck');
  await expect(page.getByText('12 cards')).toBeVisible();
  await signInByStorage(page, owner);
  await w.deck(owner, 'Short-lived', words(6));
  await hash(page, '#/mine');
  await page.getByRole('button', { name: 'Share: Short-lived' }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  const link = await page.locator('.share-link').inputValue();
  await page.getByRole('button', { name: 'Delete deck: Short-lived' }).click();
  await ask(page).getByRole('button', { name: 'Delete deck' }).click();
  await expect(page.getByText('Deleted Short-lived.')).toBeVisible();
  await hash(page, `#/d/${link.slice(-12)}`);
  await expect(h1(page)).toHaveText('This deck is not here. The link may be wrong, or the owner may have removed it');
  await expect(page.getByRole('link', { name: 'Back to the decks' })).toBeVisible();
  await hash(page, '#/mine');
  const row = page.locator('.saved-deck', { hasText: 'Reported deck' });
  await expect(row).toContainText('Hidden');
  await expect(row.locator('.hidden-reason')).toHaveText('Hidden for review after reports from people with the link. The old link no longer plays.');
  await expect(row.getByRole('button', { name: 'Duplicate: Reported deck' })).toBeVisible();
  await expect(row.getByRole('button', { name: /^Share/ })).toHaveCount(0);
  await expect(row.getByRole('button', { name: /^Stop sharing/ })).toHaveCount(0);
});

test('AC-68: Make my own copy signed in, and signed out through Google’s round trip back to the same deck', async ({ page }) => {
  const owner = await w.add(person('Uma'), true);
  const { code } = await sharedDeck(owner, 'Rivers', [{ t: 'Nile', h: 'Long' }, ...words(5)], 'Geography');
  const g = await w.add(person('Gus'), true);
  w.next = g;
  await page.goto(`/#/d/${code}`);
  await page.getByRole('button', { name: 'Make my own copy' }).click();
  await expect(page.getByText('Sign in to make your own copy. You come back to this deck when you are signed in.')).toBeVisible();
  expect(calls('copy_shared_deck')).toBe(0);
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.waitForURL(/\?code=fake/);
  await expect(page).toHaveURL(/#\/edit\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Your copy is in My decks.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('Copy of Rivers');
  const copies = await w.rest.su<{ title: string; topic: string; cards: unknown; source: string; share_code: string | null }>('select title, topic, cards, source, share_code from app_share_a_deck.decks where user_id = $1', [g.id]);
  expect(copies).toEqual([{ title: 'Copy of Rivers', topic: 'Geography', cards: [{ t: 'Nile', h: 'Long' }, ...words(5)], source: 'copied', share_code: null }]);
  expect(await page.evaluate(() => sessionStorage.getItem('share-a-deck.pending-copy'))).toBeNull();
  // Signed in already: once more, straight to a second copy.
  await hash(page, `#/d/${code}`);
  await page.getByRole('button', { name: 'Make my own copy' }).click();
  await expect(page).toHaveURL(/#\/edit\/[0-9a-f-]{36}$/);
  expect(calls('copy_shared_deck')).toBe(2);
});

for (const order of ['copy, then Save', 'Save, then copy'] as const) {
  for (const path of ['emailed code', 'Google'] as const) {
    test(`R5b.1-1 (AC-61, AC-68): ${order}, signed in by the ${path}: the Save completes, and the copy is said not made, with a link to its deck`, async ({ page }) => {
      const owner = await w.add(person('Opal'), true);
      const { code } = await sharedDeck(owner, 'Colleague deck');
      const v = await w.add(person('Val'), true);
      w.next = v;
      const pressCopy = async () => {
        await page.goto(`/#/d/${code}`);
        await page.getByRole('button', { name: 'Make my own copy' }).click();
        await expect(page.getByText('Sign in to make your own copy.', { exact: false })).toBeVisible();
      };
      const pressSave = async () => {
        await page.goto('/#/');
        await page.evaluate((d) => sessionStorage.setItem('share-a-deck.draft', JSON.stringify(d)), { title: 'My own words', topic: '', cards: words(6), source: 'pasted' });
        await hash(page, '#/edit/new');
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByRole('status').filter({ hasText: 'Sign in to save your deck.' })).toBeVisible();
        await expect(page.locator('.signin-needed')).toContainText('Sign in to save your deck.');
      };
      if (order === 'copy, then Save') {
        await pressCopy();
        await pressSave();
      } else {
        await pressSave();
        await pressCopy();
      }
      expect(await page.evaluate(() => [sessionStorage.getItem('share-a-deck.pending'), sessionStorage.getItem('share-a-deck.pending-copy')])).toEqual(['save', code]);
      if (path === 'Google') {
        await page.getByRole('button', { name: 'Sign in with Google' }).click();
        await page.waitForURL(/\?code=fake/);
      } else {
        await page.getByRole('button', { name: 'Email code' }).click();
        await page.getByRole('textbox', { name: 'Email for a sign-in code' }).fill(v.email);
        await page.getByRole('button', { name: 'Email me a sign-in code' }).click();
        await expect(page.getByText(`We sent a 6-digit code to ${v.email}`, { exact: false })).toBeVisible();
        await page.getByRole('textbox', { name: 'Sign-in code' }).fill('123456');
        await expect(page.getByRole('textbox', { name: 'Sign-in code' })).toHaveValue('123456');
        await page.locator('#signin').getByRole('button', { name: 'Sign in', exact: true }).click();
      }
      await expect(page.getByText('Saved to My decks.')).toBeVisible();
      await expect(page).toHaveURL(/#\/edit\/[0-9a-f-]{36}$/);
      await expect(page.getByLabel('Title')).toHaveValue('My own words');
      const notice = page.locator('.copy-notice');
      await expect(notice).toHaveText('The copy of the shared deck you asked for was not made, because a Save was waiting too. Open the shared deck to make your copy');
      await expect(notice.getByRole('link')).toHaveAttribute('href', `#/d/${code}`);
      const titles = async () => (await w.rest.su<{ title: string }>('select title from app_share_a_deck.decks where user_id = $1', [v.id])).map((r) => r.title);
      expect(await titles()).toEqual(['My own words']);
      expect(await page.evaluate(() => [sessionStorage.getItem('share-a-deck.pending'), sessionStorage.getItem('share-a-deck.pending-copy')])).toEqual([null, null]);
      // Nothing is done later without a press: a reload and the deck's own page make no copy.
      await notice.getByRole('link').click();
      await expect(h1(page)).toHaveText('Colleague deck');
      await page.reload();
      await expect(h1(page)).toHaveText('Colleague deck');
      expect(calls('copy_shared_deck')).toBe(0);
      expect(await titles()).toEqual(['My own words']);
    });
  }
}

test('R5b.1-3: a sign-in in another tab leaves a shared deck’s round going, with no second read', async ({ page, context }) => {
  const owner = await w.add(person('Jon'), true);
  const { code } = await sharedDeck(owner, 'Moons', words(6, 'Moon'));
  const k = await w.add(person('Kit'), true);
  await page.goto(`/#/d/${code}/phone`);
  await page.getByRole('button', { name: 'Start round' }).click();
  await expect(page.locator('.word')).toHaveText(/^Moon \d$/, { timeout: 6_000 });
  const word = await page.locator('.word').textContent();
  const other = await context.newPage();
  await other.goto('/#/');
  await signInByStorage(other, k);
  await expect(other.locator('.hw-signin-user')).toHaveText(`Signed in as ${k.email}`);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${k.email}`);
  await expect(page.locator('.word')).toHaveText(word!);
  expect(calls('shared_deck')).toBe(1);
});

test('AC-71: #/admin signed out calls no admin function; a signed-in non-admin makes the one admin_stats call', async ({ page }) => {
  await page.goto('/#/admin');
  await expect(h1(page)).toHaveText('This page is for HintWise admins');
  expect(w.seen.filter((s) => s.includes('/rpc/admin_'))).toEqual([]);
  const p = await w.add(person('Nora'), true);
  await signInByStorage(page, p);
  await expect(h1(page)).toHaveText('This page is for HintWise admins');
  await expect.poll(() => w.seen.filter((s) => s.includes('/rpc/admin_'))).toEqual(['POST /rest/v1/rpc/admin_stats']);
});

test('AC-72 and AC-73: a sign-in shows up in the admin’s list; the reports list and each action; the blocked-terms box', async ({ page }) => {
  const admin = await w.add(person('Ada'), true);
  await w.rest.su('insert into platform.admins (user_id) values ($1)', [admin.id]);
  const owner = await w.add(person('Otto'), true);
  const { id, code } = await sharedDeck(owner, 'Quuxly deck', [{ t: 'A quuxly thing' }, ...words(5)]);
  await w.rest.su(`select app_share_a_deck.report_deck($1, $2, 'unsafe', 'Card one is odd')`, [code, 'a'.repeat(32)]);
  // A new person signs in through Google: the page's touch_person() call writes the row the admin's list reads.
  const fresh = await w.add(person('Fay'));
  w.next = fresh;
  await page.goto('/#/');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await page.waitForURL(/\?code=fake/);
  await expect(page.locator('.hw-signin-user')).toHaveText(`Signed in as ${fresh.email}`);
  await expect.poll(() => calls('touch_person')).toBeGreaterThanOrEqual(1);
  await page.locator('.hw-signin-signout').click();
  await signInByStorage(page, admin);
  await hash(page, '#/admin');
  await expect(h1(page)).toHaveText('Admin');
  const people = page.locator('.admin-people-table tbody tr');
  await expect(people.filter({ hasText: fresh.email })).toHaveCount(1);
  await expect(page.locator('.admin-counts')).toContainText('Open reports1');
  const row = page.locator('.admin-report', { hasText: 'Quuxly deck' });
  await expect(row).toContainText('6 cards · 1 open report · Not safe for children');
  await expect(row).toContainText(`Owner: ${owner.email}`);
  await row.getByRole('button', { name: 'Show the cards: Quuxly deck' }).click();
  await expect(row.locator('.admin-cards li').first()).toHaveText('A quuxly thing');
  await expect(row.locator('.admin-report-notes')).toContainText('Card one is odd');
  await row.getByRole('button', { name: 'Hide: Quuxly deck' }).click();
  await ask(page).getByRole('button', { name: 'Hide' }).click();
  await expect(row).toContainText('Hidden by a HintWise admin.');
  expect((await w.rest.su<{ status: string }>('select status from app_share_a_deck.decks where id = $1', [id]))[0].status).toBe('hidden');
  await row.getByRole('button', { name: 'Restore: Quuxly deck' }).click();
  await ask(page).getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('No reported decks')).toBeVisible();
  // The blocked-terms box: the term hides the shared deck that holds it, and says so.
  await page.getByLabel('Term', { exact: true }).fill('quuxly');
  await page.getByRole('button', { name: 'Add term' }).click();
  await ask(page).getByRole('button', { name: 'Add term' }).click();
  await expect(page.getByText('Added "quuxly". 1 shared deck was hidden.')).toBeVisible();
  await expect.poll(() => calls('admin_add_blocked_term')).toBe(2);
  const hidden = page.locator('.admin-report', { hasText: 'Quuxly deck' });
  await expect(hidden).toContainText('Hidden because a word in it is now on the kid-safe list.');
  await hidden.getByRole('button', { name: 'Restore: Quuxly deck' }).click();
  await expect(ask(page)).toContainText('Remove the term first');
  await ask(page).getByRole('button', { name: 'Cancel' }).click();
  await hidden.getByRole('button', { name: "Block this person's sharing: Quuxly deck" }).click();
  await ask(page).getByRole('button', { name: "Block this person's sharing" }).click();
  await expect(page.locator(`.admin-people-table tr[data-user="${owner.id}"]`)).toContainText('Sharing blocked');
  await page.getByRole('button', { name: `Allow sharing again: ${owner.email}` }).click();
  await ask(page).getByRole('button', { name: 'Allow sharing again' }).click();
  await expect(page.locator(`.admin-people-table tr[data-user="${owner.id}"]`)).not.toContainText('Sharing blocked');
  await page.getByLabel('Term', { exact: true }).fill('quuxly');
  await page.getByRole('button', { name: 'Remove term' }).click();
  await ask(page).getByRole('button', { name: 'Remove term' }).click();
  await expect(page.getByText('Removed "quuxly".', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Delete deck: Quuxly deck' }).click();
  await ask(page).getByRole('button', { name: 'Delete deck' }).click();
  await expect(page.getByText('No reported decks')).toBeVisible();
  expect(await w.rest.su('select 1 from app_share_a_deck.decks where id = $1', [id])).toEqual([]);
});

test('AC-74: a title, a note and cards written as markup show as typed and run nothing', async ({ page }) => {
  const owner = await w.add(person('Xena'), true);
  const xss = '<img src=x onerror="window.__pwned=1">';
  const { code } = await sharedDeck(owner, xss, [{ t: '<b>bold</b>', h: '<i>x</i>' }, ...words(5)], '<svg onload="window.__pwned=2">');
  await page.goto(`/#/d/${code}`);
  await expect(h1(page)).toHaveText(xss);
  await expect(page.locator('main img, main svg:not(.icon), main b, main i')).toHaveCount(0);
  await hash(page, `#/d/${code}/print`);
  await expect(page.locator('.print-card').first()).toContainText('<b>bold</b>');
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test('AC-75: made, saved, shared, played in each mode, printed and reported: only the listed events, nothing personal, no code in any request', async ({ page }) => {
  const maker = await w.add(person('Mia'), true);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.addInitScript(() => {
    const win = window as unknown as { __events: unknown[]; hintwise: { track: (n: string, p?: unknown) => void } };
    win.__events = JSON.parse(sessionStorage.getItem('__events') ?? '[]');
    win.hintwise = {
      track: (n, p) => {
        win.__events.push([n, p ?? null]);
        sessionStorage.setItem('__events', JSON.stringify(win.__events));
      },
    };
  });
  const KEY = 'sk-ant-test-0123456789abcdWXYZ';
  await page.route('https://api.anthropic.com/**', async (route: Route) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const cards = Array.from({ length: 12 }, (_, i) => ({ t: `Comet ${i + 1}` }));
    await route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify({ refused: false, cards }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }) });
  });
  await page.goto('/#/');
  await signInByStorage(page, maker);
  await page.evaluate((k) => localStorage.setItem('hintwise.anthropicKey', k), KEY);
  await hash(page, '#/make');
  await page.getByLabel('Topic', { exact: true }).fill('Secret comets');
  await page.getByRole('button', { name: 'Make a deck' }).click();
  await expect(h1(page)).toHaveText('Edit your deck');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved to My decks.')).toBeVisible();
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page.getByRole('dialog', { name: 'Share this deck?' }).getByRole('button', { name: 'Share deck' }).click();
  const code = (await page.locator('.share-link').inputValue()).slice(-12);
  await hash(page, `#/d/${code}/phone`);
  await page.getByRole('button', { name: 'Start round' }).click();
  await expect(page.locator('.word')).toHaveText(/^Comet/, { timeout: 6_000 });
  await hash(page, `#/d/${code}/screen`);
  await page.getByRole('button', { name: 'Start round' }).click();
  await hash(page, `#/d/${code}/imposter`);
  await page.getByRole('button', { name: 'Start game' }).click();
  await hash(page, `#/d/${code}/print`);
  await page.evaluate(() => (window.print = () => undefined));
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await hash(page, `#/d/${code}`);
  await page.getByRole('button', { name: 'Report this deck' }).click();
  await page.getByLabel('Other').check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Thank you. The deck will be checked.')).toBeVisible();
  const events = (await page.evaluate(() => (window as unknown as { __events: [string, Record<string, string> | null][] }).__events)) as [string, Record<string, string> | null][];
  const allowed: Record<string, string[]> = { deck_started: ['mode'], round_finished: [], deck_made: ['source'], deck_saved: [], deck_shared: [], print_opened: ['format'], report_sent: [] };
  for (const [name, props] of events) {
    expect(Object.keys(allowed), name).toContain(name);
    expect(Object.keys(props ?? {}).sort()).toEqual(allowed[name]);
  }
  expect(events.map(([n, p]) => (p ? `${n} ${Object.values(p).join(',')}` : n))).toEqual([
    'deck_made byok',
    'deck_saved',
    'deck_shared',
    'deck_started phone',
    'deck_started screen',
    'deck_started imposter',
    'print_opened cards',
    'report_sent',
  ]);
  const all = JSON.stringify(events);
  for (const secret of [code, 'Secret comets', 'Comet', maker.email, maker.name, KEY]) expect(all).not.toContain(secret);
  for (const url of requests) expect(new URL(url).pathname + new URL(url).search).not.toContain(code);
});

/**
 * Milestone 4 in Chromium, against `vite preview` built without Supabase env (nobody can sign in, so the gateway's
 * path is tested in jsdom on fakes, test/m4-page.test.ts): AC-46 to AC-48 (a pasted list in the editor, the kid-safe
 * marks, Undo, Play), AC-53 and AC-54 (signed out: no request until a choice; a deck made with the person's own key,
 * answered by a stand-in for api.anthropic.com that never reaches it; the key in no other request and no page text),
 * AC-55's "Cancel" in a real browser, AC-57 (a reload keeps the draft, a new tab has none), S3-4 (after "Remove" the
 * focus is on the next card; Enter held on "Remove" removes one card), R2.1-7 (a 40-character card turned a quarter at
 * "Huge" stays inside the card at 375 and 320 px, and still after Pause and Resume, R4.1-1), TR-sad-1 (a right-to-left
 * override is not drawn), "Forget my key" on a later visit (R4.1-5) and CR-4's two-column paste (AC-46).
 */
import { expect, test, type Page, type Request, type Route } from '@playwright/test';

const PHONE = { width: 375, height: 667 };
const PASTE_LABEL = 'Your list: one card a line, or cards separated by commas. With two or more rows copied from a spreadsheet, the second column becomes each card’s clue.';
test.use({ viewport: PHONE });

interface Card {
  t: string;
  h?: string;
}
async function draft(page: Page, deck: { title: string; topic?: string; cards: Card[]; source?: string }) {
  await page.addInitScript((d) => {
    if (!sessionStorage.getItem('share-a-deck.draft')) sessionStorage.setItem('share-a-deck.draft', JSON.stringify(d));
  }, deck);
}
async function open(page: Page, hash: string) {
  await page.goto('/#/');
  await page.goto(`/${hash}`);
}

/** Thirty good words, two that the check marks, three repeats, two empty items and one too long, as people paste them. */
const GOOD = ['Cat', 'Dog', 'Horse', 'Cow', 'Sheep', 'Goat', 'Pig', 'Duck', 'Hen', 'Fox', 'Owl', 'Bee', 'Frog', 'Toad', 'Newt', 'Mole', 'Deer', 'Bear', 'Wolf', 'Lynx', 'Seal', 'Crab', 'Swan', 'Crow', 'Moth', 'Wasp', 'Hare', 'Mouse', 'Rat', 'Bat'];
const PASTE = [
  '- Cat',
  '* Dog',
  '1. Horse',
  '2) Cow',
  '"Sheep"',
  '  Goat  ',
  ...GOOD.slice(6, 28),
  'shit',
  'f u c k',
  'cat',
  'DOG',
  'Gôat',
  '-',
  '3.',
  'The longest word in this list is much longer than forty',
  'Hare',
  ...GOOD.slice(28),
].join('\n');

test.describe('AC-46 to AC-48 a pasted list in the editor', () => {
  test('the list is cleaned, the two bad cards are marked and left out of play, Undo brings back a removal, Play opens the draft', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Make a deck' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make a deck');
    await page.getByLabel(PASTE_LABEL, { exact: true }).fill(PASTE);
    await page.getByRole('button', { name: 'Use this list' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck');
    await expect(page.getByText('Left out: 4 repeated, 2 empty, 1 too long (over 40 characters).')).toBeVisible();
    await expect(page.locator('.card-count')).toHaveText('32 cards, 2 not kid-safe');
    const texts = page.locator('.card-text');
    await expect(texts).toHaveCount(32);
    expect(await texts.evaluateAll((els) => els.slice(0, 6).map((e) => (e as HTMLInputElement).value))).toEqual(GOOD.slice(0, 6));
    await expect(page.getByLabel('Card 29', { exact: true })).toHaveValue('shit');
    await expect(page.locator('.card-row.marked')).toHaveCount(2);
    await expect(page.locator('.card-row.marked .mark').first()).toHaveText('Not kid-safe: rude words');
    // A clue and the title typed into the editor are checked as they are typed.
    await page.getByLabel("Card 1's clue").fill('It says shit');
    await expect(page.locator('.card-row').first().locator('.mark').nth(1)).toHaveText('Not kid-safe: rude words');
    await page.getByLabel('Title').fill('Animals');
    await expect(page.locator('.field.marked')).toHaveCount(0);
    await page.getByLabel('Title').fill('Animal shit');
    await expect(page.locator('.field.marked .mark')).toHaveText('Not kid-safe: rude words');
    // Play the draft: the marked cards are left out, the marked title shows as "Your deck".
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page).toHaveURL(/#\/draft\/phone$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your deck');
    await page.goBack();
    await page.getByRole('button', { name: 'Remove not kid-safe cards' }).click();
    await expect(page.locator('.card-count')).toHaveText('30 cards');
    await expect(page.locator('.card-row.marked')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.card-count')).toHaveText('32 cards, 2 not kid-safe');
    await page.getByRole('button', { name: 'Remove not kid-safe cards' }).click();
    // Add, edit in place, refuse a card over 40 characters with the limit in the message.
    await page.getByLabel('New card', { exact: true }).fill('Hedgehog');
    await page.getByRole('button', { name: 'Add card' }).click();
    await expect(page.locator('.card-count')).toHaveText('31 cards');
    await page.getByLabel('Card 2', { exact: true }).fill('Puppy');
    await page.getByLabel('New card', { exact: true }).fill('W'.repeat(41));
    await page.getByRole('button', { name: 'Add card' }).click();
    await expect(page.getByText('A card can be at most 40 characters; this one has 41.')).toBeVisible();
    // The words a round shows are the deck's cards only.
    await page.getByLabel('Title').fill('Animals');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Animals');
    await page.getByLabel('Countdown', { exact: true }).selectOption('0');
    await page.getByRole('button', { name: 'Start round' }).click();
    const allowed = new Set([...GOOD.filter((w) => w !== 'Dog'), 'Puppy', 'Hedgehog']);
    for (let i = 0; i < 31; i++) {
      const w = (await page.locator('.word').textContent()) ?? '';
      expect(allowed.has(w), w).toBe(true);
      if (i < 30) await page.getByRole('button', { name: 'Pass', exact: true }).click();
    }
  });

  test('below 5 good cards Play is held back and says why', async ({ page }) => {
    await draft(page, { title: 'Few', cards: ['A1', 'B2', 'C3', 'D4'].map((t) => ({ t })) });
    await open(page, '#/edit/new');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('At least 5 cards to play')).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).click({ force: true });
    await expect(page).toHaveURL(/#\/edit\/new$/);
    await page.getByLabel('New card', { exact: true }).fill('E5');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

test.describe('S3-4 "Remove" moves the focus, and a held Enter removes one card', () => {
  test('the focus goes to the next card’s text, the one before at the end, then the new card’s box', async ({ page }) => {
    await draft(page, { title: 'Six', cards: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((t) => ({ t })) });
    await open(page, '#/edit/new');
    await page.getByRole('button', { name: 'Remove card 2' }).click();
    await expect(page.getByLabel('Card 2', { exact: true })).toBeFocused();
    await expect(page.getByLabel('Card 2', { exact: true })).toHaveValue('Three');
    await page.getByRole('button', { name: 'Remove card 5' }).click();
    await expect(page.getByLabel('Card 4', { exact: true })).toBeFocused();
    // A held Enter: the first keydown presses "Remove", the repeats reach the card's text box and do nothing.
    await page.getByRole('button', { name: 'Remove card 1' }).focus();
    await page.keyboard.down('Enter');
    for (let i = 0; i < 8; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(page.locator('.card-text')).toHaveCount(3);
    expect(await page.locator('.card-text').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['Three', 'Four', 'Five']);
    await expect(page.getByLabel('Card 1', { exact: true })).toBeFocused();
    for (let i = 3; i >= 1; i--) await page.getByRole('button', { name: `Remove card ${i}` }).click();
    await expect(page.getByLabel('New card', { exact: true })).toBeFocused();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByLabel('Card 1', { exact: true })).toBeFocused();
  });
});

test.describe('CR-4 (AC-46) two columns copied from a spreadsheet', () => {
  test('each card comes with its clue from the second column, and a marker column before it is no empty card', async ({ page }) => {
    await page.goto('/#/make');
    await page.getByLabel(PASTE_LABEL, { exact: true }).fill('Cat\tA pet that purrs, mostly\nDog\tA pet that barks; loudly\n1.\tHorse\tFarm animal\tA third column is ignored\n•\tCow\nOwl\tHoots at night');
    await page.getByRole('button', { name: 'Use this list' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck');
    await expect(page.getByText('Left out:')).toHaveCount(0);
    const rows = await page.locator('.card-row').evaluateAll((els) => els.map((e) => [(e.querySelector('.card-text') as HTMLInputElement).value, (e.querySelector('.card-clue') as HTMLInputElement | null)?.value ?? '']));
    expect(rows).toEqual([
      ['Cat', 'A pet that purrs, mostly'],
      ['Dog', 'A pet that barks; loudly'],
      ['Horse', 'Farm animal'],
      ['Cow', ''],
      ['Owl', 'Hoots at night'],
    ]);
  });
});

test.describe('AC-57 the draft is kept in the tab', () => {
  test('a reload brings the deck back; another tab has none', async ({ page, context }) => {
    await page.goto('/#/make');
    await page.getByLabel(PASTE_LABEL, { exact: true }).fill('Red, Blue, Green, Yellow, Pink, Black');
    await page.getByRole('button', { name: 'Use this list' }).click();
    await page.getByLabel('Title').fill('Colours');
    await page.getByLabel('Topic note (optional)').fill('Say the colour in French');
    await page.reload();
    await expect(page.getByLabel('Title')).toHaveValue('Colours');
    await expect(page.getByLabel('Topic note (optional)')).toHaveValue('Say the colour in French');
    await expect(page.locator('.card-text')).toHaveCount(6);
    expect(JSON.parse((await page.evaluate(() => sessionStorage.getItem('share-a-deck.draft')))!).source).toBe('pasted');
    await expect(page.getByText('This deck is only in this page until you save it')).toHaveCount(0);
    await page.goto('/#/draft');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Colours');
    const other = await context.newPage();
    await other.goto('/#/draft');
    await expect(other.getByRole('heading', { level: 1 })).toHaveText('That page is not here');
  });
});

/** A Messages API answer as api.anthropic.com gives it. */
const reply = (cards: Card[]) => ({
  id: 'msg_test',
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-5-5',
  content: [{ type: 'text', text: JSON.stringify({ refused: false, cards }) }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage: { input_tokens: 400, output_tokens: 600 },
});
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
const KEY = 'sk-ant-test-0123456789abcdWXYZ';

test.describe('AC-53 and AC-54 signed out: a choice first, then the person’s own key', () => {
  test('no request until a choice; a deck made with the key goes only to api.anthropic.com; the key shows only its last 4', async ({ page, baseURL }) => {
    const requests: Request[] = [];
    page.on('request', (r) => requests.push(r));
    const asked: { headers: Record<string, string>; body: string }[] = [];
    // The stand-in answers from here: nothing is forwarded (knowledge/README.md, 15 and 17 December).
    await page.route('https://api.anthropic.com/**', async (route: Route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      asked.push({ headers: route.request().headers(), body: route.request().postData() ?? '' });
      const cards = Array.from({ length: 30 }, (_, i) => ({ t: `Planet word ${i + 1}`, h: `Clue ${i + 1}` }));
      cards[3] = { t: 'shit', h: 'bad' };
      await route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(reply(cards)) });
    });
    await page.goto('/#/make');
    await expect(page.getByText('Sign in, or use your own key, to make a deck from a topic')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make a deck' })).toBeHidden();
    await page.getByLabel('Topic', { exact: true }).fill('The solar system');
    await expect(page.locator('.maker-how').getByRole('button', { name: 'Sign in' })).toBeVisible();
    const before = requests.filter((r) => !r.url().startsWith('data:') && new URL(r.url()).origin !== new URL(baseURL!).origin);
    expect(before).toEqual([]);
    await page.locator('.maker-how').getByRole('button', { name: 'Use my own key' }).click();
    await expect(page.getByLabel('Anthropic API key')).toBeFocused();
    await page.getByLabel('Anthropic API key').fill(KEY);
    await page.getByRole('button', { name: 'Save key' }).click();
    await expect(page.getByText('Your key ending in WXYZ is saved.')).toBeVisible();
    await expect(page.getByText('This key belongs to this device', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe(KEY);
    expect(await page.evaluate(() => document.body.innerText.includes('0123456789abcd'))).toBe(false);
    expect(await page.locator('input').evaluateAll((els, k) => els.some((e) => (e as HTMLInputElement).value.includes(k)), KEY)).toBe(false);
    await page.getByRole('button', { name: 'Make a deck' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Edit your deck');
    await expect(page.getByLabel('Title')).toHaveValue('The solar system');
    await expect(page.getByLabel('Topic note (optional)')).toHaveValue('');
    await expect(page.locator('.card-text')).toHaveCount(29);
    await expect(page.locator('.card-row.marked')).toHaveCount(0);
    expect(asked).toHaveLength(1);
    // The SDK sends the key in its own header (this version as a bearer token); it reaches api.anthropic.com only.
    expect(`${asked[0].headers['x-api-key'] ?? ''} ${asked[0].headers.authorization ?? ''}`).toContain(KEY);
    const body = JSON.parse(asked[0].body);
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.messages[0].content).toContain('<topic>The solar system</topic>');
    expect(asked[0].body).not.toContain(KEY);
    for (const r of requests) {
      if (r.url().startsWith('https://api.anthropic.com/')) continue;
      expect(r.url()).not.toContain(KEY);
      expect(Object.values(r.headers()).join(' ')).not.toContain(KEY);
      expect(r.postData() ?? '').not.toContain(KEY);
    }
    // "Forget my key" removes it.
    await page.goto('/#/make');
    await page.getByRole('button', { name: 'Forget my key' }).click();
    await page.getByRole('dialog', { name: 'Forget your key?' }).getByRole('button', { name: 'Forget my key' }).click();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBeNull();
    await expect(page.getByText('Sign in, or use your own key, to make a deck from a topic')).toBeVisible();
  });

  test('R4.1-5: "Forget my key" on a later visit keeps its panel, shows its sentence and puts the focus in the key box', async ({ page }) => {
    await page.goto('/#/');
    await page.evaluate((k) => localStorage.setItem('hintwise.anthropicKey', k), KEY);
    await page.goto('/#/make');
    await expect(page.getByText('Your key ending in WXYZ is saved.')).toBeVisible();
    await page.getByRole('button', { name: 'Forget my key' }).click();
    await page.getByRole('dialog', { name: 'Forget your key?' }).getByRole('button', { name: 'Forget my key' }).click();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBeNull();
    await expect(page.locator('.own-key')).toBeVisible();
    await expect(page.getByText('Your key is forgotten on this device.')).toBeVisible();
    await expect(page.getByLabel('Anthropic API key')).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });

  test('AC-55 "Cancel" stops a make that does not answer, and no deck is made', async ({ page }) => {
    await page.addInitScript((k) => localStorage.setItem('hintwise.anthropicKey', k), KEY);
    let release: () => void = () => undefined;
    await page.route('https://api.anthropic.com/**', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      await new Promise<void>((r) => (release = r));
      await route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(reply(Array.from({ length: 30 }, (_, i) => ({ t: `W${i}` })))) }).catch(() => undefined);
    });
    await page.goto('/#/make');
    await page.getByLabel('Topic', { exact: true }).fill('Weather');
    await page.getByRole('button', { name: 'Make a deck' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Making your deck...' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Stopped. No deck was made.')).toBeVisible();
    release();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Make a deck');
    expect(await page.evaluate(() => sessionStorage.getItem('share-a-deck.draft'))).toBeNull();
  });
});

test.describe('R2.1-7 a long card turned a quarter at "Huge" stays in the card', () => {
  const LONG = ['The quick brown fox jumps over a lazy do', 'Pneumonoultramicroscopicsilicovolcanoco1', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', 'Photosynthesis makes sugar from sunlight', 'Cat'];
  for (const width of [375, 320]) {
    test(`at ${width} px, turned left and right, every card fits; upright is unchanged`, async ({ page }) => {
      await page.setViewportSize({ width, height: 667 });
      await draft(page, { title: 'Long', cards: LONG.map((t) => ({ t })) });
      await page.clock.install();
      for (const dir of ['left', 'right', 'upright'] as const) {
        await open(page, '#/draft/phone');
        await page.getByLabel('Text size', { exact: true }).selectOption('huge');
        await page.getByLabel('Word direction', { exact: true }).selectOption(dir);
        await page.getByLabel('Countdown', { exact: true }).selectOption('0');
        await page.getByRole('button', { name: 'Start round' }).click();
        for (let i = 0; i < LONG.length; i++) {
          const m = await page.locator('.word').evaluate((e) => {
            const card = e.closest('.word-card')!;
            const wr = e.getBoundingClientRect();
            const cr = card.getBoundingClientRect();
            return {
              text: e.textContent,
              inside: wr.left >= cr.left - 0.5 && wr.right <= cr.right + 0.5 && wr.top >= cr.top - 0.5 && wr.bottom <= cr.bottom + 0.5,
              overflowX: card.scrollWidth - card.clientWidth,
              overflowWord: e.scrollHeight - e.clientHeight,
              px: parseFloat(getComputedStyle(e).fontSize),
              page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            };
          });
          expect(m.inside, `${dir} ${width}: ${m.text} ${JSON.stringify(m)}`).toBe(true);
          expect(m.overflowX).toBeLessThanOrEqual(1);
          expect(m.overflowWord).toBeLessThanOrEqual(1);
          expect(m.page).toBe(0);
          if (m.text === 'Cat') expect(m.px, `${dir}: Cat`).toBeGreaterThanOrEqual(72);
          if (i < LONG.length - 1) await page.getByRole('button', { name: 'Pass', exact: true }).click();
        }
      }
    });
  }
});

test.describe('R4.1-1 the turned word stays fitted after Pause and Resume', () => {
  test('a locked screen pauses the round; after "Resume" the same long word is fitted again and stays in the card', async ({ page }) => {
    const LONG40 = ['The quick brown fox jumps over a lazy do', 'Pneumonoultramicroscopicsilicovolcanoco1', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', 'Photosynthesis makes sugar from sunlight', 'Mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm'];
    await draft(page, { title: 'Long', cards: LONG40.map((t) => ({ t })) });
    await page.clock.install();
    await open(page, '#/draft/phone');
    await page.getByLabel('Text size', { exact: true }).selectOption('huge');
    await page.getByLabel('Word direction', { exact: true }).selectOption('left');
    await page.getByLabel('Countdown', { exact: true }).selectOption('0');
    await page.getByRole('button', { name: 'Start round' }).click();
    const measure = () =>
      page.locator('.word').evaluate((e) => {
        const card = e.closest('.word-card')!;
        return { text: e.textContent, overflowX: card.scrollWidth - card.clientWidth, inline: (e as HTMLElement).style.fontSize };
      });
    const before = await measure();
    expect(before.overflowX).toBeLessThanOrEqual(1);
    expect(before.inline).not.toBe('');
    const visibility = (state: 'hidden' | 'visible') =>
      page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { value: s, configurable: true });
        Object.defineProperty(document, 'hidden', { value: s === 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, state);
    await visibility('hidden');
    await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
    await visibility('visible');
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(page.locator('.word')).toBeVisible();
    const after = await measure();
    expect(after.text).toBe(before.text);
    expect(after.inline, JSON.stringify(after)).toBe(before.inline);
    expect(after.overflowX, JSON.stringify(after)).toBeLessThanOrEqual(1);
  });
});

test.describe('TR-sad-1 a right-to-left override is not drawn', () => {
  test('pasted, typed and stored, the letters show in the order the check read them', async ({ page }) => {
    await draft(page, { title: '\u202Ekcuf deck', cards: ['\u202Etihs', 'Two', 'Three', 'Four', 'Five'].map((t) => ({ t })) });
    await open(page, '#/draft');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('kcuf deck');
    const drawn = await page.evaluate(() => document.body.innerText);
    expect(drawn).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/);
    await open(page, '#/edit/new');
    await expect(page.getByLabel('Card 1', { exact: true })).toHaveValue('tihs');
    await page.getByLabel('Card 2', { exact: true }).fill('\u202Ekcuf');
    await expect(page.getByLabel('Card 2', { exact: true })).toHaveValue('kcuf');
    await page.getByLabel('New card', { exact: true }).fill('\u2067abc\u2069');
    await page.getByRole('button', { name: 'Add card' }).click();
    await page.reload();
    expect(await page.locator('.card-text').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['tihs', 'kcuf', 'Three', 'Four', 'Five', 'abc']);
    await page.goto('/#/make');
    await page.getByLabel(PASTE_LABEL, { exact: true }).fill('\u202Etihs, a, b, c, d');
    await page.getByRole('button', { name: 'Use this list' }).click();
    await expect(page.getByLabel('Card 1', { exact: true })).toHaveValue('tihs');
  });
});

test.describe('the new screens on a phone', () => {
  for (const width of [375, 320]) {
    test(`at ${width} px "Make a deck" (with the key panel open) and the editor do not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 667 });
      await draft(page, { title: 'A long title for a deck of cards here', cards: [{ t: 'Pneumonoultramicroscopicsilicovolcanoco1', h: 'W'.repeat(60) }, ...['b', 'c', 'd', 'e'].map((t) => ({ t }))] });
      await open(page, '#/make');
      // The topic's label sits above its box, like every other field of the maker (Manager's observation 3 on M4).
      const label = (await page.locator('label', { hasText: /^Topic$/ }).boundingBox())!;
      const topic = (await page.getByLabel('Topic', { exact: true }).boundingBox())!;
      expect(label.y + label.height).toBeLessThanOrEqual(topic.y + 1);
      expect(topic.width).toBeGreaterThan(width - 80);
      await page.locator('.maker-how').getByRole('button', { name: 'Use my own key' }).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      await open(page, '#/edit/new');
      await page.getByLabel('Card 1', { exact: true }).fill('shit');
      await expect(page.locator('.card-row.marked')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      for (const name of ['Remove card 1', 'Add card', 'Play', 'Undo']) {
        const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
        expect(box.width, name).toBeGreaterThanOrEqual(44);
        expect(box.height, name).toBeGreaterThanOrEqual(44);
      }
    });
  }
});

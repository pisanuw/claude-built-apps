// Milestone 2, AI plays one part with the person's own key: AC-20 to AC-25 against the built app, served with its
// built _headers. Every request to api.anthropic.com is answered by the stand-in (e2e/stand-in.ts); no real key is used.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { headersFile } from '../scripts/csp';
import { open, pixels } from './helpers';
import { TEST_KEY, apiError, message, replies, standIn, type Answer } from './stand-in';

const OG = readFileSync('public/og.png');
const SENDS = 'Asking for replies sends the messages in this chat and your note to Anthropic. Your photo is never sent.';
const PRIVACY = 'What you type stays on your device unless you ask for AI replies. The photo you choose never leaves it. Visits are counted without cookies.';

/** The built chunk that holds the Anthropic library (read when a step runs: the web server builds `dist` first). */
const sdkChunk = () => readdirSync('dist/assets').find((f) => f.endsWith('.js') && readFileSync(path.join('dist/assets', f), 'utf8').includes('anthropic-dangerous-direct-browser-access'));

const suggest = (page: Page) => page.getByRole('button', { name: 'Suggest replies' });
const boxes = (page: Page) => page.locator('.msgs textarea');
const values = (page: Page) => boxes(page).evaluateAll((t) => (t as HTMLTextAreaElement[]).map((x) => x.value));

async function keepKey(page: Page): Promise<void> {
  await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
  await page.getByRole('button', { name: 'Keep my key' }).click();
  await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeVisible();
}

/** Laptop, then the person's own message after Claude's last answer. */
async function yourTurn(page: Page, text = 'Then change them back.'): Promise<void> {
  await page.getByRole('button', { name: 'Add a message' }).click();
  await page.keyboard.type(text);
}

test.describe('AI replies with your own key', () => {
  test('AC-20: "Suggest replies" waits for your message; Enter\'s blank message keeps it on; the note takes 200 code points', async ({ page }) => {
    await open(page);
    // Laptop ends with Claude's answer.
    await expect(suggest(page)).toBeDisabled();
    await expect(page.getByText('Write your message first, then ask for a reply.')).toBeVisible();
    await yourTurn(page);
    await expect(suggest(page)).toBeEnabled();
    await expect(page.getByText('Write your message first, then ask for a reply.')).toHaveCount(0);
    // Enter adds a blank message for the other side: the last message that has text is still yours.
    await page.keyboard.press('Enter');
    await expect(boxes(page)).toHaveCount(8);
    await expect(suggest(page)).toBeEnabled();
    // A Claude answer with text after it turns it off again.
    await page.keyboard.type('Fine.');
    await expect(suggest(page)).toBeDisabled();
    const note = page.getByLabel('How should they sound?');
    await note.fill('😂'.repeat(250));
    expect([...(await note.inputValue())].length).toBe(200);
    await note.fill('dry, like a butler');
    await expect(note).toHaveValue('dry, like a butler');
  });

  test('R4.1-2: a paste into the key field is cut at 500 characters; a key of a real length is taken whole', async ({ page }) => {
    await open(page);
    const field = page.getByLabel('Your Anthropic API key');
    await field.focus();
    await page.keyboard.insertText('k'.repeat(600));
    expect((await field.inputValue()).length).toBe(500);
    // The nearest case the old field got right: a key of about 110 characters goes in whole, and is kept as typed.
    const real = `sk-ant-api03-${'A1b2'.repeat(24)}-xyzAA`;
    await field.fill('');
    await field.focus();
    await page.keyboard.insertText(real);
    await expect(field).toHaveValue(real);
    await page.getByRole('button', { name: 'Keep my key' }).click();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe(real);
  });

  test('AC-21: the key is kept in this browser until "Forget my key"; forgotten in one tab, the other tab asks for a key', async ({ page, context }) => {
    const calls = await standIn(context, () => ({ json: replies('x') }));
    await open(page);
    await expect(page.getByLabel('Your Anthropic API key')).toHaveAttribute('type', 'password');
    await keepKey(page);
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe(TEST_KEY);
    await page.reload();
    await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeVisible();
    const other = await context.newPage();
    await open(other);
    await expect(other.getByText('Your Anthropic key is kept in this browser.')).toBeVisible();
    await yourTurn(other);
    // R2.1-7: the other tab uses the key once before it is forgotten, so a key held in memory would show here.
    await suggest(other).click();
    await expect(other.getByLabel('Reply 1', { exact: true })).toHaveValue('x');
    expect(calls).toHaveLength(1);
    await other.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Forget my key' }).click();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBeNull();
    await expect(page.getByLabel('Your Anthropic API key')).toBeFocused();
    // The other tab's next press asks for a key, and nothing is sent.
    await suggest(other).click();
    await expect(other.getByText('Paste your Anthropic API key first.')).toBeVisible();
    await expect(other.getByLabel('Your Anthropic API key')).toBeFocused();
    expect(calls).toHaveLength(1);
  });

  test('AC-22: only api.anthropic.com is asked, with the last 20 messages that have text, the look and the note, the app\'s model with thinking off; the library loads on first use', async ({ page, baseURL }) => {
    const SDK_CHUNK = sdkChunk();
    expect(SDK_CHUNK).toBeTruthy();
    const calls = await standIn(page, () => ({ json: replies('One', 'Two', 'Three') }));
    const requests: { url: string; method: string }[] = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method() }));
    await open(page);
    const M = 'MARKER-9c1d';
    await page.getByLabel('Title', { exact: true }).fill(`${M} title`);
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'New chat' }).click();
    const long = '😂'.repeat(600);
    for (let i = 1; i <= 25; i++) {
      await page.getByRole('button', { name: 'Add a message' }).click();
      // Message 13 stays blank, in the middle of the chat.
      if (i != 13) await page.keyboard.type(i == 25 ? long : `m${i}`);
    }
    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill(`${M} name`);
    await page.getByLabel('Time of message 24').fill(`${M} time`);
    await page.getByLabel('Emoji reaction to message 24').fill(`${M} reaction`);
    await page.getByLabel('Photo').setInputFiles({ name: `${M}.png`, mimeType: 'image/png', buffer: OG });
    await expect(page.getByRole('button', { name: 'Remove photo' })).toBeEnabled();
    await page.getByLabel('How should they sound?').fill('like a pirate');
    await keepKey(page);
    expect(requests.some((r) => r.url.endsWith(`/${SDK_CHUNK}`))).toBe(false);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 3', { exact: true })).toHaveValue('Three');
    // The library came with the first press, from the app's own origin.
    expect(requests.some((r) => r.url === `${baseURL}/assets/${SDK_CHUNK}`)).toBe(true);
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect([call.method, call.url]).toEqual(['POST', 'https://api.anthropic.com/v1/messages']);
    // D-39: the library's apiKey option, sent as a bearer token with API version 2026-10-21 (the API takes either header).
    expect(call.headers.authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(call.headers['x-api-key']).toBeUndefined();
    expect(call.headers['anthropic-version']).toBe('2026-10-21');
    expect(call.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    for (const r of requests) if (!r.url.startsWith(`${baseURL}/`) && !/^(blob|data):/.test(r.url)) expect(r.url).toBe('https://api.anthropic.com/v1/messages');
    const body = JSON.parse(call.body);
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBeLessThanOrEqual(1024);
    expect(body.system).toContain('text-message chat between two people');
    expect(body.messages).toHaveLength(1);
    const sent = JSON.parse(body.messages[0].content.slice(body.messages[0].content.indexOf('\n') + 1));
    const expected = [5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].map((i) => ({
      who: i % 2 ? 'me' : 'them',
      text: i == 25 ? '😂'.repeat(500) : `m${i}`,
    }));
    expect(sent).toEqual({ note: 'like a pirate', messages: expected });
    expect(call.body).not.toContain(M);
    expect(call.body).not.toContain('iVBORw0KGgo');
  });

  test('AC-23 and S2-2: three replies to edit; "Use this one" takes the blank message\'s place; "Try again" replaces them; "Close" changes nothing', async ({ page }) => {
    await standIn(page, (n) => ({ json: n == 1 ? replies('Reply A', 'Reply B', 'Reply C') : n == 2 ? replies('Again 1', 'Again 2') : replies('Later') }));
    await open(page);
    await keepKey(page);
    await yourTurn(page, 'hi');
    await page.keyboard.press('Enter');
    await expect(boxes(page)).toHaveCount(8);
    const before = await values(page);
    const drawn = await pixels(page);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Reply A');
    await expect(page.getByLabel('Reply 3', { exact: true })).toHaveValue('Reply C');
    // Nothing is added without a press.
    expect(await values(page)).toEqual(before);
    expect(await pixels(page)).toBe(drawn);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Again 1');
    await expect(page.getByLabel('Reply 3', { exact: true })).toHaveCount(0);
    await page.getByLabel('Reply 2', { exact: true }).fill('Edited, as the person likes it');
    await page.getByRole('button', { name: 'Use this one (reply 2)' }).click();
    // The reply took the blank message's place: 6 + "hi" + the reply, and no empty bubble.
    expect(await values(page)).toEqual([...before.slice(0, 7), 'Edited, as the person likes it']);
    await expect(page.getByLabel('Kind of message 8')).toHaveValue('them');
    await expect(page.getByLabel('Message 8', { exact: true })).toBeFocused();
    await expect(page.locator('.pv canvas')).toHaveAttribute('aria-label', /You: hi Claude: Edited, as the person likes it$/);
    expect(await pixels(page)).not.toBe(drawn);
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
    await expect(suggest(page)).toBeDisabled();
    // "Close" leaves the chat as it was.
    await yourTurn(page, 'And now?');
    const kept = await values(page);
    const keptPixels = await pixels(page);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Later');
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
    await expect(suggest(page)).toBeFocused();
    expect(await values(page)).toEqual(kept);
    expect(await pixels(page)).toBe(keptPixels);
  });

  test('AC-24: while waiting, "Writing replies…", the button off and "Cancel"; a cancel changes nothing', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const calls = await standIn(page, async (n) => {
      if (n == 1) await held;
      return { json: replies('Too late') };
    });
    await open(page);
    await keepKey(page);
    await yourTurn(page);
    const before = await values(page);
    const drawn = await pixels(page);
    await suggest(page).click();
    await expect(page.getByText('Writing replies…')).toBeVisible();
    await expect(suggest(page)).toBeDisabled();
    await expect.poll(() => calls.length).toBe(1);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Writing replies…')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeHidden();
    await expect(suggest(page)).toBeEnabled();
    release();
    await expect(page.locator('.ai-status')).toHaveText('');
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
    expect(await values(page)).toEqual(before);
    expect(await pixels(page)).toBe(drawn);
  });

  test('R2.1-2: typing in the chat while waiting keeps the focus and the text there; "Close" after "Try again" stays closed', async ({ page }) => {
    const releases: (() => void)[] = [];
    await standIn(page, async (n) => {
      await new Promise<void>((r) => releases.push(r));
      return { json: replies(`R${n}a`, `R${n}b`) };
    });
    await open(page);
    await keepKey(page);
    await yourTurn(page, 'Mine');
    await suggest(page).click();
    await expect.poll(() => releases.length).toBe(1);
    const mine = page.getByLabel('Message 7', { exact: true });
    await mine.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' more');
    releases[0]();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('R1a');
    await expect(page.getByText('The replies are below.')).toBeVisible();
    await page.keyboard.type(' words');
    await expect(mine).toHaveValue('Mine more words');
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('R1a');
    // "Try again", then "Close": the running request is dropped, and its answer opens nothing.
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => releases.length).toBe(2);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByLabel('Message 3', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('abc');
    releases[1]();
    await page.keyboard.type('def');
    await expect(page.getByLabel('Message 3', { exact: true })).toHaveValue('What are the new passwords?abcdef');
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
    // The nearest right case: a press and a wait, and the focus is on Reply 1.
    await page.getByLabel('Message 3', { exact: true }).fill('What are the new passwords?');
    await suggest(page).click();
    await expect.poll(() => releases.length).toBe(3);
    releases[2]();
    await expect(page.getByLabel('Reply 1', { exact: true })).toBeFocused();
  });

  test('R2.2-1: after replies or a failure, once the other side has the last word, AC-20\'s sentence shows with the button disabled', async ({ page }) => {
    await standIn(page, (n) => (n == 1 ? { json: replies('Sure') } : apiError(529, 'overloaded_error', 'Overloaded')));
    await open(page);
    await keepKey(page);
    const status = page.locator('.ai-status');
    for (const outcome of ['The replies are below.', 'Anthropic could not answer just now. Try again in a moment.']) {
      await yourTurn(page, 'Mine');
      await suggest(page).click();
      await expect(status).toHaveText(outcome);
      // The person writes the other side's message themselves.
      await page.getByRole('button', { name: 'Add a message' }).click();
      await page.keyboard.type('Fine.');
      await expect(suggest(page)).toBeDisabled();
      await expect(status).toHaveText(`${outcome} Write your message first, then ask for a reply.`);
    }
    // The nearest right case: the opening page says only AC-20's sentence.
    await page.reload();
    await expect(status).toHaveText('Write your message first, then ask for a reply.');
  });

  test('R2.2-2: first use by keyboard: paste the key, Enter on "Suggest replies"; a second Enter keeps the key, and Reply 1 takes the focus', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const calls = await standIn(page, async () => {
      await held;
      return { json: replies('First reply') };
    });
    await open(page);
    await yourTurn(page);
    await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
    await suggest(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Writing replies…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Forget my key' })).not.toBeFocused();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe(TEST_KEY);
    release();
    await expect(page.getByLabel('Reply 1', { exact: true })).toBeFocused();
    expect(calls).toHaveLength(1);
    await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeVisible();
    // The nearest right case: "Keep my key" moves the focus next to "Forget my key" (R2.3-2: onto the kept sentence).
    await page.getByRole('button', { name: 'Forget my key' }).click();
    await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
    await page.getByRole('button', { name: 'Keep my key' }).click();
    await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeFocused();
  });

  test('R2.3-1: after a failed first use by keyboard, the focus is back on the press, and the next Tab stays in the panel', async ({ page }) => {
    const calls = await standIn(page, (n) => (n == 1 ? apiError(401, 'authentication_error', 'invalid x-api-key') : apiError(529, 'overloaded_error', 'Overloaded')));
    await open(page);
    await yourTurn(page);
    await page.getByLabel('Your Anthropic API key').fill(TEST_KEY);
    await suggest(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Anthropic did not accept this key. Check it, or forget it and paste another.')).toBeVisible();
    await expect(suggest(page)).toBeFocused();
    // With the key kept first, a 529: the same.
    await page.keyboard.press('Enter');
    await expect(page.getByText('Anthropic could not answer just now. Try again in a moment.')).toBeVisible();
    await expect(suggest(page)).toBeFocused();
    expect(calls).toHaveLength(2);
    // The next Tab does not start again from the top of the page.
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Forget my key' })).toBeFocused();
  });

  test('R2.3-1: the nearest right case: typing in a message while waiting, a failure leaves the focus and the words there', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await standIn(page, async () => {
      await held;
      return apiError(529, 'overloaded_error', 'Overloaded');
    });
    await open(page);
    await keepKey(page);
    await yourTurn(page, 'Mine');
    await suggest(page).click();
    const mine = page.getByLabel('Message 7', { exact: true });
    await mine.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' more');
    release();
    await expect(page.getByText('Anthropic could not answer just now. Try again in a moment.')).toBeVisible();
    await page.keyboard.type(' words');
    await expect(mine).toHaveValue('Mine more words');
    await expect(mine).toBeFocused();
  });

  test('R2.3-2: Enter twice, or Enter held, on "Keep my key" keeps the key; "Forget my key" is the next Tab stop and still forgets', async ({ page }) => {
    await open(page);
    const field = page.getByLabel('Your Anthropic API key');
    const keep = page.getByRole('button', { name: 'Keep my key' });
    const stored = () => page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'));
    // Enter twice.
    await field.fill(TEST_KEY);
    await keep.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(await stored()).toBe(TEST_KEY);
    await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeFocused();
    // The nearest right case: the next Tab reaches "Forget my key", which forgets.
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Forget my key' })).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await stored()).toBeNull();
    await expect(field).toBeFocused();
    // Enter held: a keydown, then two repeats.
    await field.fill(TEST_KEY);
    await keep.focus();
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    expect(await stored()).toBe(TEST_KEY);
    // Space twice, the other key that presses a button.
    await page.getByRole('button', { name: 'Forget my key' }).click();
    await field.fill(TEST_KEY);
    await keep.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    expect(await stored()).toBe(TEST_KEY);
  });

  test('AC-26: a build without VITE_FREE_REPLIES=on offers no free replies and asks neither /api/replies nor Cloudflare', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await standIn(page, () => ({ json: replies('Fine.') }));
    await open(page);
    await expect(page.getByText('Free replies')).toHaveCount(0);
    await expect(page.locator('.ai input[type="radio"]')).toHaveCount(0);
    await expect(page.locator('#ai-sends')).toHaveText(SENDS);
    await keepKey(page);
    await yourTurn(page);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Fine.');
    expect(requests.filter((u) => /\/api\/replies|challenges\.cloudflare\.com/.test(u))).toEqual([]);
    const csp = (await page.request.get('/')).headers()['content-security-policy'];
    expect(csp).not.toContain('cloudflare');
    expect(csp).not.toContain('frame-src');
  });

  test('R2.1-6: an example loaded while waiting drops the request: no replies for the old chat', async ({ page }) => {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await standIn(page, async () => {
      await held;
      return { json: replies('For the old chat') };
    });
    await open(page);
    await keepKey(page);
    await yourTurn(page);
    await suggest(page).click();
    await expect(page.getByText('Writing replies…')).toBeVisible();
    page.on('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Mum', exact: true }).click();
    await expect(page.getByText('Writing replies…')).toHaveCount(0);
    release();
    await expect(page.locator('.ai-status')).toHaveText('Write your message first, then ask for a reply.');
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
  });

  test('R2.1-4: a key with a character no key has is refused before any request; quotes around a key are taken off', async ({ page }) => {
    const calls = await standIn(page, () => ({ json: replies('ok') }));
    await open(page);
    await yourTurn(page);
    await page.getByLabel('Your Anthropic API key').fill('sk-ant-\u200btest-key');
    await suggest(page).click();
    await expect(page.getByText('That key has a character a key cannot have. Copy it again from your Anthropic console.')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBeNull();
    await page.getByLabel('Your Anthropic API key').fill(`“${TEST_KEY}”`);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('ok');
    expect(await page.evaluate(() => localStorage.getItem('hintwise.anthropicKey'))).toBe(TEST_KEY);
    expect(calls).toHaveLength(1);
  });

  const failures: [string, Answer, string][] = [
    ['a refused key', apiError(401, 'authentication_error', 'invalid x-api-key'), 'Anthropic did not accept this key. Check it, or forget it and paste another.'],
    ['a rate limit', apiError(429, 'rate_limit_error', 'Number of requests has exceeded your rate limit'), 'Your key has reached a rate or credit limit at Anthropic. Wait a little, or check your plan and credit.'],
    [
      'a credit limit',
      apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.'),
      'Your key has reached a rate or credit limit at Anthropic. Wait a little, or check your plan and credit.',
    ],
    ['a lost connection', 'lost', 'The connection was lost before the replies came. Check your connection and try again.'],
    ['an answer that cannot be read', { json: message('Sure! Here are three replies: one, two, three.') }, 'The answer could not be read. Try again.'],
    ['a declined request', { json: message('', 'refusal', []) }, 'Anthropic declined to write replies for this chat. Change the chat or the note and try again.'],
    ['any other failure', apiError(529, 'overloaded_error', 'Overloaded'), 'Anthropic could not answer just now. Try again in a moment.'],
    // CR-6: failures that come back the same on every try do not promise a retry.
    [
      'a 404 (CR-6)',
      apiError(404, 'not_found_error', 'model: claude-haiku-5-5'),
      "This key cannot use the model Made-Up Chat asks for. The key's workspace may not allow it, or the model may have been retired.",
    ],
    ['a 400 that is not about credit (CR-6)', apiError(400, 'invalid_request_error', 'messages: too long'), 'Anthropic refused this request. Try a shorter chat or note, or check your key.'],
  ];
  for (const [name, answer, sentence] of failures) {
    test(`AC-24: ${name} has its own sentence, and the chat is unchanged`, async ({ page }) => {
      await standIn(page, () => answer);
      await open(page);
      await keepKey(page);
      await yourTurn(page);
      const before = await values(page);
      const drawn = await pixels(page);
      await suggest(page).click();
      await expect(page.getByText(sentence, { exact: true })).toBeVisible();
      await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
      await expect(suggest(page)).toBeEnabled();
      expect(await values(page)).toEqual(before);
      expect(await pixels(page)).toBe(drawn);
    });
  }

  test('AC-25: the page says what is sent before any press, and the privacy sentence says when words leave', async ({ page }) => {
    await open(page);
    await expect(page.getByText(SENDS, { exact: true })).toBeVisible();
    await expect(page.getByText(PRIVACY, { exact: true })).toBeVisible();
    // The sentence is beside the button and describes it.
    await expect(suggest(page)).toHaveAttribute('aria-describedby', 'ai-sends');
    await expect(page.getByText('What you type and the photo you choose stay on your device.')).toHaveCount(0);
  });
});

test.describe('AC-25: the content security policy', () => {
  test('the built _headers is the policy scripts/csp.ts makes from the built page, and the test server sends it', async ({ page, baseURL }) => {
    const built = readFileSync('dist/_headers', 'utf8');
    expect(built).toBe(headersFile(readFileSync('dist/index.html', 'utf8')));
    const csp = built.match(/Content-Security-Policy: (.+)/)![1];
    const res = await page.request.get(`${baseURL}/`);
    expect(res.headers()['content-security-policy']).toBe(csp);
    const font = await page.request.get(`${baseURL}/fonts/OFL-Newsreader.txt`);
    expect(font.headers()['content-security-policy']).toBe(csp);
  });

  test('under it, with the footer and the analytics added as the deploy adds them, the whole flow runs with no violation, and a script the page did not ship is refused', async ({ page, context }) => {
    const analytics = (await import(pathToFileURL(path.resolve('../scripts/site-analytics.mjs')).href)) as { injectAnalytics: (h: string, app: string) => string; ANALYTICS_SRC: string };
    const footer = (await import(pathToFileURL(path.resolve('../scripts/site-footer.mjs')).href)) as { injectFooter: (h: string, app: string) => string };
    // The page as the deploy serves it: the footer and the analytics script added, the built policy kept.
    await page.route(
      (url) => url.pathname === '/',
      async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: analytics.injectAnalytics(footer.injectFooter(await res.text(), 'made-up-chat'), 'made-up-chat') });
      },
    );
    await page.route('**/hw-events.js', (r) => r.fulfill({ body: readFileSync(analytics.ANALYTICS_SRC, 'utf8'), contentType: 'text/javascript' }));
    const beacons: string[] = [];
    await context.route('https://auth.hintwise.org/**', (r) => {
      beacons.push(r.request().url());
      return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    });
    await standIn(page, () => ({ json: replies('Fine, here they are.') }));
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sample}`));
    });
    const violations = () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    await open(page);
    expect((await page.request.get('/')).headers()['content-security-policy']).toContain("default-src 'self'");
    await expect(page.locator('site-footer[data-site-footer]')).toHaveCount(1);
    // The footer's own style is applied (its hash is allowed).
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('site-footer')!).display)).toBe('block');
    // The flow of AC-3 to AC-19: looks, examples, typing, the photo, saving, the theme switch.
    for (const look of ['Claude app, Code tab', 'WhatsApp', 'Claude in a browser']) await page.getByRole('button', { name: look, exact: true }).click();
    await page.getByRole('button', { name: 'Mum', exact: true }).click();
    await page.getByLabel('Photo').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: OG });
    await expect(page.getByRole('button', { name: 'Remove photo' })).toBeEnabled();
    await page.getByLabel('Message 2', { exact: true }).fill('Typed under the policy');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save picture' }).click()]);
    expect(download.suggestedFilename()).toBe('made-up-chat.png');
    const theme = await page.evaluate(() => document.documentElement.dataset.theme);
    await page.locator('hw-theme-toggle').click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', theme!);
    // A reply with the person's own key.
    await keepKey(page);
    await yourTurn(page, 'Is it off?');
    await suggest(page).click();
    await page.getByRole('button', { name: 'Use this one (reply 1)' }).click();
    await expect(page.locator('.pv canvas')).toHaveAttribute('aria-label', /Fine, here they are\.$/);
    expect(await violations()).toEqual([]);
    // The policy is on: an inline script the page did not ship is refused.
    await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.__ran = true';
      document.body.append(s);
    });
    expect(await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran)).toBeUndefined();
    await expect.poll(async () => (await violations()).some((v) => v.startsWith('script-src'))).toBe(true);
  });
});

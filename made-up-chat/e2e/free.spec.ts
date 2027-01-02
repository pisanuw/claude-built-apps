// Milestone 3, free replies: AC-26 to AC-30 against the build with VITE_FREE_REPLIES=on (dist-free, the "free" project
// in playwright.config.ts), served with its built _headers. Cloudflare's script is a stand-in answered by a route
// handler, and so is /api/replies (the function's own logic is test/server.test.ts); Chromium maps the live hosts to a
// closed port, so nothing here reaches Cloudflare, the function, the gateway or Anthropic. No real key is used.
import { expect, test, type Page, type Route } from '@playwright/test';
import { axe, serious } from './a11y';
import { open, pixels } from './helpers';
import { TEST_KEY, replies, standIn } from './stand-in';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const SENDS = 'Asking for replies sends the messages in this chat and your note to Anthropic. Your photo is never sent.';
const FREE_SENDS =
  "A free reply sends them through this app's server and the HintWise gateway to Anthropic, after a Cloudflare check runs first. Neither this app nor the gateway stores the words; the gateway keeps the number of calls and what they cost.";

/** A stand-in for Cloudflare's widget: each render or reset gives a new token a moment later, or fails when told to. */
const WIDGET = `(() => {
  const log = (window.__turnstile = { renders: [], resets: 0, tokens: [] });
  let n = 0, opts = null;
  const issue = () => setTimeout(() => {
    if (window.__turnstileFails) { opts['error-callback'] && opts['error-callback'](); return; }
    const t = 'stand-in-token-' + (++n);
    log.tokens.push(t);
    opts.callback(t);
  }, 0);
  window.turnstile = {
    render(el, o) { opts = o; log.renders.push({ sitekey: o.sitekey, action: o.action, appearance: o.appearance }); issue(); return 'w1'; },
    reset() { log.resets++; issue(); },
    remove() {},
  };
})();`;

interface Posted {
  url: string;
  method: string;
  body: Record<string, unknown>;
}
type FreeAnswer = { status: number; json?: unknown; text?: string };

/** Answers Cloudflare's script and /api/replies; counts the script's loads. */
async function standIns(page: Page, answer: (n: number) => FreeAnswer | Promise<FreeAnswer>) {
  const scripts: string[] = [];
  const posted: Posted[] = [];
  await page.route('https://challenges.cloudflare.com/**', (route: Route) => {
    scripts.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: WIDGET });
  });
  await page.route('**/api/replies', async (route: Route) => {
    const req = route.request();
    posted.push({ url: req.url(), method: req.method(), body: JSON.parse(req.postData() ?? '{}') });
    const a = await answer(posted.length);
    await route.fulfill({ status: a.status, contentType: 'application/json', body: a.text ?? JSON.stringify(a.json) });
  });
  return { scripts, posted };
}

const suggest = (page: Page) => page.getByRole('button', { name: 'Suggest replies' });
const boxes = (page: Page) => page.locator('.msgs textarea');
const values = (page: Page) => boxes(page).evaluateAll((t) => (t as HTMLTextAreaElement[]).map((x) => x.value));
async function yourTurn(page: Page, text = 'Then change them back.'): Promise<void> {
  await page.getByRole('button', { name: 'Add a message' }).click();
  await page.keyboard.type(text);
}
const widgetLog = (page: Page) => page.evaluate(() => (window as unknown as { __turnstile?: { renders: unknown[]; resets: number; tokens: string[] } }).__turnstile ?? null);

test.describe('free replies (a build with VITE_FREE_REPLIES=on)', () => {
  test('AC-26 and AC-30: "Free replies" is the choice with no key kept; the check loads on the first press; each request has a token of its own (S2-3)', async ({ page }) => {
    const { scripts, posted } = await standIns(page, (n) => ({ status: 200, json: { replies: n == 1 ? ['Free A', 'Free B', 'Free C'] : ['Again'] } }));
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    await open(page);
    await expect(page.getByRole('radio', { name: 'Free replies' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'My own Anthropic key' })).not.toBeChecked();
    await expect(page.getByLabel('Your Anthropic API key')).toBeHidden();
    // AC-30: the note beside the press says where a free reply goes, before any press.
    await expect(page.locator('#ai-sends')).toHaveText(`${SENDS} ${FREE_SENDS}`);
    await page.getByLabel('How should they sound?').fill('dry');
    await yourTurn(page, 'hi there');
    // Nothing of the check is loaded before the first press.
    expect(requests.filter((u) => u.includes('cloudflare'))).toEqual([]);
    expect(scripts).toEqual([]);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Free A');
    expect(scripts).toEqual([SCRIPT]);
    expect(posted).toHaveLength(1);
    const [first] = posted;
    expect(first.method).toBe('POST');
    expect(new URL(first.url).pathname).toBe('/api/replies');
    expect(Object.keys(first.body).sort()).toEqual(['check', 'look', 'messages', 'note']);
    expect(first.body.look).toBe('web');
    expect(first.body.note).toBe('dry');
    expect((first.body.messages as { who: string; text: string }[]).at(-1)).toEqual({ who: 'me', text: 'hi there' });
    expect(first.body.check).toBe('stand-in-token-1');
    // The widget: the public site key, the action "replies", shown only when Cloudflare needs the person.
    const log = await widgetLog(page);
    expect(log?.renders).toEqual([{ sitekey: '0x4AAAAAAF7YqIR2_9E_hu1x', action: 'replies', appearance: 'interaction-only' }]);
    // "Try again": a second request with a new token, from a reset, and the script is not loaded again.
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Again');
    expect(posted.map((p) => p.body.check)).toEqual(['stand-in-token-1', 'stand-in-token-2']);
    expect(scripts).toHaveLength(1);
    expect((await widgetLog(page))?.resets).toBe(1);
    // The replies behave as in AC-23: one is used as edited.
    await page.getByLabel('Reply 1', { exact: true }).fill('Again, edited');
    await page.getByRole('button', { name: 'Use this one (reply 1)' }).click();
    await expect(page.locator('.pv canvas')).toHaveAttribute('aria-label', /Claude: Again, edited$/);
    // No request went to Anthropic from the page.
    expect(requests.filter((u) => u.includes('anthropic.com'))).toEqual([]);
  });

  test('AC-26: with a key kept, the own key is the choice and goes to Anthropic, not to /api/replies', async ({ page }) => {
    const { posted, scripts } = await standIns(page, () => ({ status: 200, json: { replies: ['free'] } }));
    const calls = await standIn(page, () => ({ json: replies('Own key reply') }));
    await page.addInitScript((k) => localStorage.setItem('hintwise.anthropicKey', k), TEST_KEY);
    await open(page);
    await expect(page.getByRole('radio', { name: 'My own Anthropic key' })).toBeChecked();
    await expect(page.getByText('Your Anthropic key is kept in this browser.')).toBeVisible();
    await yourTurn(page);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('Own key reply');
    expect(calls).toHaveLength(1);
    expect(posted).toHaveLength(0);
    expect(scripts).toHaveLength(0);
    // Switching to free replies hides the key's controls and asks /api/replies.
    await page.getByRole('radio', { name: 'Free replies' }).check();
    await expect(page.getByRole('button', { name: 'Forget my key' })).toBeHidden();
    await page.getByRole('button', { name: 'Close' }).click();
    await suggest(page).click();
    await expect(page.getByLabel('Reply 1', { exact: true })).toHaveValue('free');
    expect(posted).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  const failures: [string, FreeAnswer | 'widget', string][] = [
    ['a failed check: 403 (S2-3)', { status: 403, json: { error: 'bot_check' } }, 'The check did not go through. Try again.'],
    ["the widget's own error (S2-3)", 'widget', 'The check did not go through. Try again.'],
    ['switched off: 503 (AC-28)', { status: 503, json: { error: 'off' } }, 'Free replies are not switched on. You can use your own key.'],
    ['a function that is not there: 404 (AC-28)', { status: 404, text: 'Not found' }, 'Free replies are not switched on. You can use your own key.'],
    ['a 502 upstream (AC-26)', { status: 502, json: { error: 'upstream' } }, 'Anthropic could not answer just now. Try again in a moment.'],
    ['an unreadable answer', { status: 502, json: { error: 'unreadable' } }, 'The answer could not be read. Try again.'],
    ['a declined request', { status: 502, json: { error: 'refused' } }, 'Anthropic declined to write replies for this chat. Change the chat or the note and try again.'],
  ];
  for (const [name, answer, sentence] of failures) {
    test(`AC-26: ${name} has its sentence, never the own key's, and the chat is unchanged`, async ({ page }) => {
      const { posted } = await standIns(page, () => (answer == 'widget' ? { status: 200, json: { replies: ['x'] } } : answer));
      if (answer == 'widget') await page.addInitScript(() => ((window as unknown as { __turnstileFails: boolean }).__turnstileFails = true));
      await open(page);
      await yourTurn(page);
      const before = await values(page);
      const drawn = await pixels(page);
      await suggest(page).click();
      await expect(page.locator('.ai-status')).toHaveText(sentence);
      await expect(page.getByLabel('Reply 1', { exact: true })).toHaveCount(0);
      await expect(suggest(page)).toBeEnabled();
      // R2.3-1 on the free path too: the focus is back on the press.
      await expect(suggest(page)).toBeFocused();
      expect(await values(page)).toEqual(before);
      expect(await pixels(page)).toBe(drawn);
      // A failed check sends nothing to the function.
      expect(posted).toHaveLength(answer == 'widget' ? 0 : 1);
    });
  }

  test.describe('AC-29: a cap says when the free replies start again, in local time', () => {
    test.use({ timezoneId: 'Europe/Madrid', locale: 'en-GB' });
    const caps: [string, string, string][] = [
      ['app-day', '2027-01-15T00:00:00Z', 'The free replies are used up for now. They start again tomorrow at 1:00. You can use your own key.'],
      ['app-month', '2027-02-01T00:00:00Z', 'The free replies are used up for now. They start again on Monday, 1 February at 1:00. You can use your own key.'],
    ];
    for (const [scope, at, sentence] of caps)
      test(`a 429 of scope ${scope}`, async ({ page }) => {
        // The page's clock is fixed at Thursday 14 January 2027, 11:00 in Madrid; timers run as usual.
        await page.clock.setFixedTime(new Date('2027-01-14T10:00:00Z'));
        await standIns(page, () => ({ status: 429, json: { error: 'cap', resets_at: at } }));
        await open(page);
        await yourTurn(page);
        const before = await values(page);
        await suggest(page).click();
        await expect(page.locator('.ai-status')).toHaveText(sentence);
        expect(await values(page)).toEqual(before);
        void scope;
      });
  });

  test('AC-26 and S2-4: the served policy adds the two Cloudflare hosts to script-src, frame-src and connect-src, and the free flow runs under it with no violation', async ({ page }) => {
    await standIns(page, () => ({ status: 200, json: { replies: ['Under the policy'] } }));
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await open(page);
    const csp = (await page.request.get('/')).headers()['content-security-policy'];
    const d = Object.fromEntries(csp.split(';').map((x) => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    for (const k of ['script-src', 'frame-src', 'connect-src']) expect(d[k]).toEqual(expect.arrayContaining(['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']));
    expect(d['default-src']).toEqual(["'self'"]);
    await yourTurn(page);
    await suggest(page).click();
    await page.getByRole('button', { name: 'Use this one (reply 1)' }).click();
    await expect(page.locator('.pv canvas')).toHaveAttribute('aria-label', /Under the policy$/);
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  });

  test('AC-18 with free replies: at 375 px the choice and the replies fit, and every control is at least 44 by 44', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await standIns(page, () => ({ status: 200, json: { replies: ['One', 'Two', 'Three'] } }));
    await open(page);
    await yourTurn(page);
    await suggest(page).click();
    await expect(page.getByLabel('Reply 3', { exact: true })).toBeVisible();
    const small = await page.evaluate(() => {
      const out: string[] = [];
      for (const e of document.querySelectorAll<HTMLElement>('.ai button, .ai input, .ai textarea')) {
        if (e.closest('[hidden]') || e.offsetParent === null) continue;
        const target = e instanceof HTMLInputElement && (e.type === 'radio' || e.type === 'checkbox') ? (e.closest('label') as HTMLElement) : e;
        const r = target.getBoundingClientRect();
        if (r.width < 44 || r.height < 44) out.push(`${e.outerHTML.slice(0, 80)} ${r.width}x${r.height}`);
      }
      return out;
    });
    expect(small).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Each choice has an accessible name, in a group with a name.
    await expect(page.getByRole('group', { name: 'Replies from' })).toBeVisible();
  });

  // AC-32 in the switched-on build: the choice of where replies come from, the check's box and the free replies open.
  for (const theme of ['light', 'dark'] as const) {
    test(`AC-32 (${theme}): with free replies offered and their replies open, axe finds nothing serious or critical`, async ({ page }) => {
      await standIns(page, (n) => (n == 1 ? { status: 200, json: { replies: ['Free A', 'Free B', 'Free C'] } } : { status: 503, json: { error: 'off' } }));
      await page.emulateMedia({ colorScheme: theme });
      await open(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const found = async (where: string) => {
        const all = await axe(page);
        test.info().annotations.push({ type: `axe: ${where}`, description: all.length ? JSON.stringify(all) : 'no violation' });
        return serious(all);
      };
      expect(await found(`${theme}, free replies offered`)).toEqual([]);
      await yourTurn(page, 'hi there');
      await suggest(page).click();
      await expect(page.getByLabel('Reply 3', { exact: true })).toHaveValue('Free C');
      expect(await found(`${theme}, free replies open`)).toEqual([]);
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByText('Free replies are not switched on. You can use your own key.')).toBeVisible();
      expect(await found(`${theme}, AC-28's sentence`)).toEqual([]);
    });
  }
});

// @vitest-environment jsdom
// Free replies in the browser (AC-26, AC-28, AC-29, S2-3): the bot check with a stand-in for Cloudflare's widget, the
// request to /api/replies with a stand-in fetch, and the time in AC-29's sentence. Nothing here reaches Cloudflare or
// the function: the widget and fetch are fakes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotCheck, CHECK_ACTION, PLATFORM_SITE_KEY, REPLIES_PATH, SITE_KEY, TURNSTILE_SCRIPT, askFree, readFreeAnswer, readableTime, startsAgain, turnstileLoader, type TurnstileApi } from '../src/free';
import { replyInput } from '../src/replies';

const input = replyInput({ skin: 'code', m: [{ kind: 'me', text: 'fix it', time: '', reaction: '' }] }, 'terse');
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const settle = () => new Promise((r) => setTimeout(r, 0));

type Opts = Parameters<TurnstileApi['render']>[1];
/** A stand-in for window.turnstile: each render or reset gives a new token a moment later, or fails when told to. */
function fakeWidget(behaviour: { fail?: boolean; id?: string | null } = {}) {
  const rendered: { el: HTMLElement; opts: Opts }[] = [];
  let resets = 0;
  let n = 0;
  const issue = (opts: Opts) =>
    setTimeout(() => {
      if (behaviour.fail) opts['error-callback']?.();
      else opts.callback(`token-${++n}`);
    }, 0);
  const api: TurnstileApi = {
    render: (el, opts) => {
      rendered.push({ el, opts });
      if (behaviour.id === null) return null;
      issue(opts);
      return behaviour.id ?? 'w1';
    },
    reset: () => {
      resets++;
      issue(rendered[0].opts);
    },
  };
  return { api, rendered, resets: () => resets };
}

afterEach(() => vi.restoreAllMocks());

describe('S2-3: the bot check gives each request a token of its own', () => {
  it('renders the widget once in the box, with the public site key and the action "replies"; every later token comes from a reset', async () => {
    const w = fakeWidget();
    const box = document.createElement('div');
    const load = vi.fn(() => Promise.resolve(w.api));
    const check = new BotCheck(box, load);
    const a = await check.token(new AbortController().signal);
    const b = await check.token(new AbortController().signal);
    expect([a, b]).toEqual(['token-1', 'token-2']);
    expect(load).toHaveBeenCalledTimes(1);
    expect(w.rendered).toHaveLength(1);
    expect(w.resets()).toBe(1);
    expect(box.contains(w.rendered[0].el)).toBe(true);
    expect(w.rendered[0].opts).toMatchObject({ sitekey: PLATFORM_SITE_KEY, action: CHECK_ACTION, appearance: 'interaction-only', size: 'normal' });
    expect(CHECK_ACTION).toBe('replies');
    // Without VITE_TURNSTILE_SITE_KEY the platform's public key is used (S2-3).
    expect(SITE_KEY).toBe(PLATFORM_SITE_KEY);
  });

  it('a token that comes while nobody waits is dropped, never handed to the next request', async () => {
    const w = fakeWidget();
    const check = new BotCheck(document.createElement('div'), () => Promise.resolve(w.api), 'site-key');
    const ctrl = new AbortController();
    const first = check.token(ctrl.signal);
    await settle(); // the loader
    ctrl.abort();
    await expect(first).rejects.toThrow(/cancelled/);
    await settle(); // token-1 arrives with nobody waiting
    expect(await check.token(new AbortController().signal)).toBe('token-2');
  });

  it("the widget's own error, a widget that does not render and a script that does not load each fail the check", async () => {
    const failing = new BotCheck(document.createElement('div'), () => Promise.resolve(fakeWidget({ fail: true }).api));
    await expect(failing.token(new AbortController().signal)).rejects.toThrow(/did not go through/);
    const none = new BotCheck(document.createElement('div'), () => Promise.resolve(fakeWidget({ id: null }).api));
    await expect(none.token(new AbortController().signal)).rejects.toThrow(/did not go through/);
    const unloaded = new BotCheck(document.createElement('div'), () => Promise.reject(new Error('The check did not load.')));
    await expect(unloaded.token(new AbortController().signal)).rejects.toThrow(/did not load/);
  });

  it('a cancel before the widget is there asks for nothing', async () => {
    const w = fakeWidget();
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(new BotCheck(document.createElement('div'), () => Promise.resolve(w.api)).token(ctrl.signal)).rejects.toThrow(/cancelled/);
    expect(w.rendered).toHaveLength(0);
  });

  it('a second wait drops the first; a narrow box gets the compact widget; a blank token fails', async () => {
    const w = fakeWidget();
    const box = document.createElement('div');
    Object.defineProperty(box, 'clientWidth', { value: 200 });
    const check = new BotCheck(box, () => Promise.resolve(w.api));
    const first = check.token(new AbortController().signal);
    await settle();
    const second = check.token(new AbortController().signal);
    await expect(first).rejects.toThrow(/cancelled/);
    expect(await second).toMatch(/^token-/);
    expect(w.rendered[0].opts.size).toBe('compact');
    // The widget's timeout and a blank token.
    const blank: TurnstileApi = { render: (_el, o) => (setTimeout(() => o.callback(''), 0), 'w'), reset: () => {} };
    await expect(new BotCheck(document.createElement('div'), () => Promise.resolve(blank)).token(new AbortController().signal)).rejects.toThrow(/no token/);
    const timeout: TurnstileApi = { render: (_el, o) => (setTimeout(() => o['timeout-callback']?.(), 0), 'w'), reset: () => {} };
    await expect(new BotCheck(document.createElement('div'), () => Promise.resolve(timeout)).token(new AbortController().signal)).rejects.toThrow(/did not go through/);
  });
});

describe('AC-26: the bot check is loaded only when asked for, once', () => {
  it('adds Cloudflare\'s script on the first call only, and resolves with window.turnstile', async () => {
    const load = turnstileLoader(document);
    expect(document.querySelector('script')).toBeNull();
    const p = load();
    const q = load();
    const scripts = document.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0].src).toBe(TURNSTILE_SCRIPT);
    expect(TURNSTILE_SCRIPT).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    const api = fakeWidget().api;
    (window as unknown as { turnstile?: TurnstileApi }).turnstile = api;
    scripts[0].dispatchEvent(new Event('load'));
    expect(await p).toBe(api);
    expect(await q).toBe(api);
    // Once there, no script is added again.
    expect(await load()).toBe(api);
    delete (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    document.head.replaceChildren();
  });

  it('a script that fails to load, or starts without window.turnstile, fails; the next call tries again', async () => {
    const load = turnstileLoader(document);
    const p = load();
    document.querySelector('script')!.dispatchEvent(new Event('error'));
    await expect(p).rejects.toThrow(/did not load/);
    const q = load();
    expect(document.querySelectorAll('script')).toHaveLength(2);
    document.querySelectorAll('script')[1].dispatchEvent(new Event('load'));
    await expect(q).rejects.toThrow(/did not start/);
    document.head.replaceChildren();
  });
});

describe('AC-26: the request to /api/replies', () => {
  it('posts the look, the note, the messages and the token, and nothing else, to the page\'s own /api/replies', async () => {
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => json(200, { replies: ['One', ' Two ', '', 3, 'Four', 'Five'] }));
    const out = await askFree(input, new AbortController().signal, { check: { token: async () => 'tok-1' }, fetch: fetch as unknown as typeof globalThis.fetch });
    expect(out).toEqual({ kind: 'replies', replies: ['One', 'Two', 'Four'] });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(REPLIES_PATH);
    expect(REPLIES_PATH).toBe('/api/replies');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ look: 'code', note: 'terse', messages: [{ who: 'me', text: 'fix it' }], check: 'tok-1' });
  });

  it('S2-3: two requests in a row send two different tokens', async () => {
    const w = fakeWidget();
    const check = new BotCheck(document.createElement('div'), () => Promise.resolve(w.api));
    const bodies: unknown[] = [];
    const fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => (bodies.push(JSON.parse(String(init?.body))), json(200, { replies: ['x'] }))) as typeof globalThis.fetch;
    await askFree(input, new AbortController().signal, { check, fetch });
    await askFree(input, new AbortController().signal, { check, fetch });
    const tokens = bodies.map((b) => (b as { check: string }).check);
    expect(tokens).toEqual(['token-1', 'token-2']);
  });

  it('a failed check sends nothing; a cancel is quiet; a lost connection is its own failure', async () => {
    const fetch = vi.fn();
    expect(await askFree(input, new AbortController().signal, { check: { token: () => Promise.reject(new Error('no')) }, fetch })).toEqual({ kind: 'failed', why: 'check' });
    expect(fetch).not.toHaveBeenCalled();
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await askFree(input, ctrl.signal, { check: { token: () => Promise.reject(new Error('aborted')) }, fetch })).toEqual({ kind: 'failed', why: 'cancelled' });
    const late = new AbortController();
    expect(await askFree(input, late.signal, { check: { token: async () => (late.abort(), 't') }, fetch })).toEqual({ kind: 'failed', why: 'cancelled' });
    expect(fetch).not.toHaveBeenCalled();
    const lost = (() => Promise.reject(new TypeError('Failed to fetch'))) as unknown as typeof globalThis.fetch;
    expect(await askFree(input, new AbortController().signal, { check: { token: async () => 't' }, fetch: lost })).toEqual({ kind: 'failed', why: 'connection' });
    const during = new AbortController();
    const abortedFetch = (() => (during.abort(), Promise.reject(new DOMException('aborted', 'AbortError')))) as unknown as typeof globalThis.fetch;
    expect(await askFree(input, during.signal, { check: { token: async () => 't' }, fetch: abortedFetch })).toEqual({ kind: 'failed', why: 'cancelled' });
  });

  it('uses the browser\'s fetch when none is given', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(503, { error: 'off' }));
    expect(await askFree(input, new AbortController().signal, { check: { token: async () => 't' } })).toEqual({ kind: 'failed', why: 'off' });
    expect(spy).toHaveBeenCalledWith('/api/replies', expect.objectContaining({ method: 'POST' }));
  });
});

describe('AC-26 to AC-29: the function\'s answer as the page reads it', () => {
  const cases: [string, number, unknown, unknown][] = [
    ['replies', 200, { replies: ['a', 'b'] }, { kind: 'replies', replies: ['a', 'b'] }],
    ['a 200 without replies', 200, { replies: [] }, { kind: 'failed', why: 'unreadable' }],
    ['a 200 that is not JSON', 200, 'oops', { kind: 'failed', why: 'unreadable' }],
    ['a failed check (S2-3)', 403, { error: 'bot_check' }, { kind: 'failed', why: 'check' }],
    ['a cap with its time (AC-29)', 429, { error: 'cap', resets_at: '2027-01-02T00:00:00Z' }, { kind: 'failed', why: 'cap', resetsAt: '2027-01-02T00:00:00Z' }],
    ['a cap without a readable time', 429, { error: 'cap', resets_at: 'soon' }, { kind: 'failed', why: 'cap' }],
    ['switched off (AC-28)', 503, { error: 'off' }, { kind: 'failed', why: 'off' }],
    ['a 503 that is not JSON', 503, '<html>', { kind: 'failed', why: 'off' }],
    ['a function that is not there', 404, 'Not found', { kind: 'failed', why: 'off' }],
    ['a request the function refused', 400, { error: 'bad_request' }, { kind: 'failed', why: 'off' }],
    ['a 413', 413, { error: 'bad_request' }, { kind: 'failed', why: 'off' }],
    ['upstream (AC-26)', 502, { error: 'upstream' }, { kind: 'failed', why: 'other' }],
    ['an unreadable answer', 502, { error: 'unreadable' }, { kind: 'failed', why: 'unreadable' }],
    ['a declined request', 502, { error: 'refused' }, { kind: 'failed', why: 'declined' }],
    ['a host\'s own 502 page', 502, '<html>', { kind: 'failed', why: 'other' }],
    ['a 504', 504, '', { kind: 'failed', why: 'other' }],
  ];
  for (const [name, status, body, out] of cases)
    it(name, () => {
      expect(readFreeAnswer(status, typeof body == 'string' ? body : JSON.stringify(body))).toEqual(out);
    });

  it('never uses the own key\'s sentences for a refused key, a limit, a 404 or another 4xx (AC-26)', () => {
    for (let status = 400; status < 600; status++) {
      const out = readFreeAnswer(status, JSON.stringify({ error: 'x' }));
      expect(['key', 'limit', 'model', 'refused']).not.toContain(out.kind == 'failed' ? out.why : '');
    }
  });

  it('a reply is cut to fit a message box, without splitting an emoji', () => {
    const out = readFreeAnswer(200, JSON.stringify({ replies: ['😂'.repeat(1500)] }));
    expect(out.kind == 'replies' && out.replies[0]).toBe('😂'.repeat(1000));
  });

  it('readableTime takes an ISO time with a zone only', () => {
    expect(readableTime('2027-01-02T00:00:00Z')).toBe(true);
    expect(readableTime('2027-01-02T00:00:00.000+01:00')).toBe(true);
    expect(readableTime('2027-01-02')).toBe(false);
    expect(readableTime('2027-13-45T99:99:00Z')).toBe(false);
    expect(readableTime(12)).toBe(false);
  });
});

describe('AC-29: when the free replies start again, in local time, naming the day when it is not today', () => {
  const now = new Date('2027-01-14T10:00:00Z'); // a Thursday
  const madrid = { timeZone: 'Europe/Madrid', locale: 'en-GB' };
  it('today, tomorrow, later this week and later still', () => {
    expect(startsAgain(new Date('2027-01-14T18:00:00Z'), now, madrid)).toBe('at 19:00');
    expect(startsAgain(new Date('2027-01-15T00:00:00Z'), now, madrid)).toBe('tomorrow at 1:00');
    // app-week: the next ISO week starts on Monday 00:00 UTC.
    expect(startsAgain(new Date('2027-01-18T00:00:00Z'), now, madrid)).toBe('on Monday at 1:00');
    // app-month: the first of next month.
    expect(startsAgain(new Date('2027-02-01T00:00:00Z'), now, madrid)).toBe('on Monday, 1 February at 1:00');
  });
  it('in another zone and on a 12-hour clock; the same instant can be today there', () => {
    const la = { timeZone: 'America/Los_Angeles', locale: 'en-US' };
    expect(startsAgain(new Date('2027-01-15T00:00:00Z'), now, la)).toBe('at 4:00 PM');
    expect(startsAgain(new Date('2027-02-01T00:00:00Z'), now, la)).toBe('on Sunday, 31 January at 4:00 PM');
  });
  it('counts calendar days across a clock change', () => {
    // Europe/Madrid moves to summer time on 28 March 2027; the next day is still "tomorrow".
    const before = new Date('2027-03-27T23:30:00Z'); // 00:30 on the 28th, before the change; 23 hours later is the 29th
    expect(startsAgain(new Date('2027-03-28T22:30:00Z'), before, madrid)).toBe('tomorrow at 0:30');
  });
});

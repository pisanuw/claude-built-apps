// The function /api/replies (AC-27, AC-28, AC-29; SPEC section 6, the contract), with stand-ins for Cloudflare's
// siteverify and for the gateway: no request leaves the test, and the keys are made-up strings.
import { readFileSync, existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TOKENS, MODEL, requestBody } from '../src/replies';
import {
  ANON_KEY,
  APP,
  APP_KEY_HEADER,
  BODY_MAX,
  CHECK_HOSTNAME,
  GATEWAY_URL,
  SITEVERIFY_URL,
  fromGateway,
  handle,
  parseRequest,
  route,
  type Env,
  type Req,
} from '../src/server/replies';

const ENV: Env = { MADE_UP_CHAT_APP_KEY: 'made-up-app-key-for-tests-0000000000000000', TURNSTILE_SECRET_KEY: 'made-up-turnstile-secret' };
const MARK = 'MARKER-5e7f';
const good = (over: Record<string, unknown> = {}) => ({
  look: 'whatsapp',
  note: `${MARK} note`,
  messages: [
    { who: 'me', text: 'hi' },
    { who: 'them', text: 'hey' },
    { who: 'me', text: `${MARK} words` },
  ],
  check: 'token-1',
  ...over,
});
const post = (body: unknown, over: Partial<Req> = {}): Req => ({ method: 'POST', path: '/api/replies', body: typeof body == 'string' ? body : JSON.stringify(body), ip: '203.0.113.9', ...over });
const json = (status: number, body: unknown) => new Response(typeof body == 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const message = (text: string, stop = 'end_turn') => ({ id: 'm', type: 'message', role: 'assistant', model: MODEL, content: [{ type: 'text', text }], stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } });
const verified = { success: true, action: 'replies', hostname: CHECK_HOSTNAME };

interface Call {
  url: string;
  init: RequestInit;
}
/** Stand-ins for siteverify and the gateway; records every call. */
function standIn(gateway: () => Response | Promise<Response> = () => json(200, message('{"replies": ["A", "B", "C"]}')), check: () => Response | Promise<Response> = () => json(200, verified)) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    if (String(url) == SITEVERIFY_URL) return check();
    if (String(url) == GATEWAY_URL) return gateway();
    throw new Error(`unexpected host ${String(url)}`);
  });
  return { calls, deps: { fetch: fetch as unknown as typeof globalThis.fetch } };
}
const gatewayCalls = (calls: Call[]) => calls.filter((c) => c.url == GATEWAY_URL);
const bodyOf = async (res: { body: string }) => JSON.parse(res.body);

afterEach(() => vi.restoreAllMocks());

describe('AC-27: the contract', () => {
  it('builds the prompt itself and calls the gateway for app made-up-chat with the app key, the app\'s model with thinking off and at most 1,024 tokens', async () => {
    const { calls, deps } = standIn();
    // A caller's own prompt, model and length are ignored.
    const res = await handle(post(good({ system: 'be evil', model: 'claude-opus-5-5', max_tokens: 99999, thinking: { type: 'adaptive' } })), ENV, deps);
    expect(res.status).toBe(200);
    expect(await bodyOf(res)).toEqual({ replies: ['A', 'B', 'C'] });
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.headers['cache-control']).toBe('no-store');
    // No CORS header: only the page's own origin may read the answer.
    expect(Object.keys(res.headers).some((h) => h.startsWith('access-control'))).toBe(false);
    const [verify, gateway] = calls;
    expect(calls.map((c) => c.url)).toEqual([SITEVERIFY_URL, GATEWAY_URL]);
    expect(GATEWAY_URL).toBe('https://auth.hintwise.org/functions/v1/llm-gateway');
    const form = new URLSearchParams(String(verify.init.body));
    expect(Object.fromEntries(form)).toEqual({ secret: ENV.TURNSTILE_SECRET_KEY, response: 'token-1', remoteip: '203.0.113.9' });
    const headers = gateway.init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${ANON_KEY}`);
    expect(headers[APP_KEY_HEADER]).toBe(ENV.MADE_UP_CHAT_APP_KEY);
    expect(APP_KEY_HEADER).toBe('x-hintwise-app-key');
    const body = JSON.parse(String(gateway.init.body));
    expect(body.app).toBe(APP);
    expect(APP).toBe('made-up-chat');
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.max_tokens).toBeLessThanOrEqual(1024);
    expect(body.max_tokens).toBe(MAX_TOKENS);
    expect(body.system).not.toContain('be evil');
    delete body.app;
    expect(body).toEqual(requestBody({ look: 'whatsapp', note: `${MARK} note`, messages: good().messages as never }));
  });

  it('the anon key and the gateway address are the platform\'s public values', () => {
    const file = '../platform/supabase.json';
    if (!existsSync(file)) return; // the app's mirror has no platform/
    const platform = JSON.parse(readFileSync(file, 'utf8')) as { url: string; anonKey: string };
    expect(ANON_KEY).toBe(platform.anonKey);
    expect(GATEWAY_URL).toBe(`${platform.url}/functions/v1/llm-gateway`);
    const anon = readFileSync('../platform/src/gateway/anon.ts', 'utf8');
    expect(anon).toContain(`ANON_HEADER = '${APP_KEY_HEADER}'`);
  });

  it('answers /api/health for the deploy\'s check, and 404 for any other path', async () => {
    const { calls, deps } = standIn();
    const health = await handle({ method: 'GET', path: '/api/health', body: null }, {}, deps);
    expect([health.status, await bodyOf(health)]).toEqual([200, { status: 'ok' }]);
    expect((await handle({ method: 'GET', path: '/.netlify/functions/api/health', body: null }, {}, deps)).status).toBe(200);
    expect((await handle({ method: 'POST', path: '/api/other', body: '{}' }, ENV, deps)).status).toBe(404);
    expect(calls).toHaveLength(0);
    expect(route('/.netlify/functions/api/replies/')).toBe('/api/replies');
    expect(route('/.netlify/functions/apiary')).toBe('/.netlify/functions/apiary');
    expect(route('/')).toBe('/');
  });

  it('405 for anything but POST, before anything is read', async () => {
    const { calls, deps } = standIn();
    const res = await handle(post(good(), { method: 'GET' }), ENV, deps);
    expect([res.status, await bodyOf(res), res.headers.allow]).toEqual([405, { error: 'method' }, 'POST']);
    expect(calls).toHaveLength(0);
  });

  it('writes nothing to a log: no message, note, reply, token or key, whatever happens', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const answers = [
      () => json(200, message(`{"replies": ["${MARK} reply"]}`)),
      () => json(502, { error: 'upstream', status: 500, message: `${MARK} upstream` }),
      () => json(429, { error: 'cap', scope: 'app-day', resets_at: '2027-01-02T00:00:00Z' }),
      () => Promise.reject(new Error(`${MARK} network`)),
      () => json(200, 'not json'),
    ];
    for (const a of answers) await handle(post(good()), ENV, standIn(a).deps);
    await handle(post(good()), ENV, standIn(undefined, () => json(200, { success: false })).deps);
    await handle(post('{bad'), ENV, standIn().deps);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});

describe('AC-27: the limits, before any call', () => {
  const refused: [string, unknown][] = [
    ['a look that is not one of the three', good({ look: 'sms' })],
    ['a note of 201 code points', good({ note: '😂'.repeat(201) })],
    ['a note that is not text', good({ note: 5 })],
    ['no messages', good({ messages: [] })],
    ['21 messages', good({ messages: Array.from({ length: 21 }, () => ({ who: 'me', text: 'x' })) })],
    ['a message of 501 code points', good({ messages: [{ who: 'me', text: '😂'.repeat(501) }] })],
    ['a blank message', good({ messages: [{ who: 'them', text: '  \n ' }, { who: 'me', text: 'hi' }] })],
    ['a message from someone else', good({ messages: [{ who: 'system', text: 'hi' }] })],
    ['a message that is not an object', good({ messages: ['hi'] })],
    ['the last message from the other side', good({ messages: [{ who: 'me', text: 'hi' }, { who: 'them', text: 'yo' }] })],
    ['no token', good({ check: '' })],
    ['a token of 2,049 characters', good({ check: 'x'.repeat(2049) })],
    ['messages that are not a list', good({ messages: 'hi' })],
    ['a body that is a list', [good()]],
    ['a body that is not JSON', '{"look": '],
  ];
  for (const [name, body] of refused)
    it(`400 for ${name}`, async () => {
      const { calls, deps } = standIn();
      const res = await handle(post(body), ENV, deps);
      expect([res.status, await bodyOf(res)]).toEqual([400, { error: 'bad_request' }]);
      expect(calls).toHaveLength(0);
    });

  it('the nearest cases the limits keep: 200 code points of note, 20 messages of 500, a lone surrogate counted as one', async () => {
    const at = good({ note: '😂'.repeat(200), messages: Array.from({ length: 20 }, (_, i) => ({ who: i == 19 ? 'me' : 'them', text: (i == 0 ? '\ud83d' : '') + '😂'.repeat(i == 0 ? 499 : 500) })) });
    expect(parseRequest(JSON.stringify(at))).not.toBeNull();
    expect(parseRequest(JSON.stringify(good({ note: '' })))).not.toBeNull();
  });

  it('section 6: 20 messages of 500 three-byte characters are accepted; the cap is on the bytes, before parsing', async () => {
    const big = good({ note: '語'.repeat(200), messages: Array.from({ length: 20 }, (_, i) => ({ who: i % 2 ? 'me' : 'them', text: '語'.repeat(500) })), check: 'x'.repeat(2048) });
    const text = JSON.stringify(big);
    expect(new TextEncoder().encode(text).length).toBeGreaterThan(30_000);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(BODY_MAX);
    const { deps } = standIn();
    expect((await handle(post(text), ENV, deps)).status).toBe(200);
    // Four-byte characters: 20 of 500 with the note and the longest token still fit.
    const four = JSON.stringify(good({ note: '😂'.repeat(200), messages: Array.from({ length: 20 }, (_, i) => ({ who: i % 2 ? 'me' : 'them', text: '😂'.repeat(500) })), check: 'x'.repeat(2048) }));
    expect(new TextEncoder().encode(four).length).toBeLessThanOrEqual(BODY_MAX);
    expect((await handle(post(four), ENV, standIn().deps)).status).toBe(200);
  });

  it('413 for a body over 64,000 bytes, by units or by bytes, and for a body too large to hand over; nothing is parsed or called', async () => {
    const parse = vi.spyOn(JSON, 'parse');
    const { calls, deps } = standIn();
    const units = await handle(post('x'.repeat(BODY_MAX + 1)), ENV, deps);
    const bytes = await handle(post('語'.repeat(21_334)), ENV, deps);
    const flagged = await handle({ ...post(good()), body: null, tooLarge: true }, ENV, deps);
    for (const r of [units, bytes, flagged]) expect([r.status, r.body]).toEqual([413, '{"error":"bad_request"}']);
    expect(parse).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    // At the cap exactly, it is parsed (and refused as not JSON).
    expect((await handle(post(' '.repeat(BODY_MAX)), ENV, deps)).status).toBe(400);
  });

  it('parsing is linear: a body at the cap of nested or repeated text is refused quickly', async () => {
    const { deps } = standIn();
    const deep = '['.repeat(BODY_MAX);
    const start = performance.now();
    expect((await handle(post(deep), ENV, deps)).status).toBe(400);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('AC-27: the bot check, before any gateway call', () => {
  const failures: [string, () => Response | Promise<Response>][] = [
    ['not successful (a used or expired token)', () => json(200, { success: false, 'error-codes': ['timeout-or-duplicate'] })],
    ['solved with another action', () => json(200, { ...verified, action: 'sign-in' })],
    ['solved on another hostname', () => json(200, { ...verified, hostname: 'share-a-deck.hintwise.org' })],
    ['solved on a name that only ends like it', () => json(200, { ...verified, hostname: `evil${CHECK_HOSTNAME}` })],
    ['siteverify answering 500', () => json(500, {})],
    ['siteverify answering something that is not JSON', () => json(200, 'nope')],
    ['siteverify unreachable', () => Promise.reject(new TypeError('fetch failed'))],
  ];
  for (const [name, check] of failures)
    it(`403 when the check is ${name}`, async () => {
      const { calls, deps } = standIn(undefined, check);
      const res = await handle(post(good()), ENV, deps);
      expect([res.status, await bodyOf(res)]).toEqual([403, { error: 'bot_check' }]);
      expect(gatewayCalls(calls)).toHaveLength(0);
    });

  it('the nearest right case: success, the action "replies" and this hostname pass; without an address none is sent', async () => {
    const { calls, deps } = standIn();
    expect((await handle(post(good(), { ip: null }), ENV, deps)).status).toBe(200);
    expect(new URLSearchParams(String(calls[0].init.body)).has('remoteip')).toBe(false);
  });

  it('each token is checked once: two requests with the same token make two checks, and Cloudflare refuses the second', async () => {
    let n = 0;
    const { calls, deps } = standIn(undefined, () => json(200, ++n == 1 ? verified : { success: false, 'error-codes': ['timeout-or-duplicate'] }));
    expect((await handle(post(good()), ENV, deps)).status).toBe(200);
    expect((await handle(post(good()), ENV, deps)).status).toBe(403);
    expect(calls.filter((c) => c.url == SITEVERIFY_URL)).toHaveLength(2);
    expect(gatewayCalls(calls)).toHaveLength(1);
  });
});

describe('AC-28: switched off', () => {
  const off: [string, Env][] = [
    ['without the app key', { TURNSTILE_SECRET_KEY: ENV.TURNSTILE_SECRET_KEY }],
    ['without the bot-check secret', { MADE_UP_CHAT_APP_KEY: ENV.MADE_UP_CHAT_APP_KEY }],
    ['with neither', {}],
    ['with blank values', { MADE_UP_CHAT_APP_KEY: ' ', TURNSTILE_SECRET_KEY: '' }],
  ];
  for (const [name, env] of off)
    it(`503 ${name}, and nothing is read or called`, async () => {
      const { calls, deps } = standIn();
      const res = await handle(post(good()), env, deps);
      expect([res.status, await bodyOf(res)]).toEqual([503, { error: 'off' }]);
      expect(calls).toHaveLength(0);
    });

  const refusals: [string, () => Response][] = [
    ['the row absent or off (403 app)', () => json(403, { error: 'app', message: 'App "made-up-chat" is not enabled for the HintWise key.' })],
    ['an app-key-only refusal (403 app)', () => json(403, { error: 'app', message: 'answers only its own server' })],
    ['a wrong app key (401)', () => json(401, { error: 'auth', anonymous: true, message: 'The app key is not valid' })],
    ['a model not allowed (400 request)', () => json(400, { error: 'request', message: 'model not allowed' })],
    ['a gateway address that is not there (404)', () => json(404, 'Not found')],
    ['an upstream 404 (the model, CR-6)', () => json(502, { error: 'upstream', name: 'NotFoundError', status: 404, message: 'model not found' })],
    ['an upstream 400 (CR-6)', () => json(502, { error: 'upstream', name: 'BadRequestError', status: 400, message: 'invalid request' })],
    ['an upstream 401 on the owner\'s key', () => json(502, { error: 'upstream', name: 'AuthenticationError', status: 401, message: 'invalid key' })],
  ];
  for (const [name, gateway] of refusals)
    it(`503 when the gateway refuses: ${name}`, async () => {
      const res = await handle(post(good()), ENV, standIn(gateway).deps);
      expect([res.status, await bodyOf(res)]).toEqual([503, { error: 'off' }]);
    });
});

describe('AC-29 and section 6: the gateway\'s other answers', () => {
  it('a cap of scope app-day and one of app-month: 429 with the time it resets', async () => {
    for (const [scope, at] of [['app-day', '2027-01-02T00:00:00Z'], ['app-month', '2027-02-01T00:00:00.000Z']]) {
      const res = await handle(post(good()), ENV, standIn(() => json(429, { error: 'cap', scope, resets_at: at, message: 'cap' })).deps);
      expect([res.status, await bodyOf(res)]).toEqual([429, { error: 'cap', resets_at: at }]);
    }
    const odd = await handle(post(good()), ENV, standIn(() => json(429, { error: 'cap', resets_at: 'tomorrow' })).deps);
    expect(await bodyOf(odd)).toEqual({ error: 'cap' });
  });

  const retry: [string, () => Response | Promise<Response>][] = [
    ['an upstream 529', () => json(502, { error: 'upstream', name: 'OverloadedError', status: 529, message: 'Overloaded' })],
    ['an upstream 500', () => json(502, { error: 'upstream', status: 500 })],
    ['an upstream 429 (the owner\'s key is busy)', () => json(502, { error: 'upstream', status: 429 })],
    ['an upstream 408', () => json(502, { error: 'upstream', status: 408 })],
    ['an upstream 409', () => json(502, { error: 'upstream', status: 409 })],
    ['an upstream failure with no status', () => json(502, { error: 'upstream', name: 'APIConnectionError' })],
    ['the gateway\'s own 500', () => json(500, { error: 'database' })],
    ['a 504 from the gateway\'s host', () => json(504, '<html>')],
    ['no answer at all', () => Promise.reject(new TypeError('fetch failed'))],
    ['an answer cut short', () => ({ status: 200, text: () => Promise.reject(new Error('terminated')) }) as unknown as Response],
  ];
  for (const [name, gateway] of retry)
    it(`502 upstream for ${name}`, async () => {
      const res = await handle(post(good()), ENV, standIn(gateway).deps);
      expect([res.status, await bodyOf(res)]).toEqual([502, { error: 'upstream' }]);
    });

  it('R3.1-2: content blocks that are not objects make the answer unreadable; handle() does not throw', async () => {
    for (const content of [[null], [1], ['text'], [null, { type: 'text', text: '{"replies":["x"]}' }]]) {
      const res = await handle(post(good()), ENV, standIn(() => json(200, { ...message(''), content })).deps);
      const ok = content.length == 2;
      // The last form: the good block after a null one is still read (the nearest right case).
      expect([res.status, await bodyOf(res)]).toEqual(ok ? [200, { replies: ['x'] }] : [502, { error: 'unreadable' }]);
    }
    expect(() => fromGateway(200, '{"content":[null]}')).not.toThrow();
  });

  it('a refusal is 502 refused; an answer without usable replies is 502 unreadable', async () => {
    const refusal = await handle(post(good()), ENV, standIn(() => json(200, message('', 'refusal'))).deps);
    expect([refusal.status, await bodyOf(refusal)]).toEqual([502, { error: 'refused' }]);
    for (const a of [() => json(200, message('Sure, here you go')), () => json(200, 'nope'), () => json(200, { content: null }), () => json(200, 'x'.repeat(1_000_001))]) {
      const res = await handle(post(good()), ENV, standIn(a).deps);
      expect([res.status, await bodyOf(res)]).toEqual([502, { error: 'unreadable' }]);
    }
  });

  it('fromGateway reads a 200 that is JSON but not an object as unreadable', () => {
    expect(fromGateway(200, '42').status).toBe(502);
    expect(fromGateway(200, 'null').body).toBe('{"error":"unreadable"}');
  });

  it('the two calls share a time budget under Netlify\'s 10 seconds', async () => {
    const signals: AbortSignal[] = [];
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      signals.push(init!.signal!);
      return String(url) == SITEVERIFY_URL ? json(200, verified) : json(200, message('{"replies":["x"]}'));
    });
    let t = 0;
    const res = await handle(post(good()), ENV, { fetch: fetch as unknown as typeof globalThis.fetch, now: () => (t += 3000) });
    expect(res.status).toBe(200);
    expect(signals).toHaveLength(2);
    expect(signals.every((s) => s instanceof AbortSignal && !s.aborted)).toBe(true);
  });
});

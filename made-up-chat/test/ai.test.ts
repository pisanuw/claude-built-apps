// The own-key path (AC-21, AC-22, AC-24) with the real Anthropic library and a stand-in fetch: no request leaves the
// test and no real key is used.
import * as Sdk from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { KEY_MAX, KEY_STORAGE, askOwnKey, browserStorage, classify, cleanKey, forgetKey, isMemoryStorage, keepKey, readKey, type OwnKeyDeps } from '../src/ai';
import { replyInput, requestBody } from '../src/replies';

const KEY = 'sk-ant-test-not-a-real-key';
const input = replyInput({ skin: 'web', m: [{ kind: 'me', text: 'hi', time: '', reaction: '' }] }, 'dry');

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const message = (text: string, stop = 'end_turn') => ({
  id: 'msg',
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-5-5',
  content: [{ type: 'text', text }],
  stop_reason: stop,
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});
const apiError = (status: number, type: string, msg: string) => json(status, { type: 'error', error: { type, message: msg } });

interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}
function standIn(answer: () => Response | Promise<Response>): { seen: Seen[]; deps: OwnKeyDeps } {
  const seen: Seen[] = [];
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(url), method: init?.method ?? 'GET', headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return answer();
  });
  return { seen, deps: { fetch: fetch as unknown as typeof globalThis.fetch, maxRetries: 0, loadSdk: () => Promise.resolve(Sdk) } };
}

describe('AC-22: the request', () => {
  it('goes to api.anthropic.com only, with the key, the browser flag and exactly the shared body', async () => {
    const { seen, deps } = standIn(() => json(200, message('{"replies": ["One", "Two", "Three"]}')));
    const out = await askOwnKey(KEY, input, new AbortController().signal, deps);
    expect(out).toEqual({ kind: 'replies', replies: ['One', 'Two', 'Three'] });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(seen[0].method).toBe('POST');
    // D-39: the key goes in the library's `apiKey` option, which library 1.25 sends as a bearer token with API version
    // 2026-10-21; Anthropic's API takes an API key in either header.
    expect(seen[0].headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(seen[0].headers.get('x-api-key')).toBeNull();
    expect(seen[0].headers.get('anthropic-version')).toBe('2026-10-21');
    expect(seen[0].headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(seen[0].body).toEqual(requestBody(input));
  });

  it('D-39: passes the visitor\'s key as the library\'s apiKey (an API key), never as authToken (an OAuth token)', async () => {
    const options: Record<string, unknown>[] = [];
    class Spy extends Sdk.default {
      constructor(o: ConstructorParameters<typeof Sdk.default>[0]) {
        options.push({ ...o });
        super(o);
      }
    }
    const { deps } = standIn(() => json(200, message('{"replies": ["x"]}')));
    await askOwnKey(KEY, input, new AbortController().signal, { ...deps, loadSdk: () => Promise.resolve({ ...Sdk, default: Spy }) });
    expect(options).toHaveLength(1);
    expect(options[0].apiKey).toBe(KEY);
    expect(options[0].authToken).toBeUndefined();
    expect(options[0].dangerouslyAllowBrowser).toBe(true);
    expect(options[0].baseURL).toBeUndefined();
  });

  it('loads the library with import() when no loader is given', async () => {
    const { seen, deps } = standIn(() => json(200, message('{"replies": ["x"]}')));
    const out = await askOwnKey(KEY, input, new AbortController().signal, { fetch: deps.fetch, maxRetries: 0 });
    expect(out).toEqual({ kind: 'replies', replies: ['x'] });
    expect(seen).toHaveLength(1);
  });
});

describe('AC-24: each failure has its own kind, and a cancel is quiet', () => {
  const cases: [string, () => Response, string][] = [
    ['401', () => apiError(401, 'authentication_error', 'invalid x-api-key'), 'key'],
    ['403', () => apiError(403, 'permission_error', 'no'), 'key'],
    ['429', () => apiError(429, 'rate_limit_error', 'slow down'), 'limit'],
    ['402', () => apiError(402, 'billing_error', 'pay'), 'limit'],
    ['400 credit', () => apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'), 'limit'],
    // CR-6: a 404 and any other 4xx but 408 and 409 come back the same on every try.
    ['404', () => apiError(404, 'not_found_error', 'model: claude-haiku-5-5'), 'model'],
    ['400 other', () => apiError(400, 'invalid_request_error', 'messages: field required'), 'refused'],
    ['413', () => apiError(413, 'request_too_large', 'Request exceeds the maximum allowed number of bytes.'), 'refused'],
    ['422', () => apiError(422, 'invalid_request_error', 'unprocessable'), 'refused'],
    // The nearest cases the old code got right: a retry may pass these.
    ['408', () => apiError(408, 'timeout_error', 'timed out'), 'other'],
    ['409', () => apiError(409, 'conflict_error', 'conflict'), 'other'],
    ['500', () => apiError(500, 'api_error', 'oops'), 'other'],
    ['529', () => apiError(529, 'overloaded_error', 'Overloaded'), 'other'],
    ['unreadable', () => json(200, message('Sure!')), 'unreadable'],
    // R3.1-2: content blocks that are not objects, on the own-key path too.
    ['unreadable, a null block', () => json(200, { ...message(''), content: [null] }), 'unreadable'],
    ['unreadable, a number block', () => json(200, { ...message(''), content: [1] }), 'unreadable'],
    ['refusal', () => json(200, message('', 'refusal')), 'declined'],
  ];
  for (const [name, answer, why] of cases) {
    it(name, async () => {
      const { deps } = standIn(answer);
      expect(await askOwnKey(KEY, input, new AbortController().signal, deps)).toEqual({ kind: 'failed', why });
    });
  }

  it('a lost connection', async () => {
    const { deps } = standIn(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await askOwnKey(KEY, input, new AbortController().signal, deps)).toEqual({ kind: 'failed', why: 'connection' });
  });

  it('the library that does not load is a lost connection, or a cancel when cancelled', async () => {
    const ctrl = new AbortController();
    const fail = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
    expect(await askOwnKey(KEY, input, ctrl.signal, { loadSdk: fail })).toEqual({ kind: 'failed', why: 'connection' });
    ctrl.abort();
    expect(await askOwnKey(KEY, input, ctrl.signal, { loadSdk: fail })).toEqual({ kind: 'failed', why: 'cancelled' });
  });

  it('a cancel while the library loads sends nothing', async () => {
    const ctrl = new AbortController();
    const { seen, deps } = standIn(() => json(200, message('{"replies": ["x"]}')));
    const out = askOwnKey(KEY, input, ctrl.signal, { ...deps, loadSdk: () => Promise.resolve().then(() => (ctrl.abort(), Sdk)) });
    expect(await out).toEqual({ kind: 'failed', why: 'cancelled' });
    expect(seen).toHaveLength(0);
  });

  it('a cancel during the request', async () => {
    const ctrl = new AbortController();
    const { deps } = standIn(
      () =>
        new Promise<Response>((_, reject) => {
          ctrl.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const out = askOwnKey(KEY, input, ctrl.signal, deps);
    await new Promise((r) => setTimeout(r, 0));
    ctrl.abort();
    expect(await out).toEqual({ kind: 'failed', why: 'cancelled' });
  });

  it('classify: the library\'s own classes, and anything else is "other"', () => {
    expect(classify(new Sdk.APIUserAbortError(), Sdk)).toBe('cancelled');
    expect(classify(new Sdk.APIConnectionTimeoutError(), Sdk)).toBe('connection');
    expect(classify(new Error('x'), Sdk)).toBe('other');
    // CR-6 by status, for a class the library has no name for (another form of the same input).
    expect(classify(new Sdk.APIError(418, undefined, 'teapot', undefined), Sdk)).toBe('refused');
    expect(classify(new Sdk.APIError(404, undefined, 'gone', undefined), Sdk)).toBe('model');
    expect(classify(new Sdk.APIError(599, undefined, 'odd', undefined), Sdk)).toBe('other');
    const aborted = new AbortController();
    aborted.abort();
    expect(classify(new Error('x'), Sdk, aborted.signal)).toBe('cancelled');
  });
});

describe('AC-21: the kept key', () => {
  it('is kept under hintwise.anthropicKey, trimmed, until forgotten', () => {
    localStorageLike.clear();
    expect(readKey(localStorageLike)).toBeNull();
    expect(keepKey(localStorageLike, `  ${KEY} `)).toBe(true);
    expect(localStorageLike.getItem(KEY_STORAGE)).toBe(KEY);
    expect(readKey(localStorageLike)).toBe(KEY);
    forgetKey(localStorageLike);
    expect(readKey(localStorageLike)).toBeNull();
    localStorageLike.setItem(KEY_STORAGE, '   ');
    expect(readKey(localStorageLike)).toBeNull();
  });

  it('a browser that refuses storage keeps nothing and does not throw', () => {
    const refusing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    } as unknown as Storage;
    expect(readKey(refusing)).toBeNull();
    expect(keepKey(refusing, KEY)).toBe(false);
    expect(() => forgetKey(refusing)).not.toThrow();
  });
});

describe('R2.1-4: a pasted key as it is sent', () => {
  it('takes off spaces and quotes around it', () => {
    expect(cleanKey(`  ${KEY}\n`)).toBe(KEY);
    expect(cleanKey(`${KEY}’`)).toBe(KEY);
    expect(cleanKey(`“${KEY}”`)).toBe(KEY);
    expect(cleanKey(`"${KEY}"`)).toBe(KEY);
    expect(cleanKey(`\u200b${KEY}\u200b\ufeff`)).toBe(KEY);
    expect(cleanKey(`« ${KEY}\u00a0»`)).toBe(KEY);
  });
  it('refuses a character no key has, which a header cannot carry, and an empty key', () => {
    expect(cleanKey(`sk-ant-\u200btest`)).toBeNull();
    expect(cleanKey(`sk-ant-test…`)).toBeNull();
    expect(cleanKey(`sk-ant te`)).toBeNull();
    expect(cleanKey('“”')).toBeNull();
    expect(cleanKey('   ')).toBeNull();
  });
  it('takes off every zero-width character the browser trims at either end (review-m2-r3, test gap)', () => {
    for (const z of ['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff']) expect(cleanKey(`${z}${KEY}${z}`), JSON.stringify(z)).toBe(KEY);
  });
  // D-54 (review-m2-r3's note): the old end-anchored pattern took 1.3 s for 50,000 spaces inside a value. The check is
  // now linear: ten times the input takes about ten times as long, not a hundred (two sizes compared, no clock limit).
  it('D-54: its time grows with the length only, for a long run of spaces or quotes inside the value', () => {
    const inside = (n: number, c: string) => `sk-${c.repeat(n)}x`;
    const time = (text: string) => {
      let best = Infinity;
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        cleanKey(text);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    for (const c of [' ', '"', '\u200b']) {
      // A quote inside is printable, so it stays part of the key; a space or a zero-width character is refused.
      expect(cleanKey(inside(10, c))).toBe(c == '"' ? inside(10, c) : null);
      time(inside(20_000, c));
      const small = time(inside(20_000, c));
      const large = time(inside(200_000, c));
      expect(large / Math.max(small, 0.05), `${JSON.stringify(c)}: ${small} ms, then ${large} ms`).toBeLessThan(40);
    }
  });
  it('D-54: the key field takes at most KEY_MAX characters, well above a real key', () => {
    expect(KEY_MAX).toBeGreaterThanOrEqual(4 * 108);
    expect(cleanKey('k'.repeat(KEY_MAX))).toBe('k'.repeat(KEY_MAX));
  });
});

describe('browserStorage', () => {
  it('is the browser\'s localStorage when it is there', () => {
    expect(browserStorage({ localStorage: localStorageLike })).toBe(localStorageLike);
    expect(isMemoryStorage(localStorageLike)).toBe(false);
  });
  it('falls back to a store in memory when the browser refuses it', () => {
    const win = Object.defineProperty({}, 'localStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    }) as { localStorage: Storage };
    const s = browserStorage(win);
    expect(isMemoryStorage(s)).toBe(true);
    expect(keepKey(s, KEY)).toBe(true);
    expect(readKey(s)).toBe(KEY);
    expect(s.length).toBe(1);
    expect(s.key(0)).toBe(KEY_STORAGE);
    expect(s.key(1)).toBeNull();
    forgetKey(s);
    expect(readKey(s)).toBeNull();
    s.setItem('a', 'b');
    s.clear();
    expect(s.length).toBe(0);
  });
});

const localStorageLike: Storage = (() => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
})();

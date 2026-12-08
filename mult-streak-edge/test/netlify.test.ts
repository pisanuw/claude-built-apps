import { describe, it, expect } from 'vitest';
import { getStore } from '@netlify/blobs';
import { loadConfig } from '../src/config.js';
import { DIGEST_EVERY_MS } from '../src/email.js';
import { MINUTE, SETTLE_MS } from '../src/blobs.js';
import {
  blobsConsistency,
  boundedFetch,
  digestEmailer,
  idempotencyKey,
  scheduledDigest,
  SEND_TIMEOUT_MS,
  STORE_REQUEST_MS,
  STORE_UNTIL_MS,
  WRITE_MS,
} from '../src/netlify.js';
import { FakeBlobs, id } from './fake-blobs.js';

const T0 = Date.UTC(2026, 11, 7, 12, 0, 0);
const env = { RESEND_API: 'test-key', ADMIN_EMAIL: 'owner@example.invalid', IDLE_MINUTES: '5', COOKIE_SECRET: 's' };

type Call = { url: string; init: RequestInit };

describe('boundedFetch', () => {
  it('passes the store\'s answers through, and turns a failure, a timeout, a 429 or a 5xx into a 408 at once', async () => {
    const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    for (const s of [200, 404, 409, 412]) expect((await boundedFetch(answer(s), { timeoutMs: 100 })('https://x.invalid')).status).toBe(s);
    for (const s of [429, 500, 503]) expect((await boundedFetch(answer(s), { timeoutMs: 100 })('https://x.invalid')).status).toBe(408);
    const throwing = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    expect((await boundedFetch(throwing, { timeoutMs: 100 })('https://x.invalid')).status).toBe(408);
    let aborted = false;
    const hang = ((_u: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      })) as unknown as typeof fetch;
    const started = Date.now();
    expect((await boundedFetch(hang, { timeoutMs: 30 })('https://x.invalid')).status).toBe(408);
    expect(aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
    let called = false;
    const spy = (async () => {
      called = true;
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    expect((await boundedFetch(spy, { timeoutMs: 100, until: 5, clock: () => 5 })('https://x.invalid')).status).toBe(408);
    expect(called).toBe(false);
  });

  it('keeps the Blobs client from sleeping through its retries: a store that answers 503 fails in well under a second', async () => {
    const unavailable = (async () => new Response(null, { status: 503 })) as unknown as typeof fetch;
    const store = getStore({ name: 's', siteID: 'site', token: 't', edgeURL: 'https://edge.invalid', fetch: boundedFetch(unavailable, { timeoutMs: 100 }) });
    const started = Date.now();
    await expect(store.setJSON('a/1', { x: 1 })).rejects.toThrow();
    await expect(store.get('k')).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('the write on the request path ends before the request stops waiting for it, so no write lands later', () => {
    expect(WRITE_MS).toBeLessThan(SETTLE_MS);
    expect(STORE_REQUEST_MS + SEND_TIMEOUT_MS).toBeLessThan(STORE_UNTIL_MS);
    expect(STORE_UNTIL_MS).toBeLessThan(30_000);
  });
});

describe('digestEmailer', () => {
  it('sends with the slot\'s Idempotency-Key and a time limit; the same key for the whole quarter hour', async () => {
    const calls: Call[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const settings = loadConfig(env);
    await digestEmailer(settings, T0 + 16 * MINUTE + 10_000, fake).send('s', 't');
    await digestEmailer(settings, T0 + 29 * MINUTE, fake).send('s', 't');
    await digestEmailer(settings, T0 + 30 * MINUTE + 3_000, fake).send('s', 't');
    const keys = calls.map((c) => (c.init.headers as Record<string, string>)['Idempotency-Key']);
    expect(keys[0]).toBe(`mult-streak-edge-digest/${(T0 + 15 * MINUTE) / DIGEST_EVERY_MS}`);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[0].length).toBeLessThanOrEqual(256);
    expect(calls[0].url).toBe('https://api.resend.com/emails');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(idempotencyKey(T0)).toBe(`mult-streak-edge-digest/${T0 / DIGEST_EVERY_MS}`);
  });

  it('is off without RESEND_API and ADMIN_EMAIL', () => {
    expect(digestEmailer(loadConfig({}), T0).enabled).toBe(false);
  });
});

describe('scheduledDigest (digest.mjs)', () => {
  it('opens the store with a bounded fetch, sends one digest through Resend, and logs it', async () => {
    const blobs = new FakeBlobs();
    blobs.answer(id(1), 3, T0);
    const calls: Call[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const opened: { name: string; consistency: string; fetch: unknown }[] = [];
    const lines: string[] = [];
    const sent = await scheduledDigest({
      loadConfig: () => loadConfig(env),
      openStore: (o) => {
        opened.push(o);
        return blobs;
      },
      fetch: fake,
      clock: () => T0 + 10 * MINUTE,
      log: (m) => lines.push(m),
    });
    expect(sent).toBe(1);
    expect(opened).toHaveLength(1);
    expect(opened[0].name).toBe('mult-streak-activity');
    expect(opened[0].consistency).toBe('eventual');
    expect(typeof opened[0].fetch).toBe('function');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].init.body)).subject).toBe('1 player stopped playing');
    expect(lines).toEqual(['sent a digest of 1 player(s)']);
  });

  it('with email off it opens nothing; a failure to start is logged by its checked name only', async () => {
    let opened = 0;
    const openStore = () => {
      opened++;
      return new FakeBlobs();
    };
    expect(await scheduledDigest({ loadConfig: () => loadConfig({}), openStore })).toBe(0);
    expect(opened).toBe(0);
    const lines: string[] = [];
    const odd = new Error('message with https://secret.invalid');
    odd.name = 'Bad name: https://secret.invalid';
    expect(
      await scheduledDigest({
        loadConfig: () => {
          throw odd;
        },
        openStore,
        log: (m) => lines.push(m),
      }),
    ).toBe(0);
    expect(lines).toEqual(['the run could not start (object)']);
    // A log that throws changes nothing.
    await expect(
      scheduledDigest({
        loadConfig: () => {
          throw new Error('x');
        },
        openStore,
        log: () => {
          throw new Error('log down');
        },
      }),
    ).resolves.toBe(0);
  });
});

describe('blobsConsistency', () => {
  const ctx = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64');
  it('strong only when the function has an uncached URL', () => {
    expect(blobsConsistency(ctx({ edgeURL: 'https://e', uncachedEdgeURL: 'https://u', token: 't' }))).toBe('strong');
    expect(blobsConsistency(ctx({ edgeURL: 'https://e', token: 't' }))).toBe('eventual');
    expect(blobsConsistency(ctx({ uncachedEdgeURL: '' }))).toBe('eventual');
    expect(blobsConsistency('not base64 json')).toBe('eventual');
    expect(blobsConsistency(undefined)).toBe('eventual');
    expect(blobsConsistency(42)).toBe('eventual');
  });

  it('reads the context Netlify gives the function', () => {
    const before = process.env.NETLIFY_BLOBS_CONTEXT;
    process.env.NETLIFY_BLOBS_CONTEXT = ctx({ uncachedEdgeURL: 'https://u' });
    try {
      expect(blobsConsistency()).toBe('strong');
    } finally {
      if (before === undefined) delete process.env.NETLIFY_BLOBS_CONTEXT;
      else process.env.NETLIFY_BLOBS_CONTEXT = before;
    }
  });
});

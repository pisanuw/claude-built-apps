// The Netlify Function `api` (netlify/functions/api.ts): Netlify's event in, Netlify's answer out, the settings read
// from its environment. Stand-ins only: the gateway and Cloudflare are never called.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handler, makeHandler, requestOf } from '../netlify/functions/api';
import { BODY_MAX, SITEVERIFY_URL } from '../src/server/replies';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the Netlify adapter', () => {
  it('answers /api/health for the deploy\'s check, with no settings', async () => {
    const res = await handler({ path: '/.netlify/functions/api/health', rawUrl: 'https://made-up-chat.hintwise.org/api/health', httpMethod: 'GET' });
    expect(res).toEqual({ statusCode: 200, headers: expect.objectContaining({ 'content-type': expect.stringMatching(/json/) }), body: '{"status":"ok"}' });
  });

  it('AC-28: without its two settings /api/replies answers 503 and calls nothing', async () => {
    vi.stubEnv('MADE_UP_CHAT_APP_KEY', '');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    const fetch = vi.spyOn(globalThis, 'fetch');
    const res = await handler({ path: '/api/replies', httpMethod: 'POST', body: '{}' });
    expect([res.statusCode, res.body]).toEqual([503, '{"error":"off"}']);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the two settings from its environment, and passes the visitor\'s address to the check only', async () => {
    vi.stubEnv('MADE_UP_CHAT_APP_KEY', 'made-up-app-key-for-tests-0000000000000000');
    vi.stubEnv('TURNSTILE_SECRET_KEY', 'made-up-secret');
    const seen: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      seen.push(`${String(url)} ${String(init?.body).slice(0, 80)}`);
      return new Response(JSON.stringify({ success: false }), { status: 200 });
    });
    const body = JSON.stringify({ look: 'web', note: '', messages: [{ who: 'me', text: 'hi' }], check: 'tok' });
    const res = await handler({ path: '/api/replies', httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': '198.51.100.7' }, body });
    expect(res.statusCode).toBe(403);
    expect(seen).toHaveLength(1);
    expect(seen[0].startsWith(SITEVERIFY_URL)).toBe(true);
    expect(seen[0]).toContain('secret=made-up-secret');
    expect(seen[0]).toContain('remoteip=198.51.100.7');
  });

  it('decodes a base64 body, and does not decode one too large to be under the cap', async () => {
    const body = JSON.stringify({ look: 'web' });
    expect(requestOf({ path: '/api/replies', httpMethod: 'POST', body: Buffer.from(body).toString('base64'), isBase64Encoded: true }).body).toBe(body);
    const big = requestOf({ path: '/api/replies', httpMethod: 'POST', body: 'A'.repeat(Math.ceil(BODY_MAX / 3) * 4 + 8), isBase64Encoded: true });
    expect([big.body, big.tooLarge]).toEqual([null, true]);
    const res = await makeHandler({ MADE_UP_CHAT_APP_KEY: 'k'.repeat(44), TURNSTILE_SECRET_KEY: 's' }, vi.fn())({ path: '/api/replies', httpMethod: 'POST', body: 'A'.repeat(90_000), isBase64Encoded: true });
    expect(res.statusCode).toBe(413);
  });

  it('takes the path from the address asked for, and falls back to Netlify\'s path', () => {
    expect(requestOf({ path: '/.netlify/functions/api/replies', rawUrl: 'https://x.test/api/replies?x=1' }).path).toBe('/api/replies');
    expect(requestOf({ path: '/api/replies', rawUrl: 'not a url' }).path).toBe('/api/replies');
    expect(requestOf({}).path).toBe('/');
    expect(requestOf({}).method).toBe('GET');
    expect(requestOf({}).ip).toBeNull();
  });
});

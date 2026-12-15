/**
 * Review R1.F1-1: the page's Data API client sends the token of the session the auth callback handed over, even when
 * the auth client's own storage does not hold that session yet (a sign-in heard from another tab), and a client made
 * for one person never sends another person's token.
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { dataClient, expiresAt, freshToken, lifetime, refreshedToken, retryOnExpired, SessionBox } from '../src/lib/data-client';
import { APP_SCHEMA } from '../src/lib/supabase';

const ENV = { url: 'https://auth.hintwise.org', anonKey: 'anon-key' };

function recorder() {
  const seen: string[] = [];
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(new Headers(init?.headers).get('Authorization') ?? '');
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { seen, fetchImpl };
}

describe('the data client of one person (R1.F1-1)', () => {
  it("sends the callback session's token, follows a refreshed token, and sends the anon key once the person changes", async () => {
    const box = new SessionBox();
    const { seen, fetchImpl } = recorder();
    const client = dataClient(ENV, () => box.tokenFor('ann'), fetchImpl);
    box.set('ann', 'token-ann-1');
    await client.from('groups').select('id');
    box.set('ann', 'token-ann-2');
    await client.from('groups').select('id');
    box.set('bob', 'token-bob');
    await client.from('groups').select('id');
    box.set(null, null);
    await client.from('groups').select('id');
    expect(seen).toEqual(['Bearer token-ann-1', 'Bearer token-ann-2', 'Bearer anon-key', 'Bearer anon-key']);
  });

  it('the template client with nothing in its storage sends the anon key, which is what the first tab sent; this client does not', async () => {
    const empty = new Map<string, string>();
    const storage = { getItem: (k: string) => empty.get(k) ?? null, setItem: (k: string, v: string) => void empty.set(k, v), removeItem: (k: string) => void empty.delete(k) };
    const old = recorder();
    const template = createClient(ENV.url, ENV.anonKey, { db: { schema: APP_SCHEMA }, auth: { storage, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: old.fetchImpl } });
    await template.from('groups').select('id');
    expect(old.seen).toEqual(['Bearer anon-key']);
    const box = new SessionBox();
    box.set('bob', 'token-bob'); // what the broadcast's callback hands over
    const now = recorder();
    await dataClient(ENV, () => box.tokenFor('bob'), now.fetchImpl).from('groups').select('id');
    expect(now.seen).toEqual(['Bearer token-bob']);
  });

  it('a box set to nobody, or with no token, gives no token', () => {
    const box = new SessionBox();
    expect(box.tokenFor('ann')).toBeNull();
    box.set(null, 'stray');
    expect(box.tokenFor('ann')).toBeNull();
    box.set('ann', null);
    expect(box.tokenFor('ann')).toBeNull();
  });
});

describe('an expiring token is refreshed before it is sent (R1.F1-1, reopened; R2.2-3, R2.2-4)', () => {
  const HOUR = 3_600_000;
  const NOW = 1_800_000_000_000;
  /** A token issued at `iat` (ms) living one hour. */
  const tokenAt = (iat: number, sub = 'ann') => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ sub, iat: iat / 1000, exp: (iat + HOUR) / 1000 })).replace(/=+$/, '')}.sig`;
  const source = (session: { access_token: string; user: { id: string } } | null, calls: string[] = []) => ({
    auth: {
      getSession: async () => {
        calls.push('getSession');
        return { data: { session } };
      },
    },
  });

  it('a token the page got almost an hour ago: the refreshed session is used and kept in the box; through the data client too', async () => {
    const box = new SessionBox();
    const old = tokenAt(NOW - HOUR);
    const fresh = tokenAt(NOW);
    box.set('ann', old, NOW - HOUR + 30_000);
    const calls: string[] = [];
    expect(await freshToken(box, 'ann', source({ access_token: fresh, user: { id: 'ann' } }, calls), () => NOW)).toBe(fresh);
    expect(calls).toEqual(['getSession']);
    expect(box.tokenFor('ann')).toBe(fresh);
    box.set('ann', old, NOW - HOUR);
    const { seen, fetchImpl } = recorder();
    await dataClient(ENV, () => freshToken(box, 'ann', source({ access_token: fresh, user: { id: 'ann' } }), () => NOW), fetchImpl).from('groups').select('id');
    expect(seen).toEqual([`Bearer ${fresh}`]);
  });

  it('R2.2-4: a device clock a day fast refreshes nothing for a token the page just got: eight requests, no refresh', async () => {
    const box = new SessionBox();
    const deviceNow = NOW + 24 * HOUR; // the device's clock; the token was issued by the server at NOW
    box.set('ann', tokenAt(NOW), deviceNow);
    const calls: string[] = [];
    for (let i = 0; i < 8; i++) expect(await freshToken(box, 'ann', source({ access_token: 'x', user: { id: 'ann' } }, calls), () => deviceNow + i * 1000)).toBe(tokenAt(NOW));
    expect(calls).toEqual([]);
    // Fifty-nine and a half minutes later on that clock, it is refreshed once.
    await freshToken(box, 'ann', source({ access_token: tokenAt(NOW + HOUR), user: { id: 'ann' } }, calls), () => deviceNow + HOUR - 30_000);
    expect(calls).toEqual(['getSession']);
  });

  it('R2.2-3: a client made for Ann, asking while the box holds Bob, gets nothing, does not ask, and leaves Bob in the box', async () => {
    const box = new SessionBox();
    box.set('bob', tokenAt(NOW, 'bob'), NOW);
    const calls: string[] = [];
    expect(await freshToken(box, 'ann', source({ access_token: tokenAt(NOW), user: { id: 'ann' } }, calls), () => NOW)).toBeNull();
    expect(calls).toEqual([]);
    expect(box.tokenFor('bob')).toBe(tokenAt(NOW, 'bob'));
    expect(await freshToken(box, 'bob', source(null), () => NOW)).toBe(tokenAt(NOW, 'bob'));
    // A refresh that ends after the box changed person does not write the box.
    const ann = new SessionBox();
    ann.set('ann', tokenAt(NOW - HOUR), NOW - HOUR);
    const slow = { auth: { getSession: async () => (ann.set('bob', 'tb', NOW), { data: { session: { access_token: 'fresh-ann', user: { id: 'ann' } } } }) } };
    expect(await freshToken(ann, 'ann', slow, () => NOW)).toBeNull();
    expect(ann.tokenFor('bob')).toBe('tb');
  });

  it("nearest cases: a token with no readable lifetime is sent as it is (the first fix's case); a refreshed session of another person is not used; a failed refresh keeps the box", async () => {
    const box = new SessionBox();
    box.set('bob', 'not-a-jwt', NOW - 10 * HOUR);
    expect(await freshToken(box, 'bob', source(null), () => NOW)).toBe('not-a-jwt');
    const old = tokenAt(NOW - HOUR);
    box.set('ann', old, NOW - HOUR);
    expect(await freshToken(box, 'ann', source({ access_token: tokenAt(NOW, 'bob'), user: { id: 'bob' } }), () => NOW)).toBe(old);
    expect(await freshToken(box, 'ann', { auth: { getSession: () => Promise.reject(new Error('down')) } }, () => NOW)).toBe(old);
    expect(expiresAt('x.!!!.y')).toBeNull();
    expect(lifetime(tokenAt(0))).toBe(HOUR);
    expect(lifetime('x.y.z')).toBeNull();
  });
});

describe('review R2.3-2: a token the page got already aged, or handed over again', () => {
  const HOUR = 3_600_000;
  const NOW = 1_800_000_000_000;
  const tokenAt = (iat: number, sub = 'ann') => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ sub, iat: iat / 1000, exp: (iat + HOUR) / 1000 })).replace(/=+$/, '')}.sig`;

  it('the same token handed over again keeps the time the page first got it; a new token restarts it', async () => {
    const box = new SessionBox();
    const t = tokenAt(NOW - HOUR);
    box.set('ann', t, NOW - HOUR);
    box.set('ann', t, NOW); // the library's SIGNED_IN on the tab becoming visible
    expect(box.receivedAt()).toBe(NOW - HOUR);
    const calls: string[] = [];
    const src = { auth: { getSession: async () => (calls.push('get'), { data: { session: { access_token: tokenAt(NOW), user: { id: 'ann' } } } }) } };
    expect(await freshToken(box, 'ann', src, () => NOW)).toBe(tokenAt(NOW));
    expect(calls).toEqual(['get']);
    // The nearest case: a different token restarts the age (a refresh the library made).
    box.set('ann', tokenAt(NOW + 1000), NOW + 1000);
    expect(box.receivedAt()).toBe(NOW + 1000);
    // Another person's token is a change, even if equal text.
    box.set('bob', tokenAt(NOW + 1000), NOW + 2000);
    expect(box.receivedAt()).toBe(NOW + 2000);
  });

  it('a request refused as "JWT expired" is sent again once, with the refreshed token; other refusals are not', async () => {
    const box = new SessionBox();
    const aged = tokenAt(NOW - 50 * 60_000);
    box.set('ann', aged, NOW); // restored at load: the page cannot tell its age
    const fresh = tokenAt(NOW);
    const seen: string[] = [];
    let refreshes = 0;
    const server = (async (_u: string | URL | Request, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      seen.push(auth);
      if (auth === `Bearer ${aged}`) return new Response(JSON.stringify({ code: 'PGRST303', message: 'JWT expired' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    const src = { auth: { getSession: async () => ({ data: { session: null } }), refreshSession: async () => (refreshes++, { data: { session: { access_token: fresh, user: { id: 'ann' } } } }) } };
    const client = dataClient({ url: 'https://auth.hintwise.org', anonKey: 'anon-key' }, () => freshToken(box, 'ann', src, () => NOW + 15 * 60_000), server, () => refreshedToken(box, 'ann', src));
    const r = await client.from('groups').select('id');
    expect(r.error).toBeNull();
    expect(seen).toEqual([`Bearer ${aged}`, `Bearer ${fresh}`]);
    expect(refreshes).toBe(1);
    expect(box.tokenFor('ann')).toBe(fresh);
    // Next request: the fresh token, no refresh.
    await client.from('groups').select('id');
    expect(seen.at(-1)).toBe(`Bearer ${fresh}`);
    expect(refreshes).toBe(1);
    // A 401 that is not an expired token, and a 403, are passed through as they are.
    const plain = retryOnExpired((async () => new Response(JSON.stringify({ code: 'PGRST301', message: 'JWSError' }), { status: 401 })) as typeof fetch, async () => 'x');
    expect((await plain('https://x')).status).toBe(401);
    const unreadable = retryOnExpired((async () => new Response('not json', { status: 401 })) as typeof fetch, async () => 'x');
    expect((await unreadable('https://x')).status).toBe(401);
    // No new token (another person in the box, or the refresh failed): the refusal stands.
    const none = retryOnExpired((async () => new Response(JSON.stringify({ message: 'JWT expired' }), { status: 401 })) as typeof fetch, async () => null);
    expect((await none('https://x')).status).toBe(401);
  });

  it('the case to keep: a clock a day fast and a fresh token, eight requests, no refresh; refreshedToken never writes another person', async () => {
    const box = new SessionBox();
    box.set('ann', tokenAt(NOW), NOW + 24 * HOUR);
    let asked = 0;
    const src = { auth: { getSession: async () => (asked++, { data: { session: { access_token: 'x', user: { id: 'ann' } } } }) } };
    for (let i = 0; i < 8; i++) await freshToken(box, 'ann', src, () => NOW + 24 * HOUR + i);
    expect(asked).toBe(0);
    box.set('bob', 'tb', NOW);
    expect(await refreshedToken(box, 'ann', src)).toBeNull();
    expect(box.tokenFor('bob')).toBe('tb');
    box.set('ann', 'same', NOW);
    expect(await refreshedToken(box, 'ann', { auth: { getSession: async () => ({ data: { session: { access_token: 'same', user: { id: 'ann' } } } }) } })).toBeNull();
    expect(await refreshedToken(box, 'ann', { auth: { getSession: () => Promise.reject(new Error('down')) } })).toBeNull();
    expect(await refreshedToken(box, 'ann', { auth: { getSession: async () => ({ data: { session: { access_token: 'n', user: { id: 'eve' } } } }) } })).toBeNull();
  });
});

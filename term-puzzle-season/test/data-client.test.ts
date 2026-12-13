/**
 * Review R1.F1-1: the page's Data API client sends the token of the session the auth callback handed over, even when
 * the auth client's own storage does not hold that session yet (a sign-in heard from another tab), and a client made
 * for one person never sends another person's token.
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { dataClient, expiresAt, freshToken, SessionBox } from '../src/lib/data-client';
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

describe('an expired token is refreshed before it is sent (R1.F1-1, reopened)', () => {
  const tokenWith = (exp: number, sub = 'ann') => `${btoa('{"alg":"HS256"}')}.${btoa(JSON.stringify({ sub, exp })).replace(/=+$/, '')}.sig`;
  const source = (session: { access_token: string; user: { id: string } } | null, calls: string[] = []) => ({
    auth: {
      getSession: async () => {
        calls.push('getSession');
        return { data: { session } };
      },
    },
  });
  const NOW = 1_800_000_000_000;

  it("an expired token in the box: the template client's refreshed session is used, and kept in the box", async () => {
    const box = new SessionBox();
    const expired = tokenWith(NOW / 1000 - 3600);
    const fresh = tokenWith(NOW / 1000 + 3600);
    box.set('ann', expired);
    const calls: string[] = [];
    expect(await freshToken(box, 'ann', source({ access_token: fresh, user: { id: 'ann' } }, calls), () => NOW)).toBe(fresh);
    expect(calls).toEqual(['getSession']);
    expect(box.tokenFor('ann')).toBe(fresh);
    // Through the data client: the request carries the fresh token.
    box.set('ann', expired);
    const { seen, fetchImpl } = recorder();
    await dataClient(ENV, () => freshToken(box, 'ann', source({ access_token: fresh, user: { id: 'ann' } }), () => NOW), fetchImpl).from('groups').select('id');
    expect(seen).toEqual([`Bearer ${fresh}`]);
  });

  it('nearest cases: a token with time left is sent without asking; a refreshed session of another person is not used; a failure keeps the box', async () => {
    const box = new SessionBox();
    const good = tokenWith(NOW / 1000 + 3600);
    box.set('ann', good);
    const calls: string[] = [];
    expect(await freshToken(box, 'ann', source(null, calls), () => NOW)).toBe(good);
    expect(calls).toEqual([]);
    const soon = tokenWith(NOW / 1000 + 30);
    box.set('ann', soon);
    expect(await freshToken(box, 'ann', source({ access_token: tokenWith(NOW / 1000 + 3600, 'bob'), user: { id: 'bob' } }), () => NOW)).toBe(soon);
    expect(await freshToken(box, 'ann', { auth: { getSession: () => Promise.reject(new Error('down')) } }, () => NOW)).toBe(soon);
    // The case the first fix was for: the storage holds nobody yet, the box holds the callback's token.
    box.set('bob', 'not-a-jwt');
    expect(await freshToken(box, 'bob', source(null), () => NOW)).toBe('not-a-jwt');
    expect(expiresAt('x.!!!.y')).toBeNull();
    expect(expiresAt(tokenWith(10))).toBe(10_000);
  });
});

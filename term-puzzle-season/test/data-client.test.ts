/**
 * Review R1.F1-1: the page's Data API client sends the token of the session the auth callback handed over, even when
 * the auth client's own storage does not hold that session yet (a sign-in heard from another tab), and a client made
 * for one person never sends another person's token.
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { dataClient, SessionBox } from '../src/lib/data-client';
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

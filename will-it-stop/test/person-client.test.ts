/**
 * lib/person-client.ts: one person's Data API client sends a request only while the sign-in session is that
 * person's, with that session's token read as the request is sent (AC-40; Worst Case Workshop's R5.1-1). Through the
 * real supabase-js with a fake fetch.
 */
import { describe, expect, it } from 'vitest';
import { supabaseCloud } from '../src/lib/cloud';
import { personClient, SESSION_MOVED, type SessionNow } from '../src/lib/person-client';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const row = { day: '2026-12-26', puzzle_id: 7, mode: 'daily' as const, side: 'stops' as const, stake: 10 as const, bonus: null, correct: true, bonus_correct: null, chips_delta: 10 };

function setup() {
  let session: SessionNow | null = { userId: A, token: 'tok-A' };
  const sent: { url: string; method: string; auth: string | null; profile: string | null; body: string | null }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    sent.push({ url: String(input), method: init?.method ?? 'GET', auth: h.get('Authorization'), profile: h.get('Content-Profile') ?? h.get('Accept-Profile'), body: (init?.body as string) ?? null });
    return new Response(init?.method === 'POST' && String(input).includes('/results') ? '' : '[]', { status: init?.method === 'POST' && String(input).includes('/results') ? 201 : 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const client = personClient('https://db.example', 'anon', A, async () => session, fetchImpl);
  return { sent, client, cloud: supabaseCloud(client, A), set: (s: SessionNow | null) => (session = s) };
}

describe('lib/person-client.ts', () => {
  it('with A\'s session: A\'s token, the app\'s schema, the row naming A', async () => {
    const t = setup();
    expect(await t.cloud.save(row)).toEqual({ kind: 'saved' });
    await t.cloud.touch();
    expect(await t.cloud.daily('2026-12-26')).toEqual([]);
    expect(t.sent.map((s) => [s.method, new URL(s.url).pathname, s.auth, s.profile])).toEqual([
      ['POST', '/rest/v1/results', 'Bearer tok-A', 'app_will_it_stop'],
      ['POST', '/rest/v1/rpc/touch_person', 'Bearer tok-A', 'app_will_it_stop'],
      ['GET', '/rest/v1/results', 'Bearer tok-A', 'app_will_it_stop'],
    ]);
    expect(JSON.parse(t.sent[0].body!)).toMatchObject({ user_id: A });
    expect(new URL(t.sent[2].url).searchParams.get('user_id')).toBe(`eq.${A}`);
  });

  it('once the session is B\'s (another tab signed in), or nobody\'s: nothing is sent; a save fails and stays queued, a read throws', async () => {
    for (const other of [{ userId: B, token: 'tok-B' }, null]) {
      const t = setup();
      t.set(other);
      expect(await t.cloud.save(row)).toEqual({ kind: 'failed' });
      await expect(t.cloud.daily('2026-12-26')).rejects.toThrow('The sign-in changed: not sent.');
      await expect(t.cloud.all()).rejects.toThrow('The sign-in changed');
      await expect(t.cloud.deleteAll()).rejects.toThrow('The sign-in changed');
      await expect(t.cloud.adminStats()).rejects.toThrow('The sign-in changed');
      expect(t.sent).toEqual([]);
      // The nearest case: A's session back, and the save goes, with A's token.
      t.set({ userId: A, token: 'tok-A2' });
      expect(await t.cloud.save(row)).toEqual({ kind: 'saved' });
      expect(t.sent.map((s) => s.auth)).toEqual(['Bearer tok-A2']);
    }
    expect(SESSION_MOVED).toBe('session_moved');
  });
});

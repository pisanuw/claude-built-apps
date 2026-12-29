// @vitest-environment jsdom
/**
 * src/signin.ts (AC-32): the template's panel in the top bar's slot. A build without Supabase env draws the same two
 * buttons over a client that signs nobody in and makes no request; a build with it hands over the person and the
 * account's data. "Delete my account" tells the page only of a deletion, not of "Sign in again". Each account request
 * carries the token of the person it is for (R5.3-1, `sessionTokens`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGN_IN_AGAIN } from '../src/lib/account';
import { PREVIEW_SIGN_IN, previewSendLink } from '../src/lib/preview';
import { resetSupabase } from '../src/lib/supabase';
import { DELETE_ACCOUNT_WORKS, onlyDeletions, sessionTokens, startSignIn, type TokenSession } from '../src/signin';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetSupabase();
  document.body.replaceChildren();
});

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('the sign-in slot', () => {
  it('without Supabase env: "Sign in with Google" and "Email code", nobody signed in, no request, and pressing says where sign-in works', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const slot = document.createElement('div');
    document.body.append(slot);
    const link = startSignIn(slot);
    await vi.waitFor(() => expect([...slot.querySelectorAll(':scope > button.hw-signin-button')].map((b) => b.querySelector('.hw-signin-label')!.textContent)).toEqual(['Sign in with Google', 'Email code']));
    const people: unknown[] = [];
    link.subscribe((p) => people.push(p))();
    expect(people).toEqual([null]);
    expect(link.api).toBeNull();
    (slot.querySelector('.hw-signin-google') as HTMLButtonElement).click();
    await flush();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await previewSendLink()).toEqual({ status: 'error', message: PREVIEW_SIGN_IN });
    // AC-55: until the delete-account redeploy, the notice and no control; after it (D-77's flip), the control.
    expect(link.deleteControl(() => undefined).getAttribute('data-testid')).toBe(DELETE_ACCOUNT_WORKS ? null : 'delete-notice');
    expect(startSignIn(document.createElement('div'), false).deleteControl(() => undefined).getAttribute('data-testid')).toBe('delete-notice');
    expect(startSignIn(document.createElement('div'), true).deleteControl(() => undefined).tagName).toBe('DETAILS');
  });

  it('with Supabase env: the real client, its person handed to the page, and the account\'s data', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    const slot = document.createElement('div');
    document.body.append(slot);
    const link = startSignIn(slot);
    expect(link.api).not.toBeNull();
    const people: unknown[] = [];
    const stop = link.subscribe((p) => people.push(p));
    await vi.waitFor(() => expect(people).toContain(null));
    stop();
    await vi.waitFor(() => expect(slot.querySelector('.hw-signin-google')).not.toBeNull());
  });

  it('"Delete my account": the page hears of a deletion, not of "Sign in again"', () => {
    const heard: string[] = [];
    const pass = onlyDeletions((m) => heard.push(m));
    pass(SIGN_IN_AGAIN);
    pass('Your account is deleted.');
    expect(heard).toEqual(['Your account is deleted.']);
  });
});

describe('sessionTokens: the token for a request of one person (R5.3-1)', () => {
  const session = (id: string, token: string): TokenSession => ({ access_token: token, user: { id } });

  it('the stored session when it is that person\'s, else the one the last event carried, else none', async () => {
    let stored: TokenSession | null = null;
    const tokens = sessionTokens(async () => stored);
    expect(await tokens.tokenFor('a')).toBeNull();
    // B announced while this tab's storage is still empty.
    tokens.carry(session('b', 'carried-b'));
    expect(await tokens.tokenFor('b')).toBe('carried-b');
    expect(await tokens.tokenFor('a')).toBeNull();
    // B announced while the storage still holds A: B's request goes as B, and a request of A's as A.
    stored = session('a', 'stored-a');
    expect(await tokens.tokenFor('b')).toBe('carried-b');
    expect(await tokens.tokenFor('a')).toBe('stored-a');
    // The nearest case: the storage holds B's session, refreshed since the event.
    stored = session('b', 'refreshed-b');
    expect(await tokens.tokenFor('b')).toBe('refreshed-b');
    // A sign-out: nothing carried, nothing for anyone but the stored session's person.
    tokens.carry(null);
    stored = null;
    expect(await tokens.tokenFor('b')).toBeNull();
  });

  it('the event\'s session as it stood when the request was made; a storage that cannot be read leaves the carried one', async () => {
    let answer!: (s: TokenSession | null) => void;
    const tokens = sessionTokens(() => new Promise((r) => (answer = r)));
    tokens.carry(session('a', 'carried-a'));
    const forA = tokens.tokenFor('a');
    tokens.carry(session('b', 'carried-b'));
    answer(session('b', 'stored-b'));
    expect(await forA).toBe('carried-a');
    const broken = sessionTokens(async () => {
      throw new Error('blocked');
    });
    broken.carry(session('a', 'carried-a'));
    expect(await broken.tokenFor('a')).toBe('carried-a');
  });

  it('the real client: another tab stores B while this page works for A; A\'s request still goes with A\'s token', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.s`;
    const stored = (sub: string) =>
      JSON.stringify({ access_token: jwt(sub), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `r-${sub}`, user: { id: sub, aud: 'authenticated', email: `${sub}@example.com` } });
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/rest/v1/rpc/touch_person')) {
          const auth = new Headers(init?.headers).get('authorization') ?? '';
          sent.push((JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString('utf8')) as { sub: string }).sub);
        }
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      }),
    );
    const A = '00000000-0000-4000-8000-0000000000a1';
    const B = '00000000-0000-4000-8000-0000000000b2';
    localStorage.setItem('sb-auth-auth-token', stored(A));
    const slot = document.createElement('div');
    document.body.append(slot);
    const link = startSignIn(slot);
    const people: ({ id: string } | null)[] = [];
    const stop = link.subscribe((p) => people.push(p));
    await vi.waitFor(() => expect(people.at(-1)?.id).toBe(A));
    // Tab 2's sign-in has written B's session; its broadcast has not reached this tab.
    localStorage.setItem('sb-auth-auth-token', stored(B));
    await link.api!.touch(A);
    // The nearest case: a request for the person in storage goes with the stored session.
    await link.api!.touch(B);
    expect(sent).toEqual([A, B]);
    stop();
  });
});

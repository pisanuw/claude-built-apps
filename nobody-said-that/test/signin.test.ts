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
import { DELETE_ACCOUNT_WORKS, LOOK_AGAIN_MS, lookAgainFor, onlyDeletions, sessionTokens, STORAGE_CATCH_UP_MS, startSignIn, type TokenSession } from '../src/signin';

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
    expect(link.deleteControl(() => undefined, 'a').getAttribute('data-testid')).toBe(DELETE_ACCOUNT_WORKS ? null : 'delete-notice');
    expect(startSignIn(document.createElement('div'), false).deleteControl(() => undefined, 'a').getAttribute('data-testid')).toBe('delete-notice');
    expect(startSignIn(document.createElement('div'), true).deleteControl(() => undefined, 'a').tagName).toBe('DETAILS');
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
    // A request that waits for the storage looks once more, and by then the storage shows `next` (R5.F-1).
    let next: TokenSession | null = null;
    const tokens = sessionTokens(
      async () => stored,
      () => {
        let left = 1;
        return async () => (left-- > 0 ? ((stored = next), true) : false);
      },
    );
    expect(await tokens.tokenFor('a')).toBeNull();
    // B announced while this tab's storage is still empty; the storage then shows it.
    tokens.carry(session('b', 'carried-b'));
    next = session('b', 'carried-b');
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

/** Real-client helpers: a session of `sub`'s as the library stores and broadcasts it. */
const jwtOf = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.s`;
const sessionFor = (sub: string) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: jwtOf(sub), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `r-${sub}`, user: { id: sub, aud: 'authenticated', email: `${sub}@example.com` } };
};
const STORAGE_KEY = 'sb-auth-auth-token';
const A_ID = '00000000-0000-4000-8000-0000000000a1';
const B_ID = '00000000-0000-4000-8000-0000000000b2';

/** The real client over a fetch that notes whose token each `touch_person` carried ("none": no header). */
function realClient(catchUpMs?: number) {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  const sent: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/rest/v1/rpc/touch_person')) {
        const auth = new Headers(init?.headers).get('authorization');
        sent.push(auth ? (JSON.parse(Buffer.from(auth.split('.')[1], 'base64url').toString('utf8')) as { sub: string }).sub : 'none');
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
  const slot = document.createElement('div');
  document.body.append(slot);
  const link = startSignIn(slot, DELETE_ACCOUNT_WORKS, catchUpMs);
  const people: ({ id: string } | null)[] = [];
  const touched: Promise<void>[] = [];
  // As Account.setPerson does: the page's first request for a person is made in the same turn as it hears of them.
  const stop = link.subscribe((p) => {
    people.push(p);
    if (p) touched.push(link.api!.touch(p.id));
  });
  /** Another tab of the app, on the sign-in library's channel. */
  const other = new BroadcastChannel(STORAGE_KEY);
  return {
    link,
    sent,
    people,
    touched,
    other,
    done() {
      other.close();
      stop();
    },
  };
}

describe('R5.F-2 and R6.3-2: startSignIn keeps the event\'s session before the page hears of the person', () => {
  it('another tab\'s broadcast of B, this tab\'s storage still empty: the request made as the page hears of B waits for the storage, and goes as B', async () => {
    const t = realClient();
    await vi.waitFor(() => expect(t.people).toContain(null));
    // Tab 2's sign-in, as the library tells the other tabs; this tab's storage does not show it yet.
    t.other.postMessage({ event: 'SIGNED_IN', session: sessionFor(B_ID) });
    await vi.waitFor(() => expect(t.touched.length).toBe(1));
    expect(t.sent).toEqual([]);
    // This tab's storage catches up.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(B_ID)));
    await Promise.all(t.touched);
    expect(t.sent).toEqual([B_ID]);
    t.done();
  });

  it('another form: the broadcast of B while this tab\'s storage still holds A; the request goes as B at once', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(A_ID)));
    const t = realClient();
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    await Promise.all(t.touched);
    t.other.postMessage({ event: 'SIGNED_IN', session: sessionFor(B_ID) });
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(B_ID));
    await Promise.all(t.touched);
    expect(t.sent.slice(-1)).toEqual([B_ID]);
    expect(t.sent).not.toContain('none');
    t.done();
  });
});

describe('R5.F-1: a session that a "Sign out" ended is not used again', () => {
  it('signed out here, then a loading tab announces A again with A\'s session: nothing goes as A', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(A_ID)));
    const t = realClient(3 * LOOK_AGAIN_MS);
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    await Promise.all(t.touched);
    expect(t.sent.every((who) => who === A_ID)).toBe(true);
    const before = t.sent.length;
    // "Sign out": the session leaves the storage, and the library says so.
    localStorage.removeItem(STORAGE_KEY);
    t.other.postMessage({ event: 'SIGNED_OUT', session: null });
    await vi.waitFor(() => expect(t.people.at(-1)).toBeNull());
    // A tab that read A's session as it loaded tells this one, after the sign-out.
    t.other.postMessage({ event: 'SIGNED_IN', session: sessionFor(A_ID) });
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    await Promise.all(t.touched);
    expect(t.sent.length).toBe(before);
    await expect(t.link.api!.solves(A_ID)).rejects.toThrow();
    t.done();
  });

  it('another form, the tab that was loading: told of A by its own start, then the storage emptied by a "Sign out" it did not hear: nothing goes as A', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(A_ID)));
    const t = realClient(3 * LOOK_AGAIN_MS);
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    await Promise.all(t.touched);
    const before = t.sent.length;
    localStorage.removeItem(STORAGE_KEY);
    await t.link.api!.touch(A_ID);
    expect(t.sent.length).toBe(before);
    t.done();
  });

  it('the nearest case: A signs in again (the storage shows A\'s new session): A\'s requests go as A', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(A_ID)));
    const t = realClient(3 * LOOK_AGAIN_MS);
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    localStorage.removeItem(STORAGE_KEY);
    t.other.postMessage({ event: 'SIGNED_OUT', session: null });
    await vi.waitFor(() => expect(t.people.at(-1)).toBeNull());
    const before = t.sent.length;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionFor(A_ID)));
    t.other.postMessage({ event: 'SIGNED_IN', session: sessionFor(A_ID) });
    await vi.waitFor(() => expect(t.people.at(-1)?.id).toBe(A_ID));
    await Promise.all(t.touched);
    expect(t.sent.slice(before)).toEqual([A_ID]);
    t.done();
  });
});

describe('sessionTokens: the storage empty and a session carried (R5.F-1)', () => {
  const session = (id: string, token: string): TokenSession => ({ access_token: token, user: { id } });
  /** A wait that looks again at once, `n` times. */
  const looks = (n: number) => () => {
    let left = n;
    return async () => left-- > 0;
  };

  it('waits for the storage to show the person\'s session, and goes with the stored one', async () => {
    const answers: (TokenSession | null)[] = [null, null, session('b', 'refreshed-b')];
    const stored = vi.fn(async () => answers.shift() ?? null);
    const tokens = sessionTokens(stored, looks(10));
    tokens.carry(session('b', 'carried-b'));
    expect(await tokens.tokenFor('b')).toBe('refreshed-b');
    expect(stored).toHaveBeenCalledTimes(3);
  });

  it('the storage never shows it: none, once the time is up', async () => {
    const stored = vi.fn(async () => null);
    const tokens = sessionTokens(stored, looks(4));
    tokens.carry(session('a', 'carried-a'));
    expect(await tokens.tokenFor('a')).toBeNull();
    expect(stored).toHaveBeenCalledTimes(5);
  });

  it('the storage shows another person meanwhile: none', async () => {
    const answers: (TokenSession | null)[] = [null, session('c', 'stored-c'), session('a', 'stored-a')];
    const tokens = sessionTokens(async () => answers.shift() ?? null, looks(10));
    tokens.carry(session('a', 'carried-a'));
    expect(await tokens.tokenFor('a')).toBeNull();
  });

  it('told of a sign-out, or of another person, meanwhile: none, without looking at the storage again', async () => {
    const stored = vi.fn(async () => null);
    let release!: (more: boolean) => void;
    const tokens = sessionTokens(stored, () => () => new Promise<boolean>((r) => (release = r)));
    tokens.carry(session('a', 'carried-a'));
    const forA = tokens.tokenFor('a');
    await flush();
    tokens.carry(null);
    release(true);
    await flush();
    expect(stored).toHaveBeenCalledTimes(1);
    expect(await forA).toBeNull();
    tokens.carry(session('a', 'carried-a'));
    const again = tokens.tokenFor('a');
    await flush();
    tokens.carry(session('b', 'carried-b'));
    release(true);
    await flush();
    expect(stored).toHaveBeenCalledTimes(2);
    expect(await again).toBeNull();
  });

  it('a storage that cannot be read meanwhile: it looks again', async () => {
    let n = 0;
    const tokens = sessionTokens(async () => {
      n++;
      if (n === 2) throw new Error('blocked');
      return n === 3 ? session('a', 'stored-a') : null;
    }, looks(10));
    tokens.carry(session('a', 'carried-a'));
    expect(await tokens.tokenFor('a')).toBe('stored-a');
  });

  it('lookAgainFor: every 25 ms, 3 seconds in all, counted for each request', async () => {
    vi.useFakeTimers();
    try {
      expect([STORAGE_CATCH_UP_MS, LOOK_AGAIN_MS]).toEqual([3000, 25]);
      const wait = lookAgainFor(100, 25);
      const first = wait();
      const answers: boolean[] = [];
      for (let i = 0; i < 5; i++) {
        const next = first();
        let settled = false;
        void next.then(() => (settled = true));
        await flush();
        // Not before its time.
        if (i < 4) expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(25);
        answers.push(await next);
      }
      expect(answers).toEqual([true, true, true, true, false]);
      // A new request has its own time.
      const second = wait();
      const look = second();
      await vi.advanceTimersByTimeAsync(25);
      expect(await look).toBe(true);
      // The default.
      const byDefault = lookAgainFor()();
      let n = 0;
      while (await Promise.all([byDefault(), vi.advanceTimersByTimeAsync(25)]).then(([more]) => more)) n++;
      expect(n).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });
});

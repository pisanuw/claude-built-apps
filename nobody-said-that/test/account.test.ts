// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  CONFIRM_WORD,
  DELETED_MESSAGE,
  OTHER_SIGNED_IN,
  SIGN_IN_AGAIN,
  SIGN_IN_CHANGED,
  deleteAccount,
  deleteAccountControl,
  deleteAccountUrl,
  toDeleteResult,
  type AccountClient,
} from '../src/lib/account';
import { mountSignIn } from '../src/lib/auth';

const env = { VITE_SUPABASE_URL: 'https://auth.hintwise.org/', VITE_SUPABASE_ANON_KEY: 'anon' };

const expectedUserId = 'ann';

function client(token: string | null = 'jwt') {
  const signOut = vi.fn(async () => ({ error: null }));
  const endAll = vi.fn(async () => ({ data: null, error: null }));
  const c = {
    auth: {
      getSession: async () => ({ data: { session: token ? { access_token: token, user: { id: 'ann' } } : null }, error: null }),
      signOut,
      admin: { signOut: endAll },
    },
  } as unknown as AccountClient;
  return { c, signOut, endAll };
}

function answering(status: number, body: unknown) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('deleteAccount', () => {
  it('posts the confirm word with the session token and signs out locally when deleted', async () => {
    const { c, signOut } = client();
    const f = answering(200, { status: 'deleted' });
    expect(await deleteAccount(CONFIRM_WORD, { client: c, env, expectedUserId, fetch: f })).toEqual({ status: 'deleted', message: DELETED_MESSAGE });
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://auth.hintwise.org/functions/v1/delete-account');
    expect(init.headers).toMatchObject({ authorization: 'Bearer jwt', apikey: 'anon' });
    expect(JSON.parse(String(init.body))).toEqual({ confirm: 'DELETE', expectedUserId: 'ann' });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('signs out when the data is deleted and the sign-in kept', async () => {
    const { c, signOut, endAll } = client();
    const r = await deleteAccount(CONFIRM_WORD, { client: c, env, expectedUserId, fetch: answering(200, { status: 'data-deleted', message: 'kept' }) });
    expect(r).toEqual({ status: 'data-deleted', message: 'kept' });
    expect(endAll.mock.calls).toEqual([['jwt', 'global']]);
    expect(signOut.mock.calls).toEqual([[{ scope: 'local' }]]);
  });

  it('keeps the session for reauth and errors', async () => {
    const { c, signOut } = client();
    expect(await deleteAccount(CONFIRM_WORD, { client: c, env, expectedUserId, fetch: answering(403, { status: 'reauth', message: 'again' }) })).toEqual({ status: 'reauth', message: 'again' });
    expect(await deleteAccount(CONFIRM_WORD, { client: c, env, expectedUserId, fetch: answering(500, 'nope') })).toEqual({ status: 'error', message: 'The account service answered 500.' });
    expect(signOut).not.toHaveBeenCalled();
  });

  it('needs the env, a session and a reachable service', async () => {
    expect((await deleteAccount(CONFIRM_WORD, { client: client().c, env: {}, expectedUserId })).status).toBe('error');
    expect(await deleteAccount(CONFIRM_WORD, { client: client(null).c, env, expectedUserId, fetch: answering(200, {}) })).toEqual({ status: 'error', message: 'Sign in first.' });
    const down = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await deleteAccount(CONFIRM_WORD, { client: client().c, env, expectedUserId, fetch: down })).toMatchObject({ status: 'error', message: expect.stringMatching(/Could not reach/) });
  });
});

describe('toDeleteResult and deleteAccountUrl', () => {
  it('fills in messages and rejects odd answers', () => {
    expect(toDeleteResult(200, { status: 'data-deleted' })).toEqual({ status: 'data-deleted', message: DELETED_MESSAGE });
    // The function's own words win, so they can change without a new copy of this file.
    expect(toDeleteResult(200, { status: 'deleted', message: 'Gone, all of it.' })).toEqual({ status: 'deleted', message: 'Gone, all of it.' });
    expect(toDeleteResult(200, { status: 'deleted', message: 7 })).toEqual({ status: 'deleted', message: DELETED_MESSAGE });
    expect(DELETED_MESSAGE).toContain('every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe');
    expect(toDeleteResult(403, { status: 'reauth' }).status).toBe('reauth');
    expect(toDeleteResult(400, { status: 'error', message: 'Type DELETE' })).toEqual({ status: 'error', message: 'Type DELETE' });
    expect(toDeleteResult(409, { status: 'session-changed' })).toEqual({ status: 'error', message: SIGN_IN_CHANGED });
    expect(toDeleteResult(502, null)).toEqual({ status: 'error', message: 'The account service answered 502.' });
    expect(deleteAccountUrl({})).toBeNull();
  });
});

describe('deleteAccountControl', () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('enables the button only for the exact word, then reports and hands the message on', async () => {
    const { c } = client();
    const onDone = vi.fn();
    const el = deleteAccountControl({ client: c, env, expectedUserId, fetch: answering(200, { status: 'deleted' }), onDone });
    document.body.append(el);
    const input = el.querySelector('input')!;
    const go = el.querySelector('button')!;
    expect(el.querySelector('summary')!.textContent).toBe('Delete my account');
    expect(go.disabled).toBe(true);
    input.value = 'delete';
    input.dispatchEvent(new Event('input'));
    expect(go.disabled).toBe(true);
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(onDone).not.toHaveBeenCalled();
    input.value = ' DELETE ';
    input.dispatchEvent(new Event('input'));
    expect(go.disabled).toBe(false);
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    await flush();
    expect(onDone).toHaveBeenCalledWith(DELETED_MESSAGE);
    expect(el.querySelector('[role="status"]')!.textContent).toBe(DELETED_MESSAGE);
    expect(go.disabled).toBe(true);
  });

  it('shows the function\'s own words after a deletion, and says what it does not reach', async () => {
    const onDone = vi.fn();
    const el = deleteAccountControl({ client: client().c, env, expectedUserId, fetch: answering(200, { status: 'deleted', message: 'Gone, all of it.' }), onDone });
    // Before deleting, while the advice can still be followed.
    expect(el.querySelector('p')!.textContent).toContain('It does not reach UpvoteMe, PasteMD, YPai, Chess TD or MeetMe: delete what you made there first.');
    const input = el.querySelector('input')!;
    input.value = CONFIRM_WORD;
    input.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    await flush();
    expect(onDone).toHaveBeenCalledWith('Gone, all of it.');
    expect(el.querySelector('[role="status"]')!.textContent).toBe('Gone, all of it.');
  });

  it('shows the reason and lets the visitor try again after reauth', async () => {
    const onDone = vi.fn();
    const { c, signOut } = client();
    const el = deleteAccountControl({ client: c, env, expectedUserId, fetch: answering(403, { status: 'reauth', message: 'Sign in again.' }), onDone });
    const input = el.querySelector('input')!;
    input.value = CONFIRM_WORD;
    input.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    await flush();
    expect(el.querySelector('[role="status"]')!.textContent).toBe('Sign in again.');
    expect(el.querySelector('button')!.disabled).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
    const again = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Sign in again')!;
    again.click();
    expect(onDone).toHaveBeenCalledWith(SIGN_IN_AGAIN);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('passes the kept-sign-in message on', async () => {
    const onDone = vi.fn();
    const el = deleteAccountControl({ client: client().c, env, expectedUserId, fetch: answering(200, { status: 'data-deleted', message: 'kept' }), onDone });
    const input = el.querySelector('input')!;
    input.value = CONFIRM_WORD;
    input.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    await flush();
    expect(onDone).toHaveBeenCalledWith('kept');
  });
});

describe('only the person the panel shows', () => {
  const ANN = { access_token: 'ann-token', user: { id: 'ann', email: 'ann@example.com' } };
  const BOB = { access_token: 'bob-token', user: { id: 'bob', email: 'bob@example.com' } };
  type FakeSession = typeof ANN;

  /**
   * One page: one shared sign-in client, as getSupabase() gives it, whose stored session another
   * tab can replace (`stored`; the page is told only by `tell`), and the platform's function with
   * its rule: the token names the account, and an expectedUserId that is not that account's is refused.
   */
  function world() {
    const w = {
      stored: ANN as FakeSession | null,
      /** Set: getSession() refreshes first, and answers with what is stored once this resolves. */
      refresh: null as Promise<void> | null,
      /** Set: the function's answer waits for this. */
      answer: null as Promise<void> | null,
      /** What the function answers once the data is gone; its own words, when set. */
      outcome: 'deleted' as 'deleted' | 'data-deleted',
      words: undefined as string | undefined,
      /** Set: the service's answer to a sign-out request waits for this. */
      logout: null as Promise<void> | null,
      /** The sign-out requests, in order: whose token, and the scope. */
      logouts: [] as string[],
      tell: (_s: FakeSession | null): void => undefined,
      accounts: new Set(['ann', 'bob']),
      requests: [] as { token: string; body: Record<string, unknown> }[],
    };
    const auth = {
      getSession: vi.fn(async () => {
        await w.refresh;
        return { data: { session: w.stored }, error: null };
      }),
      // As supabase-js: the request carries the stored session's token, and the session stored at the end goes,
      // whoever's it is by then. Local takes it away before the request, global after it.
      signOut: vi.fn(async ({ scope }: { scope: string }) => {
        const end = () => {
          w.stored = null;
          w.tell(null);
        };
        const token = w.stored?.access_token;
        if (scope === 'local') end();
        if (token) {
          w.logouts.push(`${token} ${scope}`);
          await w.logout;
        }
        if (scope !== 'local') end();
        return { error: null };
      }),
      admin: {
        // As supabase-js: only the request, with the token it is given.
        signOut: vi.fn(async (token: string, scope: string) => {
          w.logouts.push(`${token} ${scope}`);
          await w.logout;
          return { data: null, error: null };
        }),
      },
      onAuthStateChange: (cb: (event: string, s: FakeSession | null) => void) => {
        w.tell = (s) => cb(s ? 'SIGNED_IN' : 'SIGNED_OUT', s);
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
    };
    const f = (async (_url: string, init: RequestInit) => {
      const token = (init.headers as Record<string, string>).authorization.replace('Bearer ', '');
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      w.requests.push({ token, body });
      await w.answer;
      const owner = token.replace('-token', '');
      if (body.expectedUserId !== undefined && body.expectedUserId !== owner) return new Response(JSON.stringify({ status: 'session-changed' }), { status: 409 });
      w.accounts.delete(owner);
      return new Response(JSON.stringify({ status: w.outcome, message: w.words }), { status: 200 });
    }) as unknown as typeof fetch;
    return { w, auth, client: { auth } as unknown as AccountClient, f };
  }

  /** Ann's panel, drawn by mountSignIn, with DELETE typed; `press` sends the form. */
  async function annsPanel(p: ReturnType<typeof world>) {
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    mountSignIn(root, { client: p.client, redirectTo: 'https://x/', completeFromUrl: false, profileClient: false, storage: null, deleteOptions: { env, fetch: p.f } });
    await vi.waitFor(() => expect(root.querySelector('.hw-signin-user')?.textContent).toBe('Signed in as ann@example.com'));
    const box = root.querySelector('.hw-account-delete')!;
    const input = box.querySelector('input')!;
    input.value = CONFIRM_WORD;
    input.dispatchEvent(new Event('input'));
    return {
      root,
      message: () => box.querySelector('[role="status"]')!.textContent,
      button: box.querySelector('button')!,
      /** What the page itself shows: who is signed in, and the sign-in panel's message. */
      shown: () => [root.querySelector('.hw-signin-user')?.textContent ?? 'signed out', root.querySelector('.hw-signin-status')!.textContent],
      press: () => void box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })),
    };
  }

  function gate() {
    let open!: () => void;
    return { wait: new Promise<void>((r) => (open = r)), open: () => open() };
  }

  it.each([
    ['deleted', ['ann-token local']],
    ['data-deleted', ['ann-token global', 'ann-token local']],
  ] as const)('deletes the shown person when the session is still theirs, signs them out and says so (%s)', async (outcome, logouts) => {
    const p = world();
    p.w.outcome = outcome;
    p.w.words = 'The words of the function.';
    const panel = await annsPanel(p);
    panel.press();
    await vi.waitFor(() => expect(panel.message()).toBe('The words of the function.'));
    expect(p.w.stored).toBeNull();
    expect(p.w.logouts).toEqual(logouts);
    expect(panel.shown()).toEqual(['signed out', 'The words of the function.']);
    expect(p.w.requests).toEqual([{ token: 'ann-token', body: { confirm: 'DELETE', expectedUserId: 'ann' } }]);
    expect([...p.w.accounts]).toEqual(['bob']);
  });

  it('is the same person with a newer token: signed out, with no word of a different account', async () => {
    const p = world();
    const panel = await annsPanel(p);
    const answer = gate();
    p.w.answer = answer.wait;
    panel.press();
    await vi.waitFor(() => expect(p.w.requests).toHaveLength(1));
    p.w.stored = { ...ANN, access_token: 'ann-token-2' }; // refreshed, or signed in again in another tab
    answer.open();
    await vi.waitFor(() => expect(panel.message()).toBe(DELETED_MESSAGE));
    expect(p.w.stored).toBeNull();
    expect(panel.shown()).toEqual(['signed out', DELETED_MESSAGE]);
  });

  it('sends nothing when another tab signed someone else in before the press, and the page was not told', async () => {
    const p = world();
    const panel = await annsPanel(p);
    p.w.stored = BOB;
    panel.press();
    await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
    expect([...p.w.accounts]).toEqual(['ann', 'bob']);
    expect(p.w.requests).toEqual([]);
    expect(panel.message()).toBe(SIGN_IN_CHANGED);
    expect(p.auth.signOut).not.toHaveBeenCalled();
  });

  it('sends nothing when the session changes between the press and the answer of getSession()', async () => {
    const p = world();
    const panel = await annsPanel(p);
    panel.press();
    p.w.stored = BOB;
    await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
    expect([...p.w.accounts]).toEqual(['ann', 'bob']);
    expect(p.w.requests).toEqual([]);
    expect(panel.message()).toBe(SIGN_IN_CHANGED);
  });

  it('sends nothing when someone signs in while getSession() refreshes, even once the page shows them', async () => {
    const p = world();
    const panel = await annsPanel(p);
    const refresh = gate();
    p.w.refresh = refresh.wait;
    const before = p.auth.getSession.mock.calls.length;
    panel.press();
    expect(p.auth.getSession.mock.calls.length).toBe(before + 1);
    p.w.stored = BOB;
    p.w.tell(BOB);
    expect(panel.root.querySelector('.hw-signin-user')!.textContent).toBe('Signed in as bob@example.com');
    refresh.open();
    await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
    expect([...p.w.accounts]).toEqual(['ann', 'bob']);
    expect(p.w.requests).toEqual([]);
    expect(panel.message()).toBe(SIGN_IN_CHANGED);
  });

  it('sends the token of the one session it checked, and asks for no other before the request', async () => {
    const p = world();
    p.auth.getSession.mockImplementationOnce(async () => ({ data: { session: ANN }, error: null }));
    p.w.stored = BOB; // every later answer
    let asked = 0;
    const f = ((...args: Parameters<typeof fetch>) => {
      asked = p.auth.getSession.mock.calls.length;
      return p.f(...args);
    }) as typeof fetch;
    await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: f, expectedUserId: 'ann' });
    expect(p.w.requests.map((r) => r.token)).toEqual(['ann-token']);
    expect(asked).toBe(1);
  });

  describe('someone else signs in while the request is out', () => {
    /** Ann presses, and Bob is the one signed in by the time the function answers. */
    async function bobDuringAnns(outcome: 'deleted' | 'data-deleted', told: boolean) {
      const p = world();
      p.w.outcome = outcome;
      p.w.words = 'The words of the function.';
      const panel = await annsPanel(p);
      const answer = gate();
      p.w.answer = answer.wait;
      panel.press();
      await vi.waitFor(() => expect(p.w.requests).toHaveLength(1));
      p.w.stored = BOB;
      if (told) p.w.tell(BOB);
      answer.open();
      await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
      expect(p.w.requests[0].token).toBe('ann-token');
      expect([...p.w.accounts]).toEqual(['bob']);
      expect(panel.button.disabled).toBe(true); // a second press would say "Nothing was deleted"
      return { ...p, panel };
    }

    it('deletes only the shown person, leaves the other signed in, and says so', async () => {
      const p = await bobDuringAnns('deleted', false);
      expect(p.auth.signOut).not.toHaveBeenCalled();
      expect(p.auth.admin.signOut).not.toHaveBeenCalled(); // the sign-in is gone, and its sessions with it
      expect(p.w.stored).toBe(BOB);
      expect(p.panel.message()).toBe(`The words of the function. ${OTHER_SIGNED_IN}`);
      expect(OTHER_SIGNED_IN).toBe('Meanwhile, this browser was signed in to a different account. That account was not deleted, and it stays signed in.');
    });

    it('ends the deleted person\'s own sessions, with their token, when their sign-in is kept', async () => {
      const p = await bobDuringAnns('data-deleted', false);
      expect(p.auth.signOut).not.toHaveBeenCalled();
      expect(p.auth.admin.signOut.mock.calls).toEqual([['ann-token', 'global']]);
      expect(p.w.stored).toBe(BOB);
      expect(p.panel.message()).toBe(`The words of the function. ${OTHER_SIGNED_IN}`);
    });

    it('never tells the other person that their account is deleted, then or at their own sign-out', async () => {
      const p = await bobDuringAnns('deleted', true);
      const status = () => p.panel.root.querySelector('.hw-signin-status')!.textContent;
      expect(p.panel.root.querySelector('.hw-signin-user')!.textContent).toBe('Signed in as bob@example.com');
      expect(status()).toBe('');
      p.w.tell(null); // Bob signs out in the other tab
      expect(p.panel.root.querySelector('.hw-signin-user')).toBeNull();
      expect(status()).toBe('');
    });

    it('answers all the same when ending the deleted person\'s sessions fails', async () => {
      const p = world();
      p.w.outcome = 'data-deleted';
      p.auth.getSession.mockImplementationOnce(async () => ({ data: { session: ANN }, error: null }));
      p.w.stored = BOB;
      p.auth.admin.signOut.mockRejectedValueOnce(new Error('offline'));
      expect(await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: p.f, expectedUserId: 'ann' })).toEqual({
        status: 'data-deleted',
        message: `${DELETED_MESSAGE} ${OTHER_SIGNED_IN}`,
        otherSession: true,
      });
    });

    it('leaves a session that names nobody', async () => {
      const p = world();
      p.auth.getSession.mockImplementationOnce(async () => ({ data: { session: ANN }, error: null }));
      p.w.stored = { access_token: 'x' } as FakeSession;
      expect(await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: p.f, expectedUserId: 'ann' })).toMatchObject({ otherSession: true });
      expect(p.auth.signOut).not.toHaveBeenCalled();
    });
  });

  describe('someone else signs in while a sign-out request is out', () => {
    /** Ann's deletion is answered, and Bob signs in while the `nth` sign-out request waits for the service. */
    async function bobDuringSignOut(outcome: 'deleted' | 'data-deleted', nth: number) {
      const p = world();
      p.w.outcome = outcome;
      const panel = await annsPanel(p);
      const requests = Array.from({ length: nth }, gate);
      p.w.logout = requests[0].wait;
      panel.press();
      for (const [i, request] of requests.entries()) {
        await vi.waitFor(() => expect(p.w.logouts).toHaveLength(i + 1));
        if (i + 1 < nth) p.w.logout = requests[i + 1].wait;
        else {
          p.w.stored = BOB;
          p.w.tell(BOB);
        }
        request.open();
      }
      await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
      return { ...p, panel };
    }

    it.each([
      ['deleted', 1, ['ann-token local']],
      ['data-deleted', 1, ['ann-token global']],
      ['data-deleted', 2, ['ann-token global', 'ann-token local']],
    ] as const)('leaves them signed in and never tells them their account is deleted (%s, request %i)', async (outcome, nth, logouts) => {
      const p = await bobDuringSignOut(outcome, nth);
      expect(p.w.stored).toBe(BOB);
      expect(p.w.logouts).toEqual(logouts);
      expect(p.panel.message()).toBe(`${DELETED_MESSAGE} ${OTHER_SIGNED_IN}`);
      expect(p.panel.shown()).toEqual(['Signed in as bob@example.com', '']);
      p.w.tell(null); // Bob signs out in the other tab
      expect(p.panel.shown()).toEqual(['signed out', '']);
    });
  });

  it('asks to end the person\'s other sessions even when they signed out in another tab, and signs out here when that fails', async () => {
    for (const fails of [false, true]) {
      const p = world();
      p.w.outcome = 'data-deleted';
      if (fails) p.auth.admin.signOut.mockRejectedValueOnce(new Error('offline'));
      else p.auth.getSession.mockImplementationOnce(async () => {
        p.w.stored = null; // signed out right after this answer
        return { data: { session: ANN }, error: null };
      });
      expect(await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: p.f, expectedUserId: 'ann' })).toEqual({ status: 'data-deleted', message: DELETED_MESSAGE });
      expect(p.auth.admin.signOut.mock.calls).toEqual([['ann-token', 'global']]);
      expect(p.w.stored).toBeNull();
    }
  });

  it('answers all the same when the sign-out fails', async () => {
    const p = world();
    p.auth.signOut.mockRejectedValueOnce(new Error('lock'));
    expect(await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: p.f, expectedUserId: 'ann' })).toEqual({ status: 'deleted', message: DELETED_MESSAGE });
  });

  it('signs out as before when nobody is signed in any more, or the session cannot be read', async () => {
    for (const later of [async () => ({ data: { session: null }, error: null }), async () => { throw new Error('lock'); }]) {
      const p = world();
      p.auth.getSession.mockImplementationOnce(async () => ({ data: { session: ANN }, error: null })).mockImplementationOnce(later).mockImplementationOnce(later);
      expect(await deleteAccount(CONFIRM_WORD, { client: p.client, env, fetch: p.f, expectedUserId: 'ann' })).toEqual({ status: 'deleted', message: DELETED_MESSAGE });
      expect(p.auth.signOut.mock.calls).toEqual([[{ scope: 'local' }]]);
    }
  });

  it('shows the function\'s refusal when the token is not the person\'s the session names', async () => {
    const p = world();
    const panel = await annsPanel(p);
    p.w.stored = { access_token: 'bob-token', user: ANN.user };
    panel.press();
    await vi.waitFor(() => expect(panel.message()).not.toBe('Deleting...'));
    expect([...p.w.accounts]).toEqual(['ann', 'bob']);
    expect(p.w.requests).toEqual([{ token: 'bob-token', body: { confirm: 'DELETE', expectedUserId: 'ann' } }]);
    expect(panel.message()).toBe(SIGN_IN_CHANGED);
    expect(p.auth.signOut).not.toHaveBeenCalled();
  });

  it('sends nothing without an id to expect, or for a session that names nobody', async () => {
    const f = vi.fn() as unknown as typeof fetch;
    const as = (session: unknown) => ({ auth: { getSession: async () => ({ data: { session }, error: null }) } }) as unknown as AccountClient;
    const refused = { status: 'error', message: SIGN_IN_CHANGED };
    const none = undefined as unknown as string;
    expect(await deleteAccount(CONFIRM_WORD, { client: as(ANN), env, fetch: f, expectedUserId: none })).toEqual(refused);
    expect(await deleteAccount(CONFIRM_WORD, { client: as({ access_token: 'x' }), env, fetch: f, expectedUserId: none })).toEqual(refused);
    expect(await deleteAccount(CONFIRM_WORD, { client: as({ access_token: 'x' }), env, fetch: f, expectedUserId: 'ann' })).toEqual(refused);
    expect(f).not.toHaveBeenCalled();
  });
});

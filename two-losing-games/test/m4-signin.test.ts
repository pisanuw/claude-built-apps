// @vitest-environment jsdom
/**
 * Milestone 4's entry and sign-in module in jsdom: the template's panel at the right of the top bar of a build with
 * the Supabase values, and none without them (AC-25); the run kept when a sign-in leaves the tab, shown again on the
 * way back and removed once read (AC-32, S2-3); and the person and Data API handed to the page.
 */
import { readFileSync } from 'node:fs';
import type { Session, User } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetLast, isSignInReturn, keepLast, LAST_KEY, takeLast } from '../src/lib/last-run';

const html = readFileSync('index.html', 'utf8');
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const byName = (name: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name) as HTMLButtonElement | undefined;
const later = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => {
  for (let i = 0; i < 6; i++) await later();
};

beforeEach(() => {
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
  window.scrollTo = () => undefined;
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock('../src/lib/supabase');
});

describe('the kept run (src/lib/last-run.ts)', () => {
  it('keeps "<pattern>/<seed>", reads it once, and drops anything else', () => {
    keepLast(sessionStorage, { pattern: 'ABB', seed: 7 });
    expect(sessionStorage.getItem(LAST_KEY)).toBe('ABB/7');
    expect(takeLast(sessionStorage)).toEqual({ pattern: 'ABB', seed: 7 });
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    expect(takeLast(sessionStorage)).toBeNull();
    for (const bad of ['ABC/1', 'ABB/0', 'ABB/1000000', 'ABB', '']) {
      sessionStorage.setItem(LAST_KEY, bad);
      expect(takeLast(sessionStorage), bad).toBeNull();
      expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    }
    keepLast(sessionStorage, null);
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    keepLast(sessionStorage, { pattern: 'A', seed: 1 });
    forgetLast(sessionStorage);
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    // A browser that keeps nothing.
    const throwing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } } as unknown as Storage;
    expect(() => keepLast(throwing, { pattern: 'A', seed: 1 })).not.toThrow();
    expect(takeLast(throwing)).toBeNull();
    expect(() => forgetLast(throwing)).not.toThrow();
    expect(takeLast(null)).toBeNull();
    expect(isSignInReturn('?code=abc')).toBe(true);
    expect(isSignInReturn('?token_hash=x&type=email')).toBe(true);
    expect(isSignInReturn('?x=1')).toBe(false);
    expect(isSignInReturn('')).toBe(false);
  });
});

describe('AC-32 and S2-3 the run shown again after a sign-in that left the page', () => {
  it("back from Google (?code=) with a kept run and no route: the same pattern and seed run again, and the key is gone", async () => {
    sessionStorage.setItem(LAST_KEY, 'ABB/7');
    history.replaceState(null, '', '/?code=abc');
    await import('../src/main');
    await settle();
    expect(location.hash).toBe('#/p/ABB/7');
    expect($('.result-pattern').textContent).toBe('ABB');
    expect($<HTMLInputElement>('#pattern').value).toBe('ABB');
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
  });

  it('back from an emailed link opened in the same tab (?token_hash=): the same', async () => {
    sessionStorage.setItem(LAST_KEY, 'AABB/1');
    history.replaceState(null, '', '/?token_hash=t&type=email');
    await import('../src/main');
    await settle();
    expect(location.hash).toBe('#/p/AABB');
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
  });

  it('the nearest cases: a load that is not a sign-in coming back drops the key and shows home; a route in the address wins', async () => {
    sessionStorage.setItem(LAST_KEY, 'ABB/7');
    await import('../src/main');
    await settle();
    expect(location.hash).toBe('');
    expect($('.result').textContent).toBe('');
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    vi.resetModules();
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    sessionStorage.setItem(LAST_KEY, 'ABB/7');
    history.replaceState(null, '', '/?code=abc#/p/AAB/3');
    await import('../src/main');
    await settle();
    expect(location.hash).toBe('#/p/AAB/3');
    expect($('.result-pattern').textContent).toBe('AAB');
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
  });

  it('a link opened in a new tab finds no key: home, nothing run', async () => {
    history.replaceState(null, '', '/?token_hash=t&type=email');
    await import('../src/main');
    await settle();
    expect(location.hash).toBe('');
    expect($('.result').textContent).toBe('');
  });
});

/** The supabase-js surface the sign-in panel and the page use, faked: auth events, and empty Data API answers. */
function fakeClient(session: Session | null = null) {
  const listeners: ((event: string, s: Session | null) => void)[] = [];
  const send = (event: string, s: Session | null) => listeners.forEach((l) => l(event, s));
  const empty = { data: [], error: null };
  // Each request carries its person's token (D-81): `setHeader` on every builder.
  const one: Record<string, unknown> = { setHeader: () => one, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  /** Every `Authorization` header a request was given, in order. */
  const headers: string[] = [];
  const call: Record<string, unknown> = { setHeader: (_k: string, v: string) => (headers.push(v), call), range: () => call, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(ok) };
  const query = { select: () => query, order: () => query, eq: () => query, range: () => query, setHeader: (_k: string, v: string) => (headers.push(v), query), maybeSingle: () => one, then: (ok: (v: unknown) => unknown) => Promise.resolve(empty).then(ok) };
  const client = {
    auth: {
      signInWithOAuth: vi.fn(async () => ({ data: { provider: 'google', url: 'https://accounts.google.com/o' }, error: null })),
      verifyOtp: vi.fn(async () => ({ data: { user: null, session: null }, error: null })),
      signOut: vi.fn(async () => {
        send('SIGNED_OUT', null);
        return { error: null };
      }),
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      onAuthStateChange: vi.fn((cb: (event: string, s: Session | null) => void) => {
        listeners.push(cb);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
    from: vi.fn(() => query),
    rpc: vi.fn(() => call),
  };
  return { client, headers, setStored: (s: Session | null) => (session = s), emit: (s: Session | null) => send(s ? 'SIGNED_IN' : 'SIGNED_OUT', s) };
}

const ann = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' } as User;
const annSession = { access_token: 'tok', user: ann } as Session;

describe('AC-25 the sign-in controls in the top bar', () => {
  it('a build without the Supabase values has no sign-in: the top bar is the name and the theme switch, and the game works', async () => {
    await import('../src/main');
    await settle();
    expect($('.signin-slot')).toBeNull();
    expect(byName('Sign in with Google')).toBeUndefined();
    expect([...$('.top-bar').children].map((c) => c.tagName.toLowerCase())).toEqual(['h1', 'hw-theme-toggle']);
  });

  it('with them: "Sign in with Google" and "Email code" at the right, before the theme switch; the code box after an email is sent', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const fake = fakeClient();
    vi.doMock('../src/lib/supabase', async (orig) => ({ ...(await orig<typeof import('../src/lib/supabase')>()), getSupabase: () => fake.client }));
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'sent', withCode: true }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    await import('../src/main');
    // The sign-in module is loaded after the game is drawn.
    await vi.waitFor(() => expect($('.hw-signin-google')).not.toBeNull());
    const bar = $('.top-bar');
    expect([...bar.children].map((c) => c.className || c.tagName.toLowerCase())).toEqual(['h1', 'signin-slot hw-signin', 'hw-theme-toggle']);
    const slot = $('.signin-slot');
    expect([...slot.querySelectorAll('.hw-signin-button')].map((b) => b.textContent!.trim()).slice(0, 2)).toEqual(['Sign in with Google', 'Email code']);
    byName('Email code', slot)!.click();
    const email = slot.querySelector<HTMLInputElement>('input[type="email"]')!;
    email.value = 'ann@example.com';
    email.form!.requestSubmit();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(slot.querySelector('label')!.textContent).toBe('Sign-in code');
    expect(slot.querySelector('input.hw-signin-code-input')).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('signed in: the person, "Sign out" and "Delete my account"; the page gets the person, records the visit and loads the list', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const fake = fakeClient(annSession);
    vi.doMock('../src/lib/supabase', async (orig) => ({ ...(await orig<typeof import('../src/lib/supabase')>()), getSupabase: () => fake.client }));
    await import('../src/main');
    await vi.waitFor(() => expect($('.hw-signin-person')).not.toBeNull());
    await settle();
    const slot = $('.signin-slot');
    expect(slot.querySelector('.hw-signin-person')!.textContent).toContain('ann@example.com');
    expect(byName('Sign out', slot)).toBeDefined();
    expect(slot.querySelector('.hw-account-delete summary')!.textContent).toBe('Delete my account');
    expect(fake.client.rpc).toHaveBeenCalledWith('touch_visit');
    expect(fake.client.from).toHaveBeenCalledWith('patterns');
    // The list loaded (empty), with no failure line.
    await vi.waitFor(() => expect($('.tried .empty')).not.toBeNull());
    expect($('.account-note').textContent).toBe('');
    // About now says the account's rows.
    location.hash = '#/about';
    await settle();
    expect($('.about').textContent).toContain('If you sign in, Supabase keeps your account and your patterns');
    byName('Sign out', slot)!.click();
    await settle();
    expect(byName('Sign in with Google', slot)).toBeDefined();
  });
});

describe('AC-32 and S2-3 where the run is kept (src/signin.ts)', () => {
  async function start(session: Session | null = null) {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
    const fake = fakeClient(session);
    vi.doMock('../src/lib/supabase', async (orig) => ({ ...(await orig<typeof import('../src/lib/supabase')>()), getSupabase: () => fake.client }));
    const { startSignIn } = await import('../src/signin');
    const slot = document.createElement('div');
    document.body.append(slot);
    let shown: { pattern: string; seed: number } | null = { pattern: 'ABB', seed: 7 };
    const people: unknown[] = [];
    const link = startSignIn({ slot, shown: () => shown, session: () => sessionStorage });
    link.subscribe((p) => people.push(p));
    await settle();
    return { fake, slot, people, setShown: (s: typeof shown) => (shown = s), link };
  }

  it("D-81: the event's session is kept before the page hears of the person: with nothing stored, the requests the page makes at once carry that session's token", async () => {
    const t = await start(null);
    const bob = { access_token: 'tok-bob', user: { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' } } as Session;
    t.link.subscribe((p) => {
      if (p) void t.link.api.touchVisit(p.id);
    });
    t.fake.emit(bob);
    await settle();
    expect(t.fake.headers).toEqual(['Bearer tok-bob']);
  });

  it("D-81, the nearest case and another form: a stored session of the person is used (it may be fresher); the stored session of someone else is not, and with neither, nothing is sent", async () => {
    const ann2 = { access_token: 'tok-ann-stored', user: ann } as Session;
    const t = await start(ann2);
    t.fake.emit({ access_token: 'tok-ann-event', user: ann } as Session);
    await settle();
    t.fake.headers.length = 0;
    await t.link.api.load(ann.id);
    expect(t.fake.headers).toEqual(['Bearer tok-ann-stored']);
    t.fake.setStored({ access_token: 'tok-bob', user: { id: 'bob', email: null } } as unknown as Session);
    t.fake.headers.length = 0;
    await t.link.api.load(ann.id);
    expect(t.fake.headers).toEqual(['Bearer tok-ann-event']);
    t.fake.emit(null);
    t.fake.headers.length = 0;
    await expect(t.link.api.load(ann.id)).rejects.toThrow('no session for this person');
    expect(t.fake.headers).toEqual([]);
  });

  it('"Sign in with Google" keeps the run shown; with nothing shown it keeps nothing', async () => {
    const t = await start();
    byName('Sign in with Google', t.slot)!.click();
    expect(t.fake.client.auth.signInWithOAuth).toHaveBeenCalled();
    expect(sessionStorage.getItem(LAST_KEY)).toBe('ABB/7');
    sessionStorage.clear();
    t.setShown(null);
    byName('Sign in with Google', t.slot)!.click();
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
  });

  it('an emailed code asked here, then the page goes (the link opened in this tab): the run is kept; not before asking, and not once signed in', async () => {
    const t = await start();
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'sent', withCode: true }), { status: 200, headers: { 'content-type': 'application/json' } })));
    byName('Email code', t.slot)!.click();
    const email = t.slot.querySelector<HTMLInputElement>('input[type="email"]')!;
    email.value = 'ann@example.com';
    email.form!.requestSubmit();
    await settle();
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem(LAST_KEY)).toBe('ABB/7');
    sessionStorage.clear();
    // The code signs Ann in on the page itself: nothing is left waiting.
    t.fake.emit(annSession);
    await settle();
    expect(t.people.at(-1)).toEqual({ id: ann.id, email: 'ann@example.com' });
    window.dispatchEvent(new Event('pagehide'));
    expect(sessionStorage.getItem(LAST_KEY)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('the person handed to the page has an id and an email (or null), and the Delete my account control comes from the platform', async () => {
    const t = await start(annSession);
    expect(t.people).toContainEqual({ id: ann.id, email: 'ann@example.com' });
    const box = t.link.deleteAccount!(() => undefined, ann.id);
    expect(box.querySelector('summary')!.textContent).toBe('Delete my account');
    // Its request is for the person it was made for: one that names nobody deletes nothing.
    const asked: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (asked.push(JSON.parse(String(init.body))), new Response(JSON.stringify({ status: 'error', message: 'Not now.' }), { status: 500 }))));
    const word = box.querySelector('input')!;
    word.value = 'DELETE';
    word.dispatchEvent(new Event('input'));
    box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    vi.unstubAllGlobals();
    expect(asked).toEqual([{ confirm: 'DELETE', expectedUserId: ann.id }]);
    t.fake.emit({ access_token: 'x', user: { id: 'u2' } as User } as Session);
    await settle();
    expect(t.people.at(-1)).toEqual({ id: 'u2', email: null });
  });
});

// @vitest-environment jsdom
/**
 * src/signin.ts (AC-32): the template's panel in the top bar's slot. A build without Supabase env draws the same two
 * buttons over a client that signs nobody in and makes no request; a build with it hands over the person and the
 * account's data. "Delete my account" tells the page only of a deletion, not of "Sign in again".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIGN_IN_AGAIN } from '../src/lib/account';
import { PREVIEW_SIGN_IN, previewSendLink } from '../src/lib/preview';
import { resetSupabase } from '../src/lib/supabase';
import { DELETE_ACCOUNT_WORKS, onlyDeletions, startSignIn } from '../src/signin';

afterEach(() => {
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

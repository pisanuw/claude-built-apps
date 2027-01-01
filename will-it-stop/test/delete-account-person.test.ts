// @vitest-environment jsdom
/**
 * "Delete my account" in the signed-in person's panel deletes the person the panel shows: the request names them
 * (`expectedUserId`), and nothing is sent when the browser's session is someone else's by the press. A panel that
 * names nobody would answer "Nothing was deleted" to every press.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { Session, User } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGN_IN_CHANGED } from '../src/lib/account';
import { mountSignIn, type AuthClient } from '../src/lib/auth';

const as = (id: string): Session => ({ access_token: `${id}-token`, user: { id, email: `${id}@example.com` } as User }) as Session;
const env = { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon' };

/** The panel over one browser's session; `tell` is the library's event, `store` another tab's sign-in before it. */
function panel(first: Session) {
  let stored: Session | null = first;
  let listener: ((event: string, s: Session | null) => void) | null = null;
  const auth = {
    getSession: vi.fn(async () => ({ data: { session: stored }, error: null })),
    signOut: vi.fn(async () => ((stored = null), { error: null })),
    admin: { signOut: vi.fn(async () => ({ data: null, error: null })) },
    onAuthStateChange: vi.fn((cb: typeof listener) => ((listener = cb), { data: { subscription: { unsubscribe: () => undefined } } })),
  };
  const sent: { token: string | null; body: unknown }[] = [];
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    sent.push({ token: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ status: 'error', message: 'Not now.' }), { status: 500 });
  });
  const root = document.createElement('div');
  document.body.append(root);
  mountSignIn(root, { client: { auth } as unknown as AuthClient, redirectTo: 'https://x/', profileClient: false, completeFromUrl: false, deleteOptions: { env, fetch: send as unknown as typeof fetch } });
  const control = () => root.querySelector('.hw-account-delete')!;
  return {
    sent,
    control,
    store: (s: Session) => (stored = s),
    tell: (s: Session) => ((stored = s), listener?.('SIGNED_IN', s)),
    shown: () => vi.waitFor(() => expect(control()).not.toBeNull()),
    async press() {
      const box = control();
      const word = box.querySelector('input')!;
      word.value = 'DELETE';
      word.dispatchEvent(new Event('input'));
      box.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await vi.waitFor(() => expect(box.querySelector('[role="status"]')!.textContent).not.toMatch(/^(Deleting\.\.\.)?$/));
      return box.querySelector('[role="status"]')!.textContent;
    },
  };
}

beforeEach(() => document.body.replaceChildren());

describe('"Delete my account" in the panel', () => {
  it('asks for the person it shows, and after a change of person for the new one', async () => {
    const p = panel(as('ann'));
    await p.shown();
    expect(await p.press()).toBe('Not now.');
    p.tell(as('bob'));
    await p.shown();
    expect(await p.press()).toBe('Not now.');
    expect(p.sent).toEqual([
      { token: 'Bearer ann-token', body: { confirm: 'DELETE', expectedUserId: 'ann' } },
      { token: 'Bearer bob-token', body: { confirm: 'DELETE', expectedUserId: 'bob' } },
    ]);
  });

  it('sends nothing when another tab signed someone else in and this page was not told', async () => {
    const p = panel(as('ann'));
    await p.shown();
    p.store(as('bob'));
    expect(await p.press()).toBe(SIGN_IN_CHANGED);
    expect(p.sent).toEqual([]);
  });

  it.runIf(existsSync('../platform/templates/app/src/lib/account.ts'))("src/lib/account.ts is the template's, byte for byte", () => {
    expect(readFileSync('src/lib/account.ts', 'utf8')).toBe(readFileSync('../platform/templates/app/src/lib/account.ts', 'utf8'));
  });
});

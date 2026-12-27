/**
 * signin-boot.ts, the sign-in chunk main.ts loads when the build has the public Supabase values: it hands the
 * session the template's onAuth (a user as { id, email }), the controls with "Delete my account" sending through the
 * session's fetch, and the person's history through the app's one client.
 */
import { describe, expect, it, vi } from 'vitest';

const seen: { mount?: unknown; client?: unknown } = {};
vi.mock('../src/lib/auth', () => ({
  onAuth: (cb: (u: { id: string; email?: string } | null) => void) => {
    cb({ id: 'u1', email: 'a@b.c' });
    cb({ id: 'u2' });
    cb(null);
    return () => undefined;
  },
  mountSignIn: (_host: HTMLElement, opts: unknown) => {
    seen.mount = opts;
    return () => undefined;
  },
}));
vi.mock('../src/lib/supabase', () => ({
  getSupabase: () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: null })), from: vi.fn() };
    seen.client = client;
    return client;
  },
}));

describe('signin-boot.ts', () => {
  it('passes people on as { id, email }, the delete fetch to the controls, and a cloud on the app\'s client', async () => {
    const { signIn } = await import('../src/signin-boot');
    const people: unknown[] = [];
    signIn.onAuth((p) => people.push(p));
    expect(people).toEqual([{ id: 'u1', email: 'a@b.c' }, { id: 'u2', email: null }, null]);
    const f = (async () => new Response('{}')) as typeof fetch;
    signIn.mountSignIn!({} as HTMLElement, f);
    expect(seen.mount).toEqual({ deleteOptions: { fetch: f } });
    const cloud = signIn.cloudFor!({ id: 'u1', email: null });
    await cloud.touch();
    expect((seen.client as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith('touch_person');
  });
});

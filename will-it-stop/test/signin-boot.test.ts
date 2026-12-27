/**
 * signin-boot.ts, the sign-in chunk main.ts loads when the build has the public Supabase values: it hands the
 * session the template's onAuth (a user as { id, email }), the controls with "Delete my account" sending through the
 * session's fetch, and the person's history through a Data API client of that person's own, whose session is read
 * from the sign-in client at each request (lib/person-client.ts).
 */
import { describe, expect, it, vi } from 'vitest';

const seen: { mount?: unknown; pinned?: unknown[]; rpc: string[] } = { rpc: [] };
let current: { user: { id: string }; access_token: string } | null = { user: { id: 'u1' }, access_token: 'tok-1' };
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
  supabaseEnv: () => ({ url: 'https://db.example', anonKey: 'anon' }),
  getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: current } }) } }),
}));
vi.mock('../src/lib/person-client', () => ({
  personClient: (url: string, key: string, id: string, session: () => Promise<unknown>) => {
    seen.pinned = [url, key, id, session];
    return { from: vi.fn(), rpc: async (fn: string) => (seen.rpc.push(fn), { data: null, error: null }) };
  },
}));

describe('signin-boot.ts', () => {
  it('passes people on as { id, email }, the delete fetch to the controls, and a cloud on the person\'s own client', async () => {
    const { signIn } = await import('../src/signin-boot');
    const people: unknown[] = [];
    signIn.onAuth((p) => people.push(p));
    expect(people).toEqual([{ id: 'u1', email: 'a@b.c' }, { id: 'u2', email: null }, null]);
    const f = (async () => new Response('{}')) as typeof fetch;
    signIn.mountSignIn!({} as HTMLElement, f);
    expect(seen.mount).toEqual({ deleteOptions: { fetch: f } });
    const cloud = signIn.cloudFor!({ id: 'u1', email: null });
    await cloud.touch();
    expect(seen.rpc).toEqual(['touch_person']);
    const [url, key, id, session] = seen.pinned as [string, string, string, () => Promise<unknown>];
    expect([url, key, id]).toEqual(['https://db.example', 'anon', 'u1']);
    // The session read at each request: whose it is and its token, or none.
    expect(await session()).toEqual({ userId: 'u1', token: 'tok-1' });
    current = null;
    expect(await session()).toBeNull();
  });
});

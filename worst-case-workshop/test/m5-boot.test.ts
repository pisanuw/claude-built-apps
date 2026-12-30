// @vitest-environment jsdom
/**
 * Milestone 5's wiring: src/account-boot.ts hands the page the template's sign-in, the person from onAuth and the
 * person's data through the app's client (waiting for that person's session); and the page's own download.
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = { user: { id: 'u-1', email: 'ann@example.com' }, access_token: 'token-of-u-1' };
const client = {
  auth: { getSession: vi.fn(async () => ({ data: { session } })) },
  rpc: vi.fn(async () => ({ data: null, error: null })),
  from: vi.fn(),
};
const calls: string[] = [];
vi.mock('../src/lib/supabase', async (original) => ({
  ...(await original<typeof import('../src/lib/supabase')>()),
  getSupabase: () => client,
  supabaseEnv: () => ({ url: 'https://auth.example.test', anonKey: 'anon-key' }),
}));
vi.mock('../src/lib/auth', () => ({
  onAuth: (cb: (u: unknown) => void, c: unknown) => {
    calls.push(`onAuth ${c === client}`);
    cb(session.user);
    cb(null);
    return () => undefined;
  },
  mountSignIn: (el: HTMLElement, o: { client: unknown }) => {
    calls.push(`mountSignIn ${el.id} ${o.client === client}`);
    return () => undefined;
  },
}));

afterEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
});

describe('src/account-boot.ts', () => {
  it('gives the person from onAuth, the sign-in with the app\'s client, and the person\'s data through it', async () => {
    const { accountHooks } = await import('../src/account-boot');
    const hooks = accountHooks();
    const people: unknown[] = [];
    hooks.onPerson((p) => people.push(p));
    expect(people).toEqual([{ id: 'u-1', email: 'ann@example.com' }, null]);
    const el = Object.assign(document.createElement('div'), { id: 'signin' });
    hooks.mountSignIn(el);
    // The person's calls go to the Data API with the token of the session the app's client holds (R5.1-1).
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push(`${init?.method} ${String(input)} ${new Headers(init?.headers).get('authorization')}`);
        return new Response(null, { status: 204 });
      }),
    );
    await hooks.dataFor('u-1').touchVisit();
    expect(sent).toEqual(['POST https://auth.example.test/rest/v1/rpc/touch_visit Bearer token-of-u-1']);
    expect(client.rpc).not.toHaveBeenCalled();
    // A call for someone whose session this client does not hold is not sent.
    await expect(hooks.dataFor('u-2').touchVisit()).rejects.toThrow('session_moved');
    expect(sent).toHaveLength(1);
    expect(calls).toEqual(['onAuth true', 'mountSignIn signin true']);
    vi.unstubAllGlobals();
  }, 10_000);

  it('without the Supabase values it refuses to start', async () => {
    const { accountHooks } = await import('../src/account-boot');
    expect(() => accountHooks(client as never, null)).toThrow('Supabase is not configured.');
  });

  it('boot connects the page: the sign-in in the top bar', async () => {
    const html = fs.readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    const { mountApp } = await import('../src/ui/app');
    const { boot } = await import('../src/account-boot');
    const app = mountApp(document.getElementById('main')!, { store: null, clipboard: null });
    boot(app);
    expect(document.querySelector('.top-actions #signin')).not.toBeNull();
    expect(calls).toContain('mountSignIn signin true');
    // Connecting twice changes nothing.
    boot(app);
    expect(document.querySelectorAll('#signin')).toHaveLength(1);
    app.destroy();
  });
});

describe('the page\'s own download (AC-33)', () => {
  it('hands the file over from the page: a link to a blob, clicked and removed', async () => {
    const html = fs.readFileSync('index.html', 'utf8');
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), 'blob:x'));
    URL.revokeObjectURL = vi.fn();
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(`${this.download} ${this.getAttribute('href')}`);
    });
    const { mountApp } = await import('../src/ui/app');
    const { World, fakeAccount, ANN } = await import('./fakes');
    const world = new World();
    const acct = fakeAccount(world);
    const app = mountApp(document.getElementById('main')!, { store: null, clipboard: null, account: acct.hooks });
    acct.set(ANN);
    await vi.waitFor(() => expect(document.querySelector('.saved-empty')).not.toBeNull());
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Download my data')!.click();
    await vi.waitFor(() => expect(clicks).toEqual(['worst-case-workshop-my-data.json blob:x']));
    const textOf = (blob: Blob) => new Promise<string>((r) => Object.assign(new FileReader(), { onload: (e: ProgressEvent<FileReader>) => r(e.target!.result as string) }).readAsText(blob));
    expect(JSON.parse(await textOf(created[0]))).toEqual({ arrangements: [], visit: expect.objectContaining({}) });
    expect(document.querySelector('a[download]')).toBeNull();
    await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x'));
    app.destroy();
  });
});

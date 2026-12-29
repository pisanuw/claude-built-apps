// @vitest-environment jsdom
/**
 * R4.1-5: the signed-in layer is a chunk of its own, fetched after the first drawing. When it cannot load, the header's
 * place for sign-in says so and the puzzle plays on; when it loads, the layer is mounted and nothing is said.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type App } from '../src/ui/app';
import { SIGN_IN_LOAD_FAILED, startAccount } from '../src/ui/signin-chunk';

let root: HTMLElement;
let app: App;
const slot = () => root.querySelector('.signin-slot') as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  root = document.createElement('div');
  document.body.replaceChildren(root);
  app = mount(root, { clipboard: null, reducedMotion: true, storage: null, signIn: true });
});

describe('R4.1-5 the sign-in chunk', () => {
  it('a chunk that does not load: the header says so, with no unhandled rejection, and the puzzle still plays', async () => {
    await startAccount(app, root, () => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    expect(slot().textContent).toBe(SIGN_IN_LOAD_FAILED);
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add a twist')?.click();
    root.querySelector<HTMLButtonElement>('.strand-pick')?.click();
    root.querySelector<HTMLButtonElement>('.choice')?.click();
    expect(root.querySelector('.count')?.textContent).toBe('12');
  });

  it('the nearest case: a chunk that loads is mounted and nothing is said', async () => {
    const mountAccount = vi.fn();
    await startAccount(app, root, async () => ({ mountAccount }));
    expect(mountAccount).toHaveBeenCalledWith(app, root);
    expect(slot().textContent).toBe('');
  });

  it('another form: a chunk that loads but throws as it starts says the same', async () => {
    await startAccount(app, root, async () => ({
      mountAccount: () => {
        throw new Error('no storage');
      },
    }));
    expect(slot().textContent).toBe(SIGN_IN_LOAD_FAILED);
  });

  it('the default loader brings the real layer: the template\'s two buttons', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    try {
      await startAccount(app, root);
      await vi.waitFor(() =>
        expect([...slot().querySelectorAll(':scope > button')].map((b) => b.textContent?.trim())).toEqual(['Sign in with Google', 'Email code']),
      );
      expect(slot().textContent).not.toContain(SIGN_IN_LOAD_FAILED);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });
});

// @vitest-environment jsdom
/**
 * R6.1-2: src/main.ts in a build with the Supabase values. A boot that throws before it connects the account gives
 * the admin page its error and "Try again", as a module that cannot be loaded does (D-57), with no unhandled
 * rejection; a boot that connects is not overruled (R6.1-4 (b)).
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const boot = vi.fn();
vi.mock('../src/account-boot', () => ({ boot: (...a: unknown[]) => boot(...a) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  boot.mockReset();
});

async function load(): Promise<HTMLElement> {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://auth.hintwise.org');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  document.body.innerHTML = bodyHtml;
  history.replaceState(null, '', '/#/admin');
  await import('../src/main');
  return document.getElementById('main')!;
}

describe('R6.1-2 a boot that throws', () => {
  it('gives the admin page "Could not load the list." with "Try again", and no unhandled rejection', async () => {
    const rejections: unknown[] = [];
    const onRejection = (e: unknown) => rejections.push(e);
    process.on('unhandledRejection', onRejection);
    boot.mockImplementation(() => {
      throw new Error('createClient failed');
    });
    const main = await load();
    await vi.waitFor(() => expect(main.querySelector('#admin-status')?.textContent).toBe('Could not load the list.'));
    expect([...main.querySelectorAll('button')].map((b) => b.textContent)).toContain('Try again');
    await new Promise((r) => setTimeout(r, 0));
    process.off('unhandledRejection', onRejection);
    expect(rejections).toEqual([]);
    expect(boot).toHaveBeenCalledTimes(1);
  });

  it('the nearest case: a boot that does not throw leaves the page waiting for the account ("Loading people...")', async () => {
    boot.mockImplementation(() => undefined);
    const main = await load();
    await vi.waitFor(() => expect(boot).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(main.querySelector('#admin-status')?.textContent).toBe('Loading people...');
  });
});

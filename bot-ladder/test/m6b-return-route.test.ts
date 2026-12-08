/**
 * R2.1-8 (2), R6b.1-2 and R6b.1-5 (5): the page a person left for Google's sign-in is put back once when the page
 * starts again, within RETURN_MS.
 */
import { describe, expect, it } from 'vitest';
import { rememberRoute, restoreRoute, RETURN_KEY, RETURN_MS } from '../src/ui/return-route.ts';

function tab() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}
const T = 1_800_000_000_000;
const HOME = { hash: '', pathname: '/', search: '' };

describe('R2.1-8 (2): a shared link survives sign-in with Google', () => {
  it('keeps a route with its time and puts it back once, keeping the address\'s path and query', () => {
    const t = tab();
    rememberRoute(t, '#/version/2b1f0c3e-0000-4000-8000-000000000001', T);
    expect(t.map.get(RETURN_KEY)).toBe(`${T} #/version/2b1f0c3e-0000-4000-8000-000000000001`);
    const urls: string[] = [];
    restoreRoute(t, { hash: '', pathname: '/', search: '?code=abc' }, (u) => urls.push(u), T + 5000);
    expect(urls).toEqual(['/?code=abc#/version/2b1f0c3e-0000-4000-8000-000000000001']);
    expect(t.map.has(RETURN_KEY)).toBe(false);
    restoreRoute(t, HOME, (u) => urls.push(u), T + 6000);
    expect(urls).toHaveLength(1);
  });

  it('keeps no hash that is not a route (and clears an older one), and does not replace an address that already has one', () => {
    const t = tab();
    for (const h of ['#', '#notes', '#/x"><img>', `#/${'a'.repeat(300)}`]) rememberRoute(t, h, T);
    expect(t.map.size).toBe(0);
    rememberRoute(t, '#/ladder/agent', T);
    rememberRoute(t, '', T);
    expect(t.map.size).toBe(0);
    rememberRoute(t, '#/ladder/agent', T);
    const urls: string[] = [];
    restoreRoute(t, { hash: '#/docs', pathname: '/', search: '' }, (u) => urls.push(u), T + 1);
    expect(urls).toEqual([]);
    expect(t.map.size).toBe(0);
  });

  it('R6b.1-5 (5): a route kept longer ago than RETURN_MS, or with a time from the future, is dropped, not put back', () => {
    const urls: string[] = [];
    for (const at of [T + RETURN_MS, T + RETURN_MS + 1]) {
      const t = tab();
      rememberRoute(t, '#/docs', T);
      restoreRoute(t, HOME, (u) => urls.push(u), at);
      expect(t.map.size).toBe(0);
    }
    const f = tab();
    rememberRoute(f, '#/docs', T + 1000);
    restoreRoute(f, HOME, (u) => urls.push(u), T);
    expect(urls).toEqual([]);
    const ok = tab();
    rememberRoute(ok, '#/docs', T);
    restoreRoute(ok, HOME, (u) => urls.push(u), T + RETURN_MS - 1);
    expect(urls).toEqual(['/#/docs']);
  });

  it('R6b.1-5 (7), M7: a stored value that is not a route is not put back, whatever wrote it', () => {
    const urls: string[] = [];
    for (const bad of [`${T} #/x"><img>`, `${T} https://evil.example/`, `${T} #notes`, `${T}`, 'nonsense']) {
      const t = tab();
      t.setItem(RETURN_KEY, bad);
      restoreRoute(t, HOME, (u) => urls.push(u), T + 1);
      expect(t.map.size, bad).toBe(0);
    }
    expect(urls).toEqual([]);
  });

  it('a storage that throws, or none, changes nothing', () => {
    const bad = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
      removeItem: () => {},
    };
    expect(() => rememberRoute(bad, '#/docs')).not.toThrow();
    const urls: string[] = [];
    restoreRoute(bad, HOME, (u) => urls.push(u));
    restoreRoute(null, HOME, (u) => urls.push(u));
    rememberRoute(null, '#/docs');
    expect(urls).toEqual([]);
  });
});

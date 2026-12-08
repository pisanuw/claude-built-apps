/** R2.1-8 (2): the page a person left for Google's sign-in is put back once when the page starts again. */
import { describe, expect, it } from 'vitest';
import { rememberRoute, restoreRoute, RETURN_KEY } from '../src/ui/return-route.ts';

function tab() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}

describe('R2.1-8 (2): a shared link survives sign-in with Google', () => {
  it('keeps a route and puts it back once, keeping the address\'s path and query', () => {
    const t = tab();
    rememberRoute(t, '#/version/2b1f0c3e-0000-4000-8000-000000000001');
    expect(t.map.get(RETURN_KEY)).toBe('#/version/2b1f0c3e-0000-4000-8000-000000000001');
    const urls: string[] = [];
    restoreRoute(t, { hash: '', pathname: '/', search: '?code=abc' }, (u) => urls.push(u));
    expect(urls).toEqual(['/?code=abc#/version/2b1f0c3e-0000-4000-8000-000000000001']);
    expect(t.map.has(RETURN_KEY)).toBe(false);
    restoreRoute(t, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u));
    expect(urls).toHaveLength(1);
  });

  it('keeps no hash that is not a route, and does not replace an address that already has one', () => {
    const t = tab();
    for (const h of ['', '#', '#notes', '#/x"><img>', `#/${'a'.repeat(300)}`]) rememberRoute(t, h);
    expect(t.map.size).toBe(0);
    rememberRoute(t, '#/ladder/agent');
    const urls: string[] = [];
    restoreRoute(t, { hash: '#/docs', pathname: '/', search: '' }, (u) => urls.push(u));
    expect(urls).toEqual([]);
    expect(t.map.size).toBe(0);
  });

  it('a storage that throws, or none, changes nothing', () => {
    const bad = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => {} };
    expect(() => rememberRoute(bad, '#/docs')).not.toThrow();
    const urls: string[] = [];
    restoreRoute(bad, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u));
    restoreRoute(null, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u));
    rememberRoute(null, '#/docs');
    expect(urls).toEqual([]);
  });
});

// @vitest-environment node
/**
 * AC-55: what survives Google's round trip, in this tab's sessionStorage: the route and the waiting save, each with
 * its time, put back once when less than 10 minutes old. Bot Ladder's return-route tests are the pattern.
 */
import { describe, expect, it } from 'vitest';
import { clearWaitingSave, isRoute, markWaitingSave, rememberRoute, restoreRoute, RETURN_KEY, RETURN_MS, takeWaitingSave, WAITING_KEY, waitingStillFresh, type TabStore } from '../src/ui/return-route';

function store(): TabStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const broken: TabStore = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};
const T = Date.parse('2026-12-12T09:00:00Z');

describe('AC-55: the route across the round trip', () => {
  it('keeps a route with its time and puts it back once, keeping ?code= for the sign-in library', () => {
    const t = store();
    rememberRoute(t, '#/s/0123456789abcdef', T);
    expect(t.map.get(RETURN_KEY)).toBe(`${T} #/s/0123456789abcdef`);
    const urls: string[] = [];
    restoreRoute(t, { hash: '', pathname: '/', search: '?code=abc' }, (u) => urls.push(u), T + 5000);
    expect(urls).toEqual(['/?code=abc#/s/0123456789abcdef']);
    restoreRoute(t, { hash: '', pathname: '/', search: '?code=abc' }, (u) => urls.push(u), T + 6000);
    expect(urls).toHaveLength(1);
  });

  it('the workspace keeps nothing and clears an older route; a route 10 minutes old, an address with its own hash, or a bad route is not put back', () => {
    const t = store();
    rememberRoute(t, '#/models', T);
    rememberRoute(t, '#/', T);
    expect(t.map.has(RETURN_KEY)).toBe(false);
    rememberRoute(t, '', T);
    expect(t.map.has(RETURN_KEY)).toBe(false);
    const urls: string[] = [];
    rememberRoute(t, '#/models', T);
    restoreRoute(t, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u), T + RETURN_MS);
    rememberRoute(t, '#/models', T);
    restoreRoute(t, { hash: '#/about', pathname: '/', search: '' }, (u) => urls.push(u), T + 1);
    t.map.set(RETURN_KEY, `${T} #/<script>`);
    restoreRoute(t, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u), T + 1);
    t.map.set(RETURN_KEY, `${T + 5000} #/models`);
    restoreRoute(t, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u), T);
    expect(urls).toEqual([]);
    expect(isRoute('#/s/0123456789abcdef')).toBe(true);
    expect(isRoute('#/s/<img>')).toBe(false);
  });

  it('blocked or absent storage keeps nothing and throws nothing', () => {
    const urls: string[] = [];
    expect(() => rememberRoute(broken, '#/models', T)).not.toThrow();
    expect(() => rememberRoute(null, '#/models', T)).not.toThrow();
    expect(() => restoreRoute(broken, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u), T)).not.toThrow();
    restoreRoute(null, { hash: '', pathname: '/', search: '' }, (u) => urls.push(u), T);
    expect(urls).toEqual([]);
  });
});

describe('AC-55: the waiting save', () => {
  it('is marked with its time, taken once while fresh, and cleared', () => {
    const t = store();
    markWaitingSave(t, T);
    expect(t.map.get(WAITING_KEY)).toBe(String(T));
    expect(takeWaitingSave(t, T + RETURN_MS - 1)).toBe(T);
    expect(takeWaitingSave(t, T + 1)).toBeNull();
    markWaitingSave(t, T);
    expect(takeWaitingSave(t, T + RETURN_MS)).toBeNull();
    expect(t.map.has(WAITING_KEY)).toBe(false);
    markWaitingSave(t, T);
    clearWaitingSave(t);
    expect(takeWaitingSave(t, T)).toBeNull();
    t.map.set(WAITING_KEY, 'not a time');
    expect(takeWaitingSave(t, T)).toBeNull();
  });

  it('fresh for the first 10 minutes only; never without a mark', () => {
    expect(waitingStillFresh(T, T + RETURN_MS - 1)).toBe(true);
    expect(waitingStillFresh(T, T + RETURN_MS)).toBe(false);
    expect(waitingStillFresh(T + 1, T)).toBe(false);
    expect(waitingStillFresh(null, T)).toBe(false);
  });

  it('blocked storage throws nothing', () => {
    expect(() => markWaitingSave(broken, T)).not.toThrow();
    expect(() => clearWaitingSave(broken)).not.toThrow();
    expect(takeWaitingSave(broken, T)).toBeNull();
    expect(takeWaitingSave(null, T)).toBeNull();
  });
});

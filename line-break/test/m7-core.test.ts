// @vitest-environment jsdom
/**
 * Milestone 7's small pieces: R3.1-11 (Google's Dark G asset, byte for byte, and the button holding both themes) and
 * the reader of the sign-in session auth-js keeps (src/lib/stored-session.ts; R6.3-1, M3-D2).
 */
import { describe, expect, it } from 'vitest';
import dark from '../src/lib/google-g-dark.svg?raw';
import light from '../src/lib/google-g-light.svg?raw';
import { googleButton, googleLogoSvg } from '../src/lib/auth';
import { sessionKey, storedSignIn, storedUserId } from '../src/lib/stored-session';
import { FakeStorage } from './helpers/page';

const sha = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');

describe('R3.1-11: the Google button on the dark page', () => {
  it('ships Google\'s Dark G asset byte for byte, and only moves its viewport, as the Light one', async () => {
    // sha256 of "Theme=Dark, Show text=No, Shape=Square, Platform=Android+Web.svg" from signin-assets.zip (30 Dec 2026).
    expect(await sha(dark)).toBe('2f7ecc307b1db0f1738456269ee2c4433b3a73c35060ced67a9afcfc6821e786');
    const svg = googleLogoSvg('dark');
    expect(svg.startsWith('<svg width="20" height="20" viewBox="10 10 20 20" focusable="false" aria-hidden="true"')).toBe(true);
    expect(svg.slice(svg.indexOf('>'))).toBe(dark.slice(dark.indexOf('>')));
    // The two assets differ only in the artboard's fill and stroke (and their element ids): the same G.
    const strip = (t: string) => t.replace(/1298_1251[69]/g, '').replace('fill="white"', 'F').replace('fill="#131314"', 'F').replace('stroke="#747775"', 'S').replace('stroke="#8E918F"', 'S');
    expect(strip(dark)).toBe(strip(light));
    expect(googleLogoSvg()).toBe(googleLogoSvg('light'));
  });

  it('the button holds both Gs, each hidden from assistive technology, and one accessible name', () => {
    const b = googleButton(() => undefined);
    const logos = [...b.querySelectorAll('.hw-signin-google-logo')];
    expect(logos.map((l) => l.className)).toEqual(['hw-signin-google-logo hw-g-light', 'hw-signin-google-logo hw-g-dark']);
    expect(logos.every((l) => l.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(logos[1].querySelector('svg path')?.getAttribute('fill')).toBe('#131314');
    expect(b.querySelector('.hw-signin-label')?.textContent).toBe('Sign in with Google');
    expect((b.textContent ?? '').trim()).toBe('Sign in with Google');
  });
});

describe('the sign-in session auth-js keeps in this browser', () => {
  const KEY = 'sb-auth-auth-token';
  const session = (id: unknown, refresh: unknown = 'r') => JSON.stringify({ access_token: 'a', refresh_token: refresh, expires_at: 1, user: { id } });

  it('is named as supabase-js names it, from the project URL', () => {
    expect(sessionKey('https://auth.hintwise.org')).toBe(KEY);
    expect(sessionKey('https://abcdefgh.supabase.co/')).toBe('sb-abcdefgh-auth-token');
  });

  it('gives the user id of a stored session, and null for none, another shape, a huge value or blocked storage', () => {
    const s = new FakeStorage();
    const read = () => storedUserId(() => s as unknown as Storage, KEY);
    expect(read()).toBeNull();
    s.map.set(KEY, session('u-1'));
    expect(read()).toBe('u-1');
    for (const bad of ['{not json', 'null', '[]', session(''), session(42), session('u-1', null), JSON.stringify({ user: { id: 'u-1' } }), `"${'x'.repeat(100_001)}"`]) {
      s.map.set(KEY, bad);
      expect(read()).toBeNull();
    }
    s.map.set(KEY, session('u-1'));
    s.throwing = true;
    expect(read()).toBeNull();
    expect(storedUserId(() => null, KEY)).toBeNull();
    expect(storedUserId(() => s as unknown as Storage, null)).toBeNull();
  });

  it('reads nothing in the preview build (no Supabase values), and the live key otherwise', () => {
    const s = new FakeStorage();
    s.map.set(KEY, session('u-2'));
    expect(storedSignIn(() => s as unknown as Storage, null)()).toBeNull();
    expect(storedSignIn(() => s as unknown as Storage, { url: 'https://auth.hintwise.org', anonKey: 'k' })()).toBe('u-2');
  });
});

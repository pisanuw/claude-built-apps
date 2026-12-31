/** AC-20 (unit part): the host list of SPEC section 6, "Hosts", pinned. */
import { describe, expect, it } from 'vitest';
import { allowedHost, APP_ORIGIN, HOSTS } from '../src/core/hosts';

// Copied from SPEC section 6 (hintwise-workflow projects/share-a-deck/spec/SPEC.md, "Hosts").
const SECTION_6 = [
  'https://share-a-deck.hintwise.org',
  'https://auth.hintwise.org',
  'https://challenges.cloudflare.com',
  'https://*.challenges.cloudflare.com',
  'https://api.anthropic.com',
];

describe('AC-20 the host list', () => {
  it('is the list printed in section 6', () => {
    expect(HOSTS.map((h) => h.origin)).toEqual(SECTION_6);
    expect(APP_ORIGIN).toBe('https://share-a-deck.hintwise.org');
  });

  it('allows those hosts and no other; a wildcard covers subdomains, not the bare name of another', () => {
    expect(allowedHost('https://share-a-deck.hintwise.org/assets/x.js')).toBe(true);
    expect(allowedHost('https://auth.hintwise.org/rest/v1/rpc/x')).toBe(true);
    expect(allowedHost('https://brunhild.challenges.cloudflare.com/x')).toBe(true);
    expect(allowedHost('https://challenges.cloudflare.com/turnstile/v0/api.js')).toBe(true);
    expect(allowedHost('https://api.anthropic.com/v1/messages')).toBe(true);
    for (const u of ['https://evil.example/', 'http://auth.hintwise.org/', 'https://fonts.googleapis.com/', 'https://xchallenges.cloudflare.com/', 'not a url', 'https://hintwise.org/']) {
      expect(allowedHost(u), u).toBe(false);
    }
  });
});

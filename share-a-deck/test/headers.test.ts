/**
 * RC-2 (the top-tier recheck's `_headers` suggestion, D-132): `public/_headers`, which Vite copies to `dist/` and Netlify
 * serves on every path, forbids framing by other sites, plug-in content and a foreign <base>, and type guessing, and
 * restricts nothing the page loads (scripts, styles, connections, images), so the deploy's footer, the analytics
 * beacon, sign-in and the own-key path work as before.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const lines = fs
  .readFileSync('public/_headers', 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'));

describe('public/_headers (RC-2)', () => {
  it('applies to every path with nosniff and a policy of frame-ancestors, object-src and base-uri only', () => {
    expect(lines[0]).toBe('/*');
    const headers = Object.fromEntries(lines.slice(1).map((l) => [l.trim().split(':')[0], l.trim().slice(l.trim().indexOf(':') + 1).trim()]));
    expect(headers).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    });
    const directives = headers['Content-Security-Policy'].split(';').map((d) => d.trim().split(' ')[0]);
    for (const loads of ['default-src', 'script-src', 'style-src', 'connect-src', 'img-src', 'font-src']) expect(directives).not.toContain(loads);
  });
});

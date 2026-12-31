/**
 * R7.1-6: `public/_headers` is what scripts/csp.ts builds from the files it must allow (the theme snippet, the first
 * screen's style, the sign-in panel's style, Google's two Gs, the deploy's footer style). It allows no inline script
 * or style beyond those hashes and no eval, and names the hosts of SPEC section 6 and no other. The browser side (no
 * violation on any screen, signed out and signed in) is e2e/m7.spec.ts's and e2e/m7-live.spec.ts's "R7.1-6" steps.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIGN_IN_CSS } from '../src/lib/signin-styles';
import { AUTH_ORIGIN, FOOTER_STYLE_CSP, contentSecurityPolicy, hash, headersFile, inlineScriptHashes, inlineStyleHashes, securityHeaders, svgStyleHashes, type CspInputs } from '../scripts/csp';

const inputs: CspInputs = {
  indexHtml: fs.readFileSync('index.html', 'utf8'),
  signInCss: SIGN_IN_CSS,
  googleGs: [fs.readFileSync('src/lib/google-g-light.svg', 'utf8'), fs.readFileSync('src/lib/google-g-dark.svg', 'utf8')],
};
const MONOREPO = fs.existsSync('../scripts/site-footer.mjs') && fs.existsSync('../CLAUDE.md');

if (process.env.UPDATE_HEADERS === '1') fs.writeFileSync('public/_headers', headersFile(inputs));

const directives = (csp: string) => Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

describe('R7.1-6: public/_headers', () => {
  it('is exactly what scripts/csp.ts builds from the files it allows (it cannot drift from them)', () => {
    expect(fs.readFileSync('public/_headers', 'utf8')).toBe(headersFile(inputs));
  });

  it('applies to every path: nosniff, no framing, the referrer policy and the content security policy', () => {
    const lines = fs.readFileSync('public/_headers', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    expect(lines[0]).toBe('/*');
    const headers = Object.fromEntries(lines.slice(1).map((l) => [l.trim().split(':')[0], l.trim().slice(l.trim().indexOf(':') + 1).trim()]));
    expect(headers).toEqual(Object.fromEntries(securityHeaders(inputs)));
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(directives(headers['Content-Security-Policy'])['frame-ancestors']).toEqual(["'none'"]);
  });

  it('allows the theme snippet, the first-screen style, the sign-in style, the Gs’ style attributes and the footer style by hash, and nothing inline otherwise', () => {
    const d = directives(contentSecurityPolicy(inputs));
    expect(inlineScriptHashes(inputs.indexHtml)).toHaveLength(1);
    expect(d['script-src']).toEqual(["'self'", ...inlineScriptHashes(inputs.indexHtml), 'https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    // The two Gs share their two style attributes.
    expect(svgStyleHashes(...inputs.googleGs)).toHaveLength(2);
    expect(inlineStyleHashes(inputs.indexHtml)).toHaveLength(1);
    expect(d['style-src']).toEqual(["'self'", "'unsafe-hashes'", ...inlineStyleHashes(inputs.indexHtml), FOOTER_STYLE_CSP, hash(SIGN_IN_CSS), ...svgStyleHashes(...inputs.googleGs)]);
    const all = Object.values(d).flat();
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", '*', 'http:', 'https:', 'blob:']) expect(all).not.toContain(bad);
  });

  it('names the hosts of SPEC section 6 and no other: auth.hintwise.org (the build’s Supabase URL) and the Turnstile hosts', () => {
    const d = directives(contentSecurityPolicy(inputs));
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['connect-src']).toEqual(["'self'", 'https://auth.hintwise.org', 'https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(d['frame-src']).toEqual(['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(d['worker-src']).toEqual(["'self'"]);
    expect(d['img-src']).toEqual(["'self'", 'data:']);
    expect(d['font-src']).toEqual(["'self'"]);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
    expect(d['form-action']).toEqual(["'self'"]);
    expect(fs.readFileSync('deploy/target.yml', 'utf8')).toMatch(new RegExp(`VITE_SUPABASE_URL: ${AUTH_ORIGIN.replace(/\./g, '\\.')}\\s`));
  });

  it('no element of the app is given a style attribute (the policy drops those): styles go through the CSSOM', () => {
    const files = fs.readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.ts$/.test(f));
    for (const f of files) {
      const text = fs.readFileSync(`src/${f}`, 'utf8');
      expect([f, /\bstyle: `|\bstyle: '|setAttribute\('style'/.test(text)]).toEqual([f, false]);
    }
  });

  it('a change to a file it allows changes the policy (the hash follows the text)', () => {
    const before = contentSecurityPolicy(inputs);
    expect(contentSecurityPolicy({ ...inputs, signInCss: `${SIGN_IN_CSS} ` })).not.toBe(before);
    expect(contentSecurityPolicy({ ...inputs, indexHtml: inputs.indexHtml.replace('hw-theme', 'hw-theme ') })).not.toBe(before);
  });

  it.runIf(MONOREPO)('the footer hash is the deploy’s own (scripts/site-footer.mjs) and the beacon’s host is allowed', async () => {
    const footer = (await import(/* @vite-ignore */ new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { FOOTER_STYLE_CSP: string };
    const analytics = (await import(/* @vite-ignore */ new URL('../../scripts/site-analytics.mjs', import.meta.url).href)) as { ANALYTICS_CONNECT_CSP: string };
    expect(footer.FOOTER_STYLE_CSP).toBe(FOOTER_STYLE_CSP);
    expect(directives(contentSecurityPolicy(inputs))['connect-src']).toContain(analytics.ANALYTICS_CONNECT_CSP);
  });
});

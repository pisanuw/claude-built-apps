/**
 * RC-2 and D-132's full content security policy (milestone 6): `public/_headers` is what scripts/csp.ts builds from the
 * files it must allow (the theme snippet, the sign-in panel's style, Google's G, the deploy's footer style), it allows
 * no inline script or style beyond those hashes and no eval, and it names every host of SPEC section 6 and no other.
 * The browser side (no violation on the pages that use each source) is e2e/m6.spec.ts's CSP step.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIGN_IN_CSS } from '../src/lib/signin-styles';
import { FOOTER_STYLE_CSP, contentSecurityPolicy, hash, headersFile, inlineScriptHashes, inlineStyleHashes, svgStyleHashes, type CspInputs } from '../scripts/csp';

const inputs: CspInputs = {
  indexHtml: fs.readFileSync('index.html', 'utf8'),
  signInCss: SIGN_IN_CSS,
  googleG: fs.readFileSync('src/lib/google-g-light.svg', 'utf8'),
};
const MONOREPO = fs.existsSync('../scripts/site-footer.mjs') && fs.existsSync('../CLAUDE.md');

if (process.env.UPDATE_HEADERS === '1') fs.writeFileSync('public/_headers', headersFile(inputs));

const directives = (csp: string) => Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

describe('public/_headers (RC-2, the full policy)', () => {
  it('is exactly what scripts/csp.ts builds from the files it allows (it cannot drift from them)', () => {
    expect(fs.readFileSync('public/_headers', 'utf8')).toBe(headersFile(inputs));
  });

  it('applies to every path, with nosniff and the policy', () => {
    const lines = fs.readFileSync('public/_headers', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    expect(lines[0]).toBe('/*');
    const headers = Object.fromEntries(lines.slice(1).map((l) => [l.trim().split(':')[0], l.trim().slice(l.trim().indexOf(':') + 1).trim()]));
    expect(Object.keys(headers)).toEqual(['X-Content-Type-Options', 'Content-Security-Policy']);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Content-Security-Policy']).toBe(contentSecurityPolicy(inputs));
  });

  it('allows the theme snippet, the first-paint style, the sign-in style, the G’s two style attributes and the footer style by hash, and nothing inline otherwise', () => {
    const d = directives(contentSecurityPolicy(inputs));
    expect(inlineScriptHashes(inputs.indexHtml)).toHaveLength(1);
    expect(d['script-src']).toEqual(["'self'", ...inlineScriptHashes(inputs.indexHtml), 'https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(svgStyleHashes(inputs.googleG)).toHaveLength(2);
    expect(inlineStyleHashes(inputs.indexHtml)).toHaveLength(1);
    expect(d['style-src']).toEqual(["'self'", "'unsafe-hashes'", ...inlineStyleHashes(inputs.indexHtml), FOOTER_STYLE_CSP, hash(SIGN_IN_CSS), ...svgStyleHashes(inputs.googleG)]);
    const all = Object.values(d).flat();
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", '*', 'http:', 'https:']) expect(all).not.toContain(bad);
  });

  it('names the hosts of SPEC section 6 and no other: auth.hintwise.org, api.anthropic.com, the Turnstile hosts', () => {
    const d = directives(contentSecurityPolicy(inputs));
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['connect-src']).toEqual(["'self'", 'https://auth.hintwise.org', 'https://api.anthropic.com', 'https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(d['frame-src']).toEqual(['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(d['img-src']).toEqual(["'self'", 'data:']);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
    expect(d['form-action']).toEqual(["'self'"]);
    expect(d['frame-ancestors']).toEqual(["'none'"]);
  });

  it('a change to a file it allows changes the policy (another form: the hash follows the text)', () => {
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

// AC-25: the Content-Security-Policy the build writes to dist/_headers, directive by directive, from the page it
// allows. The browser side (the flow under the policy, with the footer and the analytics) is e2e/replies.spec.ts.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { FOOTER_STYLE_CSP, TURNSTILE_HOSTS, contentSecurityPolicy, emitHeaders, hash, headersFile, inlineScriptHashes, type BuiltFiles } from '../scripts/csp';

const html = readFileSync('index.html', 'utf8');
const MONOREPO = existsSync('../scripts/site-footer.mjs') && existsSync('../CLAUDE.md');
const directives = (csp: string) => Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

describe('AC-25: the content security policy', () => {
  it('has exactly the directives of AC-25, in its words', () => {
    const d = directives(contentSecurityPolicy(html));
    expect(Object.keys(d)).toEqual(['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors']);
    expect(d['default-src']).toEqual(["'self'"]);
    expect(d['script-src']).toEqual(["'self'", ...inlineScriptHashes(html)]);
    expect(d['style-src']).toEqual(["'self'", FOOTER_STYLE_CSP]);
    expect(d['img-src']).toEqual(["'self'", 'blob:', 'data:']);
    expect(d['font-src']).toEqual(["'self'"]);
    expect(d['connect-src']).toEqual(["'self'", 'https://auth.hintwise.org', 'https://api.anthropic.com']);
    expect(d['object-src']).toEqual(["'none'"]);
    expect(d['base-uri']).toEqual(["'self'"]);
    expect(d['form-action']).toEqual(["'self'"]);
    expect(d['frame-ancestors']).toEqual(["'none'"]);
    const all = Object.values(d).flat();
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", '*', 'http:', 'https:']) expect(all).not.toContain(bad);
  });

  it('AC-26: without free replies the policy names no Cloudflare host and no frame-src', () => {
    const csp = contentSecurityPolicy(html);
    expect(csp).not.toContain('cloudflare');
    expect(csp).not.toContain('frame-src');
    expect(contentSecurityPolicy(html, { free: false })).toBe(csp);
  });

  it('AC-26, S2-4 and D-44: with free replies the two Turnstile hosts join script-src, frame-src and connect-src, and nothing else changes', () => {
    const off = directives(contentSecurityPolicy(html));
    const on = directives(contentSecurityPolicy(html, { free: true }));
    expect(TURNSTILE_HOSTS).toEqual(['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com']);
    expect(on['script-src']).toEqual([...off['script-src'], ...TURNSTILE_HOSTS]);
    expect(on['connect-src']).toEqual([...off['connect-src'], ...TURNSTILE_HOSTS]);
    expect(on['frame-src']).toEqual(TURNSTILE_HOSTS);
    const others = Object.keys(on).filter((k) => !['script-src', 'connect-src', 'frame-src'].includes(k));
    for (const k of others) expect(on[k]).toEqual(off[k]);
    expect(Object.keys(on)).toEqual([...Object.keys(off).slice(0, 6), 'frame-src', ...Object.keys(off).slice(6)]);
    const all = Object.values(on).flat();
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", '*', 'https:']) expect(all).not.toContain(bad);
    // The build writes the switched-on policy when asked.
    const emitFile = vi.fn();
    emitHeaders({ emitFile }, { 'index.html': { type: 'asset', fileName: 'index.html', source: html } } as BuiltFiles, { free: true });
    expect(emitFile.mock.calls[0][0].source).toBe(headersFile(html, { free: true }));
    expect(emitFile.mock.calls[0][0].source).toContain('frame-src https://challenges.cloudflare.com');
  });

  it('allows the one inline script, the theme snippet, by the platform\'s THEME_INIT_CSP', () => {
    expect(inlineScriptHashes(html)).toHaveLength(1);
    const platform = `'sha256-${createHash('sha256').update(readFileSync('../platform/src/theme/theme-init.js')).digest('base64')}'`;
    expect(inlineScriptHashes(html)[0]).toBe(platform);
  });

  it('follows the page: another form of the same script gets another hash', () => {
    expect(contentSecurityPolicy(html.replace('hw-theme', 'hw-theme '))).not.toBe(contentSecurityPolicy(html));
    expect(hash('a')).toBe(`'sha256-${createHash('sha256').update('a').digest('base64')}'`);
  });

  it('the headers file puts the policy on every path', () => {
    const lines = headersFile(html).split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    expect(lines).toEqual(['/*', `  Content-Security-Policy: ${contentSecurityPolicy(html)}`]);
  });

  it('the build writes it beside the built page, from the built page', () => {
    const emitFile = vi.fn();
    const built = html.replace('<script type="module" src="/src/main.ts"></script>', '<script type="module" src="./assets/index.js"></script>');
    emitHeaders({ emitFile }, { 'index.html': { type: 'asset', fileName: 'index.html', source: built } } as BuiltFiles);
    expect(emitFile).toHaveBeenCalledWith({ type: 'asset', fileName: '_headers', source: headersFile(built) });
    expect(() => emitHeaders({ emitFile }, {})).toThrow(/no index.html/);
  });

  it.runIf(MONOREPO)('the footer hash is the deploy\'s own, and the analytics beacon\'s host is allowed', async () => {
    const footer = (await import(/* @vite-ignore */ new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { FOOTER_STYLE_CSP: string };
    const analytics = (await import(/* @vite-ignore */ new URL('../../scripts/site-analytics.mjs', import.meta.url).href)) as { ANALYTICS_CONNECT_CSP: string };
    expect(footer.FOOTER_STYLE_CSP).toBe(FOOTER_STYLE_CSP);
    expect(directives(contentSecurityPolicy(html))['connect-src']).toContain(analytics.ANALYTICS_CONNECT_CSP);
  });

  it.runIf(MONOREPO)('the deploy keeps it: its baseline adds nosniff and the referrer policy, and no second policy or frame header', async () => {
    const site = (await import(/* @vite-ignore */ new URL('../../scripts/site-headers.mjs', import.meta.url).href)) as {
      baselineFor(text: string): { add: [string, string][]; kept: string[]; warnings: string[] };
    };
    const out = site.baselineFor(headersFile(html));
    expect(out.add.map(([name]) => name)).toEqual(['X-Content-Type-Options', 'Referrer-Policy']);
    expect(out.kept).toEqual(['the frame restriction']);
    expect(out.warnings).toEqual([]);
  });
});

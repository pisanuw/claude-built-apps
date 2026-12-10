/**
 * AC-16: the content security policy that scripts/csp.ts builds and the build writes to dist/_headers. It names each
 * hash it must allow from the file that holds the text, so a change to any of them changes the policy with it.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HUB_URL } from '../src/lib/ladder.ts';
import { SIGN_IN_CSS } from '../src/lib/signin-styles.ts';

// scripts/csp.ts reads the deploy's own scripts (the footer's and the analytics' policy parts) from the monorepo's
// scripts/ folder, which the pisan-labs mirror (this folder alone) does not have: there these tests are skipped.
const MONOREPO = fs.existsSync('../scripts/site-footer.mjs');
const { contentSecurityPolicy, headersFile, HUB_ORIGIN, inlineScriptHashes, svgStyleHashes, TURNSTILE_HOSTS } = MONOREPO ? await import('../scripts/csp.ts') : ({} as typeof import('../scripts/csp.ts'));

const hash = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const directive = (name: string) => contentSecurityPolicy().split('; ').find((d) => d.startsWith(`${name} `))?.slice(name.length + 1).split(' ') ?? [];

describe.skipIf(!MONOREPO)('AC-16: the page\'s content security policy', () => {
  it('runs the interpreter with wasm-unsafe-eval only: no unsafe-eval, no unsafe-inline', () => {
    const p = contentSecurityPolicy();
    expect(directive('script-src')).toContain("'wasm-unsafe-eval'");
    expect(p).not.toMatch(/(^|\s)'unsafe-eval'/);
    expect(p).not.toContain("'unsafe-inline'");
    expect(directive('worker-src')).toEqual(["'self'"]);
    expect(directive('default-src')).toEqual(["'self'"]);
    expect(directive('object-src')).toEqual(["'none'"]);
    // R6b.1-7.
    expect(directive('frame-ancestors')).toEqual(["'none'"]);
  });

  it('allows the theme\'s head script, the footer\'s style, the sign-in panel\'s style and the two style attributes of Google\'s G, by hash', async () => {
    const { FOOTER_STYLE_CSP } = (await import(new URL('../../scripts/site-footer.mjs', import.meta.url).href)) as { FOOTER_STYLE_CSP: string };
    const html = fs.readFileSync('index.html', 'utf8');
    const theme = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
    expect(inlineScriptHashes()).toEqual([hash(theme)]);
    // THEME_INIT_CSP as platform/src/theme/README.md gives it today.
    expect(directive('script-src')).toContain("'sha256-GhyjaPQKUCt6Zif2GMbTG7M6cUY6iW77/obk7CBvquk='");
    const style = directive('style-src');
    expect(style).toContain(FOOTER_STYLE_CSP);
    expect(style).toContain(hash(SIGN_IN_CSS));
    const svg = fs.readFileSync('src/lib/google-g-light.svg', 'utf8');
    const attrs = [...new Set([...svg.matchAll(/ style="([^"]*)"/g)].map((m) => m[1]))];
    expect(attrs).toHaveLength(2);
    expect(svgStyleHashes()).toEqual(attrs.map(hash));
    for (const h of attrs.map(hash)) expect(style).toContain(h);
    expect(style).toContain("'unsafe-hashes'");
    expect(svgStyleHashes('<svg></svg>')).toEqual([]);
    expect(inlineScriptHashes('<p></p>')).toEqual([]);
  });

  it('connects to Supabase, the hub and Turnstile, and frames only Turnstile', () => {
    expect(HUB_ORIGIN).toBe(new URL(HUB_URL).origin);
    expect(directive('connect-src')).toEqual(["'self'", 'https://auth.hintwise.org', HUB_ORIGIN, ...TURNSTILE_HOSTS]);
    expect(directive('frame-src')).toEqual(TURNSTILE_HOSTS);
    expect(directive('script-src')).toEqual(expect.arrayContaining(TURNSTILE_HOSTS));
    expect(directive('img-src')).toEqual(["'self'", 'data:']);
  });

  it('is served on every path', () => {
    expect(headersFile()).toBe(`/*\n  Content-Security-Policy: ${contentSecurityPolicy()}\n`);
  });
});

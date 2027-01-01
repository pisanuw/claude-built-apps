/**
 * The page's Content-Security-Policy (AC-25), built from the file it must allow so it cannot drift from it. The build
 * writes it to `dist/_headers` (vite.config.ts, `headersPlugin`), which Netlify serves on every path; the deploy adds
 * its baseline headers after the app's own (scripts/site-headers.mjs in the monorepo), and keeps this policy.
 * test/csp.test.ts checks every directive, and the steps of e2e/replies.spec.ts ("AC-25: the content security policy") run
 * `dist` served with the built file applied (scripts/serve.mjs). It allows:
 * - the theme's inline head script in index.html, by hash (the platform's THEME_INIT_CSP);
 * - the deploy's footer style (FOOTER_STYLE_CSP of the monorepo's scripts/site-footer.mjs, kept here as a constant so
 *   the app builds without the monorepo; the test compares them inside it);
 * - pictures from the page itself, `blob:` (the picture to press and hold, a photo's fallback decode) and `data:`;
 * - auth.hintwise.org (the platform's analytics beacon) and api.anthropic.com (replies with the person's own key);
 * - only in a build with free replies switched on (AC-26, S2-4, D-44): Cloudflare's bot check, `challenges.cloudflare.com`
 *   and `*.challenges.cloudflare.com`, in `script-src`, `frame-src` and `connect-src`, as the platform's other pages
 *   that run it allow it. `/api/replies` is the page's own origin.
 * Scripts and chunks are the app's own ('self'); no 'unsafe-inline' and no 'unsafe-eval' anywhere.
 */
import { createHash } from 'node:crypto';

/** scripts/site-footer.mjs FOOTER_STYLE_CSP (test/csp.test.ts compares it inside the monorepo). */
export const FOOTER_STYLE_CSP = "'sha256-4VDViIffTKl8oDDJg58VHCVBOHSQm7GPM7eZ1fAKuzc='";
export const AUTH_ORIGIN = 'https://auth.hintwise.org';
export const ANTHROPIC_ORIGIN = 'https://api.anthropic.com';
/** Cloudflare Turnstile's script and its widget's frame (shared knowledge, 2026-11-19 and 2026-11-28). */
export const TURNSTILE_HOSTS = ['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com'];

export interface PolicyOptions {
  /** The build has `VITE_FREE_REPLIES=on`. */
  free?: boolean;
}

export const hash = (s: string): string => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

/** The inline scripts of a page (one: the theme's), each as a hash source. */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
}

export function contentSecurityPolicy(indexHtml: string, opts: PolicyOptions = {}): string {
  const check = opts.free ? TURNSTILE_HOSTS : [];
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...inlineScriptHashes(indexHtml), ...check]],
    ['style-src', ["'self'", FOOTER_STYLE_CSP]],
    ['img-src', ["'self'", 'blob:', 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", AUTH_ORIGIN, ANTHROPIC_ORIGIN, ...check]],
    ...(opts.free ? ([['frame-src', check]] as [string, string[]][]) : []),
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** Netlify's `_headers` file: the policy on every path. */
export function headersFile(indexHtml: string, opts: PolicyOptions = {}): string {
  return [
    '# Written by the build from scripts/csp.ts (AC-25). Do not edit: change scripts/csp.ts or index.html.',
    '/*',
    `  Content-Security-Policy: ${contentSecurityPolicy(indexHtml, opts)}`,
    '',
  ].join('\n');
}

/** The part of a Vite plugin that writes `_headers` beside the built page, from the built page itself. */
export interface HeadersEmitter {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): unknown;
}
export type BuiltFiles = Record<string, { type: string; fileName: string; source?: string | Uint8Array }>;

export function emitHeaders(ctx: HeadersEmitter, bundle: BuiltFiles, opts: PolicyOptions = {}): void {
  const page = bundle['index.html'];
  if (!page || typeof page.source !== 'string') throw new Error('The build has no index.html to write the policy for.');
  ctx.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(page.source, opts) });
}

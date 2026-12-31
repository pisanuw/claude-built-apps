/**
 * The pages' security headers (R7.1-6), built from the files the policy must allow so that it cannot drift from them.
 * `public/_headers` holds them (Vite copies it to `dist/`, and Netlify serves it on every path); test/csp.test.ts fails
 * when the file and this module disagree, and `UPDATE_HEADERS=1 npx vitest run test/csp.test.ts` writes the file again.
 * The pattern is share-a-deck's scripts/csp.ts. The policy allows:
 * - the theme's inline head script and the first-screen <style> of index.html, by hash;
 * - the deploy's footer style (FOOTER_STYLE_CSP of the monorepo's scripts/site-footer.mjs, kept here as a constant so
 *   the app's mirror can build and test without the monorepo; the test compares them inside it);
 * - the sign-in panel's one <style> block (src/lib/signin-styles.ts) and the style attributes inside Google's two Gs
 *   (src/lib/google-g-light.svg and google-g-dark.svg, unmodified, as the branding rules ask), by hash, with
 *   'unsafe-hashes' for those attributes only;
 * - auth.hintwise.org (sign-in, the Data API, the delete-account function and the analytics beacon) and Cloudflare's
 *   Turnstile (script, frame and its own requests), the hosts of SPEC section 6;
 * - the rule world's worker and the fonts, from the site itself; the favicon, a data: address.
 * Scripts, the worker and the chunks are the app's own ('self'); no 'unsafe-inline' and no 'unsafe-eval' anywhere.
 */
import { createHash } from 'node:crypto';

/** scripts/site-footer.mjs FOOTER_STYLE_CSP (test/csp.test.ts compares it inside the monorepo). */
export const FOOTER_STYLE_CSP = "'sha256-4VDViIffTKl8oDDJg58VHCVBOHSQm7GPM7eZ1fAKuzc='";
/** deploy/target.yml's VITE_SUPABASE_URL (the test checks it). */
export const AUTH_ORIGIN = 'https://auth.hintwise.org';
export const TURNSTILE_HOSTS = ['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com'];

export const hash = (s: string): string => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

/** The inline scripts of index.html (one: the theme's), each as a hash source. */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
}

/** The inline <style> blocks of index.html (one: the first screen, AC-32), each as a hash source. */
export function inlineStyleHashes(html: string): string[] {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => hash(m[1]));
}

/** The style attributes in Google's Gs, once each, as hash sources ('unsafe-hashes'). */
export function svgStyleHashes(...svgs: string[]): string[] {
  return [...new Set(svgs.flatMap((svg) => [...svg.matchAll(/ style="([^"]*)"/g)].map((m) => hash(m[1]))))];
}

export interface CspInputs {
  indexHtml: string;
  signInCss: string;
  googleGs: string[];
}

export function contentSecurityPolicy(i: CspInputs): string {
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...inlineScriptHashes(i.indexHtml), ...TURNSTILE_HOSTS]],
    ['style-src', ["'self'", "'unsafe-hashes'", ...inlineStyleHashes(i.indexHtml), FOOTER_STYLE_CSP, hash(i.signInCss), ...svgStyleHashes(...i.googleGs)]],
    ['img-src', ["'self'", 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", AUTH_ORIGIN, ...TURNSTILE_HOSTS]],
    ['worker-src', ["'self'"]],
    ['frame-src', TURNSTILE_HOSTS],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** The headers on every path, in order. */
export function securityHeaders(i: CspInputs): [string, string][] {
  return [
    ['X-Content-Type-Options', 'nosniff'],
    ['X-Frame-Options', 'DENY'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
    ['Content-Security-Policy', contentSecurityPolicy(i)],
  ];
}

/** Netlify's _headers file. */
export function headersFile(i: CspInputs): string {
  return [
    '# Netlify headers for every path, written by scripts/csp.ts (R7.1-6).',
    '# Do not edit by hand: UPDATE_HEADERS=1 npx vitest run test/csp.test.ts writes it again from the files it allows.',
    '/*',
    ...securityHeaders(i).map(([k, v]) => `  ${k}: ${v}`),
    '',
  ].join('\n');
}

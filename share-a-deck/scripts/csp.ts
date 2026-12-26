/**
 * The page's content security policy (RC-2, D-132's full policy, milestone 6), built from the files it must allow so it
 * cannot drift from them. `public/_headers` holds it (Vite copies it to `dist/`, and Netlify serves it on every path);
 * test/csp.test.ts fails when the file and this function disagree, and `UPDATE_HEADERS=1 npx vitest run test/csp.test.ts`
 * writes the file again. It allows:
 * - the theme's inline head script and the first-paint layout's inline <style> in index.html, by hash;
 * - the deploy's footer style (FOOTER_STYLE_CSP of the monorepo's scripts/site-footer.mjs, kept here as a constant so
 *   the app's mirror can build and test without the monorepo; the test compares them inside it);
 * - the sign-in panel's one <style> block (src/lib/signin-styles.ts) and the style attributes inside Google's G
 *   (src/lib/google-g-light.svg, unmodified, as the branding rules ask), by hash, with 'unsafe-hashes' for those;
 * - auth.hintwise.org (sign-in, the Data API, the gateway, the platform's analytics beacon), api.anthropic.com (a deck
 *   made with the person's own key, AC-53) and the Turnstile hosts of SPEC section 6 (script and frame).
 * Scripts and chunks are the app's own ('self'); no 'unsafe-inline' and no 'unsafe-eval' anywhere.
 */
import { createHash } from 'node:crypto';

/** scripts/site-footer.mjs FOOTER_STYLE_CSP (test/csp.test.ts compares it inside the monorepo). */
export const FOOTER_STYLE_CSP = "'sha256-4VDViIffTKl8oDDJg58VHCVBOHSQm7GPM7eZ1fAKuzc='";
export const AUTH_ORIGIN = 'https://auth.hintwise.org';
export const ANTHROPIC_ORIGIN = 'https://api.anthropic.com';
export const TURNSTILE_HOSTS = ['https://challenges.cloudflare.com', 'https://*.challenges.cloudflare.com'];

export const hash = (s: string): string => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

/** The inline scripts of index.html (one: the theme's), each as a hash source. */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
}

/** The inline <style> blocks of index.html (one: the first-paint layout, AC-9), each as a hash source. */
export function inlineStyleHashes(html: string): string[] {
  return [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => hash(m[1]));
}

/** The style attributes in Google's G, as hash sources ('unsafe-hashes'). */
export function svgStyleHashes(svg: string): string[] {
  return [...new Set([...svg.matchAll(/ style="([^"]*)"/g)].map((m) => hash(m[1])))];
}

export interface CspInputs {
  indexHtml: string;
  signInCss: string;
  googleG: string;
}

export function contentSecurityPolicy(i: CspInputs): string {
  const directives: [string, string[]][] = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...inlineScriptHashes(i.indexHtml), ...TURNSTILE_HOSTS]],
    ['style-src', ["'self'", "'unsafe-hashes'", ...inlineStyleHashes(i.indexHtml), FOOTER_STYLE_CSP, hash(i.signInCss), ...svgStyleHashes(i.googleG)]],
    ['img-src', ["'self'", 'data:']],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", AUTH_ORIGIN, ANTHROPIC_ORIGIN, ...TURNSTILE_HOSTS]],
    ['frame-src', TURNSTILE_HOSTS],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([k, v]) => `${k} ${v.join(' ')}`).join('; ');
}

/** Netlify's _headers file: the policy and nosniff on every path. */
export function headersFile(i: CspInputs): string {
  return [
    '# Netlify headers for every path, written by scripts/csp.ts (RC-2; D-132, and the full policy in milestone 6).',
    '# Do not edit by hand: UPDATE_HEADERS=1 npx vitest run test/csp.test.ts writes it again from the files it allows.',
    '/*',
    '  X-Content-Type-Options: nosniff',
    `  Content-Security-Policy: ${contentSecurityPolicy(i)}`,
    '',
  ].join('\n');
}
